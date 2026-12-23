import { Router } from 'express';
import {
  AppError,
  getRestaurantMenu,
  resolveQrCode,
  searchRestaurants,
  type UserProfileRecord,
} from '@twiggy/core';
import { CITY_DEFAULT_COORDS, MenuFilterInputSchema, RestaurantSearchInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';

function parseBool(v: unknown): boolean | undefined {
  if (typeof v !== 'string') return undefined;
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return undefined;
}

function parseNum(v: unknown): number | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function parseList(v: unknown): string[] | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

function fallbackGuestProfile(cityRaw?: string): UserProfileRecord {
  const matchedCity = (Object.keys(CITY_DEFAULT_COORDS) as Array<keyof typeof CITY_DEFAULT_COORDS>).find(
    (c) => c.toLowerCase() === cityRaw?.trim().toLowerCase(),
  ) ?? 'Bengaluru';
  const coords = CITY_DEFAULT_COORDS[matchedCity];
  return {
    userId: 'guest',
    city: matchedCity,
    addressLine: coords.addressLine,
    lat: coords.lat,
    lng: coords.lng,
    diet: 'nonveg',
    allergens: [],
    defaultBudgetPaise: null,
    updatedAt: new Date(0),
  };
}

export function createCatalogRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);

  router.get('/restaurants', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }
      const parsed = RestaurantSearchInputSchema.parse({
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
        diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
        excludeAllergens: parseList(req.query.excludeAllergens),
        maxEtaMinutes: parseNum(req.query.maxEtaMinutes),
        maxDishPricePaise: parseNum(req.query.maxDishPricePaise),
        minSpice: parseNum(req.query.minSpice),
        maxSpice: parseNum(req.query.maxSpice),
        priceBand: parseNum(req.query.priceBand),
        minRating: parseNum(req.query.minRating),
        openOnly: parseBool(req.query.openOnly) ?? true,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : 'rating',
        limit: parseNum(req.query.limit) ?? 20,
      });

      const restaurants = await searchRestaurants(ctx.repo, profile, parsed, ctx.clock.now());
      res.json({ count: restaurants.length, restaurants });
    } catch (err) {
      next(err);
    }
  });

  router.get('/restaurants/:id/menu', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }
      const parsed = MenuFilterInputSchema.parse({
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
        excludeAllergens: parseList(req.query.excludeAllergens),
        maxPricePaise: parseNum(req.query.maxPricePaise),
        minSpice: parseNum(req.query.minSpice),
        maxSpice: parseNum(req.query.maxSpice),
        safeOnly: parseBool(req.query.safeOnly) ?? false,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : 'rating',
      });

      const menu = await getRestaurantMenu(ctx.repo, req.params.id, profile, parsed, ctx.clock.now());
      res.json(menu);
    } catch (err) {
      next(err);
    }
  });

  // Public preview list for /qr printable QR code gallery (contains no user data)
  router.get('/catalog/qr-samples', async (req, res, next) => {
    try {
      const city = typeof req.query.city === 'string' ? req.query.city : undefined;
      const limit = Math.min(24, Math.max(1, parseNum(req.query.limit) ?? 12));
      const profile = fallbackGuestProfile(city);
      const restaurants = await searchRestaurants(
        ctx.repo,
        profile,
        { city, openOnly: false, sortBy: 'rating', limit: 120 },
        ctx.clock.now(),
      );
      // Show currently open restaurants first so /qr always has orderable codes at any hour
      restaurants.sort((a, b) => Number(b.isOpenNow) - Number(a.isOpenNow) || b.rating - a.rating);
      const selected = restaurants.slice(0, limit);
      const samples = await Promise.all(
        selected.map(async (r) => {
          const dishes = await ctx.repo.listDishesByRestaurant(r.id);
          const signature = dishes.sort((a, b) => b.rating - a.rating)[0] ?? null;
          return {
            restaurant: {
              id: r.id,
              name: r.name,
              city: r.city,
              cuisine: r.cuisine,
              rating: r.rating,
              isOpenNow: r.isOpenNow,
              openHours: r.openHours,
            },
            signatureDish: signature
              ? {
                  id: signature.id,
                  name: signature.name,
                  pricePaise: signature.pricePaise,
                  vegType: signature.vegType,
                  jainFriendly: signature.jainFriendly,
                  allergens: signature.allergens,
                }
              : null,
          };
        }),
      );
      res.json({ samples });
    } catch (err) {
      next(err);
    }
  });

  // Authenticated QR resolution (returns live safety eligibility for the user's diet & allergens)
  router.get('/catalog/qr/:code', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }
      const result = await resolveQrCode(
        ctx.repo,
        decodeURIComponent(req.params.code),
        profile,
        ctx.clock.now(),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/catalog/qr/resolve', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }
      const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
      const result = await resolveQrCode(ctx.repo, rawCode, profile, ctx.clock.now());
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
