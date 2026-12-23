import { randomUUID } from 'node:crypto';
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_PAISE,
} from '@twiggy/shared';
import { buildCartView } from './cart.js';
import { AppError } from './errors.js';
import {
  assertDishSafe,
  assertRestaurantOpen,
  mergeAllergens,
} from './guardrails.js';
import { computeCartHash } from './hash.js';
import { deriveOrderView } from './orders.js';
import { computeCartPricing, computeEtaMinutes, formatPaise, haversineKm } from './pricing.js';
import type {
  AppRepository,
  CartView,
  LifecycleTimings,
  OrderView,
  UserProfileRecord,
} from './types.js';

export interface PreviewOrderInput {
  budgetLimitPaise?: number;
  extraAllergens?: string[];
  allowBudgetOverride?: boolean;
}

export interface PreviewOrderResult {
  confirmationId: string;
  expiresAt: string;
  cart: CartView;
  deliveryAddress: {
    city: string;
    addressLine: string;
    lat: number;
    lng: number;
  };
  requiresHighValueConfirmation: boolean;
  budgetCheck: {
    limitPaise: number | null;
    source: 'request' | 'profile' | 'none';
    exceeded: boolean;
  };
  safetyChecksPassed: true;
  notice: string;
}

export interface PlaceOrderInput {
  confirmationId: string;
  highValueConfirmed?: boolean;
  extraAllergens?: string[];
}

async function validateCartSafetyAndGetContext(
  repo: AppRepository,
  userId: string,
  extraAllergens: string[] | undefined,
  now: Date,
) {
  const profile = await repo.getProfile(userId);
  if (!profile) {
    throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again.', 404);
  }
  const { cart, items } = await repo.getCart(userId);
  if (!cart || !cart.restaurantId || items.length === 0) {
    throw new AppError(
      'EMPTY_CART',
      'Your cart is empty.',
      'Add at least one safe dish before previewing or placing an order.',
      400,
    );
  }
  const restaurant = await repo.getRestaurantById(cart.restaurantId);
  if (!restaurant) {
    throw new AppError('NOT_FOUND', 'Restaurant in cart was not found.', 'Clear your cart and start fresh.', 404);
  }

  // Rule 10: closed restaurant check
  assertRestaurantOpen(restaurant, now);

  // Rule 5: fail-closed diet + allergen check on every cart item
  const effectiveAllergens = mergeAllergens(profile.allergens, extraAllergens);
  const pricedItems: Array<{
    dishId: string;
    dishName: string;
    vegType: string;
    quantity: number;
    unitPricePaise: number;
    prepMinutes: number;
  }> = [];

  for (const item of items) {
    const dish = await repo.getDishById(item.dishId);
    if (!dish) {
      throw new AppError(
        'NOT_FOUND',
        `Dish "${item.dishId}" in your cart is no longer available.`,
        'Remove it from your cart and choose another dish.',
        404,
      );
    }
    assertDishSafe(dish, profile.diet, effectiveAllergens);
    pricedItems.push({
      dishId: dish.id,
      dishName: dish.name,
      vegType: dish.vegType as string,
      quantity: item.quantity,
      unitPricePaise: dish.pricePaise,
      prepMinutes: dish.prepMinutes,
    });
  }

  const pricing = computeCartPricing(pricedItems);
  const cartHash = computeCartHash({
    userId,
    restaurantId: restaurant.id,
    items: pricedItems.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
    })),
    subtotalPaise: pricing.subtotalPaise,
    deliveryFeePaise: pricing.deliveryFeePaise,
    taxesPaise: pricing.taxesPaise,
    totalPaise: pricing.totalPaise,
    deliveryAddressLine: profile.addressLine,
    deliveryLat: profile.lat,
    deliveryLng: profile.lng,
    diet: profile.diet,
    allergens: effectiveAllergens,
  });

  return { profile, restaurant, pricedItems, pricing, cartHash, effectiveAllergens };
}

function resolveBudgetLimit(
  profile: UserProfileRecord,
  requestBudgetPaise?: number,
): { limitPaise: number | null; source: 'request' | 'profile' | 'none' } {
  if (requestBudgetPaise !== undefined && requestBudgetPaise > 0) {
    return { limitPaise: requestBudgetPaise, source: 'request' };
  }
  if (profile.defaultBudgetPaise !== null && profile.defaultBudgetPaise > 0) {
    return { limitPaise: profile.defaultBudgetPaise, source: 'profile' };
  }
  return { limitPaise: null, source: 'none' };
}

