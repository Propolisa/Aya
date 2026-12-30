// The least of a WebSocket server (RFC 6455) the capture backend needs: text answers out, text and binary messages in.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TEXT = 1, BINARY = 2, CLOSE = 8, PING = 9, PONG = 10;

const frameOf = (opcode, payload) => {
  const n = payload.length, head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  if (n >= 126) { head[0] = 0x80 | opcode; head[1] = n < 65536 ? 126 : 127; n < 65536 ? head.writeUInt16BE(n, 2) : head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, payload]);
};
// (a word at a time where the bytes align)
function unmask(data, mask) {
  const words = data.byteOffset % 4 ? 0 : data.length >> 2, m = mask.readUInt32LE(0), w = new Uint32Array(data.buffer, data.byteOffset, words);
  for (let i = 0; i < words; i++) w[i] ^= m;
  for (let i = words * 4; i < data.length; i++) data[i] ^= mask[i & 3];
  return data;
}

// Answers an upgrade request; the connection says each message to `onmessage(data, binary)` and its end to `onclose()`
export function upgrade(req, socket) {
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const conn = {
    onmessage() {}, onclose() {},
    send: (text) => socket.writable && socket.write(frameOf(TEXT, Buffer.from(text))),
    close: () => socket.end(frameOf(CLOSE, Buffer.alloc(0))),
  };
  // (chunks held until a whole frame is in, joined once)
  let chunks = [], size = 0, parts = [], kind = 0;
  const take = (n) => { const all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size); chunks = n < size ? [all.subarray(n)] : []; size -= n; return all.subarray(0, n); };
  const peek = (n) => (chunks[0].length >= n ? chunks[0] : Buffer.concat(chunks, size));
  function next() {
    if (size < 2) return false;
    const head = peek(Math.min(size, 14)), long = head[1] & 127, at = long < 126 ? 2 : long === 126 ? 4 : 10, masked = head[1] & 0x80;
    if (size < at + (masked ? 4 : 0)) return false;
    const n = long < 126 ? long : long === 126 ? head.readUInt16BE(2) : Number(head.readBigUInt64BE(2)), start = at + (masked ? 4 : 0);
    if (size < start + n) return false;
    const fin = head[0] & 0x80, opcode = head[0] & 15, mask = masked && Buffer.from(head.subarray(at, at + 4));
    take(start);
    const payload = mask ? unmask(Buffer.from(take(n)), mask) : take(n);
    if (opcode === CLOSE) { conn.close(); return false; }
    if (opcode === PING) socket.write(frameOf(PONG, payload));
    if (opcode === TEXT || opcode === BINARY) kind = opcode;
    if (opcode <= BINARY) parts.push(payload);
    if (opcode <= BINARY && fin) { const data = parts.length === 1 ? parts[0] : Buffer.concat(parts); parts = []; conn.onmessage(kind === TEXT ? data.toString() : data, kind === BINARY); }
    return true;
  }
  socket.on('data', (chunk) => { chunks.push(chunk); size += chunk.length; while (next()); });
  socket.on('close', () => conn.onclose());
  socket.on('error', () => socket.destroy());
  return conn;
}
