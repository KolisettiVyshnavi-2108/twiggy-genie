import { CANCELLABLE_ORDER_STATUSES, type OrderStatus } from '@twiggy/shared';
import { AppError } from './errors.js';
import type {
  AppRepository,
  OrderItemRecord,
  OrderRecord,
  OrderView,
  UsualOrderSummary,
} from './types.js';

export function deriveOrderStatus(order: OrderRecord, now: Date): OrderStatus {
  if (order.cancelledAt !== null) return 'CANCELLED';
  const t = now.getTime();
  if (t >= order.deliveredAt.getTime()) return 'DELIVERED';
  if (t >= order.outForDeliveryAt.getTime()) return 'OUT_FOR_DELIVERY';
  if (t >= order.preparingAt.getTime()) return 'PREPARING';
  if (t >= order.acceptedAt.getTime()) return 'ACCEPTED';
  return 'PLACED';
}

export function deriveOrderView(
  order: OrderRecord,
  items: OrderItemRecord[],
  now: Date,
): OrderView {
  const status = deriveOrderStatus(order, now);
  return {
    ...order,
    status,
    canCancel: CANCELLABLE_ORDER_STATUSES.includes(status),
    items,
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

export async function getOrderForUser(
  repo: AppRepository,
  userId: string,
  orderId: string,
  now: Date,
): Promise<OrderView> {
  const found = await repo.getOrderById(orderId);
  if (!found || found.order.userId !== userId) {
    throw new AppError(
      'NOT_FOUND',
      `Order "${orderId}" was not found for your account.`,
      'Check the order ID and retry.',
      404,
    );
  }
  return deriveOrderView(found.order, found.items, now);
}

export async function listOrdersForUser(
  repo: AppRepository,
  userId: string,
  now: Date,
): Promise<OrderView[]> {
  const rows = await repo.listOrdersByUser(userId);
  return rows.map((r) => deriveOrderView(r.order, r.items, now));
}

export async function cancelOrderForUser(
  repo: AppRepository,
  userId: string,
  orderId: string,
  reason: string | undefined,
  now: Date,
): Promise<OrderView> {
  const found = await repo.getOrderById(orderId);
  if (!found || found.order.userId !== userId) {
    throw new AppError(
      'NOT_FOUND',
      `Order "${orderId}" was not found for your account.`,
      'Check the order ID and retry.',
      404,
    );
  }
  const status = deriveOrderStatus(found.order, now);
  if (!CANCELLABLE_ORDER_STATUSES.includes(status)) {
    throw new AppError(
      'ORDER_NOT_CANCELLABLE',
      `Order cannot be cancelled while in status ${status}.`,
      'Cancellation is allowed only while status is PLACED or ACCEPTED.',
      409,
    );
  }
  const updated = await repo.cancelOrder(orderId, userId, now, reason ?? null);
  return deriveOrderView(updated, found.items, now);
}

/** G2: Preference memory from past non-cancelled orders ("your usual"). */
export async function getUsualOrderForUser(
  repo: AppRepository,
  userId: string,
): Promise<UsualOrderSummary | null> {
  const rows = await repo.listOrdersByUser(userId);
  const completed = rows.filter((r) => r.order.cancelledAt === null && r.items.length > 0);
  if (completed.length === 0) return null;

  const grouped = new Map<
    string,
    {
      count: number;
      latest: { order: OrderRecord; items: OrderItemRecord[] };
    }
  >();

  for (const row of completed) {
    const existing = grouped.get(row.order.restaurantId);
    if (!existing) {
      grouped.set(row.order.restaurantId, { count: 1, latest: row });
    } else {
      existing.count += 1;
      if (row.order.placedAt.getTime() > existing.latest.order.placedAt.getTime()) {
        existing.latest = row;
      }
    }
  }

  const best = [...grouped.values()].sort(
    (a, b) =>
      b.count - a.count ||
      b.latest.order.placedAt.getTime() - a.latest.order.placedAt.getTime(),
  )[0];
  if (!best) return null;

  const items = best.latest.items.map((i) => ({
    dishId: i.dishId,
    dishName: i.dishNameSnapshot,
    quantity: i.quantity,
    unitPricePaise: i.unitPricePaise,
  }));
  const itemSummary = items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ');

  return {
    restaurantId: best.latest.order.restaurantId,
    restaurantName: best.latest.order.restaurantNameSnapshot,
    orderCount: best.count,
    lastOrderedAt: best.latest.order.placedAt.toISOString(),
    items,
    suggestionText: `Your usual from ${best.latest.order.restaurantNameSnapshot}: ${itemSummary}?`,
  };
}
