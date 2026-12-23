import type { Diet } from '@twiggy/shared';
import { AppError } from './errors.js';
import type { DishRecord, RestaurantRecord } from './types.js';

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongfali: 'peanut',
  moongphali: 'peanut',
  mungfali: 'peanut',

  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  kaju: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  badam: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  pista: 'tree_nut',
  hazelnut: 'tree_nut',

  dairy: 'dairy',
  milk: 'dairy',
  doodh: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  dahi: 'dairy',
  yogurt: 'dairy',
  yoghurt: 'dairy',
  lactose: 'dairy',
  malai: 'dairy',

  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  atta: 'gluten',
  barley: 'gluten',
  rye: 'gluten',

  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',

  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  ande: 'egg',
  eggy: 'egg',

  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  jhinga: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  mussel: 'shellfish',
  mussels: 'shellfish',
  oyster: 'shellfish',
  scallop: 'shellfish',
  squid: 'shellfish',
  clam: 'shellfish',
};

const VALID_VEG_TYPES = new Set(['veg', 'egg', 'nonveg']);

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const underscore = cleaned.replace(/\s+/g, '_');
  if (ALLERGEN_ALIASES[underscore]) return ALLERGEN_ALIASES[underscore];
  return underscore;
}

export function normalizeAllergenList(list: string[] | null | undefined): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const norm = normalizeAllergen(item);
    if (norm) out.add(norm);
  }
  return [...out].sort();
}

export function mergeAllergens(profileAllergens: string[], extraAllergens?: string[]): string[] {
  return normalizeAllergenList([...profileAllergens, ...(extraAllergens ?? [])]);
}

export type SafetyCheckResult =
  | { ok: true }
  | {
      ok: false;
      code: 'MISSING_SAFETY_DATA' | 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION';
      reason: string;
      suggestion: string;
    };

/**
 * Fail-closed safety check for diet + allergen rules.
 * Runs in add_to_cart, preview_order, AND place_order.
 */
export function checkDishSafety(
  dish: Pick<DishRecord, 'id' | 'name' | 'vegType' | 'jainFriendly' | 'allergens'>,
  diet: Diet,
  allergens: string[],
): SafetyCheckResult {
  // 1. Fail-closed on missing or unrecognized safety metadata
  if (typeof dish.vegType !== 'string' || !VALID_VEG_TYPES.has(dish.vegType)) {
    return {
      ok: false,
      code: 'MISSING_SAFETY_DATA',
      reason: `Dish "${dish.name}" (${dish.id}) is missing valid veg/non-veg classification.`,
      suggestion: 'Pick another dish with verified dietary metadata.',
    };
  }
  if (typeof dish.jainFriendly !== 'boolean') {
    return {
      ok: false,
      code: 'MISSING_SAFETY_DATA',
      reason: `Dish "${dish.name}" (${dish.id}) is missing Jain-friendly safety metadata.`,
      suggestion: 'Pick another dish with verified Jain metadata.',
    };
  }
  if (!Array.isArray(dish.allergens) || dish.allergens.some((a) => typeof a !== 'string' || !a.trim())) {
    return {
      ok: false,
      code: 'MISSING_SAFETY_DATA',
      reason: `Dish "${dish.name}" (${dish.id}) is missing valid allergen metadata.`,
      suggestion: 'For safety, this dish cannot be ordered. Choose a dish with verified allergen info.',
    };
  }

  // 2. Diet enforcement
  if (diet === 'veg' && dish.vegType !== 'veg') {
    return {
      ok: false,
      code: 'DIET_VIOLATION',
      reason: `"${dish.name}" is marked "${dish.vegType}", which violates your veg diet.`,
      suggestion: 'Choose a vegetarian (veg) dish instead.',
    };
  }
  if (diet === 'jain' && (dish.vegType !== 'veg' || !dish.jainFriendly)) {
    return {
      ok: false,
      code: 'DIET_VIOLATION',
      reason: `"${dish.name}" is not Jain-friendly.`,
      suggestion: 'Choose a dish marked both veg and jain_friendly.',
    };
  }
  if (diet === 'eggetarian' && dish.vegType === 'nonveg') {
    return {
      ok: false,
      code: 'DIET_VIOLATION',
      reason: `"${dish.name}" is non-vegetarian, which violates your eggetarian diet.`,
      suggestion: 'Choose a veg or egg dish instead.',
    };
  }

  // 3. Allergen enforcement (strict union with alias normalization)
  const blocked = new Set(normalizeAllergenList(allergens));
  const dishAllergens = normalizeAllergenList(dish.allergens);
  const matched = dishAllergens.filter((a) => blocked.has(a));
  if (matched.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      reason: `"${dish.name}" contains restricted allergen(s): ${matched.join(', ')}.`,
      suggestion: `Avoid "${dish.name}" and choose an alternative free of ${matched.join(', ')}.`,
    };
  }

  return { ok: true };
}

