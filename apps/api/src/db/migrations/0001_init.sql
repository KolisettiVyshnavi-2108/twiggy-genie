CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  is_eval_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city text NOT NULL,
  address_line text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  diet text NOT NULL DEFAULT 'nonveg',
  allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_budget_paise integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  kind text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  description text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating double precision NOT NULL,
  open_hours text NOT NULL,
  is_open boolean NOT NULL,
  price_band integer NOT NULL
);

CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  veg_type text,
  jain_friendly boolean,
  spice_level integer NOT NULL,
  allergens jsonb,
  price_paise integer NOT NULL,
  prep_minutes integer NOT NULL,
  rating double precision NOT NULL
);

CREATE INDEX IF NOT EXISTS dishes_restaurant_id_idx ON dishes(restaurant_id);

CREATE TABLE IF NOT EXISTS carts (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS cart_items_user_dish_idx ON cart_items(user_id, dish_id);

CREATE TABLE IF NOT EXISTS order_confirmations (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  cart_hash text NOT NULL,
  subtotal_paise integer NOT NULL,
  delivery_fee_paise integer NOT NULL,
  taxes_paise integer NOT NULL,
  total_paise integer NOT NULL,
  budget_limit_paise integer,
  requires_high_value_confirmation boolean NOT NULL DEFAULT false,
  delivery_address_line text NOT NULL,
  delivery_lat double precision NOT NULL,
  delivery_lng double precision NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  restaurant_name_snapshot text NOT NULL,
  confirmation_id text NOT NULL UNIQUE REFERENCES order_confirmations(id),
  subtotal_paise integer NOT NULL,
  delivery_fee_paise integer NOT NULL,
  taxes_paise integer NOT NULL,
  total_paise integer NOT NULL,
  delivery_address_line text NOT NULL,
  delivery_lat double precision NOT NULL,
  delivery_lng double precision NOT NULL,
  eta_minutes integer NOT NULL,
  placed_at timestamptz NOT NULL,
  accepted_at timestamptz NOT NULL,
  preparing_at timestamptz NOT NULL,
  out_for_delivery_at timestamptz NOT NULL,
  delivered_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  cancel_reason text
);

CREATE INDEX IF NOT EXISTS orders_user_id_idx ON orders(user_id);

CREATE TABLE IF NOT EXISTS order_items (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id text NOT NULL,
  dish_name_snapshot text NOT NULL,
  veg_type_snapshot text NOT NULL,
  unit_price_paise integer NOT NULL,
  quantity integer NOT NULL,
  line_total_paise integer NOT NULL
);

CREATE TABLE IF NOT EXISTS genie_states (
  key text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id text NOT NULL,
  current_turn integer NOT NULL DEFAULT 0,
  last_preview_turn integer,
  last_preview_confirmation_id text,
  last_preview_cart_hash text,
  last_preview_requires_high_value boolean NOT NULL DEFAULT false,
  last_preview_total_paise integer,
  first_confirm_at_turn integer,
  last_cart_change_turn integer NOT NULL DEFAULT -1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS genie_states_user_id_idx ON genie_states(user_id);
