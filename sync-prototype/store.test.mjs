import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SubmissionStore } from './store.mjs';

test('offline work survives restart, interruption, and a lost receipt', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'guro-sync-'));
  const studentPath = join(folder, 'student.db');
  const teacherPath = join(folder, 'teacher.db');
  let student = new SubmissionStore(studentPath, 'student');
  let teacher = new SubmissionStore(teacherPath, 'teacher');
  t.after(() => {
    student.close();
    teacher.close();
    rmSync(folder, { recursive: true });
  });

  const bytes = Buffer.from([0, 2, 255]);
  const id = student.enqueue('teacher', 'My homework', { name: 'work.bin', bytes });
  student.close();
  student = new SubmissionStore(studentPath, 'student');

  await assert.rejects(student.deliver('teacher', async (payload) => {
    teacher.receive('student', payload.slice(0, payload.length / 2));
  }), SyntaxError);
  assert.equal(teacher.db.prepare('SELECT COUNT(*) AS n FROM inbox').get().n, 0);

  await assert.rejects(student.deliver('teacher', async (payload) => {
    teacher.receive('student', payload);
    throw new Error('Connection closed before receipt');
  }), /before receipt/);
  assert.equal(student.db.prepare('SELECT delivered FROM outbox WHERE id = ?').get(id).delivered, 0);

  teacher.close();
  teacher = new SubmissionStore(teacherPath, 'teacher');
  await student.deliver('teacher', async (payload) => teacher.receive('student', payload));
  const saved = teacher.db.prepare('SELECT payload FROM inbox').all();
  assert.equal(saved.length, 1);
  assert.deepEqual(Buffer.from(JSON.parse(saved[0].payload).attachment.data, 'base64'), bytes);
  assert.equal(student.db.prepare('SELECT delivered FROM outbox WHERE id = ?').get(id).delivered, 1);
  await student.deliver('teacher', async () => assert.fail('Delivered submission was sent again'));
});
