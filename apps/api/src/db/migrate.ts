import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, type DatabaseHandle } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(handle: DatabaseHandle): Promise<void> {
  const sqlPath = path.join(__dirname, 'migrations', '0001_init.sql');
  const sql = await readFile(sqlPath, 'utf8');
  await handle.execSql(sql);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const handle = await createDatabase();
  try {
    await runMigrations(handle);
    console.log(`Migrations applied successfully (${handle.kind}).`);
  } finally {
    await handle.close();
  }
}
