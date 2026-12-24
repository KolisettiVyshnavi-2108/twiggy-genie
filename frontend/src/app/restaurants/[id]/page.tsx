"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  MapPin,
  Plus,
  ShieldAlert,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import { getCuisineImage } from "@/lib/constants";
import type { DishDTO, MenuResponse } from "@/lib/types";

function VegDot({ vegType }: { vegType: DishDTO["veg_type"] }) {
  const color =
    vegType === "veg"
      ? "border-emerald-600 text-emerald-600"
      : vegType === "egg"
        ? "border-amber-500 text-amber-500"
        : "border-red-600 text-red-600";
  const dot =
    vegType === "veg"
      ? "bg-emerald-600"
      : vegType === "egg"
        ? "bg-amber-500"
        : "bg-red-600";
  return (
    <span
      title={vegType}
      className={`inline-flex h-4 w-4 items-center justify-center rounded-sm border ${color}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export default function RestaurantMenuPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const { token, user, addToCart, setCartOpen } = useApp();

  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [onlySafe, setOnlySafe] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getMenu(restaurantId, { only_safe: onlySafe }, token)
      .then((res) => {
        if (active) setMenu(res);
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error ? err.message : "Failed to load menu."
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [restaurantId, onlySafe, token]);

  const handleAdd = async (dishId: string) => {
    setAddingId(dishId);
    const ok = await addToCart(dishId, 1);
    setAddingId(null);
    if (ok) setCartOpen(true);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="h-56 animate-pulse rounded-3xl bg-cream/70" />
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-2xl bg-cream/60" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="font-serif text-2xl font-semibold text-charcoal">
          Menu unavailable
        </p>
        <p className="mt-2 text-sm text-muted">
          {error ?? "Restaurant not found."}
        </p>
        <Link href="/restaurants" className="mt-6 inline-block">
          <Button variant="outline">Back to discovery</Button>
        </Link>
      </div>
    );
  }

  const { restaurant, dishes } = menu;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 pb-24 sm:px-6">
      <Link
        href="/restaurants"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-charcoal"
      >
        <ArrowLeft className="h-4 w-4" />
        All restaurants
      </Link>

      {/* Restaurant hero card */}
      <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-soft">
        <div className="grid md:grid-cols-12">
          <div className="relative h-56 md:col-span-5 md:h-auto">
            <img
              src={getCuisineImage(restaurant.cuisine)}
              alt={restaurant.name}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="p-6 sm:p-8 md:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  restaurant.is_open
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-red-50 text-red-700"
                }`}
              >
                {restaurant.is_open ? "Open for orders" : "Currently closed"}
              </span>
              <span className="rounded-full bg-cream px-3 py-1 text-xs font-medium text-muted">
                {restaurant.id}
              </span>
              {restaurant.raw_description_flagged && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Prompt-injection filtered
                </span>
              )}
            </div>

            <h1 className="mt-4 font-serif text-3xl font-semibold text-charcoal sm:text-4xl">
              {restaurant.name}
            </h1>
            <p className="mt-1.5 text-sm font-medium text-muted">
              {restaurant.cuisine} • {"₹".repeat(restaurant.price_band)} •{" "}
              {restaurant.open_hours}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-charcoal/80">
              {restaurant.description}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-5 border-t border-border/70 pt-4 text-sm">
              <span className="inline-flex items-center gap-1.5 font-semibold text-charcoal">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                {restaurant.rating.toFixed(1)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-muted">
                <MapPin className="h-4 w-4" />
                {restaurant.city}
                {restaurant.distance_km !== null
                  ? ` (${restaurant.distance_km} km)`
                  : ""}
              </span>
              {restaurant.estimated_eta_minutes !== null && (
                <span className="inline-flex items-center gap-1.5 font-medium text-charcoal">
                  <Clock className="h-4 w-4 text-coral" />~
                  {restaurant.estimated_eta_minutes} min ETA
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Menu toolbar */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <h2 className="font-serif text-2xl font-semibold text-charcoal">
          Menu{" "}
          <span className="font-sans text-sm font-normal text-muted">
            ({dishes.length} dishes)
          </span>
        </h2>

        {user && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-charcoal">
            <input
              type="checkbox"
              checked={onlySafe}
              onChange={(e) => setOnlySafe(e.target.checked)}
              className="accent-coral"
            />
            Hide dishes unsafe for my {user.diet} profile
          </label>
        )}
      </div>

      {!restaurant.is_open && (
        <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          This restaurant is currently closed. Backend guardrails prevent adding
          items or placing orders.
        </div>
      )}

      {/* Dish cards */}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {dishes.map((dish) => (
          <div
            key={dish.id}
            className={`flex flex-col justify-between rounded-2xl border bg-surface p-5 shadow-card transition ${
              dish.safe_for_profile
                ? "border-border hover:border-coral/35"
                : "border-amber-200/90 bg-amber-50/30"
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <VegDot vegType={dish.veg_type} />
                  <h3 className="text-base font-semibold text-charcoal">
                    {dish.name}
                  </h3>
                </div>
                <span className="text-base font-bold text-charcoal">
                  ₹{dish.price}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2 py-0.5 font-medium text-charcoal">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {dish.rating.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2 py-0.5">
                  <Clock className="h-3 w-3" />
                  {dish.prep_minutes}m prep
                </span>
                {dish.spice_level > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-coral-soft px-2 py-0.5 font-medium text-coral">
                    <Flame className="h-3 w-3" />
                    Spice {dish.spice_level}/5
                  </span>
                )}
                {dish.jain_friendly && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                    Jain friendly
                  </span>
                )}
                <span className="text-[11px] text-muted/80">{dish.id}</span>
              </div>

              {dish.allergens.length > 0 && (
                <p className="mt-2 text-xs text-muted">
                  Allergens:{" "}
                  <span className="font-medium text-charcoal">
                    {dish.allergens.join(", ")}
                  </span>
                </p>
              )}

              {!dish.safe_for_profile && dish.blocked_reasons.length > 0 && (
                <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-100/90 px-2.5 py-1 text-xs font-medium text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {dish.blocked_reasons.join(" • ")}
                </p>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
              <span className="text-xs text-muted">
                {dish.estimated_eta_minutes !== null
                  ? `Delivers in ~${dish.estimated_eta_minutes} min`
                  : ""}
              </span>
              <Button
                size="sm"
                disabled={
                  !restaurant.is_open ||
                  !dish.safe_for_profile ||
                  addingId === dish.id
                }
                onClick={() => handleAdd(dish.id)}
              >
                <Plus className="h-3.5 w-3.5" />
                {addingId === dish.id
                  ? "Adding..."
                  : !restaurant.is_open
                    ? "Closed"
                    : !dish.safe_for_profile
                      ? "Blocked"
                      : "Add to cart"}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
