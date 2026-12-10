// QR codes read from a playing video: the browser's BarcodeDetector where it reads them, jsQR otherwise
const EVERY = 150, WIDTH = 1280;

// the first code `wanted` takes (its text), or null once `stopped()`
export async function readQr(video, wanted, stopped) {
  const native = 'BarcodeDetector' in globalThis && (await BarcodeDetector.getSupportedFormats()).includes('qr_code') && new BarcodeDetector({ formats: ['qr_code'] });
  const jsQR = !native && (await import('jsqr')).default;
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  const read = async () => {
    if (native) return (await native.detect(video)).map((c) => c.rawValue);
    const scale = Math.min(1, WIDTH / video.videoWidth);
    canvas.width = video.videoWidth * scale; canvas.height = video.videoHeight * scale;
    g.drawImage(video, 0, 0, canvas.width, canvas.height);
    const code = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
    return code ? [code.data] : [];
  };
  while (!stopped()) {
    await new Promise((done) => setTimeout(done, EVERY));
    if (!video.videoWidth) continue;
    const found = (await read().catch(() => [])).find(wanted);
    if (found) return found;
  }
  return null;
}
