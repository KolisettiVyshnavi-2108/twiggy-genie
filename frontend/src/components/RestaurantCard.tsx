"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Clock, MapPin, ShieldAlert, Star } from "lucide-react";
import { getCuisineImage } from "@/lib/constants";
import type { SearchResultItem } from "@/lib/types";

export function RestaurantCard({
  item,
  index = 0,
}: {
  item: SearchResultItem;
  index?: number;
}) {
  const { restaurant, matching_safe_dishes, min_price_inr, best_eta_minutes } =
    item;
  const imageSrc = getCuisineImage(restaurant.cuisine);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.25) }}
    >
      <Link
        href={`/restaurants/${restaurant.id}`}
        className="group block overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:border-coral/40 hover:shadow-soft"
      >
        <div className="relative h-44 w-full overflow-hidden bg-cream">
          <img
            src={imageSrc}
            alt={`${restaurant.name} - ${restaurant.cuisine}`}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm ${
                restaurant.is_open
                  ? "bg-ivory/95 text-emerald-700"
                  : "bg-charcoal/90 text-ivory"
              }`}
            >
              {restaurant.is_open ? "Open" : "Closed"}
            </span>
            {restaurant.raw_description_flagged && (
              <span
                title="Untrusted description text was sanitized by backend guardrails"
                className="inline-flex items-center gap-1 rounded-full bg-amber-100/95 px-2 py-1 text-[11px] font-semibold text-amber-800"
              >
                <ShieldAlert className="h-3 w-3" />
                Filtered
              </span>
            )}
          </div>
          <div className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-charcoal/85 px-2.5 py-1 text-xs font-semibold text-ivory backdrop-blur-sm">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {restaurant.rating.toFixed(1)}
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-serif text-lg font-semibold leading-snug text-charcoal group-hover:text-coral">
                {restaurant.name}
              </h3>
              <p className="mt-0.5 text-xs font-medium text-muted">
                {restaurant.cuisine} • {"₹".repeat(restaurant.price_band)}
              </p>
            </div>
            <span className="rounded-lg bg-cream px-2 py-1 text-[11px] font-medium text-muted">
              {restaurant.id}
            </span>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/70 pt-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              {restaurant.city}
            </span>
            {best_eta_minutes !== null && (
              <span className="inline-flex items-center gap-1 font-medium text-charcoal">
                <Clock className="h-3.5 w-3.5 text-coral" />
                {best_eta_minutes} min
              </span>
            )}
            <span className="ml-auto font-medium text-charcoal">
              {matching_safe_dishes} safe{" "}
              {min_price_inr !== null ? `• from ₹${min_price_inr}` : ""}
            </span>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
