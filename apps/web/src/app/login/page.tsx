'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { QrCode, ShieldCheck, Sparkles } from 'lucide-react';
import { CITIES, DIET_VALUES } from '@twiggy/shared';
import { apiFetch, setStoredToken } from '@/lib/api';

const COMMON_ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState<(typeof CITIES)[number]>('Bengaluru');
  const [diet, setDiet] = useState<(typeof DIET_VALUES)[number]>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState('500');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function loginWithDemo() {
    const demoEmail = 'demo@twiggy.local';
    const demoPassword = 'TwiggyDemo123!';
    setMode('login');
    setEmail(demoEmail);
    setPassword(demoPassword);
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        token: null,
        body: JSON.stringify({ email: demoEmail, password: demoPassword }),
      });
      setStoredToken(res.token);
      router.push('/');
    } catch (err) {
      setError(
        err instanceof Error
          ? `Demo login failed: ${err.message}`
          : 'Demo login failed. Make sure the API server is running on port 4000.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload =
        mode === 'login'
          ? { email, password }
          : {
              email,
              password,
              name,
              city,
              diet,
              allergens,
              defaultBudgetPaise: Number(budget) > 0 ? Math.round(Number(budget) * 100) : null,
            };
      const res = await apiFetch<{ token: string }>(
        mode === 'login' ? '/api/auth/login' : '/api/auth/signup',
        {
          method: 'POST',
          token: null,
          body: JSON.stringify(payload),
        },
      );
      setStoredToken(res.token);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ea580c] text-white shadow-md">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#18181b]">
            Twiggy Genie
          </h1>
          <p className="mt-1 text-sm text-[#64615b]">
            Safe, guardrail-enforced AI food ordering over MCP
          </p>
        </div>

        <div className="overflow-hidden rounded-3xl border border-[#e7e0d6] bg-white shadow-sm">
          <div className="flex border-b border-[#e7e0d6] bg-[#faf8f5] p-1.5">
            {(['login', 'signup'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setMode(tab);
                  setError(null);
                }}
                className={`flex-1 rounded-2xl py-2 text-xs font-bold transition-colors ${
                  mode === tab ? 'bg-white text-[#18181b] shadow-xs' : 'text-[#64615b]'
                }`}
              >
                {tab === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-bold text-[#524f49]">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Mehta"
                  className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 text-sm outline-none focus:border-[#ea580c] focus:bg-white"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-[#524f49]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 text-sm outline-none focus:border-[#ea580c] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#524f49]">Password</label>
              <input
                type="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 text-sm outline-none focus:border-[#ea580c] focus:bg-white"
              />
            </div>

            {mode === 'signup' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#524f49]">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value as (typeof CITIES)[number])}
                      className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3 py-2.5 text-sm outline-none focus:border-[#ea580c]"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#524f49]">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as (typeof DIET_VALUES)[number])}
                      className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3 py-2.5 text-sm outline-none focus:border-[#ea580c]"
                    >
                      {DIET_VALUES.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[#524f49]">
                    Default Budget (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2 text-sm outline-none focus:border-[#ea580c]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#524f49]">
                    Allergens (hard-blocked in code)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#dc2626] bg-[#fef2f2] text-[#dc2626]'
                              : 'border-[#e7e0d6] bg-[#faf8f5] text-[#524f49]'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3 text-xs text-[#dc2626]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#ea580c] py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#c2410c] disabled:opacity-50"
            >
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="border-t border-[#e7e0d6] bg-[#faf8f5] px-6 py-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-[#524f49]">
                <div className="flex items-center gap-1 font-bold text-[#18181b]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#15803d]" />
                  Demo Reviewer Account
                </div>
                <div className="font-mono text-[11px] text-[#64615b]">
                  demo@twiggy.local / TwiggyDemo123!
                </div>
                <div className="text-[10px] text-[#8a847a]">Bengaluru · veg · no peanut · ₹500</div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void loginWithDemo()}
                className="shrink-0 rounded-xl bg-[#ea580c] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#c2410c] disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Use Demo'}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-center gap-4 text-xs text-[#64615b]">
          <Link href="/qr" className="inline-flex items-center gap-1 font-semibold text-[#ea580c] hover:underline">
            <QrCode className="h-3.5 w-3.5" />
            Printable QR Gallery
          </Link>
        </div>
      </div>
    </div>
  );
}