export function assertDishSafe(
  dish: Pick<DishRecord, 'id' | 'name' | 'vegType' | 'jainFriendly' | 'allergens'>,
  diet: Diet,
  allergens: string[],
): void {
  const result = checkDishSafety(dish, diet, allergens);
  if (!result.ok) {
    throw new AppError(result.code, result.reason, result.suggestion, 400);
  }
}

/** Current minute-of-day (0..1439) in Asia/Kolkata timezone. */
export function getIstMinutesOfDay(date: Date): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const hour = hourRaw === 24 ? 0 : hourRaw;
  return hour * 60 + minute;
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Checks `isOpen === true` AND current Asia/Kolkata time within `openHours`.
 * Handles overnight ranges like "18:00-02:00".
 */
export function isRestaurantOpenAt(
  restaurant: Pick<RestaurantRecord, 'isOpen' | 'openHours'>,
  now: Date,
): boolean {
  if (!restaurant.isOpen) return false;
  const parts = restaurant.openHours.split('-');
  if (parts.length !== 2) return false;
  const start = parseTimeToMinutes(parts[0] ?? '');
  const end = parseTimeToMinutes(parts[1] ?? '');
  if (start === null || end === null) return false;
  if (start === end) return true;

  const current = getIstMinutesOfDay(now);
  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight wrap (e.g. 18:00-02:00)
  return current >= start || current < end;
}

export function assertRestaurantOpen(
  restaurant: Pick<RestaurantRecord, 'id' | 'name' | 'isOpen' | 'openHours'>,
  now: Date,
): void {
  if (!isRestaurantOpenAt(restaurant, now)) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} (${restaurant.id}) is currently closed (hours: ${restaurant.openHours} IST).`,
      'Search with openOnly=true to find an open restaurant nearby.',
      400,
    );
  }
}

/**
 * Sanitizes untrusted external restaurant/dish text: removes control chars,
 * zero-width characters, collapses whitespace, and caps length.
 */
export function sanitizeUntrustedText(raw: string | null | undefined, maxLen = 280): string {
  if (!raw) return '';
  const cleaned = raw
    // Strip ASCII control chars and zero-width unicode format chars
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1))}…`;
}

export interface ParsedQrPayload {
  restaurantId?: string;
  dishId?: string;
  raw: string;
}

/**
 * Parses QR payloads scanned from table tents, menus, or stickers:
 * - "R001"
 * - "D0001"
 * - "R001:D0001"
 * - "twiggy://restaurant/R001" or "twiggy://restaurant/R001/dish/D0001"
 * - "twiggy://dish/D0001"
 * - URLs with `?restaurant=R001&dish=D0001` or `/qr/R001`
 */
export function parseQrCodePayload(rawInput: string): ParsedQrPayload | null {
  const raw = rawInput.trim();
  if (!raw || raw.length > 500) return null;

  const restaurantRe = /^R\d{3,4}$/i;
  const dishRe = /^D\d{4,5}$/i;

  if (restaurantRe.test(raw)) {
    return { restaurantId: raw.toUpperCase(), raw };
  }
  if (dishRe.test(raw)) {
    return { dishId: raw.toUpperCase(), raw };
  }

  // Pair format: R001:D0001 or R001/D0001
  const pairMatch = /^(R\d{3,4})[:/](D\d{4,5})$/i.exec(raw);
  if (pairMatch) {
    return {
      restaurantId: pairMatch[1].toUpperCase(),
      dishId: pairMatch[2].toUpperCase(),
      raw,
    };
  }

  // JSON format: {"restaurantId":"R001","dishId":"D0001"}
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const r = typeof obj.restaurantId === 'string' && restaurantRe.test(obj.restaurantId)
        ? obj.restaurantId.toUpperCase()
        : undefined;
      const d = typeof obj.dishId === 'string' && dishRe.test(obj.dishId)
        ? obj.dishId.toUpperCase()
        : undefined;
      if (r || d) return { restaurantId: r, dishId: d, raw };
    } catch {
      return null;
    }
  }

  // URI / URL formats
  try {
    const url = new URL(raw);
    const qRestaurant = url.searchParams.get('restaurant') ?? url.searchParams.get('restaurantId');
    const qDish = url.searchParams.get('dish') ?? url.searchParams.get('dishId');
    const rFromQuery = qRestaurant && restaurantRe.test(qRestaurant) ? qRestaurant.toUpperCase() : undefined;
    const dFromQuery = qDish && dishRe.test(qDish) ? qDish.toUpperCase() : undefined;
    const combined = `${url.host}${url.pathname}`;
    const rMatch = /(?:^|\/)(?:restaurant|qr)\/(R\d{3,4})/i.exec(combined);
    const dMatch = /(?:^|\/)(?:dish)\/(D\d{4,5})/i.exec(combined);
    const restaurantId = rFromQuery ?? rMatch?.[1]?.toUpperCase();
    const dishId = dFromQuery ?? dMatch?.[1]?.toUpperCase();
    if (restaurantId || dishId) {
      return { restaurantId, dishId, raw };
    }
  } catch {
    // not a URL
  }

  return null;
}
