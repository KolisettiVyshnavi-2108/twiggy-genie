'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { CITIES, DIET_VALUES } from '@twiggy/shared';
import { apiFetch, getStoredToken, type ProfileData } from '@/lib/api';

const COMMON_ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

export default function ProfilePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [city, setCity] = useState<string>('Bengaluru');
  const [addressLine, setAddressLine] = useState('');
  const [diet, setDiet] = useState<ProfileData['diet']>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [customAllergen, setCustomAllergen] = useState('');
  const [budgetRupees, setBudgetRupees] = useState('');

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    apiFetch<{ profile: ProfileData }>('/api/profile')
      .then(({ profile }) => {
        setCity(profile.city);
        setAddressLine(profile.addressLine);
        setDiet(profile.diet);
        setAllergens(profile.allergens);
        setBudgetRupees(
          profile.defaultBudgetPaise !== null ? String(profile.defaultBudgetPaise / 100) : '',
        );
      })
      .catch(() => router.replace('/login'))
      .finally(() => setLoading(false));
  }, [router]);

  function toggleAllergen(a: string) {
    setSaved(false);
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  function addCustomAllergen() {
    const v = customAllergen.trim().toLowerCase();
    if (!v) return;
    if (!allergens.includes(v)) setAllergens((prev) => [...prev, v]);
    setCustomAllergen('');
    setSaved(false);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const budgetVal = budgetRupees.trim() ? Number(budgetRupees) : null;
      const { profile } = await apiFetch<{ profile: ProfileData }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          city,
          addressLine: addressLine.trim() || undefined,
          diet,
          allergens,
          defaultBudgetPaise: budgetVal && budgetVal > 0 ? Math.round(budgetVal * 100) : null,
        }),
      });
      setAllergens(profile.allergens);
      setAddressLine(profile.addressLine);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#64615b]">
        Loading profile…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-xs font-bold text-[#18181b] hover:bg-[#f3efe9]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Genie
        </Link>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803d]">
          <ShieldCheck className="h-4 w-4" />
          Enforced on every MCP tool call
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-3xl border border-[#e7e0d6] bg-white p-6 shadow-sm"
      >
        <div>
          <h1 className="text-xl font-extrabold text-[#18181b]">Safety & Delivery Profile</h1>
          <p className="mt-1 text-xs text-[#64615b]">
            Updating your address, diet, or allergens invalidates any pending order confirmation ID automatically.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#524f49]">City</label>
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setSaved(false);
              }}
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
              onChange={(e) => {
                setDiet(e.target.value as ProfileData['diet']);
                setSaved(false);
              }}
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
          <label className="mb-1 block text-xs font-bold text-[#524f49]">Delivery Address</label>
          <input
            value={addressLine}
            onChange={(e) => {
              setAddressLine(e.target.value);
              setSaved(false);
            }}
            className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 text-sm outline-none focus:border-[#ea580c] focus:bg-white"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-[#524f49]">
            Default Budget Cap (₹, optional)
          </label>
          <input
            type="number"
            min="1"
            value={budgetRupees}
            onChange={(e) => {
              setBudgetRupees(e.target.value);
              setSaved(false);
            }}
            placeholder="No default cap"
            className="w-full rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 text-sm outline-none focus:border-[#ea580c] focus:bg-white"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-bold text-[#524f49]">
            Blocked Allergens (normalized incl. Hinglish aliases like moongfali, kaju, doodh)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...COMMON_ALLERGENS, ...allergens])].map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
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
          <div className="mt-3 flex gap-2">
            <input
              value={customAllergen}
              onChange={(e) => setCustomAllergen(e.target.value)}
              placeholder="Add allergen (e.g., cashews, prawns)"
              className="flex-1 rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3 py-2 text-xs outline-none focus:border-[#ea580c]"
            />
            <button
              type="button"
              onClick={addCustomAllergen}
              className="rounded-xl border border-[#e7e0d6] px-3.5 py-2 text-xs font-bold text-[#18181b] hover:bg-[#f3efe9]"
            >
              Add
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3 text-xs text-[#dc2626]">
            {error}
          </div>
        )}
        {saved && (
          <div className="flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#ecfdf3] p-3 text-xs font-semibold text-[#15803d]">
            <CheckCircle2 className="h-4 w-4" />
            Profile saved! Guardrails are active immediately.
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-[#ea580c] py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#c2410c] disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save Safety Profile'}
        </button>
      </form>
    </div>
  );
}
