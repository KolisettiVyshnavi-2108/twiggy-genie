'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Clock,
  LogOut,
  Mic,
  MicOff,
  Minus,
  Plus,
  QrCode,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  API_URL,
  apiFetch,
  formatRupees,
  getStoredToken,
  setStoredToken,
  type AuthUser,
  type CartData,
  type OrderData,
  type PreviewData,
  type ProfileData,
  type UsualOrderData,
} from '@/lib/api';
import { OrderTracker } from '@/components/OrderTracker';
import { PreviewCard } from '@/components/PreviewCard';
import { QrScannerModal } from '@/components/QrScannerModal';
import { ToolTrace, type ToolTraceEntry } from '@/components/ToolTrace';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  traces?: ToolTraceEntry[];
  preview?: PreviewData;
  order?: OrderData;
  needsSecondConfirmation?: boolean;
  error?: string;
}

const STARTER_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'Kuch light Jain lunch dikhao',
  'Mera budget ₹400 hai, pizza ya burger chahiye',
  'Show me top rated open restaurants nearby',
];

const EMPTY_CART: CartData = {
  restaurantId: null,
  restaurantName: null,
  restaurantIsOpenNow: null,
  items: [],
  totalItemCount: 0,
  pricing: { subtotalPaise: 0, deliveryFeePaise: 0, taxesPaise: 0, totalPaise: 0 },
  etaMinutes: null,
};

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((evt: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((evt: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function HomePage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [cart, setCart] = useState<CartData>(EMPTY_CART);
  const [usual, setUsual] = useState<UsualOrderData | null>(null);
  const [recentOrders, setRecentOrders] = useState<OrderData[]>([]);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [conversationId, setConversationId] = useState('default');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);

  // Bonus: Voice ordering + Hinglish language switch
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // Bonus: QR scanner modal & direct checkout preview in sidebar
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cartOpenMobile, setCartOpenMobile] = useState(false);
  const [sidebarPreview, setSidebarPreview] = useState<PreviewData | null>(null);
  const [sidebarHighValConfirm, setSidebarHighValConfirm] = useState(false);
  const [sidebarBusy, setSidebarBusy] = useState(false);
  const [sidebarError, setSidebarError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const refreshSideData = useCallback(async () => {
    try {
      const [c, u, o] = await Promise.all([
        apiFetch<{ cart: CartData }>('/api/cart'),
        apiFetch<{ usual: UsualOrderData | null }>('/api/orders/usual'),
        apiFetch<{ orders: OrderData[] }>('/api/orders'),
      ]);
      setCart(c.cart);
      setUsual(u.usual);
      setRecentOrders(o.orders.slice(0, 3));
    } catch {
      // handled by initial auth check
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    apiFetch<{ user: AuthUser; profile: ProfileData }>('/api/auth/me')
      .then(async (me) => {
        setUser(me.user);
        setProfile(me.profile);
        await refreshSideData();
      })
      .catch(() => {
        setStoredToken(null);
        router.replace('/login');
      })
      .finally(() => setLoadingAuth(false));
  }, [router, refreshSideData]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  function speakText(text: string) {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const cleaned = text.replace(/[*_`#]+/g, '').slice(0, 380);
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = voiceLang;
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  }

  function toggleVoiceInput() {
    setVoiceNotice(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SR) {
      setVoiceNotice('Voice input requires Chrome, Edge, or Safari with Web Speech API support.');
      return;
    }
    const rec = new SR();
    rec.lang = voiceLang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (evt) => {
      let transcript = '';
      for (let i = 0; i < evt.results.length; i += 1) {
        transcript += evt.results[i]?.[0]?.transcript ?? '';
      }
      setInput(transcript.trim());
    };
    rec.onerror = (evt) => {
      setVoiceNotice(`Voice error: ${evt.error}`);
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  }

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const trimmed = textToSend.trim();
      if (!trimmed || streaming) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
      };
      const assistantId = `a-${Date.now()}`;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        traces: [],
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setInput('');
      setStreaming(true);

      const token = getStoredToken();
      let accumulatedText = '';

      try {
        const res = await fetch(`${API_URL}/api/genie/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token ?? ''}`,
          },
          body: JSON.stringify({ conversationId, message: trimmed }),
        });

        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.message ?? `Chat request failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (!line.trim()) continue;
            const evt = JSON.parse(line) as Record<string, unknown>;

            if (evt.type === 'text' && typeof evt.delta === 'string') {
              accumulatedText += evt.delta;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: accumulatedText } : m)),
              );
            } else if (evt.type === 'tool_call') {
              const entry: ToolTraceEntry = {
                id: `${assistantId}-t-${Date.now()}-${Math.random()}`,
                toolName: String(evt.toolName ?? ''),
                args: (evt.args as Record<string, unknown>) ?? {},
                pending: true,
              };
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, traces: [...(m.traces ?? []), entry] }
                    : m,
                ),
              );
            } else if (evt.type === 'tool_result') {
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== assistantId) return m;
                  const traces = [...(m.traces ?? [])];
                  for (let i = traces.length - 1; i >= 0; i -= 1) {
                    if (traces[i]!.toolName === evt.toolName && traces[i]!.pending) {
                      traces[i] = {
                        ...traces[i]!,
                        pending: false,
                        isError: Boolean(evt.isError),
                        result: evt.result,
                      };
                      break;
                    }
                  }
                  return { ...m, traces };
                }),
              );
            } else if (evt.type === 'cart' && evt.cart) {
              setCart(evt.cart as CartData);
            } else if (evt.type === 'preview' && evt.preview) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, preview: evt.preview as PreviewData } : m,
                ),
              );
            } else if (evt.type === 'order' && evt.order) {
              const order = evt.order as OrderData;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, order } : m)),
              );
              void refreshSideData();
            } else if (evt.type === 'done') {
              const gate = evt.gate as { needsSecondConfirmation?: boolean } | undefined;
              if (gate?.needsSecondConfirmation) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, needsSecondConfirmation: true } : m,
                  ),
                );
              }
            } else if (evt.type === 'error') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, error: String(evt.message ?? 'Genie encountered an error.') }
                    : m,
                ),
              );
            }
          }
        }

        if (accumulatedText) speakText(accumulatedText);
        await refreshSideData();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Something went wrong.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: msg } : m)),
        );
      } finally {
        setStreaming(false);
      }
    },
    [conversationId, streaming, refreshSideData, speakReplies, voiceLang],
  );

  async function handleCartQty(dishId: string, quantity: number) {
    try {
      const { cart: nextCart } = await apiFetch<{ cart: CartData }>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      setCart(nextCart);
      setSidebarPreview(null);
      setSidebarHighValConfirm(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update cart item.');
    }
  }

  async function handleClearCart() {
    const { cart: nextCart } = await apiFetch<{ cart: CartData }>('/api/cart', {
      method: 'DELETE',
    });
    setCart(nextCart);
    setSidebarPreview(null);
    setSidebarHighValConfirm(false);
  }

  async function handleResetChat() {
    try {
      await apiFetch(`/api/genie/conversations/${conversationId}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
    setConversationId(`conv-${Date.now()}`);
    setMessages([]);
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    router.replace('/login');
  }

  if (loadingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[#64615b]">
        Loading Twiggy Genie…
      </div>
    );
  }

  const lastActivePreviewIdx = [...messages]
    .map((m, idx) => (m.preview ? idx : -1))
    .filter((i) => i >= 0)
    .pop();

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#faf8f5]">
      {/* Top Navbar */}
      <header className="flex shrink-0 items-center justify-between border-b border-[#e7e0d6] bg-white px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ea580c] text-white shadow-xs">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold leading-tight text-[#18181b]">Twiggy Genie</div>
            <div className="text-[11px] text-[#64615b]">
              MCP · Voice · Hinglish · QR Scanner
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {profile && (
            <Link
              href="/profile"
              className="hidden items-center gap-1.5 rounded-full border border-[#e7e0d6] bg-[#faf8f5] px-3 py-1.5 text-xs font-semibold text-[#18181b] hover:bg-[#f3efe9] md:inline-flex"
            >
              <span className="h-2 w-2 rounded-full bg-[#15803d]" />
              <span className="capitalize">{profile.diet}</span>
              <span className="text-[#a8a196]">·</span>
              <span>{profile.city}</span>
              {profile.allergens.length > 0 && (
                <>
                  <span className="text-[#a8a196]">·</span>
                  <span className="text-[#dc2626]">
                    no {profile.allergens.slice(0, 2).join(', ')}
                    {profile.allergens.length > 2 ? '…' : ''}
                  </span>
                </>
              )}
            </Link>
          )}

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#fff3eb] px-3 py-2 text-xs font-bold text-[#ea580c] hover:bg-[#ea580c] hover:text-white"
          >
            <QrCode className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Scan QR</span>
          </button>

          <Link
            href="/qr"
            className="hidden rounded-xl border border-[#e7e0d6] px-2.5 py-2 text-xs font-semibold text-[#524f49] hover:bg-[#f3efe9] sm:inline-flex"
          >
            QR Gallery
          </Link>

          <Link
            href="/profile"
            title="Profile"
            className="rounded-xl border border-[#e7e0d6] p-2 text-[#524f49] hover:bg-[#f3efe9]"
          >
            <User className="h-4 w-4" />
          </Link>

          <button
            type="button"
            onClick={() => setCartOpenMobile((v) => !v)}
            className="relative rounded-xl border border-[#e7e0d6] p-2 text-[#524f49] hover:bg-[#f3efe9] lg:hidden"
          >
            <ShoppingBag className="h-4 w-4" />
            {cart.totalItemCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#ea580c] text-[10px] font-bold text-white">
                {cart.totalItemCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Logout"
            className="rounded-xl border border-[#e7e0d6] p-2 text-[#524f49] hover:bg-[#fef2f2] hover:text-[#dc2626]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Chat Column */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.length === 0 && (
                <div className="rounded-3xl border border-[#e7e0d6] bg-white p-6 shadow-xs sm:p-8">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-[#ecfdf3] px-3 py-1 text-xs font-bold text-[#15803d]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Guardrails active in server code
                  </div>
                  <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#18181b]">
                    Namaste{user ? `, ${user.name.split(' ')[0]}` : ''}! What are you craving?
                  </h1>
                  <p className="mt-1.5 text-sm text-[#64615b]">
                    Type or speak in English or Hinglish — or scan a restaurant QR code. Genie checks
                    allergens, diet, IST open hours, and budgets on every MCP tool call.
                  </p>

                  {usual && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(`Reorder my usual from ${usual.restaurantName}`)}
                      className="mt-4 flex w-full items-center justify-between rounded-2xl border border-[#fed7aa] bg-[#fff3eb] px-4 py-3 text-left hover:bg-[#ffedd5]"
                    >
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#c2410c]">
                          Your Usual (Preference Memory)
                        </div>
                        <div className="text-sm font-bold text-[#18181b]">{usual.suggestionText}</div>
                      </div>
                      <Sparkles className="h-5 w-5 shrink-0 text-[#ea580c]" />
                    </button>
                  )}

                  <div className="mt-5 grid gap-2 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => void sendMessage(p)}
                        className="rounded-2xl border border-[#e7e0d6] bg-[#faf8f5] px-4 py-3 text-left text-xs font-semibold text-[#3f3d38] hover:border-[#ea580c]/50 hover:bg-[#fff3eb]"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg, idx) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] ${
                      msg.role === 'user'
                        ? 'rounded-3xl rounded-br-lg bg-[#ea580c] px-4 py-3 text-sm font-medium text-white shadow-xs'
                        : 'w-full'
                    }`}
                  >
                    {msg.role === 'assistant' && msg.traces && msg.traces.length > 0 && (
                      <ToolTrace entries={msg.traces} />
                    )}

                    {msg.role === 'assistant' ? (
                      <div className="rounded-3xl rounded-bl-lg border border-[#e7e0d6] bg-white px-4 py-3 text-sm leading-relaxed text-[#18181b] shadow-xs">
                        {msg.text ? (
                          <div className="whitespace-pre-wrap">{msg.text}</div>
                        ) : streaming && idx === messages.length - 1 ? (
                          <span className="text-xs text-[#8a847a]">Thinking & calling MCP tools…</span>
                        ) : null}

                        {msg.error && (
                          <div className="mt-2 flex items-start gap-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] p-2.5 text-xs text-[#dc2626]">
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{msg.error}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      msg.text
                    )}

                    {msg.role === 'assistant' &&
                      msg.preview &&
                      idx === lastActivePreviewIdx &&
                      !msg.order && (
                        <PreviewCard
                          preview={msg.preview}
                          needsSecondConfirmation={Boolean(msg.needsSecondConfirmation)}
                          disabled={streaming}
                          onConfirm={() => void sendMessage('Yes, confirm')}
                          onCancel={() => void sendMessage('Wait, I want to make a change')}
                        />
                      )}

                    {msg.role === 'assistant' && msg.order && (
                      <OrderTracker initialOrder={msg.order} />
                    )}
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          </div>

          {/* Bottom Composer */}
          <div className="shrink-0 border-t border-[#e7e0d6] bg-white px-4 py-3 sm:px-6">
            <div className="mx-auto max-w-3xl">
              {voiceNotice && (
                <div className="mb-2 rounded-lg bg-[#fffbeb] px-3 py-1.5 text-[11px] font-medium text-[#b45309]">
                  {voiceNotice}
                </div>
              )}

              <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                    className="rounded-full border border-[#e7e0d6] bg-[#faf8f5] px-2.5 py-1 font-semibold text-[#524f49] hover:bg-[#f3efe9]"
                    title="Switch voice recognition & reply language"
                  >
                    Voice: {voiceLang === 'en-IN' ? 'English (IN)' : 'Hindi / Hinglish'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSpeakReplies((v) => {
                        if (v && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                          window.speechSynthesis.cancel();
                        }
                        return !v;
                      });
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${
                      speakReplies
                        ? 'border-[#ea580c] bg-[#fff3eb] text-[#c2410c]'
                        : 'border-[#e7e0d6] bg-[#faf8f5] text-[#524f49]'
                    }`}
                  >
                    {speakReplies ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                    {speakReplies ? 'Speak on' : 'Speak off'}
                  </button>
                </div>

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleResetChat()}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold text-[#64615b] hover:bg-[#f3efe9] hover:text-[#18181b]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    New chat
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="flex items-center gap-2 rounded-2xl border border-[#e7e0d6] bg-[#faf8f5] p-1.5 focus-within:border-[#ea580c] focus-within:bg-white"
              >
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title={listening ? 'Stop listening' : 'Speak your order'}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    listening
                      ? 'animate-pulse bg-[#dc2626] text-white'
                      : 'text-[#524f49] hover:bg-[#eae3d8]'
                  }`}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  title="Scan QR code"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#524f49] hover:bg-[#eae3d8]"
                >
                  <QrCode className="h-4 w-4" />
                </button>

                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={streaming}
                  placeholder={
                    listening
                      ? 'Listening… speak in English or Hinglish'
                      : 'Ask Genie in English or Hinglish (e.g., "spicy veg under ₹300")…'
                  }
                  className="min-w-0 flex-1 bg-transparent px-2 text-sm text-[#18181b] outline-none placeholder:text-[#9c968c]"
                />

                <button
                  type="submit"
                  disabled={streaming || !input.trim()}
                  className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] px-4 text-sm font-bold text-white hover:bg-[#c2410c] disabled:bg-[#d6cec2]"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </div>
        </main>

        {/* Live Cart & Recent Orders Sidebar */}
        <aside
          className={`${
            cartOpenMobile ? 'fixed inset-y-0 right-0 z-40 flex shadow-2xl' : 'hidden'
          } w-80 shrink-0 flex-col border-l border-[#e7e0d6] bg-white lg:static lg:flex`}
        >
          <div className="flex items-center justify-between border-b border-[#e7e0d6] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#18181b]">
              <ShoppingBag className="h-4 w-4 text-[#ea580c]" />
              Live Cart
              {cart.totalItemCount > 0 && (
                <span className="rounded-full bg-[#fff3eb] px-2 py-0.5 text-[11px] font-bold text-[#ea580c]">
                  {cart.totalItemCount}
                </span>
              )}
            </div>
            {cart.items.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearCart()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64615b] hover:text-[#dc2626]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {cart.items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d6cec2] bg-[#faf8f5] p-6 text-center">
                <ShoppingBag className="mx-auto h-7 w-7 text-[#bfb5a6]" />
                <div className="mt-2 text-xs font-bold text-[#524f49]">Your cart is empty</div>
                <p className="mt-1 text-[11px] text-[#8a847a]">
                  Ask Genie to find dishes or tap Scan QR to add from a menu.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-[#18181b]">
                      {cart.restaurantName}
                    </div>
                    {cart.etaMinutes && (
                      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#64615b]">
                        <Clock className="h-3 w-3 text-[#ea580c]" />
                        ETA {cart.etaMinutes} min
                      </div>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      cart.restaurantIsOpenNow
                        ? 'bg-[#ecfdf3] text-[#15803d]'
                        : 'bg-[#fef2f2] text-[#dc2626]'
                    }`}
                  >
                    {cart.restaurantIsOpenNow ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>

                <div className="space-y-2">
                  {cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="rounded-xl border border-[#e7e0d6] bg-[#faf8f5] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#18181b]">{item.name}</div>
                          <div className="text-[10px] text-[#64615b]">
                            {formatRupees(item.unitPricePaise)} · spice {item.spiceLevel}/5
                          </div>
                        </div>
                        <span className="font-bold text-[#18181b]">
                          {formatRupees(item.lineTotalPaise)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCartQty(item.dishId, item.quantity - 1)}
                          className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#e7e0d6] bg-white hover:bg-[#f3efe9]"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center font-bold">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => void handleCartQty(item.dishId, item.quantity + 1)}
                          className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#e7e0d6] bg-white hover:bg-[#f3efe9]"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 border-t border-[#e7e0d6] pt-3 text-xs text-[#524f49]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatRupees(cart.pricing.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery fee</span>
                    <span>{formatRupees(cart.pricing.deliveryFeePaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>GST (5%)</span>
                    <span>{formatRupees(cart.pricing.taxesPaise)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#e7e0d6] pt-2 text-sm font-extrabold text-[#18181b]">
                    <span>Total</span>
                    <span>{formatRupees(cart.pricing.totalPaise)}</span>
                  </div>
                </div>

                {sidebarError && (
                  <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] p-2.5 text-[11px] text-[#dc2626]">
                    {sidebarError}
                  </div>
                )}

                {sidebarPreview ? (
                  <PreviewCard
                    preview={sidebarPreview}
                    needsSecondConfirmation={sidebarHighValConfirm}
                    disabled={sidebarBusy}
                    onCancel={() => {
                      setSidebarPreview(null);
                      setSidebarHighValConfirm(false);
                    }}
                    onConfirm={() => {
                      void (async () => {
                        if (sidebarPreview.requiresHighValueConfirmation && !sidebarHighValConfirm) {
                          setSidebarHighValConfirm(true);
                          return;
                        }
                        setSidebarBusy(true);
                        setSidebarError(null);
                        try {
                          const { order } = await apiFetch<{ order: OrderData }>('/api/orders', {
                            method: 'POST',
                            body: JSON.stringify({
                              confirmationId: sidebarPreview.confirmationId,
                              highValueConfirmed: sidebarPreview.requiresHighValueConfirmation
                                ? true
                                : undefined,
                            }),
                          });
                          setSidebarPreview(null);
                          setSidebarHighValConfirm(false);
                          setMessages((prev) => [
                            ...prev,
                            {
                              id: `a-direct-${Date.now()}`,
                              role: 'assistant',
                              text: `Order placed from ${order.restaurantName ?? order.restaurantNameSnapshot}! Tracking live below.`,
                              order,
                            },
                          ]);
                          await refreshSideData();
                        } catch (err) {
                          setSidebarError(
                            err instanceof Error ? err.message : 'Could not place order.',
                          );
                        } finally {
                          setSidebarBusy(false);
                        }
                      })();
                    }}
                  />
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={streaming || sidebarBusy}
                      onClick={() => {
                        void (async () => {
                          setSidebarBusy(true);
                          setSidebarError(null);
                          try {
                            const data = await apiFetch<PreviewData>('/api/orders/preview', {
                              method: 'POST',
                              body: JSON.stringify({}),
                            });
                            setSidebarPreview(data);
                            setSidebarHighValConfirm(false);
                          } catch (err) {
                            setSidebarError(
                              err instanceof Error ? err.message : 'Preview failed.',
                            );
                          } finally {
                            setSidebarBusy(false);
                          }
                        })();
                      }}
                      className="w-full rounded-xl bg-[#ea580c] py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#c2410c] disabled:opacity-50"
                    >
                      {sidebarBusy ? 'Checking guardrails…' : 'Preview & Place Order'}
                    </button>
                    <button
                      type="button"
                      disabled={streaming || sidebarBusy}
                      onClick={() => void sendMessage('Preview my cart order')}
                      className="w-full rounded-xl border border-[#e7e0d6] bg-white py-2 text-xs font-semibold text-[#524f49] hover:bg-[#f3efe9] disabled:opacity-50"
                    >
                      Preview in Genie Chat
                    </button>
                  </div>
                )}
              </>
            )}

            {recentOrders.length > 0 && (
              <div className="border-t border-[#e7e0d6] pt-4">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64615b]">
                  Recent Orders
                </div>
                <div className="space-y-2">
                  {recentOrders.map((o) => (
                    <div
                      key={o.id}
                      className="rounded-xl border border-[#e7e0d6] bg-[#faf8f5] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-[#18181b]">
                          {o.restaurantName ?? o.restaurantNameSnapshot}
                        </span>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#c2410c]">
                          {o.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#64615b]">
                        {formatRupees(o.pricing?.totalPaise ?? o.totalPaise ?? 0)} · {o.items.length} item(s)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onCartUpdated={(nextCart) => {
          setCart(nextCart);
          setSidebarPreview(null);
          setSidebarHighValConfirm(false);
        }}
        onOrderPlaced={(order) => {
          setMessages((prev) => {
            const exists = prev.some((m) => m.order?.id === order.id);
            if (exists) {
              return prev.map((m) => (m.order?.id === order.id ? { ...m, order } : m));
            }
            return [
              ...prev,
              {
                id: `a-qr-${Date.now()}`,
                role: 'assistant',
                text: `Order placed via QR Scanner from ${order.restaurantName ?? order.restaurantNameSnapshot}! Live updates below.`,
                order,
              },
            ];
          });
          void refreshSideData();
        }}
        onAskGenie={(prompt) => void sendMessage(prompt)}
      />
    </div>
  );
}
