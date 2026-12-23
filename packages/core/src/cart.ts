import { MAX_ITEM_QUANTITY } from '@twiggy/shared';
import { AppError } from './errors.js';
import {
  assertDishSafe,
  assertRestaurantOpen,
  isRestaurantOpenAt,
  mergeAllergens,
} from './guardrails.js';
import { computeCartPricing, computeEtaMinutes, haversineKm } from './pricing.js';
import type { AppRepository, CartItemView, CartView, UserProfileRecord } from './types.js';

export interface AddToCartInput {
  dishId: string;
  quantity: number;
  replaceCartIfDifferentRestaurant?: boolean;
  extraAllergens?: string[];
}

export interface AddToCartResult {
  cart: CartView;
  restaurantSwitched: boolean;
  removedItems: Array<{ dishId: string; quantity: number }>;
}

async function getProfileOrThrow(repo: AppRepository, userId: string): Promise<UserProfileRecord> {
  const profile = await repo.getProfile(userId);
  if (!profile) {
    throw new AppError(
      'NOT_FOUND',
      'User profile not found.',
      'Sign in again or mint a fresh eval token.',
      404,
    );
  }
  return profile;
}

export async function buildCartView(
  repo: AppRepository,
  userId: string,
  now: Date,
): Promise<CartView> {
  const [{ cart, items }, profile] = await Promise.all([
    repo.getCart(userId),
    getProfileOrThrow(repo, userId),
  ]);

  if (!cart || !cart.restaurantId || items.length === 0) {
    return {
      restaurantId: null,
      restaurantName: null,
      restaurantIsOpenNow: null,
      items: [],
      totalItemCount: 0,
      pricing: computeCartPricing([]),
      etaMinutes: null,
    };
  }

  const restaurant = await repo.getRestaurantById(cart.restaurantId);
  const dishViews: CartItemView[] = [];
  let maxPrep = 0;

  for (const item of items) {
    const dish = await repo.getDishById(item.dishId);
    if (!dish) continue;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    dishViews.push({
      dishId: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      unitPricePaise: dish.pricePaise,
      quantity: item.quantity,
      lineTotalPaise: dish.pricePaise * item.quantity,
      prepMinutes: dish.prepMinutes,
    });
  }

  const pricing = computeCartPricing(dishViews);
  const totalItemCount = dishViews.reduce((sum, i) => sum + i.quantity, 0);
  const distanceKm = restaurant
    ? haversineKm(profile.lat, profile.lng, restaurant.lat, restaurant.lng)
    : 0;

  return {
    restaurantId: restaurant?.id ?? cart.restaurantId,
    restaurantName: restaurant?.name ?? null,
    restaurantIsOpenNow: restaurant ? isRestaurantOpenAt(restaurant, now) : false,
    items: dishViews,
    totalItemCount,
    pricing,
    etaMinutes: restaurant && dishViews.length > 0 ? computeEtaMinutes(maxPrep, distanceKm) : null,
  };
}

