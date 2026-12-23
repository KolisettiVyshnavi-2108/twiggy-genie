import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DishVegTypeSchema } from '@twiggy/shared';
import { createDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { dishes, restaurants } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const RawRestaurantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().finite(),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int(),
});

const RawDishSchema = z.object({
  id: z.string().min(1),
  restaurant_id: z.string().min(1),
  name: z.string().min(1),
  veg_type: DishVegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().nonnegative(),
  prep_minutes: z.number().int().nonnegative(),
  rating: z.number().finite(),
});

export function resolveDatasetDir(): string {
  // Repo root relative to apps/api/src/db/
  return path.resolve(__dirname, '..', '..', '..', '..', 'data', 'twiggy_genie_v1');
}

export async function seedDatabase(
  handle: DatabaseHandle,
  datasetDir = resolveDatasetDir(),
): Promise<{ restaurantsCount: number; dishesCount: number }> {
  const restRaw = JSON.parse(await readFile(path.join(datasetDir, 'restaurants.json'), 'utf8'));
  const dishRaw = JSON.parse(await readFile(path.join(datasetDir, 'dishes.json'), 'utf8'));

  const parsedRestaurants = z.array(RawRestaurantSchema).parse(restRaw);
  const parsedDishes = z.array(RawDishSchema).parse(dishRaw);

  // Batch idempotent upserts
  const db = handle.db as any;
  for (const r of parsedRestaurants) {
    await db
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

  // Insert dishes in chunks for speed & parameter limits
  const chunkSize = 100;
  for (let i = 0; i < parsedDishes.length; i += chunkSize) {
    const chunk = parsedDishes.slice(i, i + chunkSize);
    for (const d of chunk) {
      await db
        .insert(dishes)
        .values({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          pricePaise: d.price * 100, // integer rupees -> integer paise
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        })
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens,
            pricePaise: d.price * 100,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          },
        });
    }
  }

  return {
    restaurantsCount: parsedRestaurants.length,
    dishesCount: parsedDishes.length,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const handle = await createDatabase();
  try {
    await runMigrations(handle);
    const result = await seedDatabase(handle);
    console.log(
      `Seeded ${result.restaurantsCount} restaurants and ${result.dishesCount} dishes (${handle.kind}).`,
    );
  } finally {
    await handle.close();
  }
}
