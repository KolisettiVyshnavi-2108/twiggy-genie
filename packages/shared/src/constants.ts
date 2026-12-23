export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type City = (typeof CITIES)[number];

export const CITY_DEFAULT_COORDS: Record<City, { lat: number; lng: number; addressLine: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, addressLine: 'MG Road, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, addressLine: 'Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, addressLine: 'Connaught Place, New Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, addressLine: 'Banjara Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, addressLine: 'T. Nagar, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, addressLine: 'Shivajinagar, Pune' },
};

export const DIET_VALUES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const DISH_VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const KNOWN_ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;
export type KnownAllergen = (typeof KNOWN_ALLERGENS)[number];

export const ALLERGEN_ALIASES: Record<string, KnownAllergen> = {
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  paneer: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
};

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000.00
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DELIVERY_FEE_PAISE = 4_000; // ₹40.00
export const TAX_RATE_BPS = 500; // 5% GST
export const MAX_ITEM_QUANTITY = 50;
export const TIMEZONE_IST = 'Asia/Kolkata';
