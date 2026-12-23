import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { hashPassword, normalizeAllergenList, rupeesToPaise } from '@twiggy/core';
import { CITY_DEFAULT_COORDS } from '@twiggy/shared';
import { createDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { dishes, restaurants, userProfiles, users } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string | null;
  jain_friendly: boolean | null;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  rating: number;
}

export function resolveDatasetDir(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', '..', 'data', 'twiggy_genie_v1'),
    path.resolve(process.cwd(), 'data', 'twiggy_genie_v1'),
    path.resolve(process.cwd(), '..', '..', 'data', 'twiggy_genie_v1'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'restaurants.json'))) {
      return dir;
    }
  }
  throw new Error('Dataset directory data/twiggy_genie_v1 not found.');
}

export async function seedDatabase(
  handle: DatabaseHandle,
): Promise<{ restaurantsCount: number; dishesCount: number; demoEmail: string }> {
  const dataDir = resolveDatasetDir();
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf8'),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf8'),
  ) as RawDish[];

  // Upsert restaurants in batches
  for (const r of rawRestaurants) {
    await handle.db
      .insert(restaurants)
      .values({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      })
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        },
      });
  }

  // Upsert dishes in chunks for fast Neon/PGlite seeding
  const chunkSize = 100;
  for (let i = 0; i < rawDishes.length; i += chunkSize) {
    const chunk = rawDishes.slice(i, i + chunkSize).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: Array.isArray(d.allergens) ? normalizeAllergenList(d.allergens) : d.allergens,
      pricePaise: rupeesToPaise(d.price),
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));

    await handle.db
      .insert(dishes)
      .values(chunk)
      .onConflictDoNothing({ target: dishes.id });
  }

  // Seed a documented demo user for incognito reviewers / README test login
  const demoEmail = (process.env.DEMO_USER_EMAIL?.trim() || 'demo@twiggy.local').toLowerCase();
  const demoPassword = process.env.DEMO_USER_PASSWORD?.trim() || 'TwiggyDemo123!';
  const existingDemo = await handle.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, demoEmail))
    .limit(1);

  if (existingDemo.length === 0) {
    const userId = randomUUID();
    const blr = CITY_DEFAULT_COORDS.Bengaluru;
    await handle.db.insert(users).values({
      id: userId,
      email: demoEmail,
      passwordHash: hashPassword(demoPassword),
      name: 'Priya Sharma (Demo)',
      isEvalUser: false,
    });
    await handle.db.insert(userProfiles).values({
      userId,
      city: 'Bengaluru',
      addressLine: blr.addressLine,
      lat: blr.lat,
      lng: blr.lng,
      diet: 'veg',
      allergens: ['peanut'],
      defaultBudgetPaise: 50_000, // ₹500
    });
  }

  return {
    restaurantsCount: rawRestaurants.length,
    dishesCount: rawDishes.length,
    demoEmail,
  };
}

async function runCli() {
  const dotenv = await import('dotenv');
  dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '..', '.env') });
  const handle = await createDatabase();
  try {
    await runMigrations(handle);
    const result = await seedDatabase(handle);
    console.log(
      `Seeded ${result.restaurantsCount} restaurants, ${result.dishesCount} dishes, demo user ${result.demoEmail} (${handle.kind}).`,
    );
  } finally {
    await handle.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
