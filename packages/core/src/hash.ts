import { createHash } from 'node:crypto';

export interface CanonicalCartSnapshot {
  userId: string;
  restaurantId: string;
  items: Array<{
    dishId: string;
    quantity: number;
    unitPricePaise: number;
  }>;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
  deliveryAddressLine: string;
  deliveryLat: number;
  deliveryLng: number;
  diet: string;
  allergens: string[];
}

export function computeCartHash(snapshot: CanonicalCartSnapshot): string {
  const canonical = {
    userId: snapshot.userId,
    restaurantId: snapshot.restaurantId,
    items: [...snapshot.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
    subtotalPaise: snapshot.subtotalPaise,
    deliveryFeePaise: snapshot.deliveryFeePaise,
    taxesPaise: snapshot.taxesPaise,
    totalPaise: snapshot.totalPaise,
    deliveryAddressLine: snapshot.deliveryAddressLine.trim(),
    deliveryLat: Number(snapshot.deliveryLat.toFixed(6)),
    deliveryLng: Number(snapshot.deliveryLng.toFixed(6)),
    diet: snapshot.diet,
    allergens: [...new Set(snapshot.allergens)].sort(),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
