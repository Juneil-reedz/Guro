import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { SubmissionStore } from './store.mjs';
import { createSubmissionSender, createSubmissionServer } from './transport.mjs';

async function main([configPath, command, ...args]) {
  if (!configPath || !['serve', 'queue', 'sync', 'status'].includes(command)) {
    throw new Error('Usage: node peer.mjs CONFIG serve | queue RECIPIENT TEXT [ATTACHMENT] | sync RECIPIENT | status');
  }
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const localPath = (path) => resolve(dirname(configPath), path);
  const store = new SubmissionStore(localPath(config.database), config.deviceId);
  try {
    if (command === 'status') {
      const outbox = store.db.prepare('SELECT id, recipient, delivered FROM outbox').all();
      const inbox = store.db.prepare('SELECT id, sender FROM inbox').all();
      console.log(JSON.stringify({ outbox, inbox }, null, 2));
      return;
    }
    if (command === 'queue') {
      const [recipient, text, file] = args;
      if (!config.peers.some((peer) => peer.deviceId === recipient) || typeof text !== 'string') {
        throw new Error('Provide a paired recipient and submission text');
      }
      const attachment = file && { name: basename(file), bytes: await readFile(file) };
      console.log(store.enqueue(recipient, text, attachment));
      return;
    }

    const cert = await readFile(localPath(config.cert));
    const key = await readFile(localPath(config.key));
    if (command === 'sync') {
      const [recipient] = args;
      const peer = config.peers.find(({ deviceId }) => deviceId === recipient);
      if (!peer?.host || (!peer.port && !peer.socketPath)) {
        throw new Error('Provide a paired recipient with a network address');
      }
      const recipientCert = await readFile(localPath(peer.cert));
      await store.deliver(recipient, createSubmissionSender({ ...peer, cert, key, recipientCert }));
      console.log('Sync finished');
      return;
    }

    const pairedPeers = await Promise.all(config.peers.map(async ({ deviceId, cert: path }) => {
      const peerCert = await readFile(localPath(path));
      return { deviceId, cert: peerCert, fingerprint: new X509Certificate(peerCert).fingerprint256 };
    }));
    const server = createSubmissionServer(store, { cert, key, pairedPeers });
    if (config.listenSocket) server.listen(config.listenSocket);
    else server.listen(config.listenPort, config.listenHost ?? '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    console.log(`Listening on ${typeof address === 'string' ? address : `${address.address}:${address.port}`}`);
    const stop = () => server.close();
    process.once('SIGINT', stop);
    try {
      await once(server, 'close');
    } finally {
      process.removeListener('SIGINT', stop);
    }
  } finally {
    store.close();
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
