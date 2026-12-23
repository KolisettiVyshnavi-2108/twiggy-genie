'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ChefHat, Clock, Package, Truck, XCircle } from 'lucide-react';
import { API_URL, apiFetch, formatRupees, getStoredToken, type OrderData } from '@/lib/api';

const STEPS = [
  { key: 'PLACED', label: 'Placed', icon: Package },
  { key: 'ACCEPTED', label: 'Accepted', icon: CheckCircle2 },
  { key: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way', icon: Truck },
  { key: 'DELIVERED', label: 'Delivered', icon: CheckCircle2 },
] as const;

export function OrderTracker({
  initialOrder,
  onOrderUpdated,
}: {
  initialOrder: OrderData;
  onOrderUpdated?: (order: OrderData) => void;
}) {
  const [order, setOrder] = useState<OrderData>(initialOrder);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  // G3: Subscribe to real-time SSE status stream
  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
    const token = getStoredToken();
    if (!token) return;

    const es = new EventSource(
      `${API_URL}/api/orders/${order.id}/stream?token=${encodeURIComponent(token)}`,
    );
    es.addEventListener('order', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as { order?: OrderData };
        if (parsed.order) {
          setOrder(parsed.order);
          onOrderUpdated?.(parsed.order);
        }
      } catch {
        // ignore malformed keepalive
      }
    });
    return () => {
      es.close();
    };
  }, [order.id, order.status, onOrderUpdated]);

  async function handleCancel() {
    setCancelling(true);
    setError(null);
    try {
      const res = await apiFetch<{ order: OrderData }>(`/api/orders/${order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by user' }),
      });
      setOrder(res.order);
      onOrderUpdated?.(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel order.');
    } finally {
      setCancelling(false);
    }
  }

  const totalPaise = order.pricing?.totalPaise ?? order.totalPaise ?? 0;
  const activeIndex = STEPS.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === 'CANCELLED';

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-[#e7e0d6] bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-[#e7e0d6] bg-[#faf8f5] px-4 py-2.5">
        <div>
          <div className="text-xs font-bold text-[#18181b]">
            {order.restaurantName ?? order.restaurantNameSnapshot}
          </div>
          <div className="font-mono text-[10px] text-[#8a847a]">
            Order {order.id.slice(0, 8)}… · {formatRupees(totalPaise)}
          </div>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            isCancelled
              ? 'bg-[#fef2f2] text-[#dc2626]'
              : order.status === 'DELIVERED'
                ? 'bg-[#ecfdf3] text-[#15803d]'
                : 'bg-[#fff3eb] text-[#c2410c]'
          }`}
        >
          {order.status.replace(/_/g, ' ')}
        </span>
      </div>

      <div className="p-4">
        {isCancelled ? (
          <div className="flex items-center gap-2 rounded-xl bg-[#fef2f2] p-3 text-xs font-medium text-[#dc2626]">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>
              Order cancelled{order.cancelReason ? `: ${order.cancelReason}` : '.'}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-5 gap-1">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const done = idx <= activeIndex;
              return (
                <div key={step.key} className="flex flex-col items-center text-center">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                      done
                        ? 'bg-[#ea580c] text-white shadow-sm'
                        : 'bg-[#f3efe9] text-[#a8a196]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <span
                    className={`mt-1.5 text-[10px] font-semibold leading-tight ${
                      done ? 'text-[#18181b]' : 'text-[#a8a196]'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between text-xs text-[#64615b]">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-[#ea580c]" />
            ETA {order.etaMinutes} min · Live SSE updates
          </span>
          {order.canCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={handleCancel}
              className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1 text-[11px] font-semibold text-[#dc2626] hover:bg-[#fee2e2] disabled:opacity-50"
            >
              {cancelling ? 'Cancelling…' : 'Cancel order'}
            </button>
          )}
        </div>
        {error && <p className="mt-2 text-xs text-[#dc2626]">{error}</p>}
      </div>
    </div>
  );
}
