"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { ApiError, api } from "@/lib/api";
import { ALLERGEN_OPTIONS, DIET_OPTIONS } from "@/lib/constants";
import type { DietType } from "@/lib/types";

export default function AuthPage() {
  const router = useRouter();
  const { setSession, showToast } = useApp();

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api.login({ email, password });
        await setSession(res.token, res.user);
        showToast("Welcome back!", "success");
      } else {
        const res = await api.signup({
          email,
          full_name: fullName,
          password,
          diet,
          allergens,
          city,
          budget_inr: budget ? Number(budget) : null,
        });
        await setSession(res.token, res.user);
        showToast("Account created!", "success");
      }
      router.push("/restaurants");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Authentication failed.",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEvalDemo = async () => {
    setBusy(true);
    try {
      const { token } = await api.createEvalToken({
        diet,
        allergens,
        city,
        budget: budget ? Number(budget) : 500,
      });
      const me = await api.me(token);
      await setSession(token, me);
      showToast(`Isolated ${diet} profile created`, "success");
      router.push("/restaurants");
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : "Could not reach backend API.",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="rounded-3xl border border-border bg-surface p-6 shadow-soft sm:p-8">
        <div className="flex items-center justify-center gap-1 rounded-2xl bg-cream p-1">
          {(["login", "signup"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMode(tab)}
              className={`flex-1 rounded-xl py-2 text-sm font-semibold capitalize transition ${
                mode === tab
                  ? "bg-surface text-charcoal shadow-sm"
                  : "text-muted hover:text-charcoal"
              }`}
            >
              {tab === "login" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>

        <h1 className="mt-6 font-serif text-2xl font-semibold text-charcoal">
          {mode === "login" ? "Welcome back" : "Create your dining profile"}
        </h1>
        <p className="mt-1 text-sm text-muted">
          Your dietary restrictions and allergens are enforced strictly on every
          order.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {mode === "signup" && (
            <div>
              <label className="text-xs font-semibold text-charcoal">
                Full name
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
              />
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-charcoal">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-charcoal">
              Password
            </label>
            <input
              type="password"
              required
              minLength={mode === "signup" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3.5 text-sm outline-none focus:border-coral"
            />
          </div>

          {mode === "signup" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-charcoal">
                    Diet
                  </label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3 text-sm outline-none focus:border-coral"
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
                    City
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-ivory px-3 text-sm outline-none focus:border-coral"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-charcoal">
                  Allergens to strictly block
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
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
            </>
          )}

          <Button type="submit" disabled={busy} size="lg" className="w-full">
            {busy
              ? "Please wait..."
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </Button>
        </form>

        <div className="mt-6 border-t border-border pt-5">
          <p className="text-xs text-muted">
            Hackathon judge or testing? Provision a fresh isolated session via{" "}
            <code className="rounded bg-cream px-1 py-0.5">
              POST /api/eval/token
            </code>
            :
          </p>
          <div className="mt-3 flex gap-2">
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as DietType)}
              className="h-10 rounded-xl border border-border bg-ivory px-3 text-xs font-medium outline-none"
            >
              {DIET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="dark"
              onClick={handleEvalDemo}
              disabled={busy}
              className="flex-1"
            >
              <Sparkles className="h-4 w-4 text-coral" />
              Try isolated demo profile
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
