import type { Clock, LifecycleTimings } from '@twiggy/core';
import type { DrizzleAppRepository } from './db/repository.js';
import { GenieStateStore } from './genie/gate.js';

export interface AppConfig {
  evalTokenTtlSeconds: number;
  evalTokenRateLimitMax: number;
  evalTokenRateLimitWindowMs: number;
  sessionTokenTtlSeconds: number;
  lifecycleTimings: LifecycleTimings;
}

export interface AppContext {
  repo: DrizzleAppRepository;
  clock: Clock;
  config: AppConfig;
  genieStates?: GenieStateStore;
}

export function loadAppConfigFromEnv(): AppConfig {
  const num = (key: string, fallback: number): number => {
    const raw = process.env[key];
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    evalTokenTtlSeconds: num('EVAL_TOKEN_TTL_SECONDS', 3600),
    evalTokenRateLimitMax: num('EVAL_TOKEN_RATE_LIMIT_MAX', 60),
    evalTokenRateLimitWindowMs: num('EVAL_TOKEN_RATE_LIMIT_WINDOW_MS', 60_000),
    sessionTokenTtlSeconds: num('SESSION_TOKEN_TTL_SECONDS', 7 * 24 * 3600),
    lifecycleTimings: {
      acceptedAfterMs: num('ORDER_ACCEPTED_AFTER_MS', 15_000),
      preparingAfterMs: num('ORDER_PREPARING_AFTER_MS', 45_000),
      outForDeliveryAfterMs: num('ORDER_OUT_FOR_DELIVERY_AFTER_MS', 120_000),
      deliveredAfterMs: num('ORDER_DELIVERED_AFTER_MS', 240_000),
    },
  };
}
