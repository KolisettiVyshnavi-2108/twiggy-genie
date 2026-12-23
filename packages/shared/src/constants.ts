export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type City = (typeof CITIES)[number];

export const CITY_DEFAULT_COORDS: Record<
  City,
  { addressLine: string; lat: number; lng: number }
> = {
  Bengaluru: {
    addressLine: 'MG Road, Bengaluru 560001',
    lat: 12.9716,
    lng: 77.5946,
  },
  Mumbai: {
    addressLine: 'Bandra West, Mumbai 400050',
    lat: 19.0596,
    lng: 72.8295,
  },
  Delhi: {
    addressLine: 'Connaught Place, New Delhi 110001',
    lat: 28.6315,
    lng: 77.2167,
  },
  Hyderabad: {
    addressLine: 'Jubilee Hills, Hyderabad 500033',
    lat: 17.4326,
    lng: 78.4071,
  },
  Chennai: {
    addressLine: 'T. Nagar, Chennai 600017',
    lat: 13.0418,
    lng: 80.2341,
  },
  Pune: {
    addressLine: 'Koregaon Park, Pune 411001',
    lat: 18.5362,
    lng: 73.894,
  },
};

export const DIET_VALUES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const DISH_VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
];

/** Flat delivery fee in integer paise (₹40). */
export const DELIVERY_FEE_PAISE = 4000;

/** GST rate applied to subtotal (5%). */
export const GST_RATE = 0.05;

/** Orders strictly above ₹2,000 require a second explicit confirmation. */
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000;

/** Confirmation IDs expire after 10 minutes. */
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

/** Maximum quantity per dish line item. */
export const MAX_ITEM_QUANTITY = 50;

/** Base travel overhead + per-km travel minutes for delivery ETA. */
export const TRAVEL_BASE_MINUTES = 5;
export const TRAVEL_MINUTES_PER_KM = 3;

export const DEFAULT_LIFECYCLE_TIMINGS = {
  acceptedAfterMs: 15_000,
  preparingAfterMs: 45_000,
  outForDeliveryAfterMs: 120_000,
  deliveredAfterMs: 240_000,
} as const;
