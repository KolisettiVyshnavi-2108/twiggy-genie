'use client';

import { AlertTriangle, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { formatRupees, type PreviewDTO } from '@/lib/api';

export function PreviewCard({
  preview,
  onConfirm,
  disabled,
}: {
  preview: PreviewDTO;
  onConfirm: (text: string) => void;
  disabled?: boolean;
}) {
  const { cart, deliveryAddress, requiresHighValueConfirmation, notice } = preview;

  return (
    <div
      className={`mt-3 rounded-2xl border p-4 shadow-sm ${
        requiresHighValueConfirmation
          ? 'border-amber-300 bg-amber-50/70'
          : 'border-emerald-200 bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
            <ShieldCheck className="h-4 w-4" /> Order Preview — Safety Verified
          </div>
          <h3 className="mt-0.5 text-sm font-bold text-zinc-900">{cart.restaurantName}</h3>
        </div>
        {requiresHighValueConfirmation && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
            <AlertTriangle className="h-3 w-3" /> Above ₹2,000
          </span>
        )}
      </div>

      <ul className="mt-3 space-y-1.5 border-t border-zinc-200/80 pt-3 text-xs">
        {cart.items.map((item) => (
          <li key={item.dishId} className="flex items-center justify-between text-zinc-700">
            <span>
              {item.quantity}× {item.name}{' '}
              <span className="text-[10px] text-zinc-400">({item.dishId})</span>
            </span>
            <span className="font-medium tabular-nums">{formatRupees(item.lineTotalPaise)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-3 space-y-1 border-t border-zinc-200/80 pt-2 text-xs text-zinc-600">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatRupees(cart.pricing.subtotalPaise)}</span>
        </div>
        <div className="flex justify-between">
          <span>Delivery fee</span>
          <span className="tabular-nums">{formatRupees(cart.pricing.deliveryFeePaise)}</span>
        </div>
        <div className="flex justify-between">
          <span>Taxes (5% GST)</span>
          <span className="tabular-nums">{formatRupees(cart.pricing.taxesPaise)}</span>
        </div>
        <div className="flex justify-between pt-1 text-sm font-bold text-zinc-900">
          <span>Total</span>
          <span className="tabular-nums">{formatRupees(cart.pricing.totalPaise)}</span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" /> ETA ~{cart.etaMinutes ?? '—'} mins
        </span>
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" /> {deliveryAddress.addressLine}
        </span>
      </div>

      <p className="mt-2 text-xs text-zinc-600">{notice}</p>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onConfirm(
              requiresHighValueConfirmation
                ? `Yes, I confirm this order above ₹2,000 (${formatRupees(cart.pricing.totalPaise)})`
                : 'Yes, confirm and place the order',
            )
          }
          className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
            requiresHighValueConfirmation
              ? 'bg-amber-600 hover:bg-amber-700'
              : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          {requiresHighValueConfirmation
            ? `Confirm High-Value (${formatRupees(cart.pricing.totalPaise)})`
            : `Yes, place order (${formatRupees(cart.pricing.totalPaise)})`}
        </button>
      </div>
    </div>
  );
}
