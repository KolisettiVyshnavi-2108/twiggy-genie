import type { Diet } from '@twiggy/shared';
import { AppError } from './errors.js';
import {
  checkDishSafety,
  isRestaurantOpenAt,
  mergeAllergens,
  parseQrCodePayload,
  sanitizeUntrustedText,
} from './guardrails.js';
import { computeEtaMinutes, haversineKm } from './pricing.js';
import type { AppRepository, DishRecord, RestaurantRecord, UserProfileRecord } from './types.js';

export interface RestaurantSearchFilter {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  excludeAllergens?: string[];
  maxEtaMinutes?: number;
  maxDishPricePaise?: number;
  minSpice?: number;
  maxSpice?: number;
  priceBand?: number;
  minRating?: number;
  openOnly?: boolean;
  sortBy?: 'rating' | 'eta' | 'price_band' | 'name';
  limit?: number;
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  untrustedDescription: string;
  rating: number;
  priceBand: number;
  openHours: string;
  isOpenNow: boolean;
  distanceKm: number;
  etaMinutes: number;
  matchingDishCount: number;
  minMatchingPricePaise: number | null;
}

export interface MenuFilter {
  query?: string;
  diet?: Diet;
  excludeAllergens?: string[];
  maxPricePaise?: number;
  minSpice?: number;
  maxSpice?: number;
  safeOnly?: boolean;
  sortBy?: 'rating' | 'price_asc' | 'price_desc' | 'prep_time' | 'spice';
}

export interface MenuDishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  pricePaise: number;
  prepMinutes: number;
  etaMinutes: number;
  rating: number;
  safetyEligible: boolean;
  blockedReason: string | null;
}

export interface MenuView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    untrustedDescription: string;
    rating: number;
    priceBand: number;
    openHours: string;
    isOpenNow: boolean;
    distanceKm: number;
  };
  dishes: MenuDishView[];
}

export interface QrResolutionView {
  code: string;
  kind: 'restaurant' | 'dish';
  restaurant: MenuView['restaurant'];
  dish: MenuDishView | null;
  suggestedDishes: MenuDishView[];
}

function dishMatchesFilter(
  dish: DishRecord,
  restaurant: RestaurantRecord,
  distanceKm: number,
  filter: {
    query?: string;
    maxPricePaise?: number;
    maxEtaMinutes?: number;
    minSpice?: number;
    maxSpice?: number;
  },
): boolean {
  if (filter.query) {
    const q = filter.query.toLowerCase();
    const matchesText =
      dish.name.toLowerCase().includes(q) ||
      restaurant.name.toLowerCase().includes(q) ||
      restaurant.cuisine.toLowerCase().includes(q);
    if (!matchesText) return false;
  }
  if (filter.maxPricePaise !== undefined && dish.pricePaise > filter.maxPricePaise) return false;
  if (filter.minSpice !== undefined && dish.spiceLevel < filter.minSpice) return false;
  if (filter.maxSpice !== undefined && dish.spiceLevel > filter.maxSpice) return false;
  if (filter.maxEtaMinutes !== undefined) {
    const eta = computeEtaMinutes(dish.prepMinutes, distanceKm);
    if (eta > filter.maxEtaMinutes) return false;
  }
  return true;
}

export async function searchRestaurants(
  repo: AppRepository,
  profile: UserProfileRecord,
  filter: RestaurantSearchFilter,
  now: Date,
): Promise<RestaurantSearchResult[]> {
  const [restaurants, allDishes] = await Promise.all([
    repo.listRestaurants(),
    repo.listAllDishes(),
  ]);

  const dishesByRestaurant = new Map<string, DishRecord[]>();
  for (const dish of allDishes) {
    const list = dishesByRestaurant.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRestaurant.set(dish.restaurantId, list);
  }

  const effectiveDiet = filter.diet ?? profile.diet;
  const effectiveAllergens = mergeAllergens(profile.allergens, filter.excludeAllergens);
  const openOnly = filter.openOnly ?? true;
  const hasDishConstraints =
    filter.diet !== undefined ||
    (filter.excludeAllergens?.length ?? 0) > 0 ||
    filter.maxDishPricePaise !== undefined ||
    filter.maxEtaMinutes !== undefined ||
    filter.minSpice !== undefined ||
    filter.maxSpice !== undefined ||
    Boolean(filter.query);

  const results: RestaurantSearchResult[] = [];

  for (const r of restaurants) {
    if (filter.city && r.city.toLowerCase() !== filter.city.trim().toLowerCase()) continue;
    if (filter.cuisine && !r.cuisine.toLowerCase().includes(filter.cuisine.trim().toLowerCase())) continue;
    if (filter.priceBand !== undefined && r.priceBand !== filter.priceBand) continue;
    if (filter.minRating !== undefined && r.rating < filter.minRating) continue;

    const isOpenNow = isRestaurantOpenAt(r, now);
    if (openOnly && !isOpenNow) continue;

    const distanceKm = haversineKm(profile.lat, profile.lng, r.lat, r.lng);
    const dishes = dishesByRestaurant.get(r.id) ?? [];

    const matchingDishes = dishes.filter((d) => {
      const safety = checkDishSafety(d, effectiveDiet, effectiveAllergens);
      if (!safety.ok) return false;
      return dishMatchesFilter(d, r, distanceKm, {
        query: filter.query,
        maxPricePaise: filter.maxDishPricePaise,
        maxEtaMinutes: filter.maxEtaMinutes,
        minSpice: filter.minSpice,
        maxSpice: filter.maxSpice,
      });
    });

    if (hasDishConstraints && matchingDishes.length === 0) continue;

    const etaPool = matchingDishes.length > 0 ? matchingDishes : dishes;
    const minEta =
      etaPool.length > 0
        ? Math.min(...etaPool.map((d) => computeEtaMinutes(d.prepMinutes, distanceKm)))
        : computeEtaMinutes(20, distanceKm);
    const minMatchingPricePaise =
      matchingDishes.length > 0 ? Math.min(...matchingDishes.map((d) => d.pricePaise)) : null;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      untrustedDescription: sanitizeUntrustedText(r.description),
      rating: r.rating,
      priceBand: r.priceBand,
      openHours: r.openHours,
      isOpenNow,
      distanceKm,
      etaMinutes: minEta,
      matchingDishCount: matchingDishes.length,
      minMatchingPricePaise,
    });
  }

  const sortBy = filter.sortBy ?? 'rating';
  results.sort((a, b) => {
    if (sortBy === 'eta') return a.etaMinutes - b.etaMinutes || b.rating - a.rating;
    if (sortBy === 'price_band') return a.priceBand - b.priceBand || b.rating - a.rating;
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    return b.rating - a.rating || a.etaMinutes - b.etaMinutes;
  });

  return results.slice(0, filter.limit ?? 20);
}

