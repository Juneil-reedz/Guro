import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const magic = Buffer.from('GUROBAK1');
const deriveKey = promisify(scrypt);
const keyOptions = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const saltSize = 16;
const nonceSize = 12;
const tagSize = 16;
const headerSize = magic.length + saltSize + nonceSize;

async function withStagingFile(directory, operation) {
  const folder = await mkdtemp(join(directory, '.guro-backup-'));
  try {
    await operation(join(folder, 'data'));
  } finally {
    await rm(folder, { recursive: true });
  }
}

async function publish(destination, contents, validate) {
  await withStagingFile(dirname(destination), async (staged) => {
    await writeFile(staged, contents, { flag: 'wx', mode: 0o600, flush: true });
    validate?.(staged);
    await link(staged, destination);
  });
}

function requirePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('A backup passphrase is required');
  }
}

export async function createBackup(database, destination, passphrase) {
  requirePassphrase(passphrase);
  const salt = randomBytes(saltSize);
  const nonce = randomBytes(nonceSize);
  const header = Buffer.concat([magic, salt, nonce]);
  const key = await deriveKey(passphrase, salt, 32, keyOptions);
  try {
    await withStagingFile(tmpdir(), async (snapshot) => {
      await backup(database, snapshot);
      const plain = await readFile(snapshot);
      try {
        const cipher = createCipheriv('aes-256-gcm', key, nonce);
        cipher.setAAD(header);
        const encrypted = Buffer.concat([header, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
        await publish(destination, encrypted);
      } finally {
        plain.fill(0);
      }
    });
  } finally {
    key.fill(0);
  }
}

export async function restoreBackup(source, destination, passphrase) {
  requirePassphrase(passphrase);
  const contents = await readFile(source);
  if (contents.length <= headerSize + tagSize || !contents.subarray(0, magic.length).equals(magic)) {
    throw new Error('Invalid Guro backup');
  }
  const salt = contents.subarray(magic.length, magic.length + saltSize);
  const nonce = contents.subarray(magic.length + saltSize, headerSize);
  const key = await deriveKey(passphrase, salt, 32, keyOptions);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(contents.subarray(0, headerSize));
    decipher.setAuthTag(contents.subarray(-tagSize));
    const plain = decipher.update(contents.subarray(headerSize, -tagSize));
    try {
      decipher.final();
      await publish(destination, plain, (path) => {
        const restored = new DatabaseSync(path, { readOnly: true });
        try {
          if (restored.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
            throw new Error('Restored SQLite database failed its integrity check');
          }
        } finally {
          restored.close();
        }
      });
    } finally {
      plain.fill(0);
    }
  } finally {
    key.fill(0);
  }
}
