import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBackup, restoreBackup } from './backup.mjs';
import { SubmissionStore } from './store.mjs';

test('encrypted restore retains the submission and its original receipt', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'guro-restore-'));
  t.after(() => rm(folder, { recursive: true }));
  const source = join(folder, 'teacher.db');
  const encrypted = join(folder, 'teacher.gurobackup');
  const restoredPath = join(folder, 'restored.db');
  const tampered = join(folder, 'tampered.gurobackup');
  const passphrase = 'Local backup test phrase';
  const student = new SubmissionStore(':memory:', 'student');
  const teacher = new SubmissionStore(source, 'teacher');
  const bytes = Buffer.from([10, 12, 255]);
  const message = 'Student submission with an attachment';
  student.enqueue('teacher', message, { name: 'homework.bin', bytes });
  let payload;
  let receipt;
  try {
    await student.deliver('teacher', async (body) => {
      payload = body;
      receipt = teacher.receive('student', body);
      return receipt;
    });
    await createBackup(teacher.db, encrypted, passphrase);
  } finally {
    student.close();
    teacher.close();
  }

  const ciphertext = await readFile(encrypted);
  assert.equal(ciphertext.includes(message), false);
  ciphertext[ciphertext.length - 1] ^= 1;
  await writeFile(tampered, ciphertext);
  await assert.rejects(restoreBackup(tampered, restoredPath, passphrase));
  await assert.rejects(restoreBackup(encrypted, restoredPath, 'Wrong phrase'));
  await assert.rejects(stat(restoredPath), { code: 'ENOENT' });

  await restoreBackup(encrypted, restoredPath, passphrase);
  const restored = new SubmissionStore(restoredPath, 'teacher');
  try {
    assert.deepEqual(restored.receive('student', payload), receipt);
    const rows = restored.db.prepare('SELECT payload FROM inbox').all();
    assert.equal(rows.length, 1);
    assert.deepEqual(Buffer.from(JSON.parse(rows[0].payload).attachment.data, 'base64'), bytes);
  } finally {
    restored.close();
  }

  const original = await readFile(restoredPath);
  await assert.rejects(restoreBackup(encrypted, restoredPath, passphrase), { code: 'EEXIST' });
  assert.deepEqual(await readFile(restoredPath), original);
});
