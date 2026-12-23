import { DELIVERY_FEE_PAISE, TAX_RATE_BPS } from '@twiggy/shared';

export interface PricingSummary {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
}

export function computeOrderPricing(
  items: ReadonlyArray<{ unitPricePaise: number; quantity: number }>,
): PricingSummary {
  if (items.length === 0) {
    return {
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      taxesPaise: 0,
      totalPaise: 0,
    };
  }

  let subtotalPaise = 0;
  for (const item of items) {
    if (!Number.isInteger(item.unitPricePaise) || item.unitPricePaise < 0) {
      throw new Error(`Invalid unitPricePaise: ${item.unitPricePaise}`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Invalid quantity: ${item.quantity}`);
    }
    subtotalPaise += item.unitPricePaise * item.quantity;
  }

  const deliveryFeePaise = DELIVERY_FEE_PAISE;
  // Integer rounding to nearest paisa: round(subtotal * TAX_RATE_BPS / 10000)
  const taxesPaise = Math.round((subtotalPaise * TAX_RATE_BPS) / 10_000);
  const totalPaise = subtotalPaise + deliveryFeePaise + taxesPaise;

  return {
    subtotalPaise,
    deliveryFeePaise,
    taxesPaise,
    totalPaise,
  };
}

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}
