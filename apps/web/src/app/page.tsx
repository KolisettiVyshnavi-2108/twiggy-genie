'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  LogOut,
  Minus,
  Plus,
  Send,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import {
  API_BASE_URL,
  apiFetch,
  formatRupees,
  getStoredToken,
  setStoredToken,
  type CartDTO,
  type OrderDTO,
  type PreviewDTO,
  type ProfileDTO,
  type UsualDTO,
} from '@/lib/api';
import { OrderTracker } from '@/components/OrderTracker';
import { PreviewCard } from '@/components/PreviewCard';
import { ToolTrace, type ToolTraceEntry } from '@/components/ToolTrace';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools?: ToolTraceEntry[];
  preview?: PreviewDTO;
}

const QUICK_PROMPTS = [
  'Order something spicy under ₹300 in 30 minutes, no peanuts, vegetarian',
  'Order something nice',
  'Order 10 paneer biryanis for the office',
  'Show me a Jain gluten-free lunch',
];

export default function HomePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileDTO | null>(null);
  const [userName, setUserName] = useState('');
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [usuals, setUsuals] = useState<UsualDTO[]>([]);
  const [activeOrder, setActiveOrder] = useState<OrderDTO | null>(null);
  const [conversationId] = useState(() => `conv-${Math.random().toString(36).slice(2, 10)}`);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am Twiggy Genie. Tell me what you are craving (diet, spice, budget, or ETA) and I will safely find options, preview the exact total, and only place an order after you confirm.',
    },
  ]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function refreshSidePanels() {
    try {
      const [cartRes, usualRes, ordersRes] = await Promise.all([
        apiFetch<{ cart: CartDTO }>('/api/cart'),
        apiFetch<{ suggestions: UsualDTO[] }>('/api/orders/usual'),
        apiFetch<{ orders: OrderDTO[] }>('/api/orders'),
      ]);
      setCart(cartRes.cart);
      setUsuals(usualRes.suggestions);
      if (ordersRes.orders.length > 0 && !activeOrder) {
        const latest = ordersRes.orders[0];
        if (latest.status !== 'DELIVERED' && latest.status !== 'CANCELLED') {
          setActiveOrder(latest);
        }
      }
    } catch {
      // handled on mount
    }
  }

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    apiFetch<{ user: { name: string }; profile: ProfileDTO }>('/api/auth/me')
      .then((res) => {
        setProfile(res.profile);
        setUserName(res.user.name);
        return refreshSidePanels();
      })
      .catch(() => {
        setStoredToken(null);
        router.replace('/login');
      });
  }, [router]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;
    const token = getStoredToken();
    if (!token) {
      router.replace('/login');
      return;
    }

    setChatError(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const assistantId = `a-${Date.now()}`;
    const history = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', tools: [] },
    ]);
    setStreaming(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/genie/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversationId,
          message: trimmed,
          history,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `Genie error (${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('Streaming unavailable.');

      const decoder = new TextDecoder();
      let buffer = '';

      const handleEvent = (eventName: string, data: any) => {
        if (eventName === 'text_delta') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + (data.delta ?? '') } : m,
            ),
          );
        } else if (eventName === 'tool_start') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    tools: [
                      ...(m.tools ?? []),
                      {
                        id: data.id,
                        name: data.name,
                        args: data.args ?? {},
                        status: 'running',
                      },
                    ],
                  }
                : m,
            ),
          );
        } else if (eventName === 'tool_result') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    tools: (m.tools ?? []).map((t) =>
                      t.id === data.id
                        ? {
                            ...t,
                            status: data.isError ? 'error' : 'ok',
                            durationMs: data.durationMs,
                            data: data.data,
                          }
                        : t,
                    ),
                  }
                : m,
            ),
          );
        } else if (eventName === 'preview') {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, preview: data.preview } : m)),
          );
        } else if (eventName === 'cart_changed') {
          if (data.cart) setCart(data.cart);
          else void refreshSidePanels();
        } else if (eventName === 'order_placed' && data.order) {
          setActiveOrder(data.order);
          void refreshSidePanels();
        } else if (eventName === 'error') {
          setChatError(data.message || 'Genie encountered an error.');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          let eventName = 'message';
          let dataRaw = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) eventName = line.slice(7).trim();
            else if (line.startsWith('data: ')) dataRaw += line.slice(6);
          }
          if (!dataRaw) continue;
          try {
            handleEvent(eventName, JSON.parse(dataRaw));
          } catch {
            // ignore malformed frame
          }
        }
      }
    } catch (err: any) {
      setChatError(err.message || 'Failed to reach Genie.');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId && !m.content
            ? { ...m, content: `Sorry — ${err.message || 'could not complete that request.'}` }
            : m,
        ),
      );
    } finally {
      setStreaming(false);
    }
  }

  async function updateCartQty(dishId: string, quantity: number) {
    try {
      const res = await apiFetch<{ cart: CartDTO }>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      setCart(res.cart);
    } catch (err: any) {
      setChatError(err.message);
    }
  }

  async function clearUserCart() {
    const res = await apiFetch<{ cart: CartDTO }>('/api/cart', { method: 'DELETE' });
    setCart(res.cart);
  }

  async function addUsual(dishId: string) {
    try {
      const res = await apiFetch<{ cart: CartDTO }>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dishId, quantity: 1 }),
      });
      setCart(res.cart);
    } catch (err: any) {
      setChatError(err.message);
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setStoredToken(null);
    router.replace('/login');
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white">
              <UtensilsCrossed className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-zinc-900">Twiggy Genie</div>
              <div className="text-[11px] text-zinc-500">
                {profile ? `${profile.city} · ${profile.diet}` : 'Loading...'}
              </div>
            </div>
          </div>

          {profile && (
            <div className="hidden items-center gap-1.5 md:flex">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium capitalize text-emerald-700">
                Diet: {profile.diet}
              </span>
              {profile.allergens.length > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700">
                  <ShieldAlert className="h-3 w-3" /> No {profile.allergens.join(', ')}
                </span>
              ) : (
                <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] text-zinc-500">
                  No allergens set
                </span>
              )}
              {profile.defaultBudgetPaise !== null && (
                <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium text-orange-700">
                  Budget: {formatRupees(profile.defaultBudgetPaise)}
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <Link
              href="/profile"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <User className="h-3.5 w-3.5" /> {userName || 'Profile'}
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center rounded-xl border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_340px]">
        {/* Chat column */}
        <section className="flex min-h-[75vh] flex-col rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-orange-600 text-white'
                      : 'border border-zinc-200 bg-zinc-50 text-zinc-800'
                  }`}
                >
                  {msg.content || (streaming ? 'Thinking…' : '')}
                </div>
                {msg.tools && msg.tools.length > 0 && (
                  <div className="w-full max-w-[85%]">
                    <ToolTrace entries={msg.tools} />
                  </div>
                )}
                {msg.preview && (
                  <div className="w-full max-w-[85%]">
                    <PreviewCard
                      preview={msg.preview}
                      disabled={streaming}
                      onConfirm={(t) => void sendMessage(t)}
                    />
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          {/* Quick prompts */}
          <div className="flex flex-wrap gap-1.5 border-t border-zinc-100 px-4 pt-3">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={streaming}
                onClick={() => void sendMessage(prompt)}
                className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] text-zinc-600 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          {chatError && (
            <div className="mx-4 mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {chatError}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2 p-4"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask Genie… e.g. "make it two" or "spicy veg under ₹300"'
              className="flex-1 rounded-xl border border-zinc-200 px-4 py-2.5 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" /> Send
            </button>
          </form>
        </section>

        {/* Right rail */}
        <aside className="space-y-4">
          {/* Live Cart */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-zinc-900">
                <ShoppingBag className="h-4 w-4 text-orange-600" /> Live Cart
              </h2>
              {cart && cart.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearUserCart()}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-500">
                Your cart is empty. Ask Genie to find dishes matching your diet &amp; budget.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="text-xs font-medium text-zinc-600">
                  {cart.restaurantName} · ETA ~{cart.etaMinutes ?? '—'}m
                </div>
                <ul className="space-y-2">
                  {cart.items.map((item) => (
                    <li
                      key={item.dishId}
                      className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-zinc-900">{item.name}</div>
                        <div className="text-[11px] text-zinc-500">
                          {formatRupees(item.unitPricePaise)} · {item.dishId}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void updateCartQty(item.dishId, item.quantity - 1)}
                          className="rounded-lg border border-zinc-200 bg-white p-1 hover:bg-zinc-100"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-semibold">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => void updateCartQty(item.dishId, item.quantity + 1)}
                          className="rounded-lg border border-zinc-200 bg-white p-1 hover:bg-zinc-100"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1 border-t border-zinc-100 pt-2 text-xs">
                  <div className="flex justify-between text-zinc-500">
                    <span>Subtotal</span>
                    <span>{formatRupees(cart.pricing.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-500">
                    <span>Delivery + GST</span>
                    <span>
                      {formatRupees(cart.pricing.deliveryFeePaise + cart.pricing.taxesPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1 text-sm font-bold text-zinc-900">
                    <span>Total</span>
                    <span>{formatRupees(cart.pricing.totalPaise)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => void sendMessage('Preview my order')}
                  className="w-full rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  Ask Genie to Preview Order
                </button>
              </div>
            )}
          </div>

          {/* Live Order Tracker (SSE) */}
          {activeOrder && (
            <OrderTracker
              orderId={activeOrder.id}
              initialOrder={activeOrder}
              onOrderUpdated={(o) => setActiveOrder(o)}
            />
          )}

          {/* Your Usual suggestions */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-zinc-900">
              <Sparkles className="h-4 w-4 text-orange-600" /> Your Usual
            </h2>
            {usuals.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500">
                Order once and your favourites will show up here for one-tap reordering.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {usuals.map((u) => (
                  <li
                    key={u.dishId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-zinc-900">{u.dishName}</div>
                      <div className="text-[11px] text-zinc-500">
                        {u.restaurantName} · {formatRupees(u.unitPricePaise)} · {u.timesOrdered}×
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void addUsual(u.dishId)}
                      className="rounded-lg bg-orange-100 px-2 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-200"
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
