import type { Diet, DishVegType, OrderStatus } from '@twiggy/shared';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  isEvalUser: boolean;
  createdAt: Date;
}

export interface ProfileRecord {
  userId: string;
  city: string;
  addressLine: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudgetPaise: number | null;
  updatedAt: Date;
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
  vegType: DishVegType | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  pricePaise: number;
  prepMinutes: number;
  rating: number;
}

export interface CartItemRecord {
  dishId: string;
  quantity: number;
}

export interface CartRecord {
  id: string;
  userId: string;
  restaurantId: string | null;
  items: CartItemRecord[];
  updatedAt: Date;
}

export interface OrderConfirmationRecord {
  id: string;
  userId: string;
  cartSnapshotHash: string;
  totalPaise: number;
  requiresHighValueConfirm: boolean;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface OrderItemRecord {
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
  deliveryAddressLine: string;
  deliveryLat: number;
  deliveryLng: number;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
  statusOverride: 'CANCELLED' | null;
  cancelReason: string | null;
  cancelledAt: Date | null;
  placedAt: Date;
  acceptedAt: Date;
  preparingAt: Date;
  outForDeliveryAt: Date;
  deliveredAt: Date;
  etaMinutes: number;
  items: OrderItemRecord[];
}

export interface OrderView extends OrderRecord {
  status: OrderStatus;
  canCancel: boolean;
  milestones: {
    PLACED: string;
    ACCEPTED: string;
    PREPARING: string;
    OUT_FOR_DELIVERY: string;
    DELIVERED: string;
    CANCELLED: string | null;
  };
}

export interface AuthTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  kind: 'session' | 'eval';
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface CoreTx {
  getProfile(userId: string): Promise<ProfileRecord | null>;
  getRestaurantById(restaurantId: string): Promise<RestaurantRecord | null>;
  getDishById(dishId: string): Promise<DishRecord | null>;
  getDishesByIds(dishIds: string[]): Promise<DishRecord[]>;
  getCart(userId: string): Promise<CartRecord | null>;
  ensureCart(userId: string): Promise<CartRecord>;
  setCartState(
    userId: string,
    restaurantId: string | null,
    items: CartItemRecord[],
    now: Date,
  ): Promise<CartRecord>;
  createConfirmation(record: OrderConfirmationRecord): Promise<OrderConfirmationRecord>;
  getConfirmationById(id: string): Promise<OrderConfirmationRecord | null>;
  tryConsumeConfirmation(id: string, userId: string, now: Date): Promise<OrderConfirmationRecord | null>;
  createOrder(record: OrderRecord): Promise<OrderRecord>;
  getOrderById(orderId: string): Promise<OrderRecord | null>;
  cancelOrderRow(orderId: string, userId: string, reason: string | null, now: Date): Promise<OrderRecord | null>;
}

export interface CoreRepository extends CoreTx {
  withTransaction<T>(fn: (tx: CoreTx) => Promise<T>): Promise<T>;
  listRestaurants(): Promise<RestaurantRecord[]>;
  listDishesByRestaurant(restaurantId: string): Promise<DishRecord[]>;
  listAllDishes(): Promise<DishRecord[]>;
  listOrdersByUser(userId: string): Promise<OrderRecord[]>;
}
