// What a pass on the card is made of, wherever it runs: the app or a game's runtime.
/** a compute pipeline of `code`, by its entry point */
export const pipe = (device, code, entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint } });
/** a uniform buffer that holds `data` */
export const uniform = (device, data) => { const b = device.createBuffer({ size: data.byteLength, usage: 0x40 | 0x08 }); device.queue.writeBuffer(b, 0, data); return b; };
