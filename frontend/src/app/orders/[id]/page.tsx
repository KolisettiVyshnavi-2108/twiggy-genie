"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Clock,
  FastForward,
  MapPin,
  PackageCheck,
  Truck,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { ApiError, api } from "@/lib/api";
import type { OrderResponse } from "@/lib/types";

const STEPS = [
  { key: "confirmed", label: "Confirmed", icon: CheckCircle2 },
  { key: "preparing", label: "Preparing", icon: ChefHat },
  { key: "out_for_delivery", label: "Out for delivery", icon: Truck },
  { key: "delivered", label: "Delivered", icon: PackageCheck },
];

export default function OrderTrackingPage() {
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const { token, showToast } = useApp();

  const [order, setOrder] = useState<OrderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const data = await api.getOrder(token, orderId);
      setOrder(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order not found.");
    } finally {
      setLoading(false);
    }
  }, [token, orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const handleAdvance = async () => {
    if (!token || !order) return;
    setBusy(true);
    try {
      const updated = await api.advanceOrder(token, order.id);
      setOrder(updated);
      showToast(`Status updated to ${updated.status.replace(/_/g, " ")}`, "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Cannot advance order.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!token || !order) return;
    setBusy(true);
    try {
      const updated = await api.cancelOrder(token, order.id);
      setOrder(updated);
      showToast("Order cancelled", "info");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Cannot cancel order.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="h-72 animate-pulse rounded-3xl bg-cream/70" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <p className="font-serif text-2xl font-semibold text-charcoal">
          Order unavailable
        </p>
        <p className="mt-2 text-sm text-muted">
          {error ?? "Please sign in to track this order."}
        </p>
        <Link href="/orders" className="mt-6 inline-block">
          <Button variant="outline">Back to orders</Button>
        </Link>
      </div>
    );
  }

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "cancelled";
  const canAdvance = !isCancelled && currentIdx >= 0 && currentIdx < STEPS.length - 1;
  const canCancel = order.status === "confirmed" || order.status === "preparing";

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 pb-24 sm:px-6">
      <Link
        href="/orders"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-charcoal"
      >
        <ArrowLeft className="h-4 w-4" />
        All orders
      </Link>

      <div className="rounded-3xl border border-border bg-surface p-6 shadow-soft sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-coral">
              {isCancelled ? "Order Cancelled" : "Live Order Tracking"}
            </p>
            <h1 className="mt-1 font-serif text-3xl font-semibold text-charcoal">
              {order.restaurant_name}
            </h1>
            <p className="mt-1 text-xs text-muted">
              Order ID: <code>{order.id}</code>
            </p>
          </div>

          <div className="rounded-2xl bg-cream px-4 py-2.5 text-right">
            <p className="text-[11px] font-medium text-muted">Estimated ETA</p>
            <p className="inline-flex items-center gap-1 text-lg font-bold text-charcoal">
              <Clock className="h-4 w-4 text-coral" />
              {isCancelled ? "—" : `${order.eta_minutes} min`}
            </p>
          </div>
        </div>

        {/* Stepper */}
        {isCancelled ? (
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <XCircle className="h-5 w-5 shrink-0" />
            This order was cancelled and will not be prepared.
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const reached = idx <= currentIdx;
              return (
                <motion.div
                  key={step.key}
                  initial={{ opacity: 0.6 }}
                  animate={{ opacity: 1 }}
                  className={`rounded-2xl border p-3.5 text-center transition ${
                    reached
                      ? "border-coral/40 bg-coral-soft/60 text-charcoal"
                      : "border-border bg-ivory text-muted"
                  }`}
                >
                  <Icon
                    className={`mx-auto h-5 w-5 ${
                      reached ? "text-coral" : "text-muted"
                    }`}
                  />
                  <p className="mt-2 text-xs font-semibold">{step.label}</p>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* Controls */}
        <div className="mt-6 flex flex-wrap gap-3">
          {canAdvance && (
            <Button onClick={handleAdvance} disabled={busy} variant="dark">
              <FastForward className="h-4 w-4" />
              Advance status (Simulator)
            </Button>
          )}
          {canCancel && (
            <Button onClick={handleCancel} disabled={busy} variant="danger">
              <XCircle className="h-4 w-4" />
              Cancel order
            </Button>
          )}
        </div>

        {/* Delivery & summary */}
        <div className="mt-8 grid gap-6 border-t border-border pt-6 md:grid-cols-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Items
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              {order.items.map((item) => (
                <li
                  key={item.dish_id}
                  className="flex items-center justify-between"
                >
                  <span>
                    {item.quantity}× {item.dish_name}
                  </span>
                  <span className="font-medium">₹{item.line_total_inr}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 space-y-1 border-t border-border/70 pt-3 text-xs text-muted">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{order.subtotal_inr}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>
                  {order.delivery_fee_inr === 0
                    ? "Free"
                    : `₹${order.delivery_fee_inr}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Taxes (5% GST)</span>
                <span>₹{order.taxes_inr}</span>
              </div>
              <div className="flex justify-between pt-1.5 text-sm font-bold text-charcoal">
                <span>Total</span>
                <span>₹{order.total_inr}</span>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Delivery Address
            </h2>
            <p className="mt-2 inline-flex items-start gap-2 text-sm text-charcoal">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-coral" />
              {order.delivery_address}
            </p>

            <h2 className="mt-6 text-xs font-semibold uppercase tracking-wider text-muted">
              Timeline Events
            </h2>
            <ul className="mt-2.5 space-y-2">
              {order.events.map((ev, i) => (
                <li key={i} className="text-xs text-muted">
                  <strong className="capitalize text-charcoal">
                    {ev.status.replace(/_/g, " ")}:
                  </strong>{" "}
                  {ev.note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
