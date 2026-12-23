import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, type DatabaseHandle } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(handle: DatabaseHandle): Promise<void> {
  const candidates = [
    path.resolve(__dirname, 'migrations', '0001_init.sql'),
    path.resolve(__dirname, '..', '..', 'src', 'db', 'migrations', '0001_init.sql'),
  ];
  const sqlPath = candidates.find((p) => fs.existsSync(p));
  if (!sqlPath) {
    throw new Error(`Migration file 0001_init.sql not found. Checked: ${candidates.join(', ')}`);
  }
  const sqlText = fs.readFileSync(sqlPath, 'utf8');
  await handle.execSql(sqlText);
}

async function runCli() {
  const dotenv = await import('dotenv');
  dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '..', '.env') });
  const handle = await createDatabase();
  try {
    await runMigrations(handle);
    console.log(`Migrations applied successfully (${handle.kind}).`);
  } finally {
    await handle.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
