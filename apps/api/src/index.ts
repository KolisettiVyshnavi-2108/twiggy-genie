import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '..', '.env'), override: true });

import { systemClock } from '@twiggy/core';
import { createApp } from './app.js';
import { loadAppConfigFromEnv } from './context.js';
import { createDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { createDrizzleRepository } from './db/repository.js';
import { seedDatabase } from './db/seed.js';

async function main() {
  const dbHandle = await createDatabase();
  await runMigrations(dbHandle);

  const repo = createDrizzleRepository(dbHandle.db);
  const existing = await repo.listRestaurants();
  if (existing.length === 0) {
    const seeded = await seedDatabase(dbHandle);
    console.log(
      `Auto-seeded ${seeded.restaurantsCount} restaurants, ${seeded.dishesCount} dishes, demo ${seeded.demoEmail} (${dbHandle.kind}).`,
    );
  }

  const app = createApp({
    repo,
    clock: systemClock,
    config: loadAppConfigFromEnv(),
  });

  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => {
    console.log(`Twiggy Genie API listening on http://localhost:${port} (db: ${dbHandle.kind})`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
