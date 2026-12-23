import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type {
  AuthTokenRecord,
  CartItemRecord,
  CartRecord,
  CoreRepository,
  CoreTx,
  DishRecord,
  OrderConfirmationRecord,
  OrderItemRecord,
  OrderRecord,
  ProfileRecord,
  RestaurantRecord,
  UserRecord,
} from '@twiggy/core';
import type { Diet, DishVegType } from '@twiggy/shared';
import type { AppDb } from './client.js';
import {
  authTokens,
  cartItems,
  carts,
  dishes,
  genieStates,
  orderConfirmations,
  orderItems,
  orders,
  profiles,
  restaurants,
  users,
} from './schema.js';

function mapProfile(row: typeof profiles.$inferSelect): ProfileRecord {
  return {
    userId: row.userId,
    city: row.city,
    addressLine: row.addressLine,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet as Diet,
    allergens: row.allergens ?? [],
    defaultBudgetPaise: row.defaultBudgetPaise ?? null,
    updatedAt: row.updatedAt,
  };
}

function mapRestaurant(row: typeof restaurants.$inferSelect): RestaurantRecord {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.openHours,
    isOpen: row.isOpen,
    priceBand: row.priceBand,
  };
}

function mapDish(row: typeof dishes.$inferSelect): DishRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    vegType: (row.vegType as DishVegType | null) ?? null,
    jainFriendly: row.jainFriendly ?? null,
    spiceLevel: row.spiceLevel,
    allergens: row.allergens ?? null,
    pricePaise: row.pricePaise,
    prepMinutes: row.prepMinutes,
    rating: row.rating,
  };
}

function mapConfirmation(row: typeof orderConfirmations.$inferSelect): OrderConfirmationRecord {
  return {
    id: row.id,
    userId: row.userId,
    cartSnapshotHash: row.cartSnapshotHash,
    totalPaise: row.totalPaise,
    requiresHighValueConfirm: row.requiresHighValueConfirm,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt ?? null,
    createdAt: row.createdAt,
  };
}

function mapOrder(row: typeof orders.$inferSelect, items: OrderItemRecord[]): OrderRecord {
  return {
    id: row.id,
    userId: row.userId,
    restaurantId: row.restaurantId,
    restaurantNameSnapshot: row.restaurantNameSnapshot,
    confirmationId: row.confirmationId,
    deliveryAddressLine: row.deliveryAddressLine,
    deliveryLat: row.deliveryLat,
    deliveryLng: row.deliveryLng,
    subtotalPaise: row.subtotalPaise,
    deliveryFeePaise: row.deliveryFeePaise,
    taxesPaise: row.taxesPaise,
    totalPaise: row.totalPaise,
    statusOverride: (row.statusOverride as 'CANCELLED' | null) ?? null,
    cancelReason: row.cancelReason ?? null,
    cancelledAt: row.cancelledAt ?? null,
    placedAt: row.placedAt,
    acceptedAt: row.acceptedAt,
    preparingAt: row.preparingAt,
    outForDeliveryAt: row.outForDeliveryAt,
    deliveredAt: row.deliveredAt,
    etaMinutes: row.etaMinutes,
    items,
  };
}

