'use client';

import { useEffect, useState } from 'react';
import { Check, Radio, XCircle } from 'lucide-react';
import { API_BASE_URL, apiFetch, formatRupees, getStoredToken, type OrderDTO } from '@/lib/api';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

export function OrderTracker({
  orderId,
  initialOrder,
  onOrderUpdated,
}: {
  orderId: string;
  initialOrder?: OrderDTO;
  onOrderUpdated?: (order: OrderDTO) => void;
}) {
  const [order, setOrder] = useState<OrderDTO | null>(initialOrder ?? null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;

    const es = new EventSource(
      `${API_BASE_URL}/api/orders/${orderId}/stream?token=${encodeURIComponent(token)}`,
    );

    es.addEventListener('status', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data);
        if (payload.order) {
          setOrder(payload.order);
          onOrderUpdated?.(payload.order);
        }
      } catch {
        // ignore parse error
      }
    });

    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
    };
  }, [orderId]);

  async function handleCancel() {
    setCancelling(true);
    setError(null);
    try {
      const res = await apiFetch<{ order: OrderDTO }>(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Genie tracker' }),
      });
      setOrder(res.order);
      onOrderUpdated?.(res.order);
    } catch (err: any) {
      setError(err.message || 'Could not cancel order.');
    } finally {
      setCancelling(false);
    }
  }

  if (!order) return null;

  const isCancelled = order.status === 'CANCELLED';
  const currentIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);
  const totalPaise = order.pricing?.totalPaise ?? order.totalPaise ?? 0;
  const restName = order.restaurantName ?? order.restaurantNameSnapshot ?? order.restaurantId;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600">
          <Radio className="h-3.5 w-3.5 animate-pulse" /> Live Order Status
        </span>
        <span className="text-[11px] font-medium text-zinc-500">
          {formatRupees(totalPaise)}
        </span>
      </div>
      <div className="mt-1 text-sm font-bold text-zinc-900">{restName}</div>
      <div className="text-[11px] text-zinc-500">Order {order.id.slice(0, 8)}…</div>

      {isCancelled ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          <XCircle className="h-4 w-4" /> Order Cancelled
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {STEPS.map((step, idx) => {
            const done = idx <= currentIdx;
            return (
              <div key={step} className="flex items-center gap-2 text-xs">
                <div
                  className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                    done
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-400'
                  }`}
                >
                  {done ? <Check className="h-3 w-3" /> : <span className="text-[9px]">{idx + 1}</span>}
                </div>
                <span className={done ? 'font-medium text-zinc-900' : 'text-zinc-400'}>
                  {step.replace(/_/g, ' ')}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}

      {order.canCancel && !isCancelled && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className="mt-3 w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
        >
          {cancelling ? 'Cancelling...' : 'Cancel order'}
        </button>
      )}
    </div>
  );
}
