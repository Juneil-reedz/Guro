import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export class SubmissionStore {
  constructor(path, deviceId) {
    this.deviceId = deviceId;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY, recipient TEXT NOT NULL, payload TEXT NOT NULL,
        delivered INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE IF NOT EXISTS inbox (
        sender TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (sender, id)
      ) STRICT;
    `);
  }

  enqueue(recipient, text, attachment) {
    const id = randomUUID();
    const payload = JSON.stringify({
      id, sender: this.deviceId, recipient, text,
      attachment: attachment && {
        name: attachment.name,
        data: Buffer.from(attachment.bytes).toString('base64'),
        hash: digest(attachment.bytes),
      },
    });
    this.db.prepare('INSERT INTO outbox (id, recipient, payload) VALUES (?, ?, ?)')
      .run(id, recipient, payload);
    return id;
  }

  // The transport must supply the authenticated identity of the connected peer.
  receive(peerId, payload) {
    const { id, sender, recipient, text, attachment } = JSON.parse(payload);
    if (sender !== peerId || recipient !== this.deviceId ||
        typeof id !== 'string' || !id || typeof text !== 'string') {
      throw new Error('Invalid submission envelope');
    }
    if (attachment && (typeof attachment.name !== 'string' ||
        typeof attachment.data !== 'string' ||
        digest(Buffer.from(attachment.data, 'base64')) !== attachment.hash)) {
      throw new Error('Invalid attachment');
    }
    this.db.prepare('INSERT INTO inbox VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
      .run(sender, id, payload);
    const saved = this.db.prepare('SELECT payload FROM inbox WHERE sender = ? AND id = ?')
      .get(sender, id);
    if (saved.payload !== payload) throw new Error('Submission ID conflicts with saved data');
    return { id, hash: digest(saved.payload) };
  }

  async deliver(peerId, send) {
    const pending = this.db.prepare('SELECT id, payload FROM outbox WHERE recipient = ? AND delivered = 0')
      .all(peerId);
    for (const { id, payload } of pending) {
      const receipt = await send(payload);
      if (receipt?.id !== id || receipt.hash !== digest(payload)) {
        throw new Error('Invalid delivery receipt');
      }
      this.db.prepare('UPDATE outbox SET delivered = 1 WHERE id = ?').run(id);
    }
  }

  close() {
    this.db.close();
  }
}