function buildCoreTx(executor: any): CoreTx {
  const tx: CoreTx = {
    async getProfile(userId) {
      const [row] = await executor.select().from(profiles).where(eq(profiles.userId, userId));
      return row ? mapProfile(row) : null;
    },

    async getRestaurantById(restaurantId) {
      const [row] = await executor.select().from(restaurants).where(eq(restaurants.id, restaurantId));
      return row ? mapRestaurant(row) : null;
    },

    async getDishById(dishId) {
      const [row] = await executor.select().from(dishes).where(eq(dishes.id, dishId));
      return row ? mapDish(row) : null;
    },

    async getDishesByIds(dishIds) {
      if (dishIds.length === 0) return [];
      const rows = await executor.select().from(dishes).where(inArray(dishes.id, dishIds));
      return rows.map(mapDish);
    },

    async getCart(userId) {
      const [cartRow] = await executor.select().from(carts).where(eq(carts.userId, userId));
      if (!cartRow) return null;
      const itemRows = await executor
        .select()
        .from(cartItems)
        .where(eq(cartItems.cartId, cartRow.id));
      return {
        id: cartRow.id,
        userId: cartRow.userId,
        restaurantId: cartRow.restaurantId ?? null,
        items: itemRows.map((i: typeof cartItems.$inferSelect) => ({
          dishId: i.dishId,
          quantity: i.quantity,
        })),
        updatedAt: cartRow.updatedAt,
      };
    },

    async ensureCart(userId) {
      const existing = await tx.getCart(userId);
      if (existing) return existing;
      const id = randomUUID();
      const now = new Date();
      await executor
        .insert(carts)
        .values({ id, userId, restaurantId: null, updatedAt: now })
        .onConflictDoNothing();
      const created = await tx.getCart(userId);
      if (!created) throw new Error('Failed to create cart');
      return created;
    },

    async setCartState(userId, restaurantId, items: CartItemRecord[], now: Date): Promise<CartRecord> {
      const cart = await tx.ensureCart(userId);
      await executor
        .update(carts)
        .set({ restaurantId, updatedAt: now })
        .where(eq(carts.id, cart.id));
      await executor.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      if (items.length > 0) {
        await executor.insert(cartItems).values(
          items.map((item) => ({
            cartId: cart.id,
            dishId: item.dishId,
            quantity: item.quantity,
          })),
        );
      }
      return {
        id: cart.id,
        userId,
        restaurantId,
        items,
        updatedAt: now,
      };
    },

    async createConfirmation(record) {
      const [row] = await executor
        .insert(orderConfirmations)
        .values({
          id: record.id,
          userId: record.userId,
          cartSnapshotHash: record.cartSnapshotHash,
          totalPaise: record.totalPaise,
          requiresHighValueConfirm: record.requiresHighValueConfirm,
          expiresAt: record.expiresAt,
          consumedAt: record.consumedAt,
          createdAt: record.createdAt,
        })
        .returning();
      return mapConfirmation(row);
    },

    async getConfirmationById(id) {
      const [row] = await executor
        .select()
        .from(orderConfirmations)
        .where(eq(orderConfirmations.id, id));
      return row ? mapConfirmation(row) : null;
    },

    /**
     * Atomic single-use consume: only succeeds if unconsumed, unexpired, and owned by userId.
     */
    async tryConsumeConfirmation(id, userId, now) {
      const [row] = await executor
        .update(orderConfirmations)
        .set({ consumedAt: now })
        .where(
          and(
            eq(orderConfirmations.id, id),
            eq(orderConfirmations.userId, userId),
            isNull(orderConfirmations.consumedAt),
            gt(orderConfirmations.expiresAt, now),
          ),
        )
        .returning();
      return row ? mapConfirmation(row) : null;
    },

    async createOrder(record) {
      await executor.insert(orders).values({
        id: record.id,
        userId: record.userId,
        restaurantId: record.restaurantId,
        restaurantNameSnapshot: record.restaurantNameSnapshot,
        confirmationId: record.confirmationId,
        deliveryAddressLine: record.deliveryAddressLine,
        deliveryLat: record.deliveryLat,
        deliveryLng: record.deliveryLng,
        subtotalPaise: record.subtotalPaise,
        deliveryFeePaise: record.deliveryFeePaise,
        taxesPaise: record.taxesPaise,
        totalPaise: record.totalPaise,
        statusOverride: record.statusOverride,
        cancelReason: record.cancelReason,
        cancelledAt: record.cancelledAt,
        placedAt: record.placedAt,
        acceptedAt: record.acceptedAt,
        preparingAt: record.preparingAt,
        outForDeliveryAt: record.outForDeliveryAt,
        deliveredAt: record.deliveredAt,
        etaMinutes: record.etaMinutes,
      });

      if (record.items.length > 0) {
        await executor.insert(orderItems).values(
          record.items.map((item) => ({
            orderId: record.id,
            dishId: item.dishId,
            dishNameSnapshot: item.dishNameSnapshot,
            vegTypeSnapshot: item.vegTypeSnapshot,
            unitPricePaise: item.unitPricePaise,
            quantity: item.quantity,
            lineTotalPaise: item.lineTotalPaise,
          })),
        );
      }

      return record;
    },

    async getOrderById(orderId) {
      const [row] = await executor.select().from(orders).where(eq(orders.id, orderId));
      if (!row) return null;
      const itemRows = await executor
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));
      return mapOrder(
        row,
        itemRows.map((i: typeof orderItems.$inferSelect) => ({
          dishId: i.dishId,
          dishNameSnapshot: i.dishNameSnapshot,
          vegTypeSnapshot: i.vegTypeSnapshot,
          unitPricePaise: i.unitPricePaise,
          quantity: i.quantity,
          lineTotalPaise: i.lineTotalPaise,
        })),
      );
    },

    async cancelOrderRow(orderId, userId, reason, now) {
      const [row] = await executor
        .update(orders)
        .set({
          statusOverride: 'CANCELLED',
          cancelReason: reason,
          cancelledAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
        .returning();
      if (!row) return null;
      const itemRows = await executor
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));
      return mapOrder(
        row,
        itemRows.map((i: typeof orderItems.$inferSelect) => ({
          dishId: i.dishId,
          dishNameSnapshot: i.dishNameSnapshot,
          vegTypeSnapshot: i.vegTypeSnapshot,
          unitPricePaise: i.unitPricePaise,
          quantity: i.quantity,
          lineTotalPaise: i.lineTotalPaise,
        })),
      );
    },
  };

  return tx;
}

