'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Printer, QrCode } from 'lucide-react';
import { CITIES } from '@twiggy/shared';
import { API_URL, formatRupees } from '@/lib/api';

interface QrSample {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    isOpenNow: boolean;
    openHours: string;
  };
  signatureDish: {
    id: string;
    name: string;
    pricePaise: number;
    vegType: string | null;
    jainFriendly: boolean | null;
    allergens: string[] | null;
  } | null;
  qrDataUrl?: string;
}

export default function QrGalleryPage() {
  const [city, setCity] = useState<string>('');
  const [samples, setSamples] = useState<QrSample[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '12' });
    if (city) qs.set('city', city);
    fetch(`${API_URL}/api/catalog/qr-samples?${qs.toString()}`)
      .then((r) => r.json())
      .then(async (data: { samples: QrSample[] }) => {
        const enriched = await Promise.all(
          (data.samples ?? []).map(async (s) => {
            const payload = s.signatureDish
              ? `${s.restaurant.id}:${s.signatureDish.id}`
              : s.restaurant.id;
            const qrDataUrl = await QRCode.toDataURL(payload, {
              width: 240,
              margin: 2,
              color: { dark: '#18181b', light: '#ffffff' },
            });
            return { ...s, qrDataUrl };
          }),
        );
        setSamples(enriched);
      })
      .finally(() => setLoading(false));
  }, [city]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-xs font-bold text-[#18181b] hover:bg-[#f3efe9]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Genie
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-extrabold text-[#18181b]">
              <QrCode className="h-5 w-5 text-[#ea580c]" />
              Printable Table & Dish QR Codes
            </h1>
            <p className="text-xs text-[#64615b]">
              Download any PNG and upload it in <strong>Scan QR</strong>, or scan straight from another screen.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-[#ea580c]"
          >
            <option value="">All 6 cities</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#ea580c] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#c2410c]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print sheet
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#64615b]">Generating QR codes…</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {samples.map((s) => {
            const code = s.signatureDish
              ? `${s.restaurant.id}:${s.signatureDish.id}`
              : s.restaurant.id;
            return (
              <div
                key={code}
                className="flex flex-col items-center rounded-3xl border border-[#e7e0d6] bg-white p-5 text-center shadow-xs break-inside-avoid"
              >
                <div className="mb-2 flex w-full items-center justify-between">
                  <span className="rounded-full bg-[#f3efe9] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#524f49]">
                    {code}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      s.restaurant.isOpenNow
                        ? 'bg-[#ecfdf3] text-[#15803d]'
                        : 'bg-[#fef2f2] text-[#dc2626]'
                    }`}
                  >
                    {s.restaurant.isOpenNow ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>

                {s.qrDataUrl && (
                  <img
                    src={s.qrDataUrl}
                    alt={`QR code for ${code}`}
                    className="my-2 h-44 w-44 rounded-2xl border border-[#e7e0d6] p-1"
                  />
                )}

                <h2 className="mt-1 text-sm font-extrabold text-[#18181b]">{s.restaurant.name}</h2>
                <p className="text-xs text-[#64615b]">
                  {s.restaurant.cuisine} · {s.restaurant.city} · ⭐ {s.restaurant.rating}
                </p>

                {s.signatureDish && (
                  <div className="mt-2 w-full rounded-xl bg-[#faf8f5] px-3 py-2 text-xs">
                    <div className="font-bold text-[#18181b]">{s.signatureDish.name}</div>
                    <div className="text-[11px] text-[#64615b]">
                      {formatRupees(s.signatureDish.pricePaise)} · {s.signatureDish.vegType ?? 'unknown'}
                      {s.signatureDish.allergens?.length
                        ? ` · contains ${s.signatureDish.allergens.join(', ')}`
                        : ' · allergen-free'}
                    </div>
                  </div>
                )}

                {s.qrDataUrl && (
                  <a
                    href={s.qrDataUrl}
                    download={`twiggy-qr-${code.replace(':', '-')}.png`}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#e7e0d6] px-3 py-2 text-xs font-bold text-[#18181b] hover:bg-[#fff3eb] hover:text-[#ea580c] print:hidden"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PNG
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
