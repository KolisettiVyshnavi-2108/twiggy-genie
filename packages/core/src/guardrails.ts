import {
  ALLERGEN_ALIASES,
  HIGH_VALUE_THRESHOLD_PAISE,
  KNOWN_ALLERGENS,
  type Diet,
} from '@twiggy/shared';
import { AppError } from './errors.js';
import { formatRupees } from './pricing.js';
import type { DishRecord, ProfileRecord, RestaurantRecord } from './types.js';
import { isRestaurantOpenNow } from './catalog.js';

const KNOWN_ALLERGEN_SET = new Set<string>(KNOWN_ALLERGENS);

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[cleaned] ?? cleaned;
}

export function normalizeAllergenList(list: ReadonlyArray<string>): string[] {
  const out = new Set<string>();
  for (const item of list) {
    const norm = normalizeAllergen(item);
    if (norm) out.add(norm);
  }
  return Array.from(out).sort();
}

export function mergeUserAllergens(
  profileAllergens: ReadonlyArray<string>,
  extraAllergens: ReadonlyArray<string> = [],
): string[] {
  return normalizeAllergenList([...profileAllergens, ...extraAllergens]);
}

export function checkDietCompatibility(
  diet: Diet,
  dish: Pick<DishRecord, 'id' | 'name' | 'vegType' | 'jainFriendly' | 'allergens'>,
): { ok: true } | { ok: false; error: AppError } {
  if (dish.vegType === null || dish.vegType === undefined) {
    return {
      ok: false,
      error: new AppError(
        'MISSING_SAFETY_DATA',
        `Diet information for "${dish.name}" (${dish.id}) is missing or unclear.`,
        'Choose another dish with verified dietary metadata.',
        422,
      ),
    };
  }

  if (diet === 'jain' && (dish.jainFriendly === null || dish.jainFriendly === undefined)) {
    return {
      ok: false,
      error: new AppError(
        'MISSING_SAFETY_DATA',
        `Jain compatibility information for "${dish.name}" (${dish.id}) is missing or unclear.`,
        'Choose a dish explicitly marked as Jain-friendly.',
        422,
      ),
    };
  }

  if (diet === 'nonveg') {
    return { ok: true };
  }

  if (diet === 'eggetarian') {
    if (dish.vegType === 'nonveg') {
      return {
        ok: false,
        error: new AppError(
          'DIET_MISMATCH',
          `"${dish.name}" (${dish.id}) is non-vegetarian and conflicts with your eggetarian diet.`,
          'Pick a veg or egg-based dish instead.',
          422,
        ),
      };
    }
    return { ok: true };
  }

  if (diet === 'veg') {
    const hasEggAllergen =
      Array.isArray(dish.allergens) &&
      dish.allergens.some((a) => typeof a === 'string' && normalizeAllergen(a) === 'egg');
    if (dish.vegType !== 'veg' || hasEggAllergen) {
      return {
        ok: false,
        error: new AppError(
          'DIET_MISMATCH',
          `"${dish.name}" (${dish.id}) is ${dish.vegType === 'veg' ? 'tagged with egg allergen' : dish.vegType} and conflicts with your vegetarian diet.`,
          'Pick a vegetarian dish instead.',
          422,
        ),
      };
    }
    return { ok: true };
  }

  // diet === 'jain'
  const hasEggAllergen =
    Array.isArray(dish.allergens) &&
    dish.allergens.some((a) => typeof a === 'string' && normalizeAllergen(a) === 'egg');
  if (dish.vegType !== 'veg' || dish.jainFriendly !== true || hasEggAllergen) {
    return {
      ok: false,
      error: new AppError(
        'DIET_MISMATCH',
        `"${dish.name}" (${dish.id}) is not Jain-friendly.`,
        'Pick a dish explicitly marked vegetarian and Jain-friendly.',
        422,
      ),
    };
  }
  return { ok: true };
}