export interface DrizzleAppRepository extends CoreRepository {
  createUserWithProfile(
    user: Omit<UserRecord, 'createdAt'>,
    profile: Omit<ProfileRecord, 'updatedAt'>,
    now: Date,
  ): Promise<{ user: UserRecord; profile: ProfileRecord }>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  updateUserName(userId: string, name: string): Promise<void>;
  upsertProfile(profile: ProfileRecord): Promise<ProfileRecord>;
  createAuthToken(token: AuthTokenRecord): Promise<void>;
  getActiveAuthTokenByHash(tokenHash: string, now: Date): Promise<AuthTokenRecord | null>;
  revokeAuthTokenByHash(tokenHash: string, now: Date): Promise<void>;
  getGenieState(userId: string, conversationId: string): Promise<{
    userId: string;
    conversationId: string;
    currentTurn: number;
    pendingPreview: {
      confirmationId: string;
      totalPaise: number;
      requiresHighValueConfirmation: boolean;
      shownAtTurn: number;
      firstConfirmAtTurn: number | null;
    } | null;
  } | null>;
  saveGenieState(state: {
    userId: string;
    conversationId: string;
    currentTurn: number;
    pendingPreview: {
      confirmationId: string;
      totalPaise: number;
      requiresHighValueConfirmation: boolean;
      shownAtTurn: number;
      firstConfirmAtTurn: number | null;
    } | null;
  }): Promise<void>;
  voidGeniePreviewsForUser(userId: string): Promise<void>;
}

