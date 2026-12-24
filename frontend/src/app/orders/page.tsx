"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import type { OrderResponse } from "@/lib/types";

const STATUS_STYLE: Record<string, string> = {
  confirmed: "bg-blue-50 text-blue-700",
  preparing: "bg-amber-50 text-amber-800",
  out_for_delivery: "bg-coral-soft text-coral",
  delivered: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-red-50 text-red-700",
};

export default function OrdersHistoryPage() {
  const { token, user } = useApp();
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .listOrders(token)
      .then(setOrders)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load orders.")
      )
      .finally(() => setLoading(false));
  }, [token]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <Package className="mx-auto h-10 w-10 text-muted" />
        <h1 className="mt-4 font-serif text-3xl font-semibold text-charcoal">
          Your order history
        </h1>
        <p className="mt-2 text-sm text-muted">
          Sign in to view past orders and track live deliveries.
        </p>
        <Link href="/auth" className="mt-6 inline-block">
          <Button>Sign in</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-charcoal">
            Orders
          </h1>
          <p className="mt-1 text-sm text-muted">
            Live tracking and full history for your account.
          </p>
        </div>
        <Link href="/restaurants">
          <Button variant="outline" size="sm">
            New order
          </Button>
        </Link>
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-cream/70" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
            {error}
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center shadow-card">
            <Clock3 className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-3 text-base font-semibold text-charcoal">
              No orders yet
            </p>
            <p className="mt-1 text-sm text-muted">
              Browse kitchens or ask Genie to put together your first order.
            </p>
            <Link href="/genie" className="mt-5 inline-block">
              <Button>Order with Genie</Button>
            </Link>
          </div>
        ) : (
          <ul className="space-y-4">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/orders/${order.id}`}
                  className="block rounded-2xl border border-border bg-surface p-5 shadow-card transition hover:border-coral/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-serif text-lg font-semibold text-charcoal">
                        {order.restaurant_name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {order.id} •{" "}
                        {new Date(order.created_at).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                        STATUS_STYLE[order.status] ?? "bg-cream text-charcoal"
                      }`}
                    >
                      {order.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-sm">
                    <span className="text-muted">
                      {order.items
                        .map((i) => `${i.quantity}× ${i.dish_name}`)
                        .join(", ")}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-bold text-charcoal">
                      ₹{order.total_inr}
                      <ArrowRight className="h-4 w-4 text-coral" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
