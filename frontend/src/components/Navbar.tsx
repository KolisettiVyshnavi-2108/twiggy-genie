"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShoppingBag,
  Sparkles,
  User,
  UtensilsCrossed,
  Clock3,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/restaurants", label: "Explore", icon: UtensilsCrossed },
  { href: "/genie", label: "Genie AI", icon: Sparkles },
  { href: "/orders", label: "Orders", icon: Clock3 },
];

export function Navbar() {
  const pathname = usePathname();
  const { user, cart, setCartOpen } = useApp();
  const itemCount = cart?.item_count ?? 0;

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-ivory/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral text-white shadow-sm">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <span className="font-serif text-xl font-semibold tracking-tight text-charcoal">
            Twiggy <span className="text-coral">Genie</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map(({ href, label, icon: Icon }) => {
            const active =
              pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-cream text-charcoal"
                    : "text-muted hover:bg-cream/60 hover:text-charcoal"
                )}
              >
                <Icon
                  className={cn("h-4 w-4", active && href === "/genie" && "text-coral")}
                />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          <Link
            href={user ? "/profile" : "/auth"}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium text-charcoal transition hover:border-charcoal/25"
          >
            <User className="h-4 w-4 text-muted" />
            <span className="hidden max-w-[110px] truncate sm:inline">
              {user ? user.full_name.split(" ")[0] : "Sign in"}
            </span>
          </Link>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label="Open cart"
            className="relative inline-flex items-center gap-2 rounded-xl bg-charcoal px-3.5 py-2 text-sm font-semibold text-ivory transition hover:bg-charcoal/90"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">Cart</span>
            {itemCount > 0 && (
              <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-coral px-1.5 text-[11px] font-bold text-white">
                {itemCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Mobile bottom quick nav */}
      <div className="flex items-center justify-around border-t border-border/60 bg-ivory py-1.5 md:hidden">
        {NAV_LINKS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-medium",
                active ? "bg-cream text-coral" : "text-muted"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
