import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type AppDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export interface DatabaseHandle {
  db: AppDb;
  kind: 'postgres' | 'pglite';
  execSql(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Promise<DatabaseHandle> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;

  if (databaseUrl && databaseUrl.trim().length > 0) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    const db = drizzlePg(pool, { schema });
    return {
      db,
      kind: 'postgres',
      execSql: async (sql: string) => {
        await pool.query(sql);
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  const pgliteDir = options?.pgliteDir ?? process.env.PGLITE_DIR ?? './.pglite';
  const client = pgliteDir === ':memory:' ? new PGlite() : new PGlite(pgliteDir);
  await client.waitReady;
  const db = drizzlePglite(client, { schema });

  return {
    db,
    kind: 'pglite',
    execSql: async (sql: string) => {
      await client.exec(sql);
    },
    close: async () => {
      await client.close();
    },
  };
}
