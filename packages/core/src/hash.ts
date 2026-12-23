import { createHash } from 'node:crypto';
import type { ProfileRecord } from './types.js';
import type { PricingSummary } from './pricing.js';
import { normalizeAllergenList } from './guardrails.js';

export interface SnapshotHashInput {
  userId: string;
  restaurantId: string;
  items: ReadonlyArray<{ dishId: string; quantity: number; unitPricePaise: number }>;
  pricing: PricingSummary;
  profile: Pick<ProfileRecord, 'addressLine' | 'lat' | 'lng' | 'diet' | 'allergens'>;
}

export function computeCartSnapshotHash(input: SnapshotHashInput): string {
  const canonical = {
    userId: input.userId,
    restaurantId: input.restaurantId,
    items: [...input.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
    subtotalPaise: input.pricing.subtotalPaise,
    deliveryFeePaise: input.pricing.deliveryFeePaise,
    taxesPaise: input.pricing.taxesPaise,
    totalPaise: input.pricing.totalPaise,
    addressLine: input.profile.addressLine.trim(),
    lat: Math.round(input.profile.lat * 1e5) / 1e5,
    lng: Math.round(input.profile.lng * 1e5) / 1e5,
    diet: input.profile.diet,
    allergens: normalizeAllergenList(input.profile.allergens),
  };

  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}
