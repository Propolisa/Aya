//! Serves GLR for Aya's capture backend: vit-native <model dir> <plan>
//! Prints { size, renderer } once loaded; then for each crop on stdin (4-byte LE length, packed RGB, size x size)
//! prints { points, variances, ms } as one JSON line. A zero length ends it.
use std::io::{BufWriter, Read, Write};
use std::{path::PathBuf, time::Instant};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (device, queue, renderer) = vit_native::device();
    let vit = vit_native::Vit::load(device, queue, &PathBuf::from(&args[1]), &args[2]);
    let (mut input, mut output) = (std::io::stdin().lock(), BufWriter::new(std::io::stdout().lock()));
    let mut say = |value: serde_json::Value| { writeln!(output, "{value}").and_then(|_| output.flush()).expect("stdout"); };
    say(serde_json::json!({ "size": vit.size, "renderer": renderer }));
    let mut length = [0u8; 4];
    while input.read_exact(&mut length).is_ok() {
        let mut rgb = vec![0u8; u32::from_le_bytes(length) as usize];
        if rgb.is_empty() || input.read_exact(&mut rgb).is_err() { break; }
        let start = Instant::now();
        let outputs = vit.run(&rgb).concat();
        let count = outputs.len() / 3;
        say(serde_json::json!({ "points": &outputs[..2 * count], "variances": &outputs[2 * count..], "ms": start.elapsed().as_secs_f64() * 1e3 }));
    }
}
