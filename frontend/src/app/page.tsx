"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { api } from "@/lib/api";
import type { SearchResultItem } from "@/lib/types";

const QUICK_PROMPTS = [
  "Spicy veg dinner under ₹400 in 30 mins",
  "Jain lunch with zero peanuts",
  "Top-rated South Indian near me",
];

const CUISINE_TILES = [
  {
    name: "South Indian",
    img: "/images/cuisine-south-indian.jpg",
    note: "Dosas, idlis & filter coffee",
  },
  {
    name: "North Indian",
    img: "/images/cuisine-north-indian.jpg",
    note: "Rich curries & charred naan",
  },
  {
    name: "Chinese",
    img: "/images/cuisine-asian.jpg",
    note: "Wok bowls, dim sum & spice",
  },
];

export default function LandingPage() {
  const router = useRouter();
  const { token, user } = useApp();
  const [query, setQuery] = useState("");
  const [featured, setFeatured] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setApiError(null);
    api
      .searchRestaurants({ city: user?.city, limit: 6, open_only: true }, token)
      .then((res) => {
        if (active) setFeatured(res.results);
      })
      .catch(() => {
        if (active)
          setApiError(
            "Backend API is offline or unreachable at localhost:8000. Start FastAPI and PostgreSQL to load live restaurants."
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, user?.city]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      router.push("/restaurants");
      return;
    }
    router.push(`/restaurants?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="pb-24">
      {/* Hero */}
      <section className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 lg:px-8 lg:pt-16">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6"
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-charcoal shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-coral" />
              AI ordering with strict dietary & allergen guardrails
            </span>

            <h1 className="mt-6 font-serif text-4xl font-semibold leading-[1.08] tracking-tight text-charcoal sm:text-6xl">
              Crave it in plain words.{" "}
              <span className="text-coral">Genie</span> handles the rest.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Order naturally through web chat or connect Claude, ChatGPT, and
              Cursor via our remote MCP server — backed by the same live cart,
              ETA math, and safety checks.
            </p>

            <form
              onSubmit={handleSearch}
              className="mt-8 flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-2 shadow-soft sm:flex-row sm:items-center"
            >
              <div className="flex flex-1 items-center gap-2.5 px-3">
                <Search className="h-4.5 w-4.5 shrink-0 text-muted" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search dosa, paneer, biryani, or restaurant..."
                  className="h-11 w-full bg-transparent text-sm text-charcoal placeholder:text-muted/80 outline-none"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="lg">
                  Explore
                </Button>
                <Link
                  href={
                    query.trim()
                      ? `/genie?q=${encodeURIComponent(query.trim())}`
                      : "/genie"
                  }
                >
                  <Button type="button" variant="dark" size="lg">
                    <Sparkles className="h-4 w-4 text-coral" />
                    Ask Genie
                  </Button>
                </Link>
              </div>
            </form>

            <div className="mt-4 flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <Link
                  key={prompt}
                  href={`/genie?q=${encodeURIComponent(prompt)}`}
                  className="rounded-full border border-border bg-surface/80 px-3 py-1.5 text-xs font-medium text-muted transition hover:border-coral/40 hover:text-charcoal"
                >
                  “{prompt}”
                </Link>
              ))}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55 }}
            className="relative lg:col-span-6"
          >
            <div className="overflow-hidden rounded-[2rem] border border-border bg-cream shadow-soft">
              <img
                src="/images/hero-feast.jpg"
                alt="Warm editorial spread of Indian gourmet dishes"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>

            <div className="absolute -bottom-5 left-5 right-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/95 px-5 py-3.5 shadow-soft backdrop-blur-sm sm:left-8 sm:right-auto">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral-soft text-coral">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-bold text-charcoal">
                    Zero allergen leaks
                  </p>
                  <p className="text-[11px] text-muted">
                    Backend-verified before every cart add
                  </p>
                </div>
              </div>
              <div className="hidden h-8 w-px bg-border sm:block" />
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-charcoal">
                  <Zap className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-xs font-bold text-charcoal">
                    Live ETA math
                  </p>
                  <p className="text-[11px] text-muted">
                    Prep time + urban distance
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Cuisines */}
      <section className="mx-auto mt-12 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-charcoal sm:text-3xl">
              Explore by cuisine
            </h2>
            <p className="mt-1 text-sm text-muted">
              Curated menus across 6 Indian cities with live diet filtering.
            </p>
          </div>
          <Link
            href="/restaurants"
            className="inline-flex items-center gap-1 text-sm font-semibold text-coral hover:underline"
          >
            See all <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-3">
          {CUISINE_TILES.map((cuisine) => (
            <Link
              key={cuisine.name}
              href={`/restaurants?cuisine=${encodeURIComponent(cuisine.name)}`}
              className="group relative overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
            >
              <img
                src={cuisine.img}
                alt={cuisine.name}
                className="aspect-[16/10] w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-charcoal/75 via-charcoal/15 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 text-ivory">
                <p className="font-serif text-xl font-semibold">
                  {cuisine.name}
                </p>
                <p className="text-xs text-ivory/80">{cuisine.note}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured live restaurants */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-charcoal sm:text-3xl">
              Featured open kitchens
            </h2>
            <p className="mt-1 text-sm text-muted">
              {user
                ? `Filtered live for your ${user.diet} profile in ${user.city}.`
                : "Top-rated open kitchens fetched live from the Twiggy Genie API."}
            </p>
          </div>
          <Link href="/restaurants">
            <Button variant="outline" size="sm">
              Browse directory
            </Button>
          </Link>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-72 animate-pulse rounded-2xl border border-border bg-cream/60"
                />
              ))}
            </div>
          ) : apiError ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center shadow-card">
              <p className="text-sm font-semibold text-charcoal">
                Live catalog unavailable
              </p>
              <p className="mx-auto mt-1.5 max-w-lg text-sm text-muted">
                {apiError}
              </p>
              <div className="mt-5 flex justify-center gap-3">
                <Link href="/restaurants">
                  <Button variant="outline">Open discovery page</Button>
                </Link>
                <Link href="/auth">
                  <Button>Sign in / setup profile</Button>
                </Link>
              </div>
            </div>
          ) : featured.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
              No matching open restaurants found for your current filters.
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((item, i) => (
                <RestaurantCard
                  key={item.restaurant.id}
                  item={item}
                  index={i}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* MCP ecosystem strip */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 rounded-[2rem] border border-border bg-charcoal p-8 text-ivory sm:flex-row sm:items-center sm:p-10">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-coral-soft">
              <Terminal className="h-3.5 w-3.5 text-coral" />
              Remote Streamable HTTP MCP Server
            </span>
            <h3 className="mt-4 font-serif text-2xl font-semibold sm:text-3xl">
              Order from Claude, ChatGPT, or Cursor
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ivory/75">
              Connect any MCP-compatible assistant to{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-ivory">
                /mcp
              </code>{" "}
              using your personal bearer token. All 8 tools enforce identical
              dietary, allergen, closed-store, and confirmation guardrails.
            </p>
          </div>
          <Link href={user ? "/profile" : "/auth"}>
            <Button size="lg" className="shrink-0">
              Get your MCP token
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
