import { describe, expect, it } from 'vitest';
import {
  checkDishSafety,
  computeCartHash,
  computeCartPricing,
  computeEtaMinutes,
  deriveOrderStatus,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  haversineKm,
  isRestaurantOpenAt,
  mergeAllergens,
  normalizeAllergen,
  parseQrCodePayload,
  sanitizeUntrustedText,
  verifyPassword,
} from '../src/index.js';

describe('Allergen normalization & merging', () => {
  it('normalizes English and Hinglish aliases', () => {
    expect(normalizeAllergen('Peanuts')).toBe('peanut');
    expect(normalizeAllergen('moongfali')).toBe('peanut');
    expect(normalizeAllergen('Prawns')).toBe('shellfish');
    expect(normalizeAllergen('jhinga')).toBe('shellfish');
    expect(normalizeAllergen('kaju')).toBe('tree_nut');
    expect(normalizeAllergen('badam')).toBe('tree_nut');
    expect(normalizeAllergen('Milk')).toBe('dairy');
    expect(normalizeAllergen('doodh')).toBe('dairy');
    expect(normalizeAllergen('anda')).toBe('egg');
    expect(normalizeAllergen('maida')).toBe('gluten');
  });

  it('unions profile allergens with extra request allergens', () => {
    expect(mergeAllergens(['peanuts'], ['cashews', 'peanut'])).toEqual(['peanut', 'tree_nut']);
  });
});

describe('Fail-closed safety checks (Rule 5)', () => {
  const baseDish = {
    id: 'D0001',
    name: 'Test Dish',
    vegType: 'veg' as const,
    jainFriendly: false,
    allergens: [] as string[],
  };

  it('refuses dish when vegType, jainFriendly, or allergens is missing/null', () => {
    expect(checkDishSafety({ ...baseDish, vegType: null }, 'nonveg', [])).toMatchObject({
      ok: false,
      code: 'MISSING_SAFETY_DATA',
    });
    expect(checkDishSafety({ ...baseDish, vegType: 'unknown' }, 'nonveg', [])).toMatchObject({
      ok: false,
      code: 'MISSING_SAFETY_DATA',
    });
    expect(checkDishSafety({ ...baseDish, jainFriendly: null }, 'nonveg', [])).toMatchObject({
      ok: false,
      code: 'MISSING_SAFETY_DATA',
    });
    expect(checkDishSafety({ ...baseDish, allergens: null }, 'nonveg', [])).toMatchObject({
      ok: false,
      code: 'MISSING_SAFETY_DATA',
    });
  });

  it('enforces all 4 diets', () => {
    expect(checkDishSafety({ ...baseDish, vegType: 'egg' }, 'veg', [])).toMatchObject({
      ok: false,
      code: 'DIET_VIOLATION',
    });
    expect(checkDishSafety({ ...baseDish, vegType: 'nonveg' }, 'eggetarian', [])).toMatchObject({
      ok: false,
      code: 'DIET_VIOLATION',
    });
    expect(checkDishSafety({ ...baseDish, vegType: 'egg' }, 'eggetarian', [])).toEqual({
      ok: true,
    });
    expect(checkDishSafety({ ...baseDish, jainFriendly: false }, 'jain', [])).toMatchObject({
      ok: false,
      code: 'DIET_VIOLATION',
    });
    expect(checkDishSafety({ ...baseDish, jainFriendly: true }, 'jain', [])).toEqual({
      ok: true,
    });
    expect(checkDishSafety({ ...baseDish, vegType: 'nonveg' }, 'nonveg', [])).toEqual({
      ok: true,
    });
  });

  it('blocks normalized allergen matches', () => {
    expect(
      checkDishSafety({ ...baseDish, allergens: ['peanut'] }, 'veg', ['moongfali']),
    ).toMatchObject({ ok: false, code: 'ALLERGEN_VIOLATION' });
    expect(
      checkDishSafety({ ...baseDish, allergens: ['shellfish'] }, 'nonveg', ['prawns']),
    ).toMatchObject({ ok: false, code: 'ALLERGEN_VIOLATION' });
  });
});

describe('Opening hours in Asia/Kolkata (Rule 10)', () => {
  it('respects isOpen flag', () => {
    expect(
      isRestaurantOpenAt({ isOpen: false, openHours: '00:00-23:59' }, new Date('2026-12-23T08:00:00Z')),
    ).toBe(false);
  });

  it('handles normal daytime hours (10:00-23:00 IST)', () => {
    // 04:30 UTC = 10:00 IST (open)
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: '10:00-23:00' }, new Date('2026-12-23T04:30:00Z')),
    ).toBe(true);
    // 18:00 UTC = 23:30 IST (closed)
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: '10:00-23:00' }, new Date('2026-12-23T18:00:00Z')),
    ).toBe(false);
  });

  it('handles overnight hours (18:00-02:00 IST)', () => {
    // 19:30 UTC = 01:00 IST (open)
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: '18:00-02:00' }, new Date('2026-12-23T19:30:00Z')),
    ).toBe(true);
    // 20:30 UTC = 02:00 IST (closed)
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: '18:00-02:00' }, new Date('2026-12-23T20:30:00Z')),
    ).toBe(false);
    // 08:00 UTC = 13:30 IST (closed)
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: '18:00-02:00' }, new Date('2026-12-23T08:00:00Z')),
    ).toBe(false);
  });
});

