import { TIMEZONE_IST, type Diet } from '@twiggy/shared';
import { AppError } from './errors.js';
import {
  checkAllergenSafety,
  checkDietCompatibility,
  mergeUserAllergens,
  normalizeAllergenList,
} from './guardrails.js';
import type { CoreRepository, DishRecord, ProfileRecord, RestaurantRecord } from './types.js';

const MAX_UNTRUSTED_TEXT_LEN = 240;

/**
 * Strips control characters and collapses excessive whitespace from untrusted
 * restaurant/dish text before returning it as data. Never treats it as instructions.
 */
export function sanitizeUntrustedText(raw: string): string {
  // Remove ASCII control chars (except normal spaces) and zero-width chars
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= MAX_UNTRUSTED_TEXT_LEN) return cleaned;
  return `${cleaned.slice(0, MAX_UNTRUSTED_TEXT_LEN - 1)}…`;
}

export function parseOpenHours(openHours: string): { startMinutes: number; endMinutes: number } | null {
  const match = /^\s*(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})\s*$/.exec(openHours);
  if (!match) return null;
  const sh = Number(match[1]);
  const sm = Number(match[2]);
  const eh = Number(match[3]);
  const em = Number(match[4]);
  if (sh > 23 || sm > 59 || eh > 23 || em > 59) return null;
  return {
    startMinutes: sh * 60 + sm,
    endMinutes: eh * 60 + em,
  };
}

export function getMinutesInIst(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE_IST,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hourPart = parts.find((p) => p.type === 'hour')?.value ?? '0';
  const minutePart = parts.find((p) => p.type === 'minute')?.value ?? '0';
  return Number(hourPart) * 60 + Number(minutePart);
}

/**
 * A restaurant is open iff its static `isOpen` flag is true AND the current
 * Asia/Kolkata minute-of-day falls inside `openHours`.
 * Handles overnight ranges such as "18:00-02:00".
 */
