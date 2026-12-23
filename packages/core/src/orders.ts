import { randomUUID } from 'node:crypto';
import type { OrderStatus } from '@twiggy/shared';
import { buildCartView } from './cart.js';
import { AppError } from './errors.js';
import {
  assertDishSafeForProfile,
  assertHighValueConfirmed,
  assertRestaurantOpen,
} from './guardrails.js';
import { computeCartSnapshotHash } from './hash.js';
import type { CoreRepository, OrderRecord, OrderView } from './types.js';

export interface LifecycleTimings {
  acceptedAfterMs: number;
  preparingAfterMs: number;
  outForDeliveryAfterMs: number;
  deliveredAfterMs: number;
}

export const DEFAULT_LIFECYCLE_TIMINGS: LifecycleTimings = {
  acceptedAfterMs: 15_000,
  preparingAfterMs: 45_000,
  outForDeliveryAfterMs: 120_000,
  deliveredAfterMs: 240_000,
};

/**
 * Pure timestamp-derived status calculation so order progress survives server restarts.
 */
export function deriveOrderStatus(order: OrderRecord, now: Date): OrderStatus {
  if (order.statusOverride === 'CANCELLED') {
    return 'CANCELLED';
  }
  const t = now.getTime();
  if (t >= order.deliveredAt.getTime()) return 'DELIVERED';
  if (t >= order.outForDeliveryAt.getTime()) return 'OUT_FOR_DELIVERY';
  if (t >= order.preparingAt.getTime()) return 'PREPARING';
  if (t >= order.acceptedAt.getTime()) return 'ACCEPTED';
  return 'PLACED';
}

export function canCancelStatus(status: OrderStatus): boolean {
  return status === 'PLACED' || status === 'ACCEPTED';
}

export function toOrderView(order: OrderRecord, now: Date): OrderView {
  const status = deriveOrderStatus(order, now);
  return {
    ...order,
    status,
    canCancel: canCancelStatus(status),
    milestones: {
      PLACED: order.placedAt.toISOString(),
      ACCEPTED: order.acceptedAt.toISOString(),
      PREPARING: order.preparingAt.toISOString(),
      OUT_FOR_DELIVERY: order.outForDeliveryAt.toISOString(),
      DELIVERED: order.deliveredAt.toISOString(),
      CANCELLED: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    },
  };
}

export async function placeOrderForUser(
  repo: CoreRepository,
  userId: string,
  input: {
    confirmationId: string;
    highValueConfirmed?: boolean;
    extraAllergens?: string[];
  },
  now: Date,
  timings: LifecycleTimings = DEFAULT_LIFECYCLE_TIMINGS,
): Promise<OrderView> {
  return repo.withTransaction(async (tx) => {
    const profile = await tx.getProfile(userId);
    if (!profile) {
      throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again.', 404);
    }

    const existingConf = await tx.getConfirmationById(input.confirmationId);
    if (!existingConf || existingConf.userId !== userId) {
      throw new AppError(
        'CONFIRMATION_INVALID',
        'Confirmation ID is invalid or does not belong to you.',
        'Call preview_order to generate a fresh confirmation ID.',
        403,
      );
    }
    if (existingConf.consumedAt !== null) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation ID has already been used.',
        'Call preview_order if you want to place a new order.',
        409,
      );
    }
    if (existingConf.expiresAt.getTime() <= now.getTime()) {
      throw new AppError(
        'CONFIRMATION_EXPIRED',
        'This confirmation ID has expired (confirmations are valid for 10 minutes).',
        'Call preview_order to review your cart and get a new confirmation ID.',
        410,
      );
    }

    // Load live cart & verify hash matches preview snapshot BEFORE consuming
    const { view, restaurant, dishesById } = await buildCartView(tx, userId, profile, now);
    if (!view.restaurantId || view.items.length === 0 || !restaurant) {
      throw new AppError(
        'EMPTY_CART',
        'Your cart is empty.',
        'Add items and call preview_order before placing an order.',
        400,
      );
    }

    // Rule 10: closed restaurant cannot be ordered from
    assertRestaurantOpen(restaurant, now);

    // Rule 5: re-verify diet, allergens, and safety data completeness on place_order
    for (const item of view.items) {
      const dish = dishesById.get(item.dishId);
      if (!dish) {
        throw new AppError(
          'MISSING_SAFETY_DATA',
          `Dish "${item.dishId}" is no longer available for safety verification.`,
          'Remove the unavailable dish and preview again.',
          422,
        );
      }
      assertDishSafeForProfile(dish, profile, input.extraAllergens ?? []);
    }

    const currentHash = computeCartSnapshotHash({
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

    if (currentHash !== existingConf.cartSnapshotHash) {
      throw new AppError(
        'CONFIRMATION_MISMATCH',
        'Your cart, prices, delivery address, or dietary profile changed after the preview.',
        'Call preview_order again to review the updated order before confirming.',
        409,
      );
    }

    // Rule 7: totals strictly above ₹2,000 require a second explicit confirmation
    assertHighValueConfirmed(view.pricing.totalPaise, input.highValueConfirmed);

    // Rule 6: atomic single-use consume inside the same DB transaction
    const consumed = await tx.tryConsumeConfirmation(input.confirmationId, userId, now);
    if (!consumed) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation ID has already been consumed or expired.',
        'Call preview_order to generate a fresh confirmation ID.',
        409,
      );
    }

    const orderId = randomUUID();
    const placedAt = now;
    const orderRecord: OrderRecord = {
      id: orderId,
      userId,
      restaurantId: restaurant.id,
      restaurantNameSnapshot: restaurant.name,
      confirmationId: consumed.id,
      deliveryAddressLine: profile.addressLine,
      deliveryLat: profile.lat,
      deliveryLng: profile.lng,
      subtotalPaise: view.pricing.subtotalPaise,
      deliveryFeePaise: view.pricing.deliveryFeePaise,
      taxesPaise: view.pricing.taxesPaise,
      totalPaise: view.pricing.totalPaise,
      statusOverride: null,
      cancelReason: null,
      cancelledAt: null,
      placedAt,
      acceptedAt: new Date(placedAt.getTime() + timings.acceptedAfterMs),
      preparingAt: new Date(placedAt.getTime() + timings.preparingAfterMs),
      outForDeliveryAt: new Date(placedAt.getTime() + timings.outForDeliveryAfterMs),
      deliveredAt: new Date(placedAt.getTime() + timings.deliveredAfterMs),
      etaMinutes: view.etaMinutes ?? 30,
      items: view.items.map((item) => ({
        dishId: item.dishId,
        dishNameSnapshot: item.name,
        vegTypeSnapshot: item.vegType ?? 'unknown',
        unitPricePaise: item.unitPricePaise,
        quantity: item.quantity,
        lineTotalPaise: item.lineTotalPaise,
      })),
    };

    const created = await tx.createOrder(orderRecord);
    await tx.setCartState(userId, null, [], now);
    return toOrderView(created, now);
  });
}