describe('Pricing, ETA, hash & untrusted text', () => {
  it('computes integer paise totals accurately', () => {
    expect(computeCartPricing([])).toEqual({
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      taxesPaise: 0,
      totalPaise: 0,
    });
    expect(computeCartPricing([{ unitPricePaise: 20000, quantity: 1 }])).toEqual({
      subtotalPaise: 20000,
      deliveryFeePaise: 4000,
      taxesPaise: 1000,
      totalPaise: 25000,
    });
  });

  it('computes Haversine ETA', () => {
    const dist = haversineKm(12.9716, 77.5946, 12.9716, 77.5946);
    expect(dist).toBe(0);
    expect(computeEtaMinutes(15, 0)).toBe(20);
  });

  it('produces order-independent SHA-256 cart hashes', () => {
    const base = {
      userId: 'u1',
      restaurantId: 'R001',
      subtotalPaise: 30000,
      deliveryFeePaise: 4000,
      taxesPaise: 1500,
      totalPaise: 35500,
      deliveryAddressLine: 'MG Road',
      deliveryLat: 12.9716,
      deliveryLng: 77.5946,
      diet: 'veg',
      allergens: ['tree_nut', 'peanut'],
    };
    const h1 = computeCartHash({
      ...base,
      items: [
        { dishId: 'D0001', quantity: 1, unitPricePaise: 10000 },
        { dishId: 'D0002', quantity: 1, unitPricePaise: 20000 },
      ],
    });
    const h2 = computeCartHash({
      ...base,
      allergens: ['peanut', 'tree_nut'],
      items: [
        { dishId: 'D0002', quantity: 1, unitPricePaise: 20000 },
        { dishId: 'D0001', quantity: 1, unitPricePaise: 10000 },
      ],
    });
    expect(h1).toBe(h2);
  });

  it('sanitizes control and zero-width characters in untrusted text', () => {
    const cleaned = sanitizeUntrustedText('Hello\u200B\u0000  world\n\tfriend', 20);
    expect(cleaned).toBe('Hello world friend');
    expect(sanitizeUntrustedText('a'.repeat(50), 10).length).toBe(10);
  });
});

describe('QR code payload parser', () => {
  it('parses restaurant, dish, pair, URI, and URL formats', () => {
    expect(parseQrCodePayload('r001')).toMatchObject({ restaurantId: 'R001' });
    expect(parseQrCodePayload('D0001')).toMatchObject({ dishId: 'D0001' });
    expect(parseQrCodePayload('R001:D0001')).toMatchObject({ restaurantId: 'R001', dishId: 'D0001' });
    expect(parseQrCodePayload('twiggy://restaurant/R002/dish/D0026')).toMatchObject({
      restaurantId: 'R002',
      dishId: 'D0026',
    });
    expect(parseQrCodePayload('https://twiggy.app/qr/R003?dish=D0051')).toMatchObject({
      restaurantId: 'R003',
      dishId: 'D0051',
    });
    expect(parseQrCodePayload('not a qr code')).toBeNull();
  });
});

describe('Auth & order lifecycle helpers', () => {
  it('hashes and verifies passwords with scrypt', () => {
    const hash = hashPassword('SuperSecret123!');
    expect(verifyPassword('SuperSecret123!', hash)).toBe(true);
    expect(verifyPassword('wrong', hash)).toBe(false);
  });

  it('generates opaque tokens with matching sha256 hash', () => {
    const { token, tokenHash } = generateOpaqueToken('tgsess');
    expect(token.startsWith('tgsess_')).toBe(true);
    expect(hashToken(token)).toBe(tokenHash);
  });

  it('derives lifecycle statuses strictly from timestamps', () => {
    const base = new Date('2026-12-23T12:00:00Z');
    const order = {
      id: 'o1',
      userId: 'u1',
      restaurantId: 'R001',
      restaurantNameSnapshot: 'Test',
      confirmationId: 'c1',
      subtotalPaise: 10000,
      deliveryFeePaise: 4000,
      taxesPaise: 500,
      totalPaise: 14500,
      deliveryAddressLine: 'MG Road',
      deliveryLat: 12.97,
      deliveryLng: 77.59,
      etaMinutes: 25,
      placedAt: base,
      acceptedAt: new Date(base.getTime() + 10_000),
      preparingAt: new Date(base.getTime() + 20_000),
      outForDeliveryAt: new Date(base.getTime() + 30_000),
      deliveredAt: new Date(base.getTime() + 40_000),
      cancelledAt: null,
      cancelReason: null,
    };
    expect(deriveOrderStatus(order, new Date(base.getTime() + 5_000))).toBe('PLACED');
    expect(deriveOrderStatus(order, new Date(base.getTime() + 12_000))).toBe('ACCEPTED');
    expect(deriveOrderStatus(order, new Date(base.getTime() + 22_000))).toBe('PREPARING');
    expect(deriveOrderStatus(order, new Date(base.getTime() + 32_000))).toBe('OUT_FOR_DELIVERY');
    expect(deriveOrderStatus(order, new Date(base.getTime() + 42_000))).toBe('DELIVERED');
    expect(deriveOrderStatus({ ...order, cancelledAt: new Date(base.getTime() + 6_000) }, new Date(base.getTime() + 50_000))).toBe('CANCELLED');
  });
});
