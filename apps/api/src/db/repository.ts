import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  AppError,
  type AppRepository,
  type AuthTokenRecord,
  type CartItemRecord,
  type CartRecord,
  type DishRecord,
  type GenieGateState,
  type OrderConfirmationRecord,
  type OrderItemRecord,
  type OrderRecord,
  type PlaceOrderAtomicInput,
  type RestaurantRecord,
  type UserProfileRecord,
  type UserRecord,
} from '@twiggy/core';
import type { City, Diet } from '@twiggy/shared';
import type { DrizzleDb } from './client.js';
import {
  authTokens,
  cartItems,
  carts,
  dishes,
  genieStates,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  userProfiles,
  users,
} from './schema.js';

function mapProfile(row: typeof userProfiles.$inferSelect): UserProfileRecord {
  return {
    userId: row.userId,
    city: row.city as City,
    addressLine: row.addressLine,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet as Diet,
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
    defaultBudgetPaise: row.defaultBudgetPaise ?? null,
    updatedAt: row.updatedAt,
  };
}

function mapDish(row: typeof dishes.$inferSelect): DishRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    vegType: row.vegType,
    jainFriendly: row.jainFriendly,
    spiceLevel: row.spiceLevel,
    allergens: row.allergens,
    pricePaise: row.pricePaise,
    prepMinutes: row.prepMinutes,
    rating: row.rating,
  };
}

function mapConfirmation(row: typeof orderConfirmations.$inferSelect): OrderConfirmationRecord {
  return {
    id: row.id,
    userId: row.userId,
    restaurantId: row.restaurantId,
    cartHash: row.cartHash,
    subtotalPaise: row.subtotalPaise,
    deliveryFeePaise: row.deliveryFeePaise,
    taxesPaise: row.taxesPaise,
    totalPaise: row.totalPaise,
    budgetLimitPaise: row.budgetLimitPaise ?? null,
    requiresHighValueConfirmation: row.requiresHighValueConfirmation,
    deliveryAddressLine: row.deliveryAddressLine,
    deliveryLat: row.deliveryLat,
    deliveryLng: row.deliveryLng,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt ?? null,
    createdAt: row.createdAt,
  };
}

function mapGenieState(row: typeof genieStates.$inferSelect): GenieGateState {
  return {
    currentTurn: row.currentTurn,
    lastPreviewTurn: row.lastPreviewTurn ?? null,
    lastPreviewConfirmationId: row.lastPreviewConfirmationId ?? null,
    lastPreviewCartHash: row.lastPreviewCartHash ?? null,
    lastPreviewRequiresHighValue: row.lastPreviewRequiresHighValue,
    lastPreviewTotalPaise: row.lastPreviewTotalPaise ?? null,
    firstConfirmAtTurn: row.firstConfirmAtTurn ?? null,
    lastCartChangeTurn: row.lastCartChangeTurn,
  };
}

