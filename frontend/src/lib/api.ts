import type {
  AuthResponse,
  CartResponse,
  DietType,
  MenuResponse,
  OrderPreviewResponse,
  OrderResponse,
  ProfileResponse,
  SearchResponse,
  UserSummary,
} from "@/lib/types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const MCP_ENDPOINT_URL =
  process.env.NEXT_PUBLIC_MCP_URL ?? `${API_BASE_URL}/mcp`;

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    mergedHeaders.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: mergedHeaders,
    cache: "no-store",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const message =
      (typeof body?.message === "string" && body.message) ||
      (typeof body?.detail === "string" && body.detail) ||
      `Request failed with status ${res.status}`;
    const code = typeof body?.error === "string" ? body.error : "API_ERROR";
    const details =
      body?.details && typeof body.details === "object"
        ? (body.details as Record<string, unknown>)
        : {};
    throw new ApiError(message, res.status, code, details);
  }

  return body as T;
}

export const api = {
  signup(payload: {
    email: string;
    full_name: string;
    password: string;
    diet: DietType;
    allergens: string[];
    city: string;
    budget_inr?: number | null;
    default_address?: string | null;
  }) {
    return request<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  logout(token: string) {
    return request<void>("/api/auth/logout", { method: "POST", token });
  },

  me(token: string) {
    return request<UserSummary>("/api/auth/me", { token });
  },

  createEvalToken(payload: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget?: number | null;
  }) {
    return request<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getProfile(token: string) {
    return request<ProfileResponse>("/api/profile", { token });
  },

  updateProfile(
    token: string,
    payload: Partial<{
      full_name: string;
      diet: DietType;
      allergens: string[];
      city: string;
      budget_inr: number | null;
      default_address: string | null;
    }>
  ) {
    return request<ProfileResponse>("/api/profile", {
      method: "PUT",
      token,
      body: JSON.stringify(payload),
    });
  },

  getFilterOptions() {
    return request<{ cities: string[]; cuisines: string[] }>(
      "/api/restaurants/meta/filters"
    );
  },

  searchRestaurants(
    params: {
      q?: string;
      city?: string;
      cuisine?: string;
      diet?: string;
      max_price?: number;
      max_eta?: number;
      min_rating?: number;
      price_band?: number;
      open_only?: boolean;
      limit?: number;
    },
    token?: string | null
  ) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        qs.set(k, String(v));
      }
    });
    const query = qs.toString();
    return request<SearchResponse>(`/api/restaurants${query ? `?${query}` : ""}`, {
      token,
    });
  },

  getMenu(
    restaurantId: string,
    params: {
      only_safe?: boolean;
      max_price?: number;
      min_spice?: number;
      max_spice?: number;
    } = {},
    token?: string | null
  ) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== false) {
        qs.set(k, String(v));
      }
    });
    const query = qs.toString();
    return request<MenuResponse>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${query ? `?${query}` : ""}`,
      { token }
    );
  },

  getCart(token: string) {
    return request<CartResponse>("/api/cart", { token });
  },

  addToCart(
    token: string,
    payload: { dish_id: string; quantity?: number; clear_existing?: boolean }
  ) {
    return request<CartResponse>("/api/cart/items", {
      method: "POST",
      token,
      body: JSON.stringify(payload),
    });
  },

  updateCartItem(token: string, dishId: string, quantity: number) {
    return request<CartResponse>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: "PATCH",
      token,
      body: JSON.stringify({ quantity }),
    });
  },

  removeCartItem(token: string, dishId: string) {
    return request<CartResponse>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: "DELETE",
      token,
    });
  },

  clearCart(token: string) {
    return request<CartResponse>("/api/cart", { method: "DELETE", token });
  },

  previewOrder(token: string) {
    return request<OrderPreviewResponse>("/api/orders/preview", {
      method: "POST",
      token,
    });
  },

  placeOrder(
    token: string,
    payload: {
      confirmation_id: string;
      delivery_address?: string;
      confirm_high_value?: boolean;
    }
  ) {
    return request<OrderResponse>("/api/orders", {
      method: "POST",
      token,
      body: JSON.stringify(payload),
    });
  },

  listOrders(token: string) {
    return request<OrderResponse[]>("/api/orders", { token });
  },

  getOrder(token: string, orderId: string) {
    return request<OrderResponse>(`/api/orders/${encodeURIComponent(orderId)}`, {
      token,
    });
  },

  cancelOrder(token: string, orderId: string) {
    return request<OrderResponse>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: "POST", token }
    );
  },

  advanceOrder(token: string, orderId: string) {
    return request<OrderResponse>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: "POST", token }
    );
  },
};
