//! Replays a plan exported by plan/export_plan.mjs on a native wgpu device (Vulkan, tensor cores).
use serde::Deserialize;
use std::{fs, io::Read, path::Path};

#[derive(Deserialize)]
struct Plan {
    shards: Vec<u64>,
    buffers: Vec<BufferDesc>,
    pipelines: Vec<PipelineDesc>,
    groups: Vec<GroupDesc>,
    init: Vec<Command>,
    run: Vec<Command>,
    input: Span,
    outputs: Vec<Span>,
    size: u32,
}
#[derive(Deserialize)]
struct BufferDesc { size: u64, usage: u32 }
#[derive(Deserialize)]
struct PipelineDesc { label: String, code: String }
#[derive(Deserialize)]
struct GroupDesc { pipeline: usize, entries: Vec<Entry> }
#[derive(Deserialize)]
struct Entry { binding: u32, buffer: usize, offset: u64, size: u64 }
#[derive(Deserialize)]
struct Span { buffer: usize, size: u64 }
#[derive(Deserialize)]
struct Dispatch { pipeline: usize, group: usize, workgroups: [u32; 3] }
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Command {
    Write { buffer: usize, offset: u64, bin: [usize; 2] },
    Copy { src: usize, #[serde(rename = "srcOffset")] src_offset: u64, dst: usize, #[serde(rename = "dstOffset")] dst_offset: u64, size: u64 },
    Pass { dispatches: Vec<Dispatch> },
}

pub struct Vit {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub size: u32,
    buffers: Vec<wgpu::Buffer>,
    pipelines: Vec<wgpu::ComputePipeline>,
    labels: Vec<String>,
    groups: Vec<wgpu::BindGroup>,
    run: Vec<Command>,
    input: Span,
    outputs: Vec<Span>,
}

/// The fastest Vulkan device, its queue and its adapter's name.
pub fn device() -> (wgpu::Device, wgpu::Queue, String) {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor { backends: wgpu::Backends::VULKAN, ..wgpu::InstanceDescriptor::new_without_display_handle() });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() }))
        .expect("no Vulkan adapter");
    let wanted = wgpu::Features::EXPERIMENTAL_COOPERATIVE_MATRIX | wgpu::Features::SHADER_F16 | wgpu::Features::SUBGROUP | wgpu::Features::SUBGROUP_BARRIER | wgpu::Features::TIMESTAMP_QUERY;
    let (device, queue) = pollster::block_on(unsafe {
        adapter.request_device(&wgpu::DeviceDescriptor {
            required_features: adapter.features() & wanted,
            required_limits: adapter.limits(),
            experimental_features: wgpu::ExperimentalFeatures::enabled(),
            ..Default::default()
        })
    })
    .expect("device");
    (device, queue, adapter.get_info().name)
}

impl Vit {
    /// Loads `<dir>/<plan>.json`, its side data and `<dir>/weights.bin`.
    pub fn load(device: wgpu::Device, queue: wgpu::Queue, dir: &Path, plan: &str) -> Vit {
        let plan_json: Plan = serde_json::from_slice(&fs::read(dir.join(format!("{plan}.json"))).expect("plan json")).expect("plan parse");
        let side = fs::read(dir.join(format!("{plan}.bin"))).expect("plan bin");
        let buffers: Vec<wgpu::Buffer> = plan_json.buffers.iter().map(|b| device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: b.size.next_multiple_of(4),
            usage: usage(b.usage),
            mapped_at_creation: false,
        })).collect();
        upload_weights(&queue, &buffers[..plan_json.shards.len()], &plan_json.shards, &dir.join("weights.bin"));
        let pipelines = plan_json.pipelines.iter().map(|p| {
            // Bounds checks off: the kernels guard their own accesses, and naga 31 mis-emits them for cooperative loads.
            let module = unsafe { device.create_shader_module_trusted(wgpu::ShaderModuleDescriptor { label: Some(&p.label), source: wgpu::ShaderSource::Wgsl(p.code.replace("enable subgroups;", "").into()) }, wgpu::ShaderRuntimeChecks::unchecked()) };
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: Some(&p.label), layout: None, module: &module, entry_point: Some("main"), compilation_options: Default::default(), cache: None })
        }).collect::<Vec<_>>();
        let groups = plan_json.groups.iter().map(|g| device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &pipelines[g.pipeline].get_bind_group_layout(0),
            entries: &g.entries.iter().map(|e| wgpu::BindGroupEntry {
                binding: e.binding,
                resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer: &buffers[e.buffer], offset: e.offset, size: wgpu::BufferSize::new(e.size.next_multiple_of(4)) }),
            }).collect::<Vec<_>>(),
        })).collect();
        let labels = plan_json.pipelines.iter().map(|p| p.label.clone()).collect();
        let vit = Vit { device, queue, size: plan_json.size, buffers, pipelines, labels, groups, run: plan_json.run, input: plan_json.input, outputs: plan_json.outputs };
        vit.submit(&plan_json.init, &side);
        vit
    }

    fn submit(&self, commands: &[Command], side: &[u8]) {
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for command in commands {
            match command {
                Command::Write { buffer, offset, bin: [at, len] } => self.queue.write_buffer(&self.buffers[*buffer], *offset, &side[*at..at + len]),
                Command::Copy { src, src_offset, dst, dst_offset, size } => encoder.copy_buffer_to_buffer(&self.buffers[*src], *src_offset, &self.buffers[*dst], *dst_offset, *size),
                Command::Pass { dispatches } => {
                    let mut pass = encoder.begin_compute_pass(&Default::default());
                    for d in dispatches {
                        pass.set_pipeline(&self.pipelines[d.pipeline]);
                        pass.set_bind_group(0, &self.groups[d.group], &[]);
                        pass.dispatch_workgroups(d.workgroups[0], d.workgroups[1], d.workgroups[2]);
                    }
                }
            }
        }
        self.queue.submit([encoder.finish()]);
    }

    /// Milliseconds per run when `count` runs are queued back to back (GPU throughput).
    pub fn throughput(&self, count: u32) -> f64 {
        let t = std::time::Instant::now();
        for _ in 0..count { self.submit(&self.run, &[]); }
        self.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll");
        t.elapsed().as_secs_f64() * 1e3 / count as f64
    }

    /// Runs one crop (packed RGB u8, size x size) and returns each output as f32s.
    pub fn run(&self, rgb: &[u8]) -> Vec<Vec<f32>> {
        assert_eq!(rgb.len() as u64, self.input.size, "input size");
        self.queue.write_buffer(&self.buffers[self.input.buffer], 0, rgb);
        self.submit(&self.run, &[]);
        let slices: Vec<_> = self.outputs.iter().map(|o| self.buffers[o.buffer].slice(..o.size)).collect();
        for s in &slices { s.map_async(wgpu::MapMode::Read, |r| r.expect("map")); }
        self.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll");
        let results = slices.iter().map(|s| bytemuck::cast_slice(&s.get_mapped_range().expect("mapped")).to_vec()).collect();
        for o in &self.outputs { self.buffers[o.buffer].unmap(); }
        results
    }
}

