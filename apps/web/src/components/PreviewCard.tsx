'use client';

import { AlertTriangle, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { formatRupees, type PreviewData } from '@/lib/api';

export function PreviewCard({
  preview,
  needsSecondConfirmation,
  disabled,
  onConfirm,
  onCancel,
}: {
  preview: PreviewData;
  needsSecondConfirmation: boolean;
  disabled: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-[#e7e0d6] bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-[#e7e0d6] bg-[#fff3eb] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#c2410c]">
          <ShieldCheck className="h-4 w-4" />
          Order Preview
        </div>
        <span className="rounded-full bg-[#ecfdf3] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803d]">
          Safety checks passed
        </span>
      </div>

      <div className="space-y-3 p-4 text-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-bold text-[#18181b]">
              {preview.cart.restaurantName ?? preview.cart.restaurantId}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-xs text-[#64615b]">
              <MapPin className="h-3.5 w-3.5" />
              {preview.deliveryAddress.addressLine}
            </div>
          </div>
          {preview.cart.etaMinutes && (
            <div className="inline-flex items-center gap-1 rounded-full bg-[#f3efe9] px-2.5 py-1 text-xs font-semibold text-[#18181b]">
              <Clock className="h-3.5 w-3.5 text-[#ea580c]" />
              {preview.cart.etaMinutes} min
            </div>
          )}
        </div>

        <div className="divide-y divide-[#f3efe9] rounded-xl border border-[#f3efe9]">
          {preview.cart.items.map((item) => (
            <div key={item.dishId} className="flex items-center justify-between px-3 py-2 text-xs">
              <div>
                <span className="font-semibold text-[#18181b]">{item.quantity}×</span>{' '}
                <span>{item.name}</span>
                <span className="ml-1.5 font-mono text-[10px] text-[#8a847a]">{item.dishId}</span>
              </div>
              <span className="font-semibold text-[#18181b]">
                {formatRupees(item.lineTotalPaise)}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-1 text-xs text-[#524f49]">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupees(preview.cart.pricing.subtotalPaise)}</span>
          </div>
          <div className="flex justify-between">
            <span>Delivery fee</span>
            <span>{formatRupees(preview.cart.pricing.deliveryFeePaise)}</span>
          </div>
          <div className="flex justify-between">
            <span>GST (5%)</span>
            <span>{formatRupees(preview.cart.pricing.taxesPaise)}</span>
          </div>
          <div className="flex justify-between border-t border-[#e7e0d6] pt-2 text-sm font-extrabold text-[#18181b]">
            <span>Total</span>
            <span>{formatRupees(preview.cart.pricing.totalPaise)}</span>
          </div>
        </div>

        {preview.requiresHighValueConfirmation && (
          <div className="flex items-start gap-2 rounded-xl border border-[#fcd34d] bg-[#fffbeb] p-3 text-xs text-[#92400e]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" />
            <div>
              <span className="font-bold">High-value guardrail (&gt; ₹2,000):</span>{' '}
              {needsSecondConfirmation
                ? 'First confirmation received. Please confirm a second time to place this order.'
                : 'This order requires two separate explicit confirmations before it can be placed.'}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onCancel}
            className="rounded-xl border border-[#e7e0d6] px-3.5 py-2 text-xs font-semibold text-[#524f49] hover:bg-[#f3efe9] disabled:opacity-50"
          >
            Make changes
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onConfirm}
            className="flex-1 rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#c2410c] disabled:opacity-50"
          >
            {needsSecondConfirmation
              ? `Confirm again & place (${formatRupees(preview.cart.pricing.totalPaise)})`
              : preview.requiresHighValueConfirmation
                ? 'First confirm (Haan)'
                : `Yes, place order (${formatRupees(preview.cart.pricing.totalPaise)})`}
          </button>
        </div>

        <div className="truncate font-mono text-[10px] text-[#8a847a]">
          ID: {preview.confirmationId}
        </div>
      </div>
    </div>
  );
}