export function isRestaurantOpenNow(restaurant: Pick<RestaurantRecord, 'isOpen' | 'openHours'>, now: Date): boolean {
  if (!restaurant.isOpen) return false;
  const parsed = parseOpenHours(restaurant.openHours);
  if (!parsed) return false;
  const current = getMinutesInIst(now);
  const { startMinutes, endMinutes } = parsed;
  if (startMinutes === endMinutes) return true; // 24-hour window
  if (startMinutes < endMinutes) {
    return current >= startMinutes && current < endMinutes;
  }
  // Overnight wrap-around (e.g., 18:00-02:00)
  return current >= startMinutes || current < endMinutes;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeTravelMinutes(distanceKm: number): number {
  // Urban delivery ~15 km/h => 4 min/km, minimum 5 min travel time
  return Math.max(5, Math.ceil(distanceKm * 4));
}

export function computeEtaMinutes(
  prepMinutes: number,
  restaurantCoords: { lat: number; lng: number },
  userCoords: { lat: number; lng: number },
  totalItemCount = 1,
): { etaMinutes: number; distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineDistanceKm(
    restaurantCoords.lat,
    restaurantCoords.lng,
    userCoords.lat,
    userCoords.lng,
  );
  const travelMinutes = computeTravelMinutes(distanceKm);
  const batchBuffer = totalItemCount > 3 ? 2 : 0;
  return {
    etaMinutes: prepMinutes + travelMinutes + batchBuffer,
    distanceKm: Math.round(distanceKm * 100) / 100,
    travelMinutes,
  };
}

export interface SearchFilters {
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
  rating: number;
  priceBand: number;
  openHours: string;
  isOpenNow: boolean;
  etaMinutes: number;
  distanceKm: number;
  matchingDishCount: number;
  minMatchingPricePaise: number | null;
  untrustedDescription: string;
}

export async function searchRestaurants(
  repo: CoreRepository,
  profile: Pick<ProfileRecord, 'city' | 'lat' | 'lng' | 'diet' | 'allergens'>,
  filters: SearchFilters,
  now: Date,
): Promise<RestaurantSearchResult[]> {
  const restaurants = await repo.listRestaurants();
  const allDishes = await repo.listAllDishes();

  const dishesByRest = new Map<string, DishRecord[]>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const effectiveDiet = filters.diet;
  const effectiveAllergens = filters.excludeAllergens
    ? normalizeAllergenList(filters.excludeAllergens)
    : [];
  const cityFilter = (filters.city ?? '').trim().toLowerCase();
  const cuisineFilter = (filters.cuisine ?? '').trim().toLowerCase();
  const queryFilter = (filters.query ?? '').trim().toLowerCase();
  const openOnly = filters.openOnly ?? true;
  const limit = filters.limit ?? 20;

  const hasDishFilter = Boolean(
    effectiveDiet ||
      effectiveAllergens.length > 0 ||
      filters.maxDishPricePaise !== undefined ||
      filters.minSpice !== undefined ||
      filters.maxSpice !== undefined ||
      filters.maxEtaMinutes !== undefined ||
      queryFilter,
  );

  const results: RestaurantSearchResult[] = [];

  for (const rest of restaurants) {
    if (cityFilter && rest.city.toLowerCase() !== cityFilter) continue;
    if (cuisineFilter && rest.cuisine.toLowerCase() !== cuisineFilter) continue;
    if (filters.priceBand !== undefined && rest.priceBand !== filters.priceBand) continue;
    if (filters.minRating !== undefined && rest.rating < filters.minRating) continue;

    const isOpenNow = isRestaurantOpenNow(rest, now);
    if (openOnly && !isOpenNow) continue;

    const restDishes = dishesByRest.get(rest.id) ?? [];
    const restTextMatch =
      !queryFilter ||
      rest.name.toLowerCase().includes(queryFilter) ||
      rest.cuisine.toLowerCase().includes(queryFilter);

    const matchingDishes: Array<{ dish: DishRecord; etaMinutes: number; distanceKm: number }> = [];
    for (const dish of restDishes) {
      if (effectiveDiet && !checkDietCompatibility(effectiveDiet, dish).ok) continue;
      if (effectiveAllergens.length > 0 && !checkAllergenSafety(effectiveAllergens, dish).ok) {
        continue;
      }
      if (filters.maxDishPricePaise !== undefined && dish.pricePaise > filters.maxDishPricePaise) {
        continue;
      }
      if (filters.minSpice !== undefined && dish.spiceLevel < filters.minSpice) continue;
      if (filters.maxSpice !== undefined && dish.spiceLevel > filters.maxSpice) continue;

      const etaInfo = computeEtaMinutes(dish.prepMinutes, rest, profile, 1);
      if (filters.maxEtaMinutes !== undefined && etaInfo.etaMinutes > filters.maxEtaMinutes) {
        continue;
      }
      if (queryFilter && !restTextMatch && !dish.name.toLowerCase().includes(queryFilter)) {
        continue;
      }

      matchingDishes.push({ dish, etaMinutes: etaInfo.etaMinutes, distanceKm: etaInfo.distanceKm });
    }

    if (hasDishFilter && matchingDishes.length === 0) continue;

    const minPrep =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((m) => m.dish.prepMinutes))
        : restDishes.length > 0
          ? Math.min(...restDishes.map((d) => d.prepMinutes))
          : 15;
    const summaryEta = computeEtaMinutes(minPrep, rest, profile, 1);
    const minMatchingPricePaise =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((m) => m.dish.pricePaise))
        : null;

    results.push({
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      rating: rest.rating,
      priceBand: rest.priceBand,
      openHours: rest.openHours,
      isOpenNow,
      etaMinutes: summaryEta.etaMinutes,
      distanceKm: summaryEta.distanceKm,
      matchingDishCount: matchingDishes.length,
      minMatchingPricePaise,
      untrustedDescription: sanitizeUntrustedText(rest.description),
    });
  }

  const sortBy = filters.sortBy ?? 'rating';
  results.sort((a, b) => {
    if (sortBy === 'eta') return a.etaMinutes - b.etaMinutes || b.rating - a.rating;
    if (sortBy === 'price_band') return a.priceBand - b.priceBand || b.rating - a.rating;
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    return b.rating - a.rating || a.etaMinutes - b.etaMinutes;
  });

  return results.slice(0, limit);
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