export function createDrizzleRepository(db: AppDb): DrizzleAppRepository {
  const anyDb = db as any;
  const baseTx = buildCoreTx(anyDb);

  return {
    ...baseTx,

    async withTransaction<T>(fn: (tx: CoreTx) => Promise<T>): Promise<T> {
      return anyDb.transaction(async (trx: any) => fn(buildCoreTx(trx)));
    },

    async listRestaurants() {
      const rows = await anyDb.select().from(restaurants);
      return rows.map(mapRestaurant);
    },

    async listDishesByRestaurant(restaurantId) {
      const rows = await anyDb
        .select()
        .from(dishes)
        .where(eq(dishes.restaurantId, restaurantId));
      return rows.map(mapDish);
    },

    async listAllDishes() {
      const rows = await anyDb.select().from(dishes);
      return rows.map(mapDish);
    },

    async listOrdersByUser(userId) {
      const orderRows = await anyDb
        .select()
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.placedAt));
      if (orderRows.length === 0) return [];
      const orderIds = orderRows.map((o: typeof orders.$inferSelect) => o.id);
      const itemRows = await anyDb
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds));
      const itemsByOrder = new Map<string, OrderItemRecord[]>();
      for (const i of itemRows as Array<typeof orderItems.$inferSelect>) {
        const list = itemsByOrder.get(i.orderId) ?? [];
        list.push({
          dishId: i.dishId,
          dishNameSnapshot: i.dishNameSnapshot,
          vegTypeSnapshot: i.vegTypeSnapshot,
          unitPricePaise: i.unitPricePaise,
          quantity: i.quantity,
          lineTotalPaise: i.lineTotalPaise,
        });
        itemsByOrder.set(i.orderId, list);
      }
      return orderRows.map((row: typeof orders.$inferSelect) =>
        mapOrder(row, itemsByOrder.get(row.id) ?? []),
      );
    },

    async createUserWithProfile(user, profile, now) {
      await anyDb.transaction(async (trx: any) => {
        await trx.insert(users).values({
          id: user.id,
          email: user.email,
          passwordHash: user.passwordHash,
          name: user.name,
          isEvalUser: user.isEvalUser,
          createdAt: now,
        });
        await trx.insert(profiles).values({
          userId: profile.userId,
          city: profile.city,
          addressLine: profile.addressLine,
          lat: profile.lat,
          lng: profile.lng,
          diet: profile.diet,
          allergens: profile.allergens,
          defaultBudgetPaise: profile.defaultBudgetPaise,
          updatedAt: now,
        });
      });
      return {
        user: { ...user, createdAt: now },
        profile: { ...profile, updatedAt: now },
      };
    },

    async getUserByEmail(email) {
      const [row] = await anyDb
        .select()
        .from(users)
        .where(eq(users.email, email.toLowerCase()));
      return row ?? null;
    },

    async getUserById(userId) {
      const [row] = await anyDb.select().from(users).where(eq(users.id, userId));
      return row ?? null;
    },

    async updateUserName(userId, name) {
      await anyDb.update(users).set({ name }).where(eq(users.id, userId));
    },

    async upsertProfile(profile) {
      await anyDb
        .update(profiles)
        .set({
          city: profile.city,
          addressLine: profile.addressLine,
          lat: profile.lat,
          lng: profile.lng,
          diet: profile.diet,
          allergens: profile.allergens,
          defaultBudgetPaise: profile.defaultBudgetPaise,
          updatedAt: profile.updatedAt,
        })
        .where(eq(profiles.userId, profile.userId));
      return profile;
    },

    async createAuthToken(token) {
      await anyDb.insert(authTokens).values({
        id: token.id,
        userId: token.userId,
        tokenHash: token.tokenHash,
        kind: token.kind,
        expiresAt: token.expiresAt,
        revokedAt: token.revokedAt,
      });
    },

    async getActiveAuthTokenByHash(tokenHash, now) {
      const [row] = await anyDb
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, tokenHash),
            isNull(authTokens.revokedAt),
            gt(authTokens.expiresAt, now),
          ),
        );
      if (!row) return null;
      return {
        id: row.id,
        userId: row.userId,
        tokenHash: row.tokenHash,
        kind: row.kind as 'session' | 'eval',
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt ?? null,
      };
    },

    async revokeAuthTokenByHash(tokenHash, now) {
      await anyDb
        .update(authTokens)
        .set({ revokedAt: now })
        .where(eq(authTokens.tokenHash, tokenHash));
    },

    async getGenieState(userId, conversationId) {
      const [row] = await anyDb
        .select()
        .from(genieStates)
        .where(
          and(
            eq(genieStates.userId, userId),
            eq(genieStates.conversationId, conversationId),
          ),
        );
      if (!row) return null;
      return {
        userId: row.userId,
        conversationId: row.conversationId,
        currentTurn: row.currentTurn,
        pendingPreview:
          row.pendingConfirmationId &&
          row.pendingTotalPaise !== null &&
          row.pendingShownAtTurn !== null
            ? {
                confirmationId: row.pendingConfirmationId,
                totalPaise: row.pendingTotalPaise,
                requiresHighValueConfirmation: Boolean(row.pendingRequiresHighValue),
                shownAtTurn: row.pendingShownAtTurn,
                firstConfirmAtTurn: row.pendingFirstConfirmAtTurn ?? null,
              }
            : null,
      };
    },

    async saveGenieState(state) {
      const p = state.pendingPreview;
      await anyDb
        .insert(genieStates)
        .values({
          userId: state.userId,
          conversationId: state.conversationId,
          currentTurn: state.currentTurn,
          pendingConfirmationId: p?.confirmationId ?? null,
          pendingTotalPaise: p?.totalPaise ?? null,
          pendingRequiresHighValue: p?.requiresHighValueConfirmation ?? null,
          pendingShownAtTurn: p?.shownAtTurn ?? null,
          pendingFirstConfirmAtTurn: p?.firstConfirmAtTurn ?? null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [genieStates.userId, genieStates.conversationId],
          set: {
            currentTurn: state.currentTurn,
            pendingConfirmationId: p?.confirmationId ?? null,
            pendingTotalPaise: p?.totalPaise ?? null,
            pendingRequiresHighValue: p?.requiresHighValueConfirmation ?? null,
            pendingShownAtTurn: p?.shownAtTurn ?? null,
            pendingFirstConfirmAtTurn: p?.firstConfirmAtTurn ?? null,
            updatedAt: new Date(),
          },
        });
    },

    async voidGeniePreviewsForUser(userId) {
      await anyDb
        .update(genieStates)
        .set({
          pendingConfirmationId: null,
          pendingTotalPaise: null,
          pendingRequiresHighValue: null,
          pendingShownAtTurn: null,
          pendingFirstConfirmAtTurn: null,
          updatedAt: new Date(),
        })
        .where(eq(genieStates.userId, userId));
    },
  };
}
