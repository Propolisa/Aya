// What a phone camera's two pages share: the relay's calls, and the checks on each WebRTC description. A description is
// accepted only with its media encrypted (UDP/TLS/RTP/SAVPF) and one SHA-256 certificate fingerprint; its candidates
// are cut to host ones on private addresses or the browser's own .local names.
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:|::1$)|\.local$/i;

// the relay at `base`api/camera: call(route, body) answers its JSON or throws; session(token, key) is one pairing's
export function signalling(base = '/') {
  const call = async (route, body) => {
    const r = await fetch(`${base}api/camera/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(answer.error ?? 'Pairing failed.'), { status: r.status });
    return answer;
  };
  return {
    call,
    session: (token, key) => ({
      send: (message) => call('send', { token, key, message: JSON.stringify(message) }),
      receive: () => call('receive', { token, key }).catch(() => null),
      close: () => navigator.sendBeacon?.(`${base}api/camera/close`, JSON.stringify({ token, key })) || call('close', { token, key }).catch(() => {}),
    }),
  };
}

// the description's one certificate fingerprint (hex, no colons), or null when it has none, several, or unencrypted media
export function fingerprintOf(sdp) {
  if (typeof sdp !== 'string' || /RTP\/AVP\b/.test(sdp) || !/UDP\/TLS\/RTP\/SAVPF/.test(sdp)) return null;
  const all = [...new Set([...sdp.matchAll(/^a=fingerprint:sha-256 ([0-9A-F:]+)\r?$/gim)].map((m) => m[1].replace(/:/g, '').toLowerCase()))];
  return all.length === 1 && all[0].length === 64 && !/^a=fingerprint:(?!sha-256)/im.test(sdp) ? all[0] : null;
}
// the description with only host candidates on this network
export const hostOnly = (sdp) => sdp.split(/\r?\n/).filter((line) => {
  if (!line.startsWith('a=candidate:')) return true;
  const [, , , , address, , , type] = line.split(' ');
  return type === 'host' && PRIVATE.test(address);
}).join('\r\n');

// whether the connected peer's certificate is the one its signalled description named (true where the browser does
// not show certificates: it checks them against the description itself)
export async function verified(pc, fingerprint) {
  const transport = pc.getReceivers().concat(pc.getSenders()).map((x) => x.transport).find(Boolean);
  const certificates = transport?.getRemoteCertificates?.();
  if (!certificates) return !!fingerprint;
  if (!certificates.length) return false;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', certificates[0]));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('') === fingerprint;
}