export async function previewOrderForUser(
  repo: AppRepository,
  userId: string,
  input: PreviewOrderInput,
  now: Date,
): Promise<PreviewOrderResult> {
  const { profile, restaurant, pricing, cartHash } = await validateCartSafetyAndGetContext(
    repo,
    userId,
    input.extraAllergens,
    now,
  );

  const budget = resolveBudgetLimit(profile, input.budgetLimitPaise);
  const exceeded = budget.limitPaise !== null && pricing.totalPaise > budget.limitPaise;
  if (exceeded && !input.allowBudgetOverride) {
    throw new AppError(
      'BUDGET_EXCEEDED',
      `Order total ${formatPaise(pricing.totalPaise)} (includes ₹40 delivery + 5% GST) exceeds your ${budget.source} budget of ${formatPaise(budget.limitPaise!)}.`,
      'Choose a lower-priced item or reduce quantity so the final total fits within budget, or explicitly confirm a budget override.',
      400,
    );
  }

  // Replace any previous pending confirmations for this user
  await repo.invalidatePendingConfirmations(userId, now);

  const requiresHighValueConfirmation = pricing.totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
  const confirmationId = randomUUID();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  await repo.createConfirmation({
    id: confirmationId,
    userId,
    restaurantId: restaurant.id,
    cartHash,
    subtotalPaise: pricing.subtotalPaise,
    deliveryFeePaise: pricing.deliveryFeePaise,
    taxesPaise: pricing.taxesPaise,
    totalPaise: pricing.totalPaise,
    budgetLimitPaise: budget.limitPaise,
    requiresHighValueConfirmation,
    deliveryAddressLine: profile.addressLine,
    deliveryLat: profile.lat,
    deliveryLng: profile.lng,
    expiresAt,
  });

  const cart = await buildCartView(repo, userId, now);
  const notice = requiresHighValueConfirmation
    ? `Total ${formatPaise(pricing.totalPaise)} exceeds ₹2,000. Two separate explicit user confirmations are required before calling place_order with highValueConfirmed: true.`
    : `Preview valid until ${expiresAt.toISOString()}. Show this summary to the user and wait for a clear "yes" before placing the order.`;

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    cart,
    deliveryAddress: {
      city: profile.city,
      addressLine: profile.addressLine,
      lat: profile.lat,
      lng: profile.lng,
    },
    requiresHighValueConfirmation,
    budgetCheck: {
      limitPaise: budget.limitPaise,
      source: budget.source,
      exceeded,
    },
    safetyChecksPassed: true,
    notice,
  };
}

export async function placeOrderForUser(
  repo: AppRepository,
  userId: string,
  input: PlaceOrderInput,
  now: Date,
  timings: LifecycleTimings,
): Promise<OrderView> {
  if (!input.confirmationId) {
    throw new AppError(
      'CONFIRMATION_REQUIRED',
      'A confirmationId from preview_order is required to place an order.',
      'Call preview_order first, show the summary to the user, and wait for confirmation.',
      400,
    );
  }

  // Re-validate cart, open hours, and fail-closed safety rules BEFORE consuming confirmation
  const { profile, restaurant, pricedItems, pricing, cartHash } =
    await validateCartSafetyAndGetContext(repo, userId, input.extraAllergens, now);

  const maxPrep = Math.max(...pricedItems.map((i) => i.prepMinutes));
  const distanceKm = haversineKm(profile.lat, profile.lng, restaurant.lat, restaurant.lng);
  const etaMinutes = computeEtaMinutes(maxPrep, distanceKm);

  const orderId = randomUUID();
  const placedAt = now;
  const acceptedAt = new Date(placedAt.getTime() + timings.acceptedAfterMs);
  const preparingAt = new Date(placedAt.getTime() + timings.preparingAfterMs);
  const outForDeliveryAt = new Date(placedAt.getTime() + timings.outForDeliveryAfterMs);
  const deliveredAt = new Date(placedAt.getTime() + timings.deliveredAfterMs);

  const { order, items } = await repo.placeOrderAtomic({
    confirmationId: input.confirmationId,
    userId,
    now,
    newOrder: {
      id: orderId,
      userId,
      restaurantId: restaurant.id,
      restaurantNameSnapshot: restaurant.name,
      confirmationId: input.confirmationId,
      subtotalPaise: pricing.subtotalPaise,
      deliveryFeePaise: pricing.deliveryFeePaise,
      taxesPaise: pricing.taxesPaise,
      totalPaise: pricing.totalPaise,
      deliveryAddressLine: profile.addressLine,
      deliveryLat: profile.lat,
      deliveryLng: profile.lng,
      etaMinutes,
      placedAt,
      acceptedAt,
      preparingAt,
      outForDeliveryAt,
      deliveredAt,
    },
    newItems: pricedItems.map((i) => ({
      orderId,
      dishId: i.dishId,
      dishNameSnapshot: i.dishName,
      vegTypeSnapshot: i.vegType,
      unitPricePaise: i.unitPricePaise,
      quantity: i.quantity,
      lineTotalPaise: i.unitPricePaise * i.quantity,
    })),
    validateInTx: async (confirmation) => {
      if (confirmation.userId !== userId) {
        throw new AppError(
          'CONFIRMATION_INVALID',
          'This confirmation ID does not belong to your account.',
          'Call preview_order to generate your own confirmation ID.',
          403,
        );
      }
      if (confirmation.consumedAt !== null) {
        throw new AppError(
          'CONFIRMATION_USED',
          'This confirmation ID has already been used.',
          'Call preview_order to generate a fresh confirmation ID.',
          409,
        );
      }
      if (confirmation.expiresAt.getTime() <= now.getTime()) {
        throw new AppError(
          'CONFIRMATION_EXPIRED',
          'This confirmation ID has expired (10-minute window elapsed).',
          'Call preview_order to generate a fresh confirmation ID.',
          409,
        );
      }
      if (confirmation.cartHash !== cartHash) {
        throw new AppError(
          'CART_CHANGED',
          'Your cart, prices, delivery address, or safety profile changed after preview_order.',
          'Call preview_order again and confirm the updated summary.',
          409,
        );
      }
      // Rule 7: high-value double confirmation enforced strictly in code
      if (
        (confirmation.requiresHighValueConfirmation ||
          pricing.totalPaise > HIGH_VALUE_THRESHOLD_PAISE) &&
        input.highValueConfirmed !== true
      ) {
        throw new AppError(
          'HIGH_VALUE_CONFIRMATION_REQUIRED',
          `Order total ${formatPaise(pricing.totalPaise)} exceeds ₹2,000 and requires a second explicit confirmation.`,
          'Ask the user to confirm this high-value order a second time, then call place_order with highValueConfirmed: true.',
          400,
        );
      }
    },
  });

  // Reset pending Genie confirmations after successful order placement
  await repo.voidGeniePendingConfirmations(userId, now);

  return deriveOrderView(order, items, now);
}
