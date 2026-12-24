"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal, RefreshCw } from "lucide-react";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import type { SearchResultItem } from "@/lib/types";

function RestaurantsContent() {
  const params = useSearchParams();
  const { token, user } = useApp();

  const [query, setQuery] = useState(params.get("q") ?? "");
  const [city, setCity] = useState(params.get("city") ?? "");
  const [cuisine, setCuisine] = useState(params.get("cuisine") ?? "");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [minRating, setMinRating] = useState("");
  const [openOnly, setOpenOnly] = useState(true);

  const [cities, setCities] = useState<string[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getFilterOptions()
      .then((opts) => {
        setCities(opts.cities);
        setCuisines(opts.cuisines);
      })
      .catch(() => {
        // filter options stay empty when backend is offline
      });
  }, []);

  const fetchResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchRestaurants(
        {
          q: query.trim() || undefined,
          city: city || undefined,
          cuisine: cuisine || undefined,
          max_price: maxPrice ? Number(maxPrice) : undefined,
          max_eta: maxEta ? Number(maxEta) : undefined,
          min_rating: minRating ? Number(minRating) : undefined,
          open_only: openOnly,
          limit: 60,
        },
        token
      );
      setResults(res.results);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load restaurants from backend API."
      );
      setResults([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [query, city, cuisine, maxPrice, maxEta, minRating, openOnly, token]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const resetFilters = () => {
    setQuery("");
    setCity("");
    setCuisine("");
    setMaxPrice("");
    setMaxEta("");
    setMinRating("");
    setOpenOnly(true);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-charcoal sm:text-4xl">
            Discover restaurants
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            {user
              ? `Automatically filtering out unsafe dishes for your ${user.diet} profile${user.allergens.length ? ` (no ${user.allergens.join(", ")})` : ""}.`
              : "Sign in to automatically filter menus by your dietary and allergen preferences."}
          </p>
        </div>
        <span className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-charcoal">
          {total} restaurant{total === 1 ? "" : "s"}
        </span>
      </div>

      {/* Filter bar */}
      <div className="mt-6 rounded-2xl border border-border bg-surface p-4 shadow-card">
        <div className="grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant or dish..."
              className="h-10 w-full rounded-xl border border-border bg-ivory pl-9 pr-3 text-sm text-charcoal outline-none focus:border-coral"
            />
          </div>

          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="h-10 rounded-xl border border-border bg-ivory px-3 text-sm text-charcoal outline-none focus:border-coral"
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="h-10 rounded-xl border border-border bg-ivory px-3 text-sm text-charcoal outline-none focus:border-coral"
          >
            <option value="">All cuisines</option>
            {cuisines.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max dish ₹"
            className="h-10 rounded-xl border border-border bg-ivory px-3 text-sm text-charcoal outline-none focus:border-coral"
          />

          <input
            type="number"
            min={1}
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max ETA min"
            className="h-10 rounded-xl border border-border bg-ivory px-3 text-sm text-charcoal outline-none focus:border-coral"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-charcoal">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Refinements:
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="accent-coral"
              />
              Open now only
            </label>
            <select
              value={minRating}
              onChange={(e) => setMinRating(e.target.value)}
              className="rounded-lg border border-border bg-ivory px-2 py-1 text-xs outline-none focus:border-coral"
            >
              <option value="">Any rating</option>
              <option value="3.5">3.5★+</option>
              <option value="4.0">4.0★+</option>
              <option value="4.5">4.5★+</option>
            </select>
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-coral hover:underline"
          >
            Reset filters
          </button>
        </div>
      </div>

      {/* Results */}
      <div className="mt-8">
        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-72 animate-pulse rounded-2xl border border-border bg-cream/60"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center shadow-card">
            <p className="text-sm font-semibold text-charcoal">
              Could not reach the restaurant catalog
            </p>
            <p className="mt-1.5 text-sm text-muted">{error}</p>
            <Button onClick={fetchResults} variant="outline" className="mt-4">
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center shadow-card">
            <p className="text-base font-semibold text-charcoal">
              No matching restaurants
            </p>
            <p className="mt-1 text-sm text-muted">
              Try relaxing your city, budget, or ETA filters.
            </p>
            <Button onClick={resetFilters} variant="outline" className="mt-4">
              Reset filters
            </Button>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((item, idx) => (
              <RestaurantCard
                key={item.restaurant.id}
                item={item}
                index={idx}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function RestaurantsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-6 py-12 text-sm text-muted">
          Loading discovery...
        </div>
      }
    >
      <RestaurantsContent />
    </Suspense>
  );
}
