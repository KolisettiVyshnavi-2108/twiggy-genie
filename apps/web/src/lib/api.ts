export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(
  /\/$/,
  '',
);

export const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export function formatRupees(paise: number): string {
  const rs = paise / 100;
  return Number.isInteger(rs) ? `₹${rs}` : `₹${rs.toFixed(2)}`;
}

export interface ProfileData {
  userId: string;
  city: string;
  addressLine: string;
  lat: number;
  lng: number;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  defaultBudgetPaise: number | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface CartItemData {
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

export interface CartData {
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpenNow: boolean | null;
  items: CartItemData[];
  totalItemCount: number;
  pricing: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxesPaise: number;
    totalPaise: number;
  };
  etaMinutes: number | null;
}

export interface PreviewData {
  confirmationId: string;
  expiresAt: string;
  cart: CartData;
  deliveryAddress: {
    city: string;
    addressLine: string;
    lat: number;
    lng: number;
  };
  requiresHighValueConfirmation: boolean;
  budgetCheck: {
    limitPaise: number | null;
    source: 'request' | 'profile' | 'none';
    exceeded: boolean;
  };
  safetyChecksPassed: true;
  notice: string;
}

export interface OrderData {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantNameSnapshot?: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  canCancel: boolean;
  deliveryAddressLine: string;
  etaMinutes: number;
  pricing?: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxesPaise: number;
    totalPaise: number;
  };
  subtotalPaise?: number;
  deliveryFeePaise?: number;
  taxesPaise?: number;
  totalPaise?: number;
  items: Array<{
    dishId: string;
    dishName?: string;
    dishNameSnapshot?: string;
    vegType?: string;
    vegTypeSnapshot?: string;
    unitPricePaise: number;
    quantity: number;
    lineTotalPaise: number;
  }>;
  milestones: Record<string, string | null>;
  cancelReason: string | null;
}

export interface UsualOrderData {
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

export interface QrDishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
  allergens: string[] | null;
  pricePaise: number;
  prepMinutes: number;
  etaMinutes: number;
  rating: number;
  safetyEligible: boolean;
  blockedReason: string | null;
}

export interface QrResolutionData {
  code: string;
  kind: 'restaurant' | 'dish';
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    untrustedDescription: string;
    rating: number;
    priceBand: number;
    openHours: string;
    isOpenNow: boolean;
    distanceKm: number;
  };
  dish: QrDishView | null;
  suggestedDishes: QrDishView[];
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit & { token?: string | null },
): Promise<T> {
  const token = options?.token !== undefined ? options.token : getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message ?? `Request failed (${res.status})`) as Error & {
      code?: string;
      suggestion?: string;
      status?: number;
    };
    err.code = data.code;
    err.suggestion = data.suggestion;
    err.status = res.status;
    throw err;
  }
  return data as T;
}
