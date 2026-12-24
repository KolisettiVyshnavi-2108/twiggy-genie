"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { API_BASE_URL, ApiError, api } from "@/lib/api";
import type {
  GenieMessage,
  OrderPreviewResponse,
  OrderResponse,
  ToolTraceItem,
} from "@/lib/types";

const SUGGESTIONS = [
  "Find me a spicy veg dinner under ₹400",
  "Show me top-rated Jain dishes near me",
  "What's in my cart right now?",
];

function ToolTraceAccordion({ traces }: { traces: ToolTraceItem[] }) {
  const [open, setOpen] = useState(false);
  if (!traces.length) return null;

  return (
    <div className="mb-2.5 overflow-hidden rounded-xl border border-border bg-ivory">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted hover:text-charcoal"
      >
        <span className="inline-flex items-center gap-1.5">
          <Wrench className="h-3.5 w-3.5 text-coral" />
          {traces.length} tool call{traces.length === 1 ? "" : "s"} executed
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" />
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="border-t border-border/70 px-3 py-2"
          >
            <ul className="space-y-2 text-[11px]">
              {traces.map((t, i) => (
                <li
                  key={`${t.name}-${i}`}
                  className="rounded-lg border border-border/70 bg-surface p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-semibold text-charcoal">{t.name}</code>
                    {t.ok === true && (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> ok
                      </span>
                    )}
                    {t.ok === false && (
                      <span className="inline-flex items-center gap-1 text-coral">
                        <AlertCircle className="h-3 w-3" /> {t.error ?? "error"}
                      </span>
                    )}
                  </div>
                  <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words text-[10px] text-muted">
                    {JSON.stringify(t.arguments, null, 2)}
                  </pre>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function GenieChatContent() {
  const params = useSearchParams();
  const initialQuery = params.get("q") ?? "";
  const { token, user, refreshCart, showToast } = useApp();

  const [messages, setMessages] = useState<GenieMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm Twiggy Genie. Tell me what you're craving, your budget, or spice level — I'll check live menus, guard your dietary restrictions, and always preview before placing an order.",
    },
  ]);
  const [input, setInput] = useState(initialQuery);
  const [streaming, setStreaming] = useState(false);
  const [highValueAckMap, setHighValueAckMap] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, streaming]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || !token || streaming) return;

    const history = messages
      .filter((m) => m.id !== "welcome" && !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsg: GenieMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: GenieMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      traces: [],
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput("");
    setStreaming(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/genie/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text, history }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Genie request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          let eventType = "message";
          let dataRaw = "";
          for (const line of lines) {
            if (line.startsWith("event:")) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataRaw += line.slice(5).trim();
            }
          }
          if (!dataRaw) continue;
          const payload = JSON.parse(dataRaw) as Record<string, unknown>;

          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              if (eventType === "tool_call") {
                return {
                  ...m,
                  traces: [
                    ...(m.traces ?? []),
                    {
                      name: String(payload.name ?? ""),
                      arguments: (payload.arguments as Record<string, unknown>) ?? {},
                    },
                  ],
                };
              }
              if (eventType === "tool_result") {
                const updatedTraces = [...(m.traces ?? [])];
                const lastIdx = updatedTraces.length - 1;
                if (lastIdx >= 0) {
                  updatedTraces[lastIdx] = {
                    ...updatedTraces[lastIdx],
                    ok: Boolean(payload.ok),
                    error: (payload.error as string | null) ?? null,
                    result: payload.data ?? payload.message,
                  };
                }
                return { ...m, traces: updatedTraces };
              }
              if (eventType === "preview") {
                return {
                  ...m,
                  preview: payload as unknown as OrderPreviewResponse,
                };
              }
              if (eventType === "order") {
                return {
                  ...m,
                  order: payload as unknown as OrderResponse,
                };
              }
              if (eventType === "message") {
                return {
                  ...m,
                  content: String(payload.text ?? ""),
                };
              }
              if (eventType === "error") {
                return {
                  ...m,
                  error: String(payload.message ?? "Genie error"),
                  content:
                    m.content ||
                    String(payload.message ?? "Genie encountered an error."),
                };
              }
              return m;
            })
          );
        }
      }

      await refreshCart();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not connect to Genie API.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, error: msg, content: msg } : m
        )
      );
    } finally {
      setStreaming(false);
    }
  };

  const confirmPreviewDirect = async (preview: OrderPreviewResponse) => {
    if (!token) return;
    const ack = Boolean(highValueAckMap[preview.confirmation_id]);
    try {
      const order = await api.placeOrder(token, {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: ack,
      });
      await refreshCart();
      showToast("Order placed!", "success");
      setMessages((prev) => [
        ...prev,
        {
          id: `o_${Date.now()}`,
          role: "assistant",
          content: `Your order ${order.id} is confirmed! Estimated delivery in ~${order.eta_minutes} minutes.`,
          order,
        },
      ]);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Could not place order.",
        "error"
      );
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <span className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-coral">
          <Sparkles className="h-7 w-7" />
        </span>
        <h1 className="font-serif text-3xl font-semibold text-charcoal">
          Sign in to chat with Genie
        </h1>
        <p className="mt-2.5 text-sm text-muted">
          Genie requires an authenticated profile so it can enforce your diet,
          allergen, and cart ownership guardrails on every tool call.
        </p>
        <Link href="/auth" className="mt-6 inline-block">
          <Button size="lg">Sign in or launch demo profile</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-4.5rem)] max-w-4xl flex-col px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-charcoal">
            Genie AI <span className="text-coral">Concierge</span>
          </h1>
          <p className="text-xs text-muted">
            Profile: <strong className="text-charcoal">{user.diet}</strong> •{" "}
            {user.city}
            {user.allergens.length > 0
              ? ` • No ${user.allergens.join(", ")}`
              : ""}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-charcoal">
          <ShieldCheck className="h-3.5 w-3.5 text-coral" />
          Live tool-call traces
        </span>
      </div>

      {/* Chat feed */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto rounded-3xl border border-border bg-surface p-4 shadow-card sm:p-6"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] ${
                msg.role === "user"
                  ? "bg-charcoal text-ivory"
                  : msg.error
                    ? "border border-amber-200 bg-amber-50 text-amber-900"
                    : "border border-border/80 bg-ivory text-charcoal"
              }`}
            >
              {msg.traces && msg.traces.length > 0 && (
                <ToolTraceAccordion traces={msg.traces} />
              )}

              {msg.content ? (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              ) : (
                streaming &&
                msg.role === "assistant" && (
                  <span className="inline-flex items-center gap-2 text-xs text-muted">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse text-coral" />
                    Thinking & checking live menus...
                  </span>
                )
              )}

              {msg.preview && (
                <div className="mt-3 rounded-xl border border-coral/30 bg-surface p-3.5">
                  <p className="text-xs font-bold text-coral">
                    Order preview • v{msg.preview.cart_version}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {msg.preview.cart.restaurant_name} • Total{" "}
                    <strong className="text-charcoal">
                      ₹{msg.preview.cart.total_inr}
                    </strong>
                  </p>
                  {msg.preview.requires_high_value_ack && (
                    <label className="mt-2.5 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                      <input
                        type="checkbox"
                        checked={Boolean(
                          highValueAckMap[msg.preview.confirmation_id]
                        )}
                        onChange={(e) =>
                          setHighValueAckMap((prev) => ({
                            ...prev,
                            [msg.preview!.confirmation_id]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-coral"
                      />
                      <span className="inline-flex items-start gap-1">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Approve order above ₹
                        {msg.preview.high_value_threshold_inr}
                      </span>
                    </label>
                  )}
                  <Button
                    size="sm"
                    className="mt-3 w-full"
                    disabled={
                      msg.preview.requires_high_value_ack &&
                      !highValueAckMap[msg.preview.confirmation_id]
                    }
                    onClick={() => confirmPreviewDirect(msg.preview!)}
                  >
                    Confirm & place ₹{msg.preview.cart.total_inr}
                  </Button>
                </div>
              )}

              {msg.order && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                  <p className="text-xs font-bold text-emerald-800">
                    Order confirmed: {msg.order.id}
                  </p>
                  <Link
                    href={`/orders/${msg.order.id}`}
                    className="mt-1 inline-block text-xs font-semibold text-coral underline"
                  >
                    Track live status →
                  </Link>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Suggestion chips */}
      <div className="mt-3 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={streaming}
            onClick={() => sendMessage(s)}
            className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted transition hover:border-coral/40 hover:text-charcoal"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="mt-3 flex items-center gap-2 rounded-2xl border border-border bg-surface p-2 shadow-soft"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Genie to find dishes, edit your cart, or preview an order..."
          className="h-11 flex-1 bg-transparent px-3 text-sm text-charcoal outline-none placeholder:text-muted/80"
        />
        <Button type="submit" disabled={streaming || !input.trim()} size="lg">
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </Button>
      </form>
    </div>
  );
}

export default function GeniePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-6 py-12 text-sm text-muted">
          Loading Genie...
        </div>
      }
    >
      <GenieChatContent />
    </Suspense>
  );
}