export async function getRestaurantMenu(
  repo: AppRepository,
  restaurantId: string,
  profile: UserProfileRecord,
  filter: MenuFilter,
  now: Date,
): Promise<MenuView> {
  const restaurant = await repo.getRestaurantById(restaurantId);
  if (!restaurant) {
    throw new AppError(
      'NOT_FOUND',
      `Restaurant "${restaurantId}" was not found.`,
      'Call search_restaurants to get valid restaurant IDs (e.g., R001).',
      404,
    );
  }

  const dishes = await repo.listDishesByRestaurant(restaurant.id);
  const distanceKm = haversineKm(profile.lat, profile.lng, restaurant.lat, restaurant.lng);
  const isOpenNow = isRestaurantOpenAt(restaurant, now);
  const effectiveDiet = filter.diet ?? profile.diet;
  const effectiveAllergens = mergeAllergens(profile.allergens, filter.excludeAllergens);

  let views: MenuDishView[] = dishes.map((d) => {
    const safety = checkDishSafety(d, effectiveDiet, effectiveAllergens);
    return {
      id: d.id,
      restaurantId: d.restaurantId,
      name: d.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      pricePaise: d.pricePaise,
      prepMinutes: d.prepMinutes,
      etaMinutes: computeEtaMinutes(d.prepMinutes, distanceKm),
      rating: d.rating,
      safetyEligible: safety.ok,
      blockedReason: safety.ok ? null : safety.reason,
    };
  });

  if (filter.query) {
    const q = filter.query.toLowerCase();
    views = views.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (filter.maxPricePaise !== undefined) {
    views = views.filter((d) => d.pricePaise <= filter.maxPricePaise!);
  }
  if (filter.minSpice !== undefined) {
    views = views.filter((d) => d.spiceLevel >= filter.minSpice!);
  }
  if (filter.maxSpice !== undefined) {
    views = views.filter((d) => d.spiceLevel <= filter.maxSpice!);
  }
  if (filter.safeOnly) {
    views = views.filter((d) => d.safetyEligible);
  }

  const sortBy = filter.sortBy ?? 'rating';
  views.sort((a, b) => {
    if (sortBy === 'price_asc') return a.pricePaise - b.pricePaise;
    if (sortBy === 'price_desc') return b.pricePaise - a.pricePaise;
    if (sortBy === 'prep_time') return a.prepMinutes - b.prepMinutes;
    if (sortBy === 'spice') return b.spiceLevel - a.spiceLevel;
    return b.rating - a.rating;
  });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      untrustedDescription: sanitizeUntrustedText(restaurant.description),
      rating: restaurant.rating,
      priceBand: restaurant.priceBand,
      openHours: restaurant.openHours,
      isOpenNow,
      distanceKm,
    },
    dishes: views,
  };
}

export async function resolveQrCode(
  repo: AppRepository,
  rawCode: string,
  profile: UserProfileRecord,
  now: Date,
): Promise<QrResolutionView> {
  const parsed = parseQrCodePayload(rawCode);
  if (!parsed) {
    throw new AppError(
      'INVALID_QR_CODE',
      'Could not recognize that QR code.',
      'Scan a Twiggy QR code like R001, D0001, R001:D0001, or twiggy://restaurant/R001.',
      400,
    );
  }

  if (parsed.dishId) {
    const dish = await repo.getDishById(parsed.dishId);
    if (!dish) {
      throw new AppError(
        'NOT_FOUND',
        `Dish "${parsed.dishId}" from QR code was not found.`,
        'Scan a valid Twiggy dish QR code.',
        404,
      );
    }
    const menu = await getRestaurantMenu(repo, dish.restaurantId, profile, { safeOnly: false }, now);
    const dishView = menu.dishes.find((d) => d.id === dish.id) ?? null;
    const suggested = menu.dishes.filter((d) => d.safetyEligible && d.id !== dish.id).slice(0, 6);
    return {
      code: `${dish.restaurantId}:${dish.id}`,
      kind: 'dish',
      restaurant: menu.restaurant,
      dish: dishView,
      suggestedDishes: suggested,
    };
  }

  const menu = await getRestaurantMenu(repo, parsed.restaurantId!, profile, { safeOnly: false }, now);
  return {
    code: menu.restaurant.id,
    kind: 'restaurant',
    restaurant: menu.restaurant,
    dish: null,
    suggestedDishes: menu.dishes.filter((d) => d.safetyEligible).slice(0, 8),
  };
}
