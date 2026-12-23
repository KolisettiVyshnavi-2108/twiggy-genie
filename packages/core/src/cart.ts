import { MAX_ITEM_QUANTITY } from '@twiggy/shared';
import { computeEtaMinutes, isRestaurantOpenNow } from './catalog.js';
import { AppError } from './errors.js';
import { assertDishSafeForProfile, assertRestaurantOpen } from './guardrails.js';
import { computeOrderPricing, type PricingSummary } from './pricing.js';
import type { CoreRepository, CoreTx, DishRecord, ProfileRecord, RestaurantRecord } from './types.js';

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
  pricing: PricingSummary;
  etaMinutes: number | null;
}

export async function buildCartView(
  tx: CoreTx,
  userId: string,
  profile: ProfileRecord,
  now: Date,
): Promise<{
  view: CartView;
  restaurant: RestaurantRecord | null;
  dishesById: Map<string, DishRecord>;
}> {
  const cart = await tx.getCart(userId);
  if (!cart || !cart.restaurantId || cart.items.length === 0) {
    return {
      view: {
        restaurantId: null,
        restaurantName: null,
        restaurantIsOpenNow: null,
        items: [],
        totalItemCount: 0,
        pricing: computeOrderPricing([]),
        etaMinutes: null,
      },
      restaurant: null,
      dishesById: new Map(),
    };
  }

  const restaurant = await tx.getRestaurantById(cart.restaurantId);
  const dishes = await tx.getDishesByIds(cart.items.map((i) => i.dishId));
  const dishesById = new Map(dishes.map((d) => [d.id, d]));

  const itemViews: CartItemView[] = [];
  let maxPrep = 0;
  let totalItemCount = 0;

  for (const ci of cart.items) {
    const dish = dishesById.get(ci.dishId);
    if (!dish) continue;
    const lineTotalPaise = dish.pricePaise * ci.quantity;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    totalItemCount += ci.quantity;
    itemViews.push({
      dishId: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      unitPricePaise: dish.pricePaise,
      quantity: ci.quantity,
      lineTotalPaise,
      prepMinutes: dish.prepMinutes,
    });
  }

  const pricing = computeOrderPricing(itemViews);
  const etaMinutes =
    restaurant && itemViews.length > 0
      ? computeEtaMinutes(maxPrep, restaurant, profile, totalItemCount).etaMinutes
      : null;

  return {
    view: {
      restaurantId: cart.restaurantId,
      restaurantName: restaurant?.name ?? null,
      restaurantIsOpenNow: restaurant ? isRestaurantOpenNow(restaurant, now) : false,
      items: itemViews,
      totalItemCount,
      pricing,
      etaMinutes,
    },
    restaurant,
    dishesById,
  };
}

export async function getCartForUser(repo: CoreRepository, userId: string, now: Date): Promise<CartView> {
  const profile = await repo.getProfile(userId);
  if (!profile) {
    throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again or create a profile.', 404);
  }
  const { view } = await buildCartView(repo, userId, profile, now);
  return view;
}

