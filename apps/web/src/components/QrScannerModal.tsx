'use client';

import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Keyboard,
  Loader2,
  Minus,
  Plus,
  QrCode,
  ShoppingBag,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatRupees,
  type CartData,
  type OrderData,
  type PreviewData,
  type QrDishView,
  type QrResolutionData,
} from '@/lib/api';
import { OrderTracker } from './OrderTracker';
import { PreviewCard } from './PreviewCard';

type ScanMode = 'camera' | 'upload' | 'manual';

export function QrScannerModal({
  open,
  onClose,
  onCartUpdated,
  onOrderPlaced,
  onAskGenie,
}: {
  open: boolean;
  onClose: () => void;
  onCartUpdated: (cart: CartData) => void;
  onOrderPlaced?: (order: OrderData) => void;
  onAskGenie: (prompt: string) => void;
}) {
  const [mode, setMode] = useState<ScanMode>('camera');
  const [manualCode, setManualCode] = useState('R040:D0988');
  const [openSampleCode, setOpenSampleCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [budgetOverrideNeeded, setBudgetOverrideNeeded] = useState(false);
  const [resolved, setResolved] = useState<QrResolutionData | null>(null);
  const [dishQty, setDishQty] = useState(1);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedMessage, setAddedMessage] = useState<string | null>(null);

  // Direct guardrail-enforced checkout right inside the QR scanner
  const [localCart, setLocalCart] = useState<CartData | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [firstHighValueConfirmDone, setFirstHighValueConfirmDone] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<OrderData | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  const syncCart = useCallback(async () => {
    try {
      const { cart } = await apiFetch<{ cart: CartData }>('/api/cart');
      setLocalCart(cart);
      onCartUpdated(cart);
    } catch {
      // ignore
    }
  }, [onCartUpdated]);

  useEffect(() => {
    if (open) {
      void syncCart();
      apiFetch<{
        samples: Array<{
          restaurant: { id: string; isOpenNow: boolean };
          signatureDish: { id: string } | null;
        }>;
      }>('/api/catalog/qr-samples?limit=3', { token: null })
        .then((d) => {
          const openSample = d.samples.find((s) => s.restaurant.isOpenNow);
          if (openSample) {
            const code = openSample.signatureDish
              ? `${openSample.restaurant.id}:${openSample.signatureDish.id}`
              : openSample.restaurant.id;
            setOpenSampleCode(code);
          }
        })
        .catch(() => {
          // ignore
        });
    }
  }, [open, syncCart]);

  const resolveCode = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setError('Enter or scan a Twiggy QR code (e.g., R001 or R001:D0001).');
        return;
      }
      setLoading(true);
      setError(null);
      setBudgetOverrideNeeded(false);
      setAddedMessage(null);
      setPreview(null);
      setPlacedOrder(null);
      setFirstHighValueConfirmDone(false);
      setDishQty(1);
      try {
        const data = await apiFetch<QrResolutionData>('/api/catalog/qr/resolve', {
          method: 'POST',
          body: JSON.stringify({ code: trimmed }),
        });
        setResolved(data);
        stopCamera();
      } catch (err) {
        setResolved(null);
        setError(err instanceof Error ? err.message : 'Failed to resolve QR code.');
      } finally {
        setLoading(false);
      }
    },
    [stopCamera],
  );

  // Camera scanning loop (native BarcodeDetector + jsQR fallback)
  useEffect(() => {
    if (!open || mode !== 'camera' || resolved || placedOrder) {
      stopCamera();
      return;
    }

    let cancelled = false;
    async function start() {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setMode('manual');
        setError('Camera is unavailable here. Switched to Enter Code (or use Upload QR).');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const BD = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
            };
          }
        ).BarcodeDetector;
        const detector = BD ? new BD({ formats: ['qr_code'] }) : null;

        const scanFrame = async () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          const video = videoRef.current;
          if (video.readyState >= 2) {
            if (detector) {
              try {
                const codes = await detector.detect(video);
                if (codes[0]?.rawValue) {
                  await resolveCode(codes[0].rawValue);
                  return;
                }
              } catch {
                // fall through to jsQR
              }
            }
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const hit = jsQR(img.data, img.width, img.height);
              if (hit?.data) {
                await resolveCode(hit.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(() => {
            void scanFrame();
          });
        };
        rafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      } catch (err) {
        setError(
          err instanceof Error
            ? `Camera permission denied or unavailable: ${err.message}. Use Upload QR or Enter Code.`
            : 'Could not start camera.',
        );
      }
    }

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode, resolved, placedOrder, resolveCode, stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setError(null);
      setBudgetOverrideNeeded(false);
      setAddedMessage(null);
      setPreview(null);
      setFirstHighValueConfirmDone(false);
      setPlacedOrder(null);
    }
  }, [open, stopCamera]);

  async function handleImageUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (!decoded?.data) {
        setLoading(false);
        setError('No QR code detected in that image. Try a clearer PNG/JPG from /qr.');
        return;
      }
      await resolveCode(decoded.data);
    } catch (err) {
      setLoading(false);
      setError(err instanceof Error ? err.message : 'Could not decode QR image.');
    }
  }

  async function handleAddDish(
    dish: QrDishView,
    quantity = 1,
    replaceCartIfDifferentRestaurant = false,
  ): Promise<boolean> {
    setAddingId(dish.id);
    setError(null);
    setBudgetOverrideNeeded(false);
    setAddedMessage(null);
    setPreview(null);
    setFirstHighValueConfirmDone(false);
    try {
      const res = await apiFetch<{ cart: CartData }>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({
          dishId: dish.id,
          quantity,
          replaceCartIfDifferentRestaurant,
        }),
      });
      setLocalCart(res.cart);
      onCartUpdated(res.cart);
      setAddedMessage(`Added ${quantity}× ${dish.name} to cart.`);
      return true;
    } catch (err) {
      const e = err as Error & { code?: string; suggestion?: string };
      if (e.code === 'DIFFERENT_RESTAURANT' && !replaceCartIfDifferentRestaurant) {
        const ok = window.confirm(
          `${e.message}\n\nReplace your existing cart with items from ${resolved?.restaurant.name ?? 'this restaurant'}?`,
        );
        if (ok) {
          return handleAddDish(dish, quantity, true);
        }
        return false;
      }
      setError(
        `${e.code ? `[${e.code}] ` : ''}${e.message}${e.suggestion ? ` — ${e.suggestion}` : ''}`,
      );
      return false;
    } finally {
      setAddingId(null);
    }
  }

  async function handlePreviewOrder(allowBudgetOverride = false) {
    setPlacing(true);
    setError(null);
    setBudgetOverrideNeeded(false);
    setFirstHighValueConfirmDone(false);
    try {
      const data = await apiFetch<PreviewData>('/api/orders/preview', {
        method: 'POST',
        body: JSON.stringify({ allowBudgetOverride }),
      });
      setPreview(data);
      setLocalCart(data.cart);
      onCartUpdated(data.cart);
    } catch (err) {
      const e = err as Error & { code?: string; suggestion?: string };
      if (e.code === 'BUDGET_EXCEEDED') {
        setBudgetOverrideNeeded(true);
      }
      setError(
        `${e.code ? `[${e.code}] ` : ''}${e.message}${e.suggestion ? ` — ${e.suggestion}` : ''}`,
      );
    } finally {
      setPlacing(false);
    }
  }

  async function handleOrderDishNow(dish: QrDishView, quantity: number) {
    const added = await handleAddDish(dish, quantity);
    if (added) {
      await handlePreviewOrder(false);
    }
  }

  async function handleConfirmPreview() {
    if (!preview) return;
    // Enforce Rule 7: two explicit clicks for orders strictly above ₹2,000
    if (preview.requiresHighValueConfirmation && !firstHighValueConfirmDone) {
      setFirstHighValueConfirmDone(true);
      return;
    }

    setPlacing(true);
    setError(null);
    try {
      const res = await apiFetch<{ order: OrderData }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          highValueConfirmed: preview.requiresHighValueConfirmation ? true : undefined,
        }),
      });
      setPlacedOrder(res.order);
      setPreview(null);
      setFirstHighValueConfirmDone(false);
      await syncCart();
      onOrderPlaced?.(res.order);
    } catch (err) {
      const e = err as Error & { code?: string; suggestion?: string };
      setError(
        `${e.code ? `[${e.code}] ` : ''}${e.message}${e.suggestion ? ` — ${e.suggestion}` : ''}`,
      );
    } finally {
      setPlacing(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#e7e0d6] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e7e0d6] bg-[#faf8f5] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ea580c] text-white">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#18181b]">Scan & Order</h2>
              <p className="text-xs text-[#64615b]">
                Scan QR → safety check → preview → place order directly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#64615b] hover:bg-[#eae3d8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode selector */}
        {!placedOrder && (
          <div className="flex gap-1.5 border-b border-[#e7e0d6] bg-white px-5 py-3">
            {(
              [
                { id: 'camera', label: 'Camera', icon: Camera },
                { id: 'upload', label: 'Upload QR', icon: Upload },
                { id: 'manual', label: 'Enter Code', icon: Keyboard },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  setError(null);
                  setBudgetOverrideNeeded(false);
                  if (id === 'camera') setResolved(null);
                }}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                  mode === id
                    ? 'bg-[#ea580c] text-white'
                    : 'bg-[#f3efe9] text-[#524f49] hover:bg-[#e7e0d6]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5">
          {/* Placed Order Success + Live SSE Tracker */}
          {placedOrder ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-2xl border border-[#bbf7d0] bg-[#ecfdf3] p-3.5 text-sm font-bold text-[#15803d]">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                Order placed via QR! Live tracking active below.
              </div>
              <OrderTracker
                initialOrder={placedOrder}
                onOrderUpdated={(updated) => onOrderPlaced?.(updated)}
              />
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPlacedOrder(null);
                    setResolved(null);
                    setPreview(null);
                    setAddedMessage(null);
                    setMode('camera');
                  }}
                  className="flex-1 rounded-xl border border-[#e7e0d6] py-2.5 text-xs font-bold text-[#18181b] hover:bg-[#f3efe9]"
                >
                  Scan another QR
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl bg-[#ea580c] py-2.5 text-xs font-bold text-white hover:bg-[#c2410c]"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {mode === 'camera' && !resolved && (
                <div className="relative overflow-hidden rounded-2xl border border-[#e7e0d6] bg-black">
                  <video
                    ref={videoRef}
                    className="aspect-video w-full object-cover"
                    muted
                    playsInline
                  />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-44 w-44 rounded-2xl border-2 border-[#ea580c] shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
                  </div>
                  <div className="absolute inset-x-0 bottom-2 text-center text-[11px] font-medium text-white">
                    Point camera at any QR code from /qr
                  </div>
                </div>
              )}

              {mode === 'upload' && !resolved && (
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#d6cec2] bg-[#faf8f5] px-6 py-10 text-center hover:border-[#ea580c] hover:bg-[#fff3eb]">
                  <Upload className="mb-2 h-8 w-8 text-[#ea580c]" />
                  <span className="text-sm font-bold text-[#18181b]">Upload QR Code PNG/JPG</span>
                  <span className="mt-1 text-xs text-[#64615b]">
                    Decoded securely in your browser using jsQR
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                  />
                </label>
              )}

              {mode === 'manual' && (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void resolveCode(manualCode);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder="R040:D0988, R001, D0001, or twiggy://..."
                      className="flex-1 rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3.5 py-2.5 font-mono text-sm text-[#18181b] outline-none focus:border-[#ea580c] focus:bg-white"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="rounded-xl bg-[#ea580c] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#c2410c] disabled:opacity-50"
                    >
                      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Lookup'}
                    </button>
                  </form>
                  {openSampleCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualCode(openSampleCode);
                        void resolveCode(openSampleCode);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#ecfdf3] px-2.5 py-1 text-[11px] font-semibold text-[#15803d] hover:bg-[#dcfce7]"
                    >
                      Try open-now QR: <span className="font-mono">{openSampleCode}</span>
                    </button>
                  )}
                </div>
              )}

              {loading && (
                <div className="mt-4 flex items-center justify-center gap-2 text-xs text-[#64615b]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#ea580c]" />
                  Checking menu & safety guardrails…
                </div>
              )}

              {error && (
                <div className="mt-4 space-y-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-3 text-xs text-[#dc2626]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  {budgetOverrideNeeded && (
                    <button
                      type="button"
                      disabled={placing}
                      onClick={() => void handlePreviewOrder(true)}
                      className="rounded-lg bg-[#dc2626] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#b91c1c]"
                    >
                      Continue above budget (preview order)
                    </button>
                  )}
                </div>
              )}

              {addedMessage && !preview && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#ecfdf3] p-3 text-xs font-semibold text-[#15803d]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{addedMessage}</span>
                </div>
              )}

              {/* Order Preview Card (guardrail-enforced confirmation right inside scanner!) */}
              {preview && (
                <PreviewCard
                  preview={preview}
                  needsSecondConfirmation={firstHighValueConfirmDone}
                  disabled={placing}
                  onConfirm={() => void handleConfirmPreview()}
                  onCancel={() => {
                    setPreview(null);
                    setFirstHighValueConfirmDone(false);
                  }}
                />
              )}

              {/* Resolved QR Restaurant / Dish */}
              {resolved && !preview && (
                <div className="mt-4 space-y-3 rounded-2xl border border-[#e7e0d6] bg-[#faf8f5] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-extrabold text-[#18181b]">
                          {resolved.restaurant.name}
                        </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            resolved.restaurant.isOpenNow
                              ? 'bg-[#ecfdf3] text-[#15803d]'
                              : 'bg-[#fef2f2] text-[#dc2626]'
                          }`}
                        >
                          {resolved.restaurant.isOpenNow ? 'OPEN' : 'CLOSED'}
                        </span>
                      </div>
                      <p className="text-xs text-[#64615b]">
                        {resolved.restaurant.cuisine} · {resolved.restaurant.city} · ⭐{' '}
                        {resolved.restaurant.rating} · {resolved.restaurant.openHours} IST
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResolved(null)}
                      className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-[#ea580c] hover:bg-[#fff3eb]"
                    >
                      Rescan
                    </button>
                  </div>

                  {resolved.dish && (
                    <div className="rounded-xl border border-[#e7e0d6] bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-[#18181b]">
                            {resolved.dish.name}
                          </div>
                          <div className="mt-0.5 text-xs text-[#64615b]">
                            {formatRupees(resolved.dish.pricePaise)} ·{' '}
                            {resolved.dish.vegType ?? 'unknown'} · spice {resolved.dish.spiceLevel}/5
                            · ETA {resolved.dish.etaMinutes}m
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            resolved.dish.safetyEligible
                              ? 'bg-[#ecfdf3] text-[#15803d]'
                              : 'bg-[#fef2f2] text-[#dc2626]'
                          }`}
                        >
                          {resolved.dish.safetyEligible ? 'SAFE' : 'BLOCKED'}
                        </span>
                      </div>

                      {!resolved.dish.safetyEligible && resolved.dish.blockedReason && (
                        <p className="mt-2 rounded-lg bg-[#fef2f2] p-2 text-[11px] text-[#dc2626]">
                          {resolved.dish.blockedReason}
                        </p>
                      )}

                      {resolved.dish.safetyEligible && resolved.restaurant.isOpenNow && (
                        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-[#faf8f5] px-2.5 py-1.5 text-xs">
                          <span className="font-semibold text-[#524f49]">Quantity</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDishQty((q) => Math.max(1, q - 1))}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[#e7e0d6] bg-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-5 text-center font-bold">{dishQty}</span>
                            <button
                              type="button"
                              onClick={() => setDishQty((q) => Math.min(20, q + 1))}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[#e7e0d6] bg-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          disabled={
                            !resolved.dish.safetyEligible ||
                            !resolved.restaurant.isOpenNow ||
                            addingId === resolved.dish.id ||
                            placing
                          }
                          onClick={() => void handleOrderDishNow(resolved.dish!, dishQty)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] px-3 py-2 text-xs font-bold text-white hover:bg-[#c2410c] disabled:bg-[#d6cec2]"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          {placing || addingId === resolved.dish.id
                            ? 'Preparing…'
                            : `Order now (${formatRupees(resolved.dish.pricePaise * dishQty)})`}
                        </button>
                        <button
                          type="button"
                          disabled={
                            !resolved.dish.safetyEligible ||
                            !resolved.restaurant.isOpenNow ||
                            addingId === resolved.dish.id
                          }
                          onClick={() => void handleAddDish(resolved.dish!, dishQty)}
                          className="rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-xs font-bold text-[#18181b] hover:bg-[#f3efe9] disabled:opacity-40"
                        >
                          + Cart
                        </button>
                      </div>
                    </div>
                  )}

                  {resolved.suggestedDishes.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64615b]">
                        Safe dishes at {resolved.restaurant.name}
                      </div>
                      <div className="max-h-44 space-y-1.5 overflow-y-auto">
                        {resolved.suggestedDishes.slice(0, 6).map((d) => (
                          <div
                            key={d.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#18181b]">{d.name}</div>
                              <div className="text-[11px] text-[#64615b]">
                                {formatRupees(d.pricePaise)} · spice {d.spiceLevel}/5 ·{' '}
                                {d.etaMinutes}m
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!resolved.restaurant.isOpenNow || addingId === d.id}
                              onClick={() => void handleAddDish(d, 1)}
                              className="shrink-0 rounded-lg bg-[#fff3eb] px-2.5 py-1.5 text-[11px] font-bold text-[#ea580c] hover:bg-[#ea580c] hover:text-white disabled:opacity-40"
                            >
                              {addingId === d.id ? '…' : '+ Add'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onAskGenie(
                        `Show me safe dishes from ${resolved.restaurant.name} (${resolved.restaurant.id}) that I scanned via QR.`,
                      );
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#ea580c]/30 bg-white px-3 py-2 text-xs font-bold text-[#c2410c] hover:bg-[#fff3eb]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Ask Genie about {resolved.restaurant.name}
                  </button>
                </div>
              )}

              <div className="mt-4 text-center text-[11px] text-[#8a847a]">
                Need a QR code to test?{' '}
                <a href="/qr" className="font-semibold text-[#ea580c] underline">
                  Open Printable QR Gallery →
                </a>
              </div>
            </>
          )}
        </div>

        {/* Sticky Checkout Bar inside modal whenever cart has items */}
        {!placedOrder && !preview && localCart && localCart.items.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-[#e7e0d6] bg-[#fff3eb] px-5 py-3">
            <div className="text-xs">
              <div className="font-extrabold text-[#18181b]">
                {localCart.totalItemCount} item{localCart.totalItemCount === 1 ? '' : 's'} ·{' '}
                {formatRupees(localCart.pricing.totalPaise)}
              </div>
              <div className="text-[10px] text-[#64615b]">
                Includes ₹40 delivery + 5% GST
              </div>
            </div>
            <button
              type="button"
              disabled={placing}
              onClick={() => void handlePreviewOrder(false)}
              className="rounded-xl bg-[#ea580c] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#c2410c] disabled:opacity-50"
            >
              {placing ? 'Checking…' : 'Preview & Place Order'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
