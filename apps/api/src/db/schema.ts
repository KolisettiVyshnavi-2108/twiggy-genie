import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  isEvalUser: boolean('is_eval_user').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userProfiles = pgTable('user_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  city: text('city').notNull(),
  addressLine: text('address_line').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  diet: text('diet').notNull().default('nonveg'),
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
  defaultBudgetPaise: integer('default_budget_paise'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authTokens = pgTable('auth_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  kind: text('kind').notNull(), // 'session' | 'eval'
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  cuisine: text('cuisine').notNull(),
  description: text('description').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  rating: doublePrecision('rating').notNull(),
  openHours: text('open_hours').notNull(),
  isOpen: boolean('is_open').notNull(),
  priceBand: integer('price_band').notNull(),
});

export const dishes = pgTable('dishes', {
  id: text('id').primaryKey(),
  restaurantId: text('restaurant_id')
    .notNull()
    .references(() => restaurants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  // Intentionally nullable so missing safety metadata triggers fail-closed refusal
  vegType: text('veg_type'),
  jainFriendly: boolean('jain_friendly'),
  spiceLevel: integer('spice_level').notNull(),
  allergens: jsonb('allergens').$type<string[] | null>(),
  pricePaise: integer('price_paise').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  rating: doublePrecision('rating').notNull(),
});

export const carts = pgTable('carts', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').references(() => restaurants.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  'cart_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('cart_items_user_dish_idx').on(table.userId, table.dishId),
  ],
);

export const orderConfirmations = pgTable('order_confirmations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id')
    .notNull()
    .references(() => restaurants.id),
  cartHash: text('cart_hash').notNull(),
  subtotalPaise: integer('subtotal_paise').notNull(),
  deliveryFeePaise: integer('delivery_fee_paise').notNull(),
  taxesPaise: integer('taxes_paise').notNull(),
  totalPaise: integer('total_paise').notNull(),
  budgetLimitPaise: integer('budget_limit_paise'),
  requiresHighValueConfirmation: boolean('requires_high_value_confirmation').notNull().default(false),
  deliveryAddressLine: text('delivery_address_line').notNull(),
  deliveryLat: doublePrecision('delivery_lat').notNull(),
  deliveryLng: doublePrecision('delivery_lng').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id')
    .notNull()
    .references(() => restaurants.id),
  restaurantNameSnapshot: text('restaurant_name_snapshot').notNull(),
  confirmationId: text('confirmation_id')
    .notNull()
    .unique()
    .references(() => orderConfirmations.id),
  subtotalPaise: integer('subtotal_paise').notNull(),
  deliveryFeePaise: integer('delivery_fee_paise').notNull(),
  taxesPaise: integer('taxes_paise').notNull(),
  totalPaise: integer('total_paise').notNull(),
  deliveryAddressLine: text('delivery_address_line').notNull(),
  deliveryLat: doublePrecision('delivery_lat').notNull(),
  deliveryLng: doublePrecision('delivery_lng').notNull(),
  etaMinutes: integer('eta_minutes').notNull(),
  placedAt: timestamp('placed_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull(),
  preparingAt: timestamp('preparing_at', { withTimezone: true }).notNull(),
  outForDeliveryAt: timestamp('out_for_delivery_at', { withTimezone: true }).notNull(),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
});

export const orderItems = pgTable('order_items', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  dishId: text('dish_id').notNull(),
  dishNameSnapshot: text('dish_name_snapshot').notNull(),
  vegTypeSnapshot: text('veg_type_snapshot').notNull(),
  unitPricePaise: integer('unit_price_paise').notNull(),
  quantity: integer('quantity').notNull(),
  lineTotalPaise: integer('line_total_paise').notNull(),
});

export const genieStates = pgTable('genie_states', {
  key: text('key').primaryKey(), // `${userId}::${conversationId}`
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').notNull(),
  currentTurn: integer('current_turn').notNull().default(0),
  lastPreviewTurn: integer('last_preview_turn'),
  lastPreviewConfirmationId: text('last_preview_confirmation_id'),
  lastPreviewCartHash: text('last_preview_cart_hash'),
  lastPreviewRequiresHighValue: boolean('last_preview_requires_high_value').notNull().default(false),
  lastPreviewTotalPaise: integer('last_preview_total_paise'),
  firstConfirmAtTurn: integer('first_confirm_at_turn'),
  lastCartChangeTurn: integer('last_cart_change_turn').notNull().default(-1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