export async function addItemToCart(
  repo: AppRepository,
  userId: string,
  input: AddToCartInput,
  now: Date,
): Promise<AddToCartResult> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_ITEM_QUANTITY) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}.`,
      'Pass a valid quantity between 1 and 50.',
      400,
    );
  }

  const profile = await getProfileOrThrow(repo, userId);
  const dish = await repo.getDishById(input.dishId);
  if (!dish) {
    throw new AppError(
      'NOT_FOUND',
      `Dish "${input.dishId}" was not found.`,
      'Call get_menu to get valid dish IDs (e.g., D0001).',
      404,
    );
  }

  const restaurant = await repo.getRestaurantById(dish.restaurantId);
  if (!restaurant) {
    throw new AppError('NOT_FOUND', 'Restaurant for this dish was not found.', 'Search for another dish.', 404);
  }

  // Rule 10: closed restaurant check
  assertRestaurantOpen(restaurant, now);

  // Rule 5: fail-closed diet + allergen check (union with profile allergens)
  const effectiveAllergens = mergeAllergens(profile.allergens, input.extraAllergens);
  assertDishSafe(dish, profile.diet, effectiveAllergens);

  // Single-restaurant cart enforcement
  const current = await repo.getCart(userId);
  const existingFromOther =
    current.cart?.restaurantId &&
    current.cart.restaurantId !== restaurant.id &&
    current.items.length > 0;

  let restaurantSwitched = false;
  let removedItems: Array<{ dishId: string; quantity: number }> = [];

  if (existingFromOther) {
    if (!input.replaceCartIfDifferentRestaurant) {
      throw new AppError(
        'DIFFERENT_RESTAURANT',
        `Your cart already contains items from ${current.cart!.restaurantId}.`,
        'Confirm replacing the cart and retry with replaceCartIfDifferentRestaurant: true.',
        409,
      );
    }
    restaurantSwitched = true;
    removedItems = current.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }));
  }

  const existingLine = existingFromOther
    ? undefined
    : current.items.find((i) => i.dishId === dish.id);
  const newQty = (existingLine?.quantity ?? 0) + input.quantity;
  if (newQty > MAX_ITEM_QUANTITY) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Cannot exceed ${MAX_ITEM_QUANTITY} units of "${dish.name}".`,
      'Reduce the quantity and try again.',
      400,
    );
  }

  await repo.setCartItem(userId, restaurant.id, dish.id, newQty, Boolean(existingFromOther), now);
  // Any cart mutation immediately voids pending confirmations (Rules 6 & 8)
  await repo.invalidatePendingConfirmations(userId, now);
  await repo.voidGeniePendingConfirmations(userId, now);

  const cart = await buildCartView(repo, userId, now);
  return { cart, restaurantSwitched, removedItems };
}

export async function updateCartItemQuantity(
  repo: AppRepository,
  userId: string,
  dishId: string,
  quantity: number,
  extraAllergens: string[] | undefined,
  now: Date,
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_ITEM_QUANTITY) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Quantity must be an integer between 0 and ${MAX_ITEM_QUANTITY}.`,
      'Pass 0 to remove an item or 1–50 to update.',
      400,
    );
  }

  const current = await repo.getCart(userId);
  const existing = current.items.find((i) => i.dishId === dishId);
  if (!existing) {
    throw new AppError(
      'NOT_FOUND',
      `Dish "${dishId}" is not currently in your cart.`,
      'Call view_cart to see items currently in your cart.',
      404,
    );
  }

  if (quantity > 0) {
    const profile = await getProfileOrThrow(repo, userId);
    const dish = await repo.getDishById(dishId);
    if (!dish) {
      throw new AppError('NOT_FOUND', `Dish "${dishId}" not found.`, 'Remove this item from the cart.', 404);
    }
    const restaurant = await repo.getRestaurantById(dish.restaurantId);
    if (!restaurant) {
      throw new AppError('NOT_FOUND', 'Restaurant not found.', 'Clear cart and try again.', 404);
    }
    assertRestaurantOpen(restaurant, now);
    const effectiveAllergens = mergeAllergens(profile.allergens, extraAllergens);
    assertDishSafe(dish, profile.diet, effectiveAllergens);
    await repo.setCartItem(userId, restaurant.id, dish.id, quantity, false, now);
  } else {
    await repo.setCartItem(userId, existing.restaurantId, dishId, 0, false, now);
  }

  await repo.invalidatePendingConfirmations(userId, now);
  await repo.voidGeniePendingConfirmations(userId, now);

  return buildCartView(repo, userId, now);
}

export async function clearCartForUser(
  repo: AppRepository,
  userId: string,
  now: Date,
): Promise<CartView> {
  await repo.clearCart(userId, now);
  await repo.invalidatePendingConfirmations(userId, now);
  await repo.voidGeniePendingConfirmations(userId, now);
  return buildCartView(repo, userId, now);
}
