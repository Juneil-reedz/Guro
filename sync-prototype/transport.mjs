import { X509Certificate } from 'node:crypto';
import { createServer, request } from 'node:https';
import { checkServerIdentity } from 'node:tls';

const maxSubmissionBytes = 16 * 1024 * 1024;
const maxReceiptBytes = 4096;

async function readBody(message, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of message) {
    size += chunk.length;
    if (size > limit) throw new Error('Message exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createSubmissionServer(store, { cert, key, pairedPeers }) {
  const peerIds = new Map(pairedPeers.map(({ fingerprint, deviceId }) => [fingerprint, deviceId]));
  return createServer({
    cert, key, ca: pairedPeers.map((peer) => peer.cert),
    requestCert: true, rejectUnauthorized: true,
    minVersion: 'TLSv1.3', requestTimeout: 30_000, headersTimeout: 10_000,
  }, async (req, res) => {
    const peerId = peerIds.get(req.socket.getPeerCertificate().fingerprint256);
    if (!peerId) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== 'POST' || req.url !== '/v1/submissions') {
      res.writeHead(404).end();
      return;
    }
    try {
      const payload = await readBody(req, maxSubmissionBytes);
      const receipt = store.receive(peerId, payload);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(receipt));
    } catch {
      res.writeHead(400).end();
    }
  });
}

export function createSubmissionSender({ host, port, socketPath, cert, key, recipientCert }) {
  const recipientFingerprint = new X509Certificate(recipientCert).fingerprint256;
  return (payload) => new Promise((resolve, reject) => {
    const size = Buffer.byteLength(payload);
    if (size > maxSubmissionBytes) {
      reject(new Error('Submission exceeds size limit'));
      return;
    }
    const req = request({
      host, port, socketPath, cert, key, ca: recipientCert, minVersion: 'TLSv1.3', agent: false,
      checkServerIdentity(name, certificate) {
        if (certificate.fingerprint256 !== recipientFingerprint) {
          return new Error('Peer certificate differs from the paired certificate');
        }
        return checkServerIdentity(host ?? name, certificate);
      },
      method: 'POST', path: '/v1/submissions',
      headers: { 'content-type': 'application/json', 'content-length': size },
    }, async (res) => {
      try {
        if (res.statusCode !== 200) {
          res.destroy();
          throw new Error(`Peer rejected submission (${res.statusCode})`);
        }
        resolve(JSON.parse(await readBody(res, maxReceiptBytes)));
      } catch (error) {
        reject(error);
      }
    });
    const deadline = setTimeout(() => req.destroy(new Error('Peer did not respond in time')), 30_000);
    req.once('close', () => clearTimeout(deadline));
    req.once('error', reject);
    req.end(payload);
  });
}
