import { Router } from 'express';
import {
  AppError,
  getRestaurantMenu,
  isRestaurantOpenNow,
  sanitizeUntrustedText,
  searchRestaurants,
} from '@twiggy/core';
import {
  CITY_DEFAULT_COORDS,
  MenuFilterInputSchema,
  RestaurantSearchInputSchema,
} from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';

function parseBoolParam(raw: unknown): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return undefined;
}

function parseNumberParam(raw: unknown): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseListParam(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (Array.isArray(raw)) {
    return raw.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
  }
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createCatalogRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.get('/restaurants', async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }

      const maxDishPriceRupees = parseNumberParam(req.query.maxPrice);
      const maxDishPricePaise =
        parseNumberParam(req.query.maxDishPricePaise) ??
        (maxDishPriceRupees !== undefined ? Math.round(maxDishPriceRupees * 100) : undefined);

      const filters = RestaurantSearchInputSchema.parse({
        query: req.query.q ?? req.query.query,
        city: req.query.city,
        cuisine: req.query.cuisine,
        diet: req.query.diet,
        excludeAllergens: parseListParam(req.query.excludeAllergens ?? req.query.allergens),
        maxEtaMinutes: parseNumberParam(req.query.maxEta ?? req.query.maxEtaMinutes),
        maxDishPricePaise,
        minSpice: parseNumberParam(req.query.minSpice),
        maxSpice: parseNumberParam(req.query.maxSpice),
        priceBand: parseNumberParam(req.query.priceBand),
        minRating: parseNumberParam(req.query.minRating),
        openOnly: parseBoolParam(req.query.openOnly) ?? true,
        sortBy: req.query.sortBy,
        limit: parseNumberParam(req.query.limit),
      });

      const results = await searchRestaurants(ctx.repo, profile, filters, ctx.clock.now());
      res.json({
        restaurants: results,
        count: results.length,
        referenceCity: filters.city ?? profile.city,
        defaultCityCoordsUsed: CITY_DEFAULT_COORDS[profile.city as keyof typeof CITY_DEFAULT_COORDS]
          ? false
          : true,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/restaurants/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const restaurantId = String(req.params.id);
      const rest = await ctx.repo.getRestaurantById(restaurantId);
      if (!rest) {
        throw new AppError(
          'NOT_FOUND',
          `Restaurant "${restaurantId}" was not found.`,
          'Use GET /api/restaurants to find valid restaurant IDs.',
          404,
        );
      }
      res.json({
        restaurant: {
          id: rest.id,
          name: rest.name,
          city: rest.city,
          cuisine: rest.cuisine,
          rating: rest.rating,
          priceBand: rest.priceBand,
          lat: rest.lat,
          lng: rest.lng,
          openHours: rest.openHours,
          isOpenNow: isRestaurantOpenNow(rest, ctx.clock.now()),
          untrustedDescription: sanitizeUntrustedText(rest.description),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/restaurants/:id/menu', async (req: AuthenticatedRequest, res, next) => {
    try {
      const restaurantId = String(req.params.id);
      const profile = await ctx.repo.getProfile(req.auth!.userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }

      const maxPriceRupees = parseNumberParam(req.query.maxPrice);
      const maxPricePaise =
        parseNumberParam(req.query.maxPricePaise) ??
        (maxPriceRupees !== undefined ? Math.round(maxPriceRupees * 100) : undefined);

      const filters = MenuFilterInputSchema.parse({
        query: req.query.q ?? req.query.query,
        diet: req.query.diet,
        excludeAllergens: parseListParam(req.query.excludeAllergens ?? req.query.allergens),
        maxPricePaise,
        minSpice: parseNumberParam(req.query.minSpice),
        maxSpice: parseNumberParam(req.query.maxSpice),
        safeOnly: parseBoolParam(req.query.safeOnly) ?? false,
        sortBy: req.query.sortBy,
      });

      const menu = await getRestaurantMenu(ctx.repo, restaurantId, profile, filters, ctx.clock.now());
      res.json(menu);
    } catch (err) {
      next(err);
    }
  });

  router.get('/dishes/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const dishId = String(req.params.id);
      const dish = await ctx.repo.getDishById(dishId);
      if (!dish) {
        throw new AppError('NOT_FOUND', `Dish "${dishId}" was not found.`, 'Check the menu for valid dish IDs.', 404);
      }
      res.json({ dish });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
