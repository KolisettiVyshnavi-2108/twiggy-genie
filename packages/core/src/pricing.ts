import {
  DELIVERY_FEE_PAISE,
  GST_RATE,
  TRAVEL_BASE_MINUTES,
  TRAVEL_MINUTES_PER_KM,
} from '@twiggy/shared';

export interface PricingBreakdown {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function formatPaise(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

export function computeCartPricing(items: Array<{ unitPricePaise: number; quantity: number }>): PricingBreakdown {
  const subtotalPaise = items.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0);
  if (subtotalPaise === 0) {
    return { subtotalPaise: 0, deliveryFeePaise: 0, taxesPaise: 0, totalPaise: 0 };
  }
  const deliveryFeePaise = DELIVERY_FEE_PAISE;
  const taxesPaise = Math.round(subtotalPaise * GST_RATE);
  return {
    subtotalPaise,
    deliveryFeePaise,
    taxesPaise,
    totalPaise: subtotalPaise + deliveryFeePaise + taxesPaise,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function computeTravelMinutes(distanceKm: number): number {
  return TRAVEL_BASE_MINUTES + Math.ceil(distanceKm * TRAVEL_MINUTES_PER_KM);
}

export function computeEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return prepMinutes + computeTravelMinutes(distanceKm);
}