export function createDrizzleRepository(db: DrizzleDb): AppRepository {
  return {
    async createUserWithProfile(user, profile, now) {
      return db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            ...user,
            createdAt: now,
          })
          .returning();
        const [p] = await tx
          .insert(userProfiles)
          .values({
            ...profile,
            updatedAt: now,
          })
          .returning();
        return {
          user: u as UserRecord,
          profile: mapProfile(p!),
        };
      });
    },

    async findUserByEmail(email) {
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()))
        .limit(1);
      return (row as UserRecord | undefined) ?? null;
    },

    async findUserById(userId) {
      const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      return (row as UserRecord | undefined) ?? null;
    },

    async getProfile(userId) {
      const [row] = await db
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);
      return row ? mapProfile(row) : null;
    },

    async updateProfile(userId, patch, now) {
      const [row] = await db
        .update(userProfiles)
        .set({ ...patch, updatedAt: now })
        .where(eq(userProfiles.userId, userId))
        .returning();
      if (!row) {
        throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again.', 404);
      }
      return mapProfile(row);
    },

    async createAuthToken(token) {
      const [row] = await db.insert(authTokens).values(token).returning();
      return row as AuthTokenRecord;
    },

    async findValidAuthToken(tokenHash, now) {
      const [row] = await db
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, tokenHash),
            isNull(authTokens.revokedAt),
            gt(authTokens.expiresAt, now),
          ),
        )
        .limit(1);
      return (row as AuthTokenRecord | undefined) ?? null;
    },

    async revokeAuthToken(tokenHash, now) {
      await db
        .update(authTokens)
        .set({ revokedAt: now })
        .where(eq(authTokens.tokenHash, tokenHash));
    },

    async listRestaurants() {
      const rows = await db.select().from(restaurants);
      return rows as RestaurantRecord[];
    },

    async getRestaurantById(restaurantId) {
      const [row] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId))
        .limit(1);
      return (row as RestaurantRecord | undefined) ?? null;
    },

    async listAllDishes() {
      const rows = await db.select().from(dishes);
      return rows.map(mapDish);
    },

    async listDishesByRestaurant(restaurantId) {
      const rows = await db
        .select()
        .from(dishes)
        .where(eq(dishes.restaurantId, restaurantId));
      return rows.map(mapDish);
    },

    async getDishById(dishId) {
      const [row] = await db.select().from(dishes).where(eq(dishes.id, dishId)).limit(1);
      return row ? mapDish(row) : null;
    },

    async getCart(userId) {
      const [cartRow] = await db
        .select()
        .from(carts)
        .where(eq(carts.userId, userId))
        .limit(1);
      const itemRows = await db
        .select()
        .from(cartItems)
        .where(eq(cartItems.userId, userId));
      return {
        cart: (cartRow as CartRecord | undefined) ?? null,
        items: itemRows as CartItemRecord[],
      };
    },

    async setCartItem(userId, restaurantId, dishId, quantity, replaceCart, now) {
      await db.transaction(async (tx) => {
        if (replaceCart) {
          await tx.delete(cartItems).where(eq(cartItems.userId, userId));
        }

        await tx
          .insert(carts)
          .values({ userId, restaurantId, updatedAt: now })
          .onConflictDoUpdate({
            target: carts.userId,
            set: { restaurantId, updatedAt: now },
          });

        if (quantity <= 0) {
          await tx
            .delete(cartItems)
            .where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId)));
        } else {
          await tx
            .insert(cartItems)
            .values({
              id: randomUUID(),
              userId,
              restaurantId,
              dishId,
              quantity,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [cartItems.userId, cartItems.dishId],
              set: { restaurantId, quantity, updatedAt: now },
            });
        }

        const remaining = await tx
          .select({ id: cartItems.id })
          .from(cartItems)
          .where(eq(cartItems.userId, userId))
          .limit(1);
        if (remaining.length === 0) {
          await tx
            .update(carts)
            .set({ restaurantId: null, updatedAt: now })
            .where(eq(carts.userId, userId));
        }
      });
    },

    async clearCart(userId, now) {
      await db.transaction(async (tx) => {
        await tx.delete(cartItems).where(eq(cartItems.userId, userId));
        await tx
          .insert(carts)
          .values({ userId, restaurantId: null, updatedAt: now })
          .onConflictDoUpdate({
            target: carts.userId,
            set: { restaurantId: null, updatedAt: now },
          });
      });
    },

    async createConfirmation(confirmation) {
      const [row] = await db
        .insert(orderConfirmations)
        .values({
          ...confirmation,
          consumedAt: null,
        })
        .returning();
      return mapConfirmation(row!);
    },

    async getConfirmationById(confirmationId) {
      const [row] = await db
        .select()
        .from(orderConfirmations)
        .where(eq(orderConfirmations.id, confirmationId))
        .limit(1);
      return row ? mapConfirmation(row) : null;
    },

    async invalidatePendingConfirmations(userId, now) {
      await db
        .update(orderConfirmations)
        .set({ expiresAt: new Date(now.getTime() - 1000) })
        .where(
          and(
            eq(orderConfirmations.userId, userId),
            isNull(orderConfirmations.consumedAt),
            gt(orderConfirmations.expiresAt, now),
          ),
        );
    },

    async placeOrderAtomic(input: PlaceOrderAtomicInput) {
      return db.transaction(async (tx) => {
        const [confRow] = await tx
          .select()
          .from(orderConfirmations)
          .where(eq(orderConfirmations.id, input.confirmationId))
          .limit(1);

        if (!confRow) {
          throw new AppError(
            'CONFIRMATION_INVALID',
            'Confirmation ID was not found.',
            'Call preview_order to generate a valid confirmation ID.',
            404,
          );
        }

        const confirmation = mapConfirmation(confRow);
        await input.validateInTx(confirmation);

        // Single-use atomic conditional UPDATE prevents race-condition double orders
        const [consumed] = await tx
          .update(orderConfirmations)
          .set({ consumedAt: input.now })
          .where(
            and(
              eq(orderConfirmations.id, input.confirmationId),
              eq(orderConfirmations.userId, input.userId),
              isNull(orderConfirmations.consumedAt),
              gt(orderConfirmations.expiresAt, input.now),
            ),
          )
          .returning();

        if (!consumed) {
          throw new AppError(
            'CONFIRMATION_USED',
            'This confirmation ID was already consumed or expired.',
            'Call preview_order to generate a fresh confirmation ID.',
            409,
          );
        }

        const [orderRow] = await tx
          .insert(orders)
          .values({
            ...input.newOrder,
            cancelledAt: null,
            cancelReason: null,
          })
          .returning();

        const insertedItems: OrderItemRecord[] = [];
        for (const item of input.newItems) {
          const [itemRow] = await tx
            .insert(orderItems)
            .values({
              id: randomUUID(),
              ...item,
            })
            .returning();
          insertedItems.push(itemRow as OrderItemRecord);
        }

        // Empty the user's cart inside the same transaction
        await tx.delete(cartItems).where(eq(cartItems.userId, input.userId));
        await tx
          .update(carts)
          .set({ restaurantId: null, updatedAt: input.now })
          .where(eq(carts.userId, input.userId));

        return {
          order: orderRow as OrderRecord,
          items: insertedItems,
        };
      });
    },

    async listOrdersByUser(userId) {
      const orderRows = await db
        .select()
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.placedAt));

      const results: Array<{ order: OrderRecord; items: OrderItemRecord[] }> = [];
      for (const order of orderRows) {
        const items = await db
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));
        results.push({ order: order as OrderRecord, items: items as OrderItemRecord[] });
      }
      return results;
    },

    async getOrderById(orderId) {
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) return null;
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      return { order: order as OrderRecord, items: items as OrderItemRecord[] };
    },

    async cancelOrder(orderId, userId, now, reason) {
      const [updated] = await db
        .update(orders)
        .set({ cancelledAt: now, cancelReason: reason })
        .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
        .returning();
      if (!updated) {
        throw new AppError('NOT_FOUND', 'Order not found.', 'Check the order ID.', 404);
      }
      return updated as OrderRecord;
    },

    async getGenieState(userId, conversationId) {
      const key = `${userId}::${conversationId}`;
      const [row] = await db
        .select()
        .from(genieStates)
        .where(eq(genieStates.key, key))
        .limit(1);
      return row ? mapGenieState(row) : null;
    },

    async upsertGenieState(userId, conversationId, state, now) {
      const key = `${userId}::${conversationId}`;
      await db
        .insert(genieStates)
        .values({
          key,
          userId,
          conversationId,
          ...state,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: genieStates.key,
          set: {
            ...state,
            updatedAt: now,
          },
        });
    },

    async voidGeniePendingConfirmations(userId, now) {
      await db
        .update(genieStates)
        .set({
          lastPreviewTurn: null,
          lastPreviewConfirmationId: null,
          lastPreviewCartHash: null,
          lastPreviewRequiresHighValue: false,
          lastPreviewTotalPaise: null,
          firstConfirmAtTurn: null,
          lastCartChangeTurn: sql`${genieStates.currentTurn}`,
          updatedAt: now,
        })
        .where(eq(genieStates.userId, userId));
    },
  };
}