export function checkAllergenSafety(
  userAllergens: ReadonlyArray<string>,
  dish: Pick<DishRecord, 'id' | 'name' | 'allergens'>,
): { ok: true } | { ok: false; error: AppError } {
  if (!Array.isArray(dish.allergens)) {
    return {
      ok: false,
      error: new AppError(
        'MISSING_SAFETY_DATA',
        `Allergen information for "${dish.name}" (${dish.id}) is missing or unclear.`,
        'For your safety, choose another dish with verified allergen metadata.',
        422,
      ),
    };
  }

  const normalizedDishAllergens: string[] = [];
  for (const raw of dish.allergens) {
    if (typeof raw !== 'string' || !raw.trim()) {
      return {
        ok: false,
        error: new AppError(
          'MISSING_SAFETY_DATA',
          `Allergen entry for "${dish.name}" (${dish.id}) is malformed or unclear.`,
          'For your safety, choose another dish with verified allergen metadata.',
          422,
        ),
      };
    }
    const norm = normalizeAllergen(raw);
    if (!KNOWN_ALLERGEN_SET.has(norm) && userAllergens.length > 0) {
      // Unknown allergen tag while user has active allergies -> fail closed
      return {
        ok: false,
        error: new AppError(
          'MISSING_SAFETY_DATA',
          `Dish "${dish.name}" (${dish.id}) lists an unrecognized allergen tag ("${raw}").`,
          'For your safety, choose another dish with verified allergen metadata.',
          422,
        ),
      };
    }
    normalizedDishAllergens.push(norm);
  }

  const normalizedUser = normalizeAllergenList(userAllergens);
  const dishSet = new Set(normalizedDishAllergens);
  const conflicts = normalizedUser.filter((a) => dishSet.has(a));
  if (conflicts.length > 0) {
    return {
      ok: false,
      error: new AppError(
        'ALLERGEN_CONFLICT',
        `"${dish.name}" (${dish.id}) contains allergen(s): ${conflicts.join(', ')}.`,
        `Choose a dish free of ${conflicts.join(', ')}.`,
        422,
      ),
    };
  }

  return { ok: true };
}

export function assertDishSafeForProfile(
  dish: DishRecord,
  profile: Pick<ProfileRecord, 'diet' | 'allergens'>,
  extraAllergens: ReadonlyArray<string> = [],
): void {
  const effectiveAllergens = mergeUserAllergens(profile.allergens, extraAllergens);
  const dietResult = checkDietCompatibility(profile.diet, dish);
  if (!dietResult.ok) throw dietResult.error;
  const allergenResult = checkAllergenSafety(effectiveAllergens, dish);
  if (!allergenResult.ok) throw allergenResult.error;
}

export function assertRestaurantOpen(restaurant: RestaurantRecord, now: Date): void {
  if (!isRestaurantOpenNow(restaurant, now)) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} (${restaurant.id}) is currently closed (hours: ${restaurant.openHours} IST).`,
      'Choose an open restaurant instead.',
      422,
    );
  }
}

export interface BudgetEvaluation {
  limitPaise: number | null;
  source: 'request' | 'profile' | 'none';
  exceeded: boolean;
}

export function evaluateBudget(
  totalPaise: number,
  requestBudgetPaise: number | undefined,
  profileDefaultBudgetPaise: number | null,
): BudgetEvaluation {
  if (requestBudgetPaise !== undefined) {
    return {
      limitPaise: requestBudgetPaise,
      source: 'request',
      exceeded: totalPaise > requestBudgetPaise,
    };
  }
  if (profileDefaultBudgetPaise !== null && profileDefaultBudgetPaise !== undefined) {
    return {
      limitPaise: profileDefaultBudgetPaise,
      source: 'profile',
      exceeded: totalPaise > profileDefaultBudgetPaise,
    };
  }
  return {
    limitPaise: null,
    source: 'none',
    exceeded: false,
  };
}

export function requiresHighValueConfirmation(totalPaise: number): boolean {
  return totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
}

export function assertHighValueConfirmed(totalPaise: number, highValueConfirmed?: boolean): void {
  if (requiresHighValueConfirmation(totalPaise) && highValueConfirmed !== true) {
    throw new AppError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total is ${formatRupees(totalPaise)}, which is above ₹2,000. A second explicit confirmation is required.`,
      'Confirm explicitly that you approve placing this high-value order by passing highValueConfirmed: true.',
      422,
    );
  }
}
