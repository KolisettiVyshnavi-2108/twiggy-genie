"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { ApiError, api } from "@/lib/api";
import type { OrderPreviewResponse } from "@/lib/types";

export function CartDrawer() {
  const router = useRouter();
  const {
    token,
    user,
    cart,
    cartOpen,
    setCartOpen,
    updateCartQuantity,
    removeCartItem,
    clearCart,
    refreshCart,
    showToast,
  } = useApp();

  const [preview, setPreview] = useState<OrderPreviewResponse | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);

  const handlePreview = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const resp = await api.previewOrder(token);
      setPreview(resp);
      setHighValueAck(false);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Could not generate preview.",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!token || !preview) return;
    setBusy(true);
    try {
      const order = await api.placeOrder(token, {
        confirmation_id: preview.confirmation_id,
        delivery_address: address.trim() || undefined,
        confirm_high_value: highValueAck,
      });
      setPreview(null);
      setHighValueAck(false);
      await refreshCart();
      setCartOpen(false);
      showToast("Order placed!", "success");
      router.push(`/orders/${order.id}`);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Order placement failed.",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const closeDrawer = () => {
    setCartOpen(false);
  };

  return (
    <AnimatePresence>
      {cartOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeDrawer}
            className="fixed inset-0 z-50 bg-charcoal/40 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-border bg-ivory shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5 text-coral" />
                <div>
                  <h2 className="font-serif text-lg font-semibold text-charcoal">
                    Your Cart
                  </h2>
                  {cart?.restaurant_name && (
                    <p className="text-xs text-muted">{cart.restaurant_name}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close cart"
                className="rounded-lg p-1.5 text-muted hover:bg-cream hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {!user ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-4 rounded-2xl bg-cream p-4">
                    <ShoppingBag className="h-8 w-8 text-muted" />
                  </div>
                  <p className="text-base font-semibold text-charcoal">
                    Sign in to save your cart
                  </p>
                  <p className="mt-1.5 max-w-xs text-sm text-muted">
                    Every cart is protected by your dietary profile, allergen
                    guardrails, and isolated account.
                  </p>
                  <Link href="/auth" onClick={closeDrawer} className="mt-5">
                    <Button>Sign in or create profile</Button>
                  </Link>
                </div>
              ) : !cart || cart.items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-4 rounded-2xl bg-cream p-4">
                    <ShoppingBag className="h-8 w-8 text-muted" />
                  </div>
                  <p className="text-base font-semibold text-charcoal">
                    Your cart is empty
                  </p>
                  <p className="mt-1.5 max-w-xs text-sm text-muted">
                    Explore menus or ask Genie to build a meal tailored to your
                    diet and budget.
                  </p>
                  <div className="mt-5 flex gap-2">
                    <Link href="/restaurants" onClick={closeDrawer}>
                      <Button variant="outline">Browse restaurants</Button>
                    </Link>
                    <Link href="/genie" onClick={closeDrawer}>
                      <Button>Ask Genie</Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {cart.estimated_eta_minutes && (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs font-medium text-charcoal">
                      <Clock className="h-4 w-4 text-coral" />
                      Estimated delivery in{" "}
                      <span className="font-bold">
                        {cart.estimated_eta_minutes} mins
                      </span>
                      <span className="ml-auto text-muted">v{cart.version}</span>
                    </div>
                  )}

                  <ul className="space-y-3">
                    {cart.items.map((item) => (
                      <li
                        key={item.dish_id}
                        className="rounded-2xl border border-border bg-surface p-3.5 shadow-card"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-charcoal">
                              {item.dish_name}
                            </p>
                            <p className="mt-0.5 text-xs text-muted">
                              ₹{item.unit_price_inr} each
                              {item.jain_friendly ? " • Jain" : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPreview(null);
                              removeCartItem(item.dish_id);
                            }}
                            className="text-muted hover:text-red-600"
                            aria-label={`Remove ${item.dish_name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-ivory p-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPreview(null);
                                updateCartQuantity(
                                  item.dish_id,
                                  item.quantity - 1
                                );
                              }}
                              className="rounded-lg p-1 hover:bg-cream"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-bold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPreview(null);
                                updateCartQuantity(
                                  item.dish_id,
                                  item.quantity + 1
                                );
                              }}
                              className="rounded-lg p-1 hover:bg-cream"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-semibold text-charcoal">
                            ₹{item.line_total_inr}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      clearCart();
                    }}
                    className="text-xs font-medium text-muted underline-offset-2 hover:text-charcoal hover:underline"
                  >
                    Clear cart
                  </button>

                  {preview && (
                    <div className="rounded-2xl border border-coral/30 bg-coral-soft/50 p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-coral">
                        <ShieldCheck className="h-4 w-4" />
                        <span>Confirmation ready (v{preview.cart_version})</span>
                      </div>
                      <p className="mt-1.5 text-xs text-charcoal">
                        ID:{" "}
                        <code className="rounded bg-surface px-1.5 py-0.5 text-[11px]">
                          {preview.confirmation_id}
                        </code>
                      </p>

                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder={
                          user.default_address || "Delivery address (optional)"
                        }
                        className="mt-3 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-charcoal outline-none focus:border-coral"
                      />

                      {preview.requires_high_value_ack && (
                        <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                          <input
                            type="checkbox"
                            checked={highValueAck}
                            onChange={(e) => setHighValueAck(e.target.checked)}
                            className="mt-0.5 accent-coral"
                          />
                          <span className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            This order exceeds ₹
                            {preview.high_value_threshold_inr}. I explicitly
                            approve placing this high-value order.
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {user && cart && cart.items.length > 0 && (
              <div className="border-t border-border bg-surface px-6 py-4">
                <div className="space-y-1.5 text-xs text-muted">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-medium text-charcoal">
                      ₹{cart.subtotal_inr}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery fee</span>
                    <span className="font-medium text-charcoal">
                      {cart.delivery_fee_inr === 0
                        ? "Free"
                        : `₹${cart.delivery_fee_inr}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Taxes (5% GST)</span>
                    <span className="font-medium text-charcoal">
                      ₹{cart.taxes_inr}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-charcoal">
                    <span>Total</span>
                    <span>₹{cart.total_inr}</span>
                  </div>
                </div>

                {!preview ? (
                  <Button
                    onClick={handlePreview}
                    disabled={busy}
                    className="mt-4 w-full"
                    size="lg"
                  >
                    {busy ? "Validating..." : "Preview order"}
                  </Button>
                ) : (
                  <Button
                    onClick={handlePlaceOrder}
                    disabled={
                      busy || (preview.requires_high_value_ack && !highValueAck)
                    }
                    className="mt-4 w-full"
                    size="lg"
                  >
                    {busy
                      ? "Placing order..."
                      : `Confirm & place ₹${preview.cart.total_inr}`}
                  </Button>
                )}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
