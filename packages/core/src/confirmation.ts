import { randomUUID } from 'node:crypto';
import { CONFIRMATION_TTL_MS } from '@twiggy/shared';
import { buildCartView, type CartView } from './cart.js';
import { AppError } from './errors.js';
import {
  assertDishSafeForProfile,
  assertRestaurantOpen,
  evaluateBudget,
  requiresHighValueConfirmation,
  type BudgetEvaluation,
} from './guardrails.js';
import { computeCartSnapshotHash } from './hash.js';
import { formatRupees } from './pricing.js';
import type { CoreRepository } from './types.js';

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
  budgetCheck: BudgetEvaluation;
  safetyChecksPassed: true;
  notice: string;
}

export async function previewOrderForUser(
  repo: CoreRepository,
  userId: string,
  input: {
    budgetLimitPaise?: number;
    extraAllergens?: string[];
    allowBudgetOverride?: boolean;
  },
  now: Date,
): Promise<PreviewOrderResult> {
  return repo.withTransaction(async (tx) => {
    const profile = await tx.getProfile(userId);
    if (!profile) {
      throw new AppError('NOT_FOUND', 'User profile not found.', 'Complete your profile first.', 404);
    }

    const { view, restaurant, dishesById } = await buildCartView(tx, userId, profile, now);
    if (!view.restaurantId || view.items.length === 0 || !restaurant) {
      throw new AppError(
        'EMPTY_CART',
        'Your cart is empty.',
        'Add at least one safe dish before previewing an order.',
        400,
      );
    }

    // Rule 10: closed restaurant cannot be previewed
    assertRestaurantOpen(restaurant, now);

    // Rule 5: re-verify diet, allergens, and safety data completeness on every item
    for (const item of view.items) {
      const dish = dishesById.get(item.dishId);
      if (!dish) {
        throw new AppError(
          'MISSING_SAFETY_DATA',
          `Dish "${item.dishId}" is no longer available for safety verification.`,
          'Remove the unavailable dish from your cart and try again.',
          422,
        );
      }
      assertDishSafeForProfile(dish, profile, input.extraAllergens ?? []);
    }

    const budgetCheck = evaluateBudget(
      view.pricing.totalPaise,
      input.budgetLimitPaise,
      profile.defaultBudgetPaise,
    );

    if (budgetCheck.exceeded && !input.allowBudgetOverride) {
      const label =
        budgetCheck.source === 'request' ? 'requested budget' : 'profile default budget';
      throw new AppError(
        'BUDGET_EXCEEDED',
        `Order total ${formatRupees(view.pricing.totalPaise)} exceeds your ${label} of ${formatRupees(budgetCheck.limitPaise ?? 0)}.`,
        'Remove or swap items to stay within budget, or explicitly confirm a higher budget.',
        422,
      );
    }

    const cartSnapshotHash = computeCartSnapshotHash({
      userId,
      restaurantId: restaurant.id,
      items: view.items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
      pricing: view.pricing,
      profile,
    });

    const highValue = requiresHighValueConfirmation(view.pricing.totalPaise);
    const confirmationId = randomUUID();
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

    await tx.createConfirmation({
      id: confirmationId,
      userId,
      cartSnapshotHash,
      totalPaise: view.pricing.totalPaise,
      requiresHighValueConfirm: highValue,
      expiresAt,
      consumedAt: null,
      createdAt: now,
    });

    const notice = highValue
      ? `Total ${formatRupees(view.pricing.totalPaise)} is above ₹2,000. A second explicit confirmation is required before placing this order.`
      : `Review the cart, total (${formatRupees(view.pricing.totalPaise)}), and delivery address before confirming.`;

    return {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      cart: view,
      deliveryAddress: {
        city: profile.city,
        addressLine: profile.addressLine,
        lat: profile.lat,
        lng: profile.lng,
      },
      requiresHighValueConfirmation: highValue,
      budgetCheck,
      safetyChecksPassed: true,
      notice,
    };
  });
}
