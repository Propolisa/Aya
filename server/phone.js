// Use on Phone: the dev server's https certificate from the local authority (server/certs.js), the authority's
// certificate to download over http or https, and where this machine answers. The https server runs on the port after
// the http one's (5515 and 5516).
import { X509Certificate, createHash } from 'node:crypto';
import { connect } from 'node:net';
import { lanAddresses, localCertificates, lookUpNames, machine, namesFor } from './certs.js';
import { closing } from './closing.js';
import { cameraRelay } from './camera-relay.js';

const uuidOf = (kind, der) => createHash('sha256').update(kind).update(der).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*/, '$1-$2-4$3-8$4-$5');

const profile = (der, name) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>PayloadCertificateFileName</key><string>aya-ca.crt</string>
<key>PayloadContent</key><data>${der.toString('base64')}</data>
<key>PayloadDisplayName</key><string>${name}</string>
<key>PayloadIdentifier</key><string>dev.aya.ca.${machine()}.cert</string>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadUUID</key><string>${uuidOf('cert', der)}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDisplayName</key><string>${name}</string>
<key>PayloadIdentifier</key><string>dev.aya.ca.${machine()}</string>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadUUID</key><string>${uuidOf('profile', der)}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;

const listening = (port) => new Promise((done) => {
  const s = connect({ host: '127.0.0.1', port, timeout: 300 }, () => { s.destroy(); done(true); });
  s.on('error', () => done(false)).on('timeout', () => { s.destroy(); done(false); });
});

// the https server's certificate, or basic-ssl's self-signed one when the authority can't be made
export async function httpsPlugins(dir, domains) {
  try {
    const { key, cert } = localCertificates(dir);
    return [{ name: 'aya-https', config: () => ({ server: { https: { key, cert } } }) }];
  } catch (e) {
    console.warn(`aya: no local certificate authority (${e.message}); using a self-signed certificate`);
    return [(await import('@vitejs/plugin-basic-ssl')).default({ name: 'aya', domains, ttlDays: 365 })];
  }
}

// GET /ca/aya-ca.crt, .pem and .mobileconfig: the authority's certificate; GET /api/phone: where Aya answers; POST
// /api/camera/*: phone cameras' pairing and signalling (camera-relay.js)
export const phoneServer = (dir) => ({
  name: 'aya-phone',
  configureServer(server) {
    const secure = !!server.config.server.https, port = server.config.server.port;
    const [httpPort, httpsPort] = secure ? [port - 1, port] : [port, port + 1];
    const authority = () => { const pem = localCertificates(dir).ca; return { pem, x509: new X509Certificate(pem) }; };
    let names = namesFor().join();
    if (secure) {
      // a new address on the network gets a certificate naming it without a restart
      closing(server, setInterval(async () => {
        await lookUpNames();
        if (namesFor().join() === names || !server.httpServer?.setSecureContext) return;
        names = namesFor().join();
        try { const { key, cert } = localCertificates(dir); server.httpServer.setSecureContext({ key, cert }); } catch (e) { console.warn(`aya: ${e.message}`); }
      }, 30e3).unref());
    }
    const files = {
      '/ca/aya-ca.crt': ['application/x-x509-ca-cert', ({ x509 }) => x509.raw],
      '/ca/aya-ca.pem': ['application/x-pem-file', ({ pem }) => pem],
      '/ca/aya-ca.mobileconfig': ['application/x-apple-aspen-config', ({ x509 }) => profile(x509.raw, x509.subject.replace(/^CN=/, ''))],
    };
    const relay = cameraRelay();
    // (Aya's own http page pairs through this https relay, the one the phone's page reaches)
    server.middlewares.use('/api/camera', (req, res) => {
      const origin = req.headers.origin ?? '';
      if (new RegExp(`^http://[^/]+:${httpPort}$`).test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
      if (req.method !== 'OPTIONS') return relay(req, res);
      res.setHeader('Access-Control-Allow-Methods', 'POST'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.statusCode = 204; res.end();
    });
    server.middlewares.use(async (req, res, next) => {
      const path = req.url.split('?')[0], file = files[path];
      try {
        if (file) {
          res.setHeader('Content-Type', file[0]);
          res.setHeader('Content-Disposition', `attachment; filename="${path.slice(4)}"`);
          return res.end(file[1](authority()));
        }
        if (path === '/api/phone/probe-sw.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(''); }
        if (path !== '/api/phone') return next();
        const { x509 } = authority();
        res.setHeader('Content-Type', 'application/json');
        // an http page asks the https server to learn whether this device trusts it
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(JSON.stringify({ machine: machine(), names: await lookUpNames(), ips: lanAddresses(), secure, httpPort, httpsPort,
          up: { http: secure ? await listening(httpPort) : true, https: secure || await listening(httpsPort) },
          ca: { name: x509.subject.replace(/^CN=/, ''), fingerprint: x509.fingerprint256 } }));
      } catch (e) { res.statusCode = 500; res.end(e.message); }
    });
  },
});