export async function getOrderForUser(
  repo: CoreRepository,
  userId: string,
  orderId: string,
  now: Date,
): Promise<OrderView> {
  const order = await repo.getOrderById(orderId);
  if (!order || order.userId !== userId) {
    throw new AppError(
      'NOT_FOUND',
      `Order "${orderId}" was not found.`,
      'Check your order history for valid order IDs.',
      404,
    );
  }
  return toOrderView(order, now);
}

export async function listOrdersForUser(
  repo: CoreRepository,
  userId: string,
  now: Date,
): Promise<OrderView[]> {
  const orders = await repo.listOrdersByUser(userId);
  return orders.map((o) => toOrderView(o, now));
}

export async function cancelOrderForUser(
  repo: CoreRepository,
  userId: string,
  orderId: string,
  reason: string | undefined,
  now: Date,
): Promise<OrderView> {
  return repo.withTransaction(async (tx) => {
    const order = await tx.getOrderById(orderId);
    if (!order || order.userId !== userId) {
      throw new AppError(
        'NOT_FOUND',
        `Order "${orderId}" was not found.`,
        'Check your order history for valid order IDs.',
        404,
      );
    }

    const status = deriveOrderStatus(order, now);
    if (status === 'CANCELLED') {
      throw new AppError(
        'CANNOT_CANCEL',
        'This order is already cancelled.',
        'No further action is needed.',
        409,
      );
    }
    if (!canCancelStatus(status)) {
      throw new AppError(
        'CANNOT_CANCEL',
        `Order cannot be cancelled while in status ${status}. Cancellation is allowed only in PLACED or ACCEPTED states.`,
        'Track the order for delivery updates.',
        409,
      );
    }

    const updated = await tx.cancelOrderRow(orderId, userId, reason ?? null, now);
    if (!updated) {
      throw new AppError('NOT_FOUND', `Order "${orderId}" was not found.`, 'Check your order history.', 404);
    }
    return toOrderView(updated, now);
  });
}

export interface UsualSuggestion {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  timesOrdered: number;
  lastOrderedAt: string;
  unitPricePaise: number;
}

export async function getUsualSuggestions(
  repo: CoreRepository,
  userId: string,
  limit = 5,
): Promise<UsualSuggestion[]> {
  const orders = await repo.listOrdersByUser(userId);
  const stats = new Map<string, UsualSuggestion>();

  for (const order of orders) {
    if (order.statusOverride === 'CANCELLED') continue;
    for (const item of order.items) {
      const existing = stats.get(item.dishId);
      if (existing) {
        existing.timesOrdered += item.quantity;
        if (order.placedAt.toISOString() > existing.lastOrderedAt) {
          existing.lastOrderedAt = order.placedAt.toISOString();
          existing.unitPricePaise = item.unitPricePaise;
        }
      } else {
        stats.set(item.dishId, {
          dishId: item.dishId,
          dishName: item.dishNameSnapshot,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurantNameSnapshot,
          timesOrdered: item.quantity,
          lastOrderedAt: order.placedAt.toISOString(),
          unitPricePaise: item.unitPricePaise,
        });
      }
    }
  }

  return Array.from(stats.values())
    .sort((a, b) => b.timesOrdered - a.timesOrdered || b.lastOrderedAt.localeCompare(a.lastOrderedAt))
    .slice(0, limit);
}
