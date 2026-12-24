"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, LogOut, ShieldCheck, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { MCP_ENDPOINT_URL, api } from "@/lib/api";
import { ALLERGEN_OPTIONS, DIET_OPTIONS } from "@/lib/constants";
import type { DietType } from "@/lib/types";

export default function ProfilePage() {
  const { token, user, setSession, logout, showToast } = useApp();

  const [fullName, setFullName] = useState("");
  const [diet, setDiet] = useState<DietType>("nonveg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    setFullName(user.full_name);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setCity(user.city);
    setBudget(user.budget_inr ? String(user.budget_inr) : "");
    setAddress(user.default_address ?? "");
  }, [user]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      await api.updateProfile(token, {
        full_name: fullName,
        diet,
        allergens,
        city,
        budget_inr: budget ? Number(budget) : null,
        default_address: address || null,
      });
      const refreshed = await api.me(token);
      await setSession(token, refreshed);
      showToast("Preferences saved", "success");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Failed to save profile.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const copyMcpConfig = async () => {
    if (!token) return;
    const config = JSON.stringify(
      {
        mcpServers: {
          "twiggy-genie": {
            url: MCP_ENDPOINT_URL,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2
    );
    await navigator.clipboard.writeText(config);
    setCopied(true);
    showToast("MCP config copied", "success");
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-coral" />
        <h1 className="mt-4 font-serif text-3xl font-semibold text-charcoal">
          Your dining profile
        </h1>
        <p className="mt-2 text-sm text-muted">
          Sign in to configure diet, allergens, budget, and your remote MCP
          bearer token.
        </p>
        <Link href="/auth" className="mt-6 inline-block">
          <Button>Sign in</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 pb-24 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-charcoal">
            Profile & preferences
          </h1>
          <p className="mt-1 text-sm text-muted">{user.email}</p>
        </div>
        <Button variant="outline" size="sm" onClick={logout}>
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </div>

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-3xl border border-border bg-surface p-6 shadow-card sm:p-8"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-charcoal">
              Display name
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-charcoal">City</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-charcoal">
              Dietary preference
            </label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as DietType)}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            >
              {DIET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-charcoal">
              Typical budget (₹)
            </label>
            <input
              type="number"
              min={0}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="e.g. 500"
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-charcoal">
            Default delivery address
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Apartment, street, landmark"
            className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-charcoal">
            Declared allergens (strictly blocked by backend)
          </label>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
                    active
                      ? "border-coral bg-coral-soft text-coral"
                      : "border-border bg-ivory text-muted hover:text-charcoal"
                  }`}
                >
                  {a.replace("_", " ")}
                </button>
              );
            })}
          </div>
        </div>

        <Button type="submit" disabled={saving} size="lg">
          {saving ? "Saving..." : "Save preferences"}
        </Button>
      </form>

      {/* MCP Connection card */}
      <div className="rounded-3xl border border-border bg-charcoal p-6 text-ivory shadow-soft sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-coral-soft">
              <Terminal className="h-4 w-4 text-coral" />
              Connect External AI Assistants
            </span>
            <h2 className="mt-2 font-serif text-xl font-semibold">
              Streamable HTTP MCP Endpoint
            </h2>
            <p className="mt-1 text-xs text-ivory/75">
              Use this endpoint with Claude, ChatGPT, or Cursor to order using
              your exact dietary guardrails.
            </p>
          </div>
          <Button size="sm" onClick={copyMcpConfig}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy config"}
          </Button>
        </div>

        <div className="mt-4 rounded-xl bg-white/10 px-4 py-3 text-xs font-mono text-ivory/90">
          URL: {MCP_ENDPOINT_URL}
          <br />
          Bearer Token: {token ? `${token.slice(0, 10)}••••••••` : "none"}
        </div>
      </div>
    </div>
  );
}