export async function addItemToCart(
  repo: CoreRepository,
  userId: string,
  input: {
    dishId: string;
    quantity: number;
    replaceCartIfDifferentRestaurant?: boolean;
    extraAllergens?: string[];
  },
  now: Date,
): Promise<{
  cart: CartView;
  restaurantSwitched: boolean;
  removedItems: Array<{ dishId: string; quantity: number }>;
}> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_ITEM_QUANTITY) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}.`,
      `Choose a quantity between 1 and ${MAX_ITEM_QUANTITY}.`,
      400,
    );
  }

  return repo.withTransaction(async (tx) => {
    const profile = await tx.getProfile(userId);
    if (!profile) {
      throw new AppError('NOT_FOUND', 'User profile not found.', 'Complete your profile first.', 404);
    }

    const dish = await tx.getDishById(input.dishId);
    if (!dish) {
      throw new AppError(
        'NOT_FOUND',
        `Dish "${input.dishId}" was not found.`,
        'Call get_menu to get valid dish IDs.',
        404,
      );
    }

    const restaurant = await tx.getRestaurantById(dish.restaurantId);
    if (!restaurant) {
      throw new AppError('NOT_FOUND', `Restaurant "${dish.restaurantId}" was not found.`, 'Pick another dish.', 404);
    }

    // Rule 10: closed restaurant cannot be added to
    assertRestaurantOpen(restaurant, now);

    // Rule 5: allergen + diet + missing safety data check on add_to_cart
    assertDishSafeForProfile(dish, profile, input.extraAllergens ?? []);

    const cart = await tx.ensureCart(userId);
    let restaurantSwitched = false;
    let removedItems: Array<{ dishId: string; quantity: number }> = [];
    let nextItems = [...cart.items];

    if (cart.restaurantId && cart.items.length > 0 && cart.restaurantId !== restaurant.id) {
      if (!input.replaceCartIfDifferentRestaurant) {
        const existingRest = await tx.getRestaurantById(cart.restaurantId);
        throw new AppError(
          'DIFFERENT_RESTAURANT_CART',
          `Your cart already has items from ${existingRest?.name ?? cart.restaurantId}.`,
          'Ask the user before replacing their cart, then retry with replaceCartIfDifferentRestaurant: true (or clear the cart first).',
          409,
        );
      }
      restaurantSwitched = true;
      removedItems = [...cart.items];
      nextItems = [];
    }

    const existing = nextItems.find((i) => i.dishId === dish.id);
    if (existing) {
      const updatedQty = existing.quantity + input.quantity;
      if (updatedQty > MAX_ITEM_QUANTITY) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Total quantity for "${dish.name}" cannot exceed ${MAX_ITEM_QUANTITY}.`,
          `Reduce the quantity to ${MAX_ITEM_QUANTITY} or fewer.`,
          400,
        );
      }
      nextItems = nextItems.map((i) => (i.dishId === dish.id ? { ...i, quantity: updatedQty } : i));
    } else {
      nextItems.push({ dishId: dish.id, quantity: input.quantity });
    }

    await tx.setCartState(userId, restaurant.id, nextItems, now);
    const { view } = await buildCartView(tx, userId, profile, now);
    return {
      cart: view,
      restaurantSwitched,
      removedItems,
    };
  });
}

export async function updateCartItemQuantity(
  repo: CoreRepository,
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
      `Choose a quantity between 0 and ${MAX_ITEM_QUANTITY}.`,
      400,
    );
  }

  return repo.withTransaction(async (tx) => {
    const profile = await tx.getProfile(userId);
    if (!profile) {
      throw new AppError('NOT_FOUND', 'User profile not found.', 'Complete your profile first.', 404);
    }

    const cart = await tx.getCart(userId);
    if (!cart || !cart.items.some((i) => i.dishId === dishId)) {
      throw new AppError(
        'NOT_FOUND',
        `Dish "${dishId}" is not in your cart.`,
        'Check your cart items and try again.',
        404,
      );
    }

    let nextItems;
    if (quantity === 0) {
      nextItems = cart.items.filter((i) => i.dishId !== dishId);
    } else {
      const dish = await tx.getDishById(dishId);
      if (!dish) {
        throw new AppError('NOT_FOUND', `Dish "${dishId}" was not found.`, 'Remove this item from your cart.', 404);
      }
      const rest = await tx.getRestaurantById(dish.restaurantId);
      if (!rest) {
        throw new AppError('NOT_FOUND', `Restaurant "${dish.restaurantId}" not found.`, 'Clear your cart.', 404);
      }
      assertRestaurantOpen(rest, now);
      assertDishSafeForProfile(dish, profile, extraAllergens ?? []);
      nextItems = cart.items.map((i) => (i.dishId === dishId ? { ...i, quantity } : i));
    }

    const nextRestId = nextItems.length === 0 ? null : cart.restaurantId;
    await tx.setCartState(userId, nextRestId, nextItems, now);
    const { view } = await buildCartView(tx, userId, profile, now);
    return view;
  });
}

export async function clearCart(repo: CoreRepository, userId: string, now: Date): Promise<CartView> {
  return repo.withTransaction(async (tx) => {
    const profile = await tx.getProfile(userId);
    if (!profile) {
      throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again.', 404);
    }
    await tx.setCartState(userId, null, [], now);
    const { view } = await buildCartView(tx, userId, profile, now);
    return view;
  });
}
