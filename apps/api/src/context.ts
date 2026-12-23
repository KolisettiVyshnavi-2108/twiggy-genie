import type { AppRepository, Clock, LifecycleTimings } from '@twiggy/core';
import { DEFAULT_LIFECYCLE_TIMINGS } from '@twiggy/shared';

export interface AppConfig {
  corsOrigin: string;
  evalTokenTtlSeconds: number;
  evalTokenRateLimitMax: number;
  evalTokenRateLimitWindowMs: number;
  sessionTokenTtlSeconds: number;
  lifecycleTimings: LifecycleTimings;
  llmProvider: 'gemini' | 'groq';
  llmModel: string;
  mcpLoopbackUrl?: string;
}

export interface AppContext {
  repo: AppRepository;
  clock: Clock;
  config: AppConfig;
}

export function loadAppConfigFromEnv(): AppConfig {
  const providerRaw = (process.env.LLM_PROVIDER ?? 'gemini').trim().toLowerCase();
  const llmProvider: 'gemini' | 'groq' = providerRaw === 'groq' ? 'groq' : 'gemini';
  const defaultModel = llmProvider === 'groq' ? 'llama-3.3-70b-versatile' : 'gemini-3.5-flash-lite';
  const port = Number(process.env.PORT ?? 4000);

  return {
    corsOrigin: process.env.CORS_ORIGIN?.trim() || 'http://localhost:3000',
    evalTokenTtlSeconds: Number(process.env.EVAL_TOKEN_TTL_SECONDS ?? 3600),
    evalTokenRateLimitMax: Number(process.env.EVAL_TOKEN_RATE_LIMIT_MAX ?? 60),
    evalTokenRateLimitWindowMs: Number(process.env.EVAL_TOKEN_RATE_LIMIT_WINDOW_MS ?? 60_000),
    sessionTokenTtlSeconds: Number(process.env.SESSION_TOKEN_TTL_SECONDS ?? 604_800),
    lifecycleTimings: {
      acceptedAfterMs: Number(process.env.ORDER_ACCEPTED_AFTER_MS ?? DEFAULT_LIFECYCLE_TIMINGS.acceptedAfterMs),
      preparingAfterMs: Number(process.env.ORDER_PREPARING_AFTER_MS ?? DEFAULT_LIFECYCLE_TIMINGS.preparingAfterMs),
      outForDeliveryAfterMs: Number(process.env.ORDER_OUT_FOR_DELIVERY_AFTER_MS ?? DEFAULT_LIFECYCLE_TIMINGS.outForDeliveryAfterMs),
      deliveredAfterMs: Number(process.env.ORDER_DELIVERED_AFTER_MS ?? DEFAULT_LIFECYCLE_TIMINGS.deliveredAfterMs),
    },
    llmProvider,
    llmModel: process.env.LLM_MODEL?.trim() || defaultModel,
    mcpLoopbackUrl: `http://127.0.0.1:${port}/mcp`,
  };
}
