import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '..', 'data');
const dbPath = path.join(dataDir, 'db.json');

const initialDb = () => ({ sessions: [], attendance: [] });
let writeQueue = Promise.resolve();

async function ensureDb() {
  await fs.mkdir(dataDir, { recursive: true });
  try {
    await fs.access(dbPath);
  } catch {
    await fs.writeFile(dbPath, JSON.stringify(initialDb(), null, 2), { mode: 0o600 });
  }
}

export async function readDb() {
  await ensureDb();
  try {
    return JSON.parse(await fs.readFile(dbPath, 'utf8'));
  } catch (error) {
    throw new Error(`อ่านไฟล์ฐานข้อมูลไม่ได้: ${error.message}`);
  }
}

export function updateDb(mutator) {
  const task = writeQueue.then(async () => {
    const db = await readDb();
    const result = await mutator(db);
    const tempPath = `${dbPath}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(db, null, 2), { mode: 0o600 });
    await fs.rename(tempPath, dbPath);
    return result;
  });
  writeQueue = task.catch(() => {});
  return task;
}