/// Maps WebGPU GPUBufferUsage flags to wgpu's.
fn usage(bits: u32) -> wgpu::BufferUsages {
    use wgpu::BufferUsages as U;
    [(1, U::MAP_READ), (2, U::MAP_WRITE), (4, U::COPY_SRC), (8, U::COPY_DST), (64, U::UNIFORM), (128, U::STORAGE), (512, U::QUERY_RESOLVE)]
        .into_iter().filter(|(bit, _)| bits & bit != 0).fold(U::empty(), |all, (_, u)| all | u)
}

impl Vit {
    /// Milliseconds per run spent in each kernel label: that label's dispatches replayed REPEATS times in one pass,
    /// timed by wall clock (pass-boundary timestamps undercount on this driver).
    pub fn profile(&self) -> Vec<(String, f64)> {
        const REPEATS: u32 = 20;
        let dispatches: Vec<&Dispatch> = self.run.iter().flat_map(|c| match c { Command::Pass { dispatches } => dispatches.iter().collect(), _ => vec![] }).collect();
        let mut labels: Vec<&String> = dispatches.iter().map(|d| &self.labels[d.pipeline]).collect();
        labels.sort();
        labels.dedup();
        let mut totals: Vec<(String, f64)> = labels.into_iter().map(|label| {
            let mine: Vec<&&Dispatch> = dispatches.iter().filter(|d| &self.labels[d.pipeline] == label).collect();
            let time = |repeats: u32| {
                let mut encoder = self.device.create_command_encoder(&Default::default());
                {
                    let mut pass = encoder.begin_compute_pass(&Default::default());
                    for _ in 0..repeats {
                        for d in &mine {
                            pass.set_pipeline(&self.pipelines[d.pipeline]);
                            pass.set_bind_group(0, &self.groups[d.group], &[]);
                            pass.dispatch_workgroups(d.workgroups[0], d.workgroups[1], d.workgroups[2]);
                        }
                    }
                }
                let t = std::time::Instant::now();
                self.queue.submit([encoder.finish()]);
                self.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll");
                t.elapsed().as_secs_f64() * 1e3
            };
            time(1);
            (label.clone(), (time(REPEATS + 1) - time(1)) / REPEATS as f64)
        }).collect();
        totals.sort_by(|a, b| b.1.total_cmp(&a.1));
        totals
    }
}

fn upload_weights(queue: &wgpu::Queue, shards: &[wgpu::Buffer], sizes: &[u64], file: &Path) {
    let mut reader = std::io::BufReader::with_capacity(1 << 24, fs::File::open(file).expect("weights.bin"));
    let mut chunk = vec![0u8; 1 << 26];
    for (buffer, &size) in shards.iter().zip(sizes) {
        let mut done = 0;
        while done < size {
            let n = (size - done).min(chunk.len() as u64) as usize;
            reader.read_exact(&mut chunk[..n]).expect("weights read");
            queue.write_buffer(buffer, done, &chunk[..n.next_multiple_of(4).min(chunk.len())]);
            done += n as u64;
        }
    }
}
