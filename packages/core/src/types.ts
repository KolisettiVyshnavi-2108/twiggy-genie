import type { City, Diet, DishVegType, OrderStatus } from '@twiggy/shared';
import type { PricingBreakdown } from './pricing.js';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  isEvalUser: boolean;
  createdAt: Date;
}

export interface UserProfileRecord {
  userId: string;
  city: City;
  addressLine: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudgetPaise: number | null;
  updatedAt: Date;
}

export interface AuthTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  kind: 'session' | 'eval';
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface DishRecord {
  id: string;
  restaurantId: string;
  name: string;
  vegType: DishVegType | string | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  pricePaise: number;
  prepMinutes: number;
  rating: number;
}

export interface CartRecord {
  userId: string;
  restaurantId: string | null;
  updatedAt: Date;
}

export interface CartItemRecord {
  id: string;
  userId: string;
  restaurantId: string;
  dishId: string;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CartItemView {
  dishId: string;
  name: string;
  vegType: string | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  unitPricePaise: number;
  quantity: number;
  lineTotalPaise: number;
  prepMinutes: number;
}

export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpenNow: boolean | null;
  items: CartItemView[];
  totalItemCount: number;
  pricing: PricingBreakdown;
  etaMinutes: number | null;
}

export interface OrderConfirmationRecord {
  id: string;
  userId: string;
  restaurantId: string;
  cartHash: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
  budgetLimitPaise: number | null;
  requiresHighValueConfirmation: boolean;
  deliveryAddressLine: string;
  deliveryLat: number;
  deliveryLng: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  dishId: string;
  dishNameSnapshot: string;
  vegTypeSnapshot: string;
  unitPricePaise: number;
  quantity: number;
  lineTotalPaise: number;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantNameSnapshot: string;
  confirmationId: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
  deliveryAddressLine: string;
  deliveryLat: number;
  deliveryLng: number;
  etaMinutes: number;
  placedAt: Date;
  acceptedAt: Date;
  preparingAt: Date;
  outForDeliveryAt: Date;
  deliveredAt: Date;
  cancelledAt: Date | null;
  cancelReason: string | null;
}

export interface OrderView extends OrderRecord {
  status: OrderStatus;
  canCancel: boolean;
  items: OrderItemRecord[];
  milestones: {
    PLACED: string;
    ACCEPTED: string;
    PREPARING: string;
    OUT_FOR_DELIVERY: string;
    DELIVERED: string;
    CANCELLED: string | null;
  };
}

export interface UsualOrderSummary {
  restaurantId: string;
  restaurantName: string;
  orderCount: number;
  lastOrderedAt: string;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    unitPricePaise: number;
  }>;
  suggestionText: string;
}

export interface LifecycleTimings {
  acceptedAfterMs: number;
  preparingAfterMs: number;
  outForDeliveryAfterMs: number;
  deliveredAfterMs: number;
}

export interface GenieGateState {
  currentTurn: number;
  lastPreviewTurn: number | null;
  lastPreviewConfirmationId: string | null;
  lastPreviewCartHash: string | null;
  lastPreviewRequiresHighValue: boolean;
  lastPreviewTotalPaise: number | null;
  firstConfirmAtTurn: number | null;
  lastCartChangeTurn: number;
}

export interface PlaceOrderAtomicInput {
  confirmationId: string;
  userId: string;
  now: Date;
  newOrder: Omit<OrderRecord, 'cancelledAt' | 'cancelReason'>;
  newItems: Omit<OrderItemRecord, 'id'>[];
  validateInTx: (confirmation: OrderConfirmationRecord) => Promise<void>;
}

export interface AppRepository {
  // Auth & Users
  createUserWithProfile(
    user: Omit<UserRecord, 'createdAt'>,
    profile: Omit<UserProfileRecord, 'updatedAt'>,
    now: Date,
  ): Promise<{ user: UserRecord; profile: UserProfileRecord }>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  getProfile(userId: string): Promise<UserProfileRecord | null>;
  updateProfile(
    userId: string,
    patch: Partial<Omit<UserProfileRecord, 'userId' | 'updatedAt'>>,
    now: Date,
  ): Promise<UserProfileRecord>;
  createAuthToken(token: Omit<AuthTokenRecord, 'createdAt'>): Promise<AuthTokenRecord>;
  findValidAuthToken(tokenHash: string, now: Date): Promise<AuthTokenRecord | null>;
  revokeAuthToken(tokenHash: string, now: Date): Promise<void>;

  // Catalog
  listRestaurants(): Promise<RestaurantRecord[]>;
  getRestaurantById(restaurantId: string): Promise<RestaurantRecord | null>;
  listAllDishes(): Promise<DishRecord[]>;
  listDishesByRestaurant(restaurantId: string): Promise<DishRecord[]>;
  getDishById(dishId: string): Promise<DishRecord | null>;

  // Cart
  getCart(userId: string): Promise<{ cart: CartRecord | null; items: CartItemRecord[] }>;
  setCartItem(
    userId: string,
    restaurantId: string,
    dishId: string,
    quantity: number,
    replaceCart: boolean,
    now: Date,
  ): Promise<void>;
  clearCart(userId: string, now: Date): Promise<void>;

  // Confirmations & Orders
  createConfirmation(
    confirmation: Omit<OrderConfirmationRecord, 'consumedAt' | 'createdAt'>,
  ): Promise<OrderConfirmationRecord>;
  getConfirmationById(confirmationId: string): Promise<OrderConfirmationRecord | null>;
  invalidatePendingConfirmations(userId: string, now: Date): Promise<void>;
  placeOrderAtomic(input: PlaceOrderAtomicInput): Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;
  listOrdersByUser(userId: string): Promise<Array<{ order: OrderRecord; items: OrderItemRecord[] }>>;
  getOrderById(orderId: string): Promise<{ order: OrderRecord; items: OrderItemRecord[] } | null>;
  cancelOrder(orderId: string, userId: string, now: Date, reason: string | null): Promise<OrderRecord>;

  // Durable Genie gate state (Rules 7 & 8)
  getGenieState(userId: string, conversationId: string): Promise<GenieGateState | null>;
  upsertGenieState(
    userId: string,
    conversationId: string,
    state: GenieGateState,
    now: Date,
  ): Promise<void>;
  voidGeniePendingConfirmations(userId: string, now: Date): Promise<void>;
}