export interface DishMenuItem {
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

export async function getRestaurantMenu(
  repo: CoreRepository,
  restaurantId: string,
  profile: Pick<ProfileRecord, 'lat' | 'lng' | 'diet' | 'allergens'>,
  filters: MenuFilter,
  now: Date,
): Promise<{
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    priceBand: number;
    openHours: string;
    isOpenNow: boolean;
    distanceKm: number;
    untrustedDescription: string;
  };
  dishes: DishMenuItem[];
}> {
  const rest = await repo.getRestaurantById(restaurantId);
  if (!rest) {
    throw new AppError(
      'NOT_FOUND',
      `Restaurant "${restaurantId}" was not found.`,
      'Use search_restaurants to look up valid restaurant IDs.',
      404,
    );
  }

  const dishes = await repo.listDishesByRestaurant(restaurantId);
  const effectiveDiet = filters.diet ?? profile.diet;
  const effectiveAllergens = mergeUserAllergens(profile.allergens, filters.excludeAllergens ?? []);
  const queryFilter = (filters.query ?? '').trim().toLowerCase();

  const mapped: DishMenuItem[] = [];
  let distanceKm = 0;

  for (const dish of dishes) {
    const etaInfo = computeEtaMinutes(dish.prepMinutes, rest, profile, 1);
    distanceKm = etaInfo.distanceKm;

    const dietCheck = checkDietCompatibility(effectiveDiet, dish);
    const allergenCheck = checkAllergenSafety(effectiveAllergens, dish);
    const safetyEligible = dietCheck.ok && allergenCheck.ok;
    const blockedReason = !dietCheck.ok
      ? dietCheck.error.message
      : !allergenCheck.ok
        ? allergenCheck.error.message
        : null;

    if (filters.safeOnly && !safetyEligible) continue;
    if (queryFilter && !dish.name.toLowerCase().includes(queryFilter)) continue;
    if (filters.maxPricePaise !== undefined && dish.pricePaise > filters.maxPricePaise) continue;
    if (filters.minSpice !== undefined && dish.spiceLevel < filters.minSpice) continue;
    if (filters.maxSpice !== undefined && dish.spiceLevel > filters.maxSpice) continue;

    mapped.push({
      id: dish.id,
      restaurantId: dish.restaurantId,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      pricePaise: dish.pricePaise,
      prepMinutes: dish.prepMinutes,
      etaMinutes: etaInfo.etaMinutes,
      rating: dish.rating,
      safetyEligible,
      blockedReason,
    });
  }

  const sortBy = filters.sortBy ?? 'rating';
  mapped.sort((a, b) => {
    if (sortBy === 'price_asc') return a.pricePaise - b.pricePaise || b.rating - a.rating;
    if (sortBy === 'price_desc') return b.pricePaise - a.pricePaise || b.rating - a.rating;
    if (sortBy === 'prep_time') return a.prepMinutes - b.prepMinutes || b.rating - a.rating;
    if (sortBy === 'spice') return b.spiceLevel - a.spiceLevel || b.rating - a.rating;
    return b.rating - a.rating || a.pricePaise - b.pricePaise;
  });

  const baseEta = computeEtaMinutes(0, rest, profile, 1);
  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      rating: rest.rating,
      priceBand: rest.priceBand,
      openHours: rest.openHours,
      isOpenNow: isRestaurantOpenNow(rest, now),
      distanceKm: baseEta.distanceKm || distanceKm,
      untrustedDescription: sanitizeUntrustedText(rest.description),
    },
    dishes: mapped,
  };
}
