import { z } from 'zod';
import {
  CITIES,
  DIET_VALUES,
  DISH_VEG_TYPES,
  MAX_ITEM_QUANTITY,
  ORDER_STATUSES,
} from './constants.js';

export const CitySchema = z.enum(CITIES);
export const DietSchema = z.enum(DIET_VALUES);
export const DishVegTypeSchema = z.enum(DISH_VEG_TYPES);
export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export const AllergenListSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(20)
  .default([]);

export const CoordinatesSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const SignupInputSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(120),
  city: CitySchema.default('Bengaluru'),
  addressLine: z.string().trim().min(1).max(300).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: DietSchema.default('nonveg'),
  allergens: AllergenListSchema,
  defaultBudgetPaise: z.number().int().positive().max(100_000_000).nullable().optional(),
});

export const LoginInputSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(128),
});

export const UpdateProfileInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    city: CitySchema.optional(),
    addressLine: z.string().trim().min(1).max(300).optional(),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    diet: DietSchema.optional(),
    allergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    defaultBudgetPaise: z.number().int().positive().max(100_000_000).nullable().optional(),
    /** Optional convenience alias in integer/float rupees when sent by clients */
    defaultBudget: z.number().positive().max(1_000_000).nullable().optional(),
  })
  .strict();

export const EvalTokenInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    city: CitySchema.default('Bengaluru'),
    addressLine: z.string().trim().min(1).max(300).optional(),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    diet: DietSchema.default('nonveg'),
    allergens: AllergenListSchema,
    /** Budget in rupees (matches data/intents.json format) */
    budget: z.number().positive().max(1_000_000).optional(),
    /** Budget in integer paise (takes precedence over `budget` if both provided) */
    budgetPaise: z.number().int().positive().max(100_000_000).optional(),
  })
  .default({});

export const RestaurantSearchInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  city: z.string().trim().max(64).optional(),
  cuisine: z.string().trim().max(64).optional(),
  diet: DietSchema.optional(),
  excludeAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  maxEtaMinutes: z.number().int().min(1).max(240).optional(),
  maxDishPricePaise: z.number().int().min(1).max(10_000_000).optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  priceBand: z.number().int().min(1).max(4).optional(),
  minRating: z.number().min(0).max(5).optional(),
  openOnly: z.boolean().default(true),
  sortBy: z.enum(['rating', 'eta', 'price_band', 'name']).default('rating'),
  limit: z.number().int().min(1).max(50).default(20),
});

export const MenuFilterInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  diet: DietSchema.optional(),
  excludeAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  maxPricePaise: z.number().int().min(1).max(10_000_000).optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  safeOnly: z.boolean().default(false),
  sortBy: z.enum(['rating', 'price_asc', 'price_desc', 'prep_time', 'spice']).default('rating'),
});

export const AddToCartInputSchema = z.object({
  dishId: z.string().trim().min(1).max(32),
  quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY).default(1),
  replaceCartIfDifferentRestaurant: z.boolean().default(false),
  extraAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

export const UpdateCartItemInputSchema = z.object({
  quantity: z.number().int().min(0).max(MAX_ITEM_QUANTITY),
  extraAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

export const PreviewOrderInputSchema = z.object({
  budgetLimitPaise: z.number().int().positive().max(100_000_000).optional(),
  extraAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  /** If true, returns preview even when budgetLimitPaise or profile default budget is exceeded, while marking budgetCheck.exceeded=true */
  allowBudgetOverride: z.boolean().default(false),
});

export const PlaceOrderInputSchema = z.object({
  confirmationId: z.string().uuid(),
  highValueConfirmed: z.boolean().optional(),
  extraAllergens: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

export const CancelOrderInputSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});
