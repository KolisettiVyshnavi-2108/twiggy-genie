export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000';

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('twiggy_token');
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) localStorage.setItem('twiggy_token', token);
  else localStorage.removeItem('twiggy_token');
}

export interface ProfileDTO {
  userId: string;
  city: string;
  addressLine: string;
  lat: number;
  lng: number;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  defaultBudgetPaise: number | null;
}

export interface CartItemDTO {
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

export interface CartDTO {
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpenNow: boolean | null;
  items: CartItemDTO[];
  totalItemCount: number;
  pricing: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxesPaise: number;
    totalPaise: number;
  };
  etaMinutes: number | null;
}

export interface PreviewDTO {
  confirmationId: string;
  expiresAt: string;
  cart: CartDTO;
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
  safetyChecksPassed: boolean;
  notice: string;
}

export interface OrderDTO {
  id: string;
  restaurantId: string;
  restaurantNameSnapshot?: string;
  restaurantName?: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  canCancel: boolean;
  etaMinutes: number;
  deliveryAddressLine: string;
  subtotalPaise?: number;
  deliveryFeePaise?: number;
  taxesPaise?: number;
  totalPaise?: number;
  pricing?: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxesPaise: number;
    totalPaise: number;
  };
  items: Array<{
    dishId: string;
    dishNameSnapshot?: string;
    dishName?: string;
    quantity: number;
    lineTotalPaise: number;
  }>;
  milestones: {
    PLACED: string;
    ACCEPTED: string;
    PREPARING: string;
    OUT_FOR_DELIVERY: string;
    DELIVERED: string;
    CANCELLED: string | null;
  };
}

export interface UsualDTO {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  timesOrdered: number;
  unitPricePaise: number;
}

export class ApiClientError extends Error {
  code: string;
  suggestion: string;
  status: number;

  constructor(status: number, code: string, message: string, suggestion: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestion = suggestion;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const bearer = token ?? getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      body.code ?? 'INTERNAL_ERROR',
      body.message ?? `Request failed (${res.status})`,
      body.suggestion ?? 'Please try again.',
    );
  }
  return body as T;
}
