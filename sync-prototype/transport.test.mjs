import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { SubmissionStore } from './store.mjs';
import { createSubmissionSender, createSubmissionServer } from './transport.mjs';

function identity(folder, deviceId) {
  const keyPath = join(folder, `${deviceId}.key`);
  const certPath = join(folder, `${deviceId}.pem`);
  execFileSync(process.env.GURO_OPENSSL || 'openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-days', '1', '-subj', `/CN=${deviceId}`,
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', keyPath, '-out', certPath,
  ], { env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } });
  const cert = readFileSync(certPath);
  return { deviceId, cert, key: readFileSync(keyPath), fingerprint: new X509Certificate(cert).fingerprint256 };
}

test('only the paired student can deliver over TLS', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'guro-transport-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const teacher = identity(folder, 'teacher');
  const student = identity(folder, 'student');
  const outsider = identity(folder, 'outsider');
  const inbox = new SubmissionStore(':memory:', 'teacher');
  const outbox = new SubmissionStore(':memory:', 'student');
  const server = createSubmissionServer(inbox, { ...teacher, pairedPeers: [student] });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    inbox.close();
    outbox.close();
  });
  const host = '127.0.0.1';
  const socketPath = process.env.GURO_TEST_IPC === '1'
    ? (process.platform === 'win32' ? `\\\\.\\pipe\\guro-${randomUUID()}` : join(folder, 'peer.sock'))
    : undefined;
  if (socketPath) server.listen(socketPath);
  else server.listen(0, host);
  await once(server, 'listening');
  const endpoint = { host, port: server.address().port, socketPath };
  const id = outbox.enqueue('teacher', 'Homework');
  for (const [sender, recipient] of [[outsider, teacher], [student, outsider]]) {
    await assert.rejects(outbox.deliver('teacher', createSubmissionSender({
      ...endpoint, ...sender, recipientCert: recipient.cert,
    })));
  }
  assert.equal(inbox.db.prepare('SELECT COUNT(*) AS count FROM inbox').get().count, 0);
  await outbox.deliver('teacher', createSubmissionSender({
    ...endpoint, ...student, recipientCert: teacher.cert,
  }));
  assert.equal(inbox.db.prepare('SELECT id FROM inbox').get().id, id);
  assert.equal(outbox.db.prepare('SELECT delivered FROM outbox WHERE id = ?').get(id).delivered, 1);
});

test('separate pilot processes queue, send, and report a receipt', { timeout: 15_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'guro-pilot-'));
  const cli = fileURLToPath(new URL('./peer.mjs', import.meta.url));
  const host = '127.0.0.1';
  const pipe = process.env.GURO_TEST_IPC === '1'
    ? (process.platform === 'win32' ? `\\\\.\\pipe\\guro-${randomUUID()}` : join(folder, 'peer.sock'))
    : undefined;
  const run = (config, ...args) => execFileSync(process.execPath, [cli, config, ...args], {
    cwd: folder, encoding: 'utf8', timeout: 5000, windowsHide: true,
  }).trim();
  function configure(deviceId, peers, options = {}) {
    writeFileSync(join(folder, `${deviceId}.json`), JSON.stringify({
      deviceId, database: `${deviceId}.db`, cert: `${deviceId}.pem`, key: `${deviceId}.key`, peers, ...options,
    }));
  }
  let server;
  try {
    for (const name of ['teacher', 'student']) identity(folder, name);
    configure('teacher', [{ deviceId: 'student', cert: 'student.pem' }], {
      listenHost: host, listenPort: 0, listenSocket: pipe,
    });
    const teacher = { deviceId: 'teacher', cert: 'teacher.pem', host, socketPath: pipe };
    configure('student', [teacher]);
    writeFileSync(join(folder, 'sample.txt'), 'Attachment');
    const id = run('student.json', 'queue', 'teacher', 'Homework', 'sample.txt');
    assert.equal(JSON.parse(run('student.json', 'status')).outbox[0].delivered, 0);

    server = spawn(process.execPath, [cli, 'teacher.json', 'serve'], {
      cwd: folder, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
    });
    const lines = createInterface({ input: server.stdout });
    const [ready] = await once(lines, 'line', { signal: AbortSignal.timeout(5000) });
    assert.match(ready, /^Listening on /);
    if (!pipe) configure('student', [{ ...teacher, port: Number(ready.split(':').at(-1)) }]);

    run('student.json', 'sync', 'teacher');
    assert.deepEqual(JSON.parse(run('teacher.json', 'status')).inbox, [{ id, sender: 'student' }]);
    assert.equal(JSON.parse(run('student.json', 'status')).outbox[0].delivered, 1);
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    rmSync(folder, { recursive: true });
  }
});
