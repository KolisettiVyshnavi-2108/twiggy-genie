import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import * as schema from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type DrizzleDb = ReturnType<typeof drizzlePg<typeof schema>>;

export interface DatabaseHandle {
  kind: 'pg' | 'pglite';
  db: DrizzleDb;
  execSql: (sqlText: string) => Promise<void>;
  close: () => Promise<void>;
}

export async function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Promise<DatabaseHandle> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 10,
      ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1')
        ? undefined
        : { rejectUnauthorized: true },
    });
    const db = drizzlePg(pool, { schema });
    return {
      kind: 'pg',
      db,
      execSql: async (sqlText) => {
        await pool.query(sqlText);
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  // Local embedded PostgreSQL via PGlite (zero setup for dev/tests)
  const targetDir = options?.pgliteDir ?? path.resolve(__dirname, '..', '..', '.pglite');
  if (targetDir !== 'memory://') {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const client = targetDir === 'memory://' ? new PGlite() : new PGlite(targetDir);
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as DrizzleDb;
  return {
    kind: 'pglite',
    db,
    execSql: async (sqlText) => {
      await client.exec(sqlText);
    },
    close: async () => {
      await client.close();
    },
  };
}
