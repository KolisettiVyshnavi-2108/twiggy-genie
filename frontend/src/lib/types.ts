export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserSummary {
  id: string;
  email: string;
  full_name: string;
  is_eval_user: boolean;
  diet: DietType;
  allergens: string[];
  city: string;
  budget_inr: number | null;
  default_address: string | null;
}

export interface AuthResponse {
  token: string;
  user: UserSummary;
}

export interface ProfileResponse {
  user_id: string;
  email: string;
  full_name: string;
  diet: DietType;
  allergens: string[];
  city: string;
  budget_inr: number | null;
  default_address: string | null;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  raw_description_flagged: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number | null;
  estimated_eta_minutes: number | null;
}

export interface SearchResultItem {
  restaurant: RestaurantDTO;
  matching_safe_dishes: number;
  min_price_inr: number | null;
  best_eta_minutes: number | null;
}

export interface SearchResponse {
  results: SearchResultItem[];
  total: number;
}

export interface DishDTO {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  safe_for_profile: boolean;
  blocked_reasons: string[];
  estimated_eta_minutes: number | null;
}

export interface MenuResponse {
  restaurant: RestaurantDTO;
  dishes: DishDTO[];
  total_dishes: number;
}

export interface CartItemDTO {
  dish_id: string;
  dish_name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  quantity: number;
  unit_price_inr: number;
  line_total_inr: number;
}

export interface CartResponse {
  cart_id: string;
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  version: number;
  items: CartItemDTO[];
  item_count: number;
  subtotal_inr: number;
  delivery_fee_inr: number;
  taxes_inr: number;
  total_inr: number;
  estimated_eta_minutes: number | null;
}

export interface OrderPreviewResponse {
  confirmation_id: string;
  cart_version: number;
  expires_at: string;
  requires_high_value_ack: boolean;
  high_value_threshold_inr: number;
  cart: CartResponse;
  message: string;
}

export interface OrderItemDTO {
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price_inr: number;
  line_total_inr: number;
}

export interface OrderEventDTO {
  status: string;
  note: string;
  created_at: string;
}

export interface OrderResponse {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: "confirmed" | "preparing" | "out_for_delivery" | "delivered" | "cancelled" | string;
  subtotal_inr: number;
  delivery_fee_inr: number;
  taxes_inr: number;
  total_inr: number;
  eta_minutes: number;
  delivery_address: string;
  created_at: string;
  updated_at: string;
  items: OrderItemDTO[];
  events: OrderEventDTO[];
}

export interface ToolTraceItem {
  name: string;
  arguments: Record<string, unknown>;
  ok?: boolean;
  error?: string | null;
  result?: unknown;
}

export interface GenieMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces?: ToolTraceItem[];
  preview?: OrderPreviewResponse | null;
  order?: OrderResponse | null;
  error?: string | null;
}
