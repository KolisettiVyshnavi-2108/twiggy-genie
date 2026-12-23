import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { streamText, tool, jsonSchema, isStepCount, type ModelMessage } from 'ai';
import { google } from '@ai-sdk/google';
import { groq } from '@ai-sdk/groq';
import { AppError, formatRupees, getCartForUser, toStructuredError } from '@twiggy/core';
import type { AppContext } from '../context.js';
import { extractBearerToken, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  clearPendingPreview,
  evaluatePlaceOrderGate,
  GenieStateStore,
  recordFirstHighValueConfirmation,
  recordPreviewShown,
} from './gate.js';
import { buildGenieSystemPrompt } from './prompts.js';

const ChatRequestSchema = z.object({
  conversationId: z.string().trim().min(1).max(120).default('default'),
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      }),
    )
    .max(40)
    .default([]),
});

export interface LlmSelection {
  provider: 'gemini' | 'groq';
  modelId: string;
  model: ReturnType<typeof google> | ReturnType<typeof groq>;
}

export function resolveLlmModelFromEnv(): LlmSelection {
  const providerRaw = (process.env.LLM_PROVIDER ?? 'gemini').trim().toLowerCase();
  if (providerRaw === 'groq') {
    if (!process.env.GROQ_API_KEY) {
      throw new AppError(
        'INTERNAL_ERROR',
        'GROQ_API_KEY is not configured on the server.',
        'Set GROQ_API_KEY in .env (or switch LLM_PROVIDER=gemini with GEMINI_API_KEY).',
        503,
      );
    }
    const modelId = (process.env.LLM_MODEL ?? 'llama-3.3-70b-versatile').trim();
    return { provider: 'groq', modelId, model: groq(modelId) };
  }

  // Default: gemini
  if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new AppError(
      'INTERNAL_ERROR',
      'GEMINI_API_KEY is not configured on the server.',
      'Set GEMINI_API_KEY in .env (or switch LLM_PROVIDER=groq with GROQ_API_KEY).',
      503,
    );
  }
  // @ai-sdk/google reads GOOGLE_GENERATIVE_AI_API_KEY by default
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY && process.env.GEMINI_API_KEY) {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = process.env.GEMINI_API_KEY;
  }
  const modelId = (process.env.LLM_MODEL ?? 'gemini-3.5-flash-lite').trim();
  return { provider: 'gemini', modelId, model: google(modelId) };
}

function sanitizeSchemaForLlm(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === '$schema' || k === 'additionalProperties') continue;
      out[k] = clean(v);
    }
    return out;
  };
  return clean(schema) as Record<string, unknown>;
}

function summarizeCart(cart: Awaited<ReturnType<typeof getCartForUser>>): string {
  if (!cart.restaurantId || cart.items.length === 0) return 'Empty cart.';
  const lines = cart.items.map(
    (i) => `- ${i.name} (${i.dishId}) x${i.quantity} = ${formatRupees(i.lineTotalPaise)}`,
  );
  return `Restaurant: ${cart.restaurantName} (${cart.restaurantId}) | Open: ${cart.restaurantIsOpenNow ? 'yes' : 'no'}\n${lines.join('\n')}\nTotal: ${formatRupees(cart.pricing.totalPaise)} (${cart.pricing.totalPaise} paise)`;
}

export function createGenieRouter(ctx: AppContext, stateStore: GenieStateStore): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  router.post('/chat', async (req: AuthenticatedRequest, res) => {
    const startMs = Date.now();
    const userId = req.auth!.userId;
    const token = extractBearerToken(req)!;

    const writeEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    let mcpClient: Client | null = null;
    try {
      const input = ChatRequestSchema.parse(req.body);
      const llm = resolveLlmModelFromEnv();
      const profile = await ctx.repo.getProfile(userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'User profile not found.', 'Sign in again.', 404);
      }

      // Load persistent state from Postgres so Rules 7 & 8 survive restarts/multi-replica deploys.
      const persisted = await ctx.repo.getGenieState(userId, input.conversationId);
      const previousState = persisted ?? stateStore.getOrCreate(userId, input.conversationId);
      stateStore.set(previousState);
      const pendingTurnState = { ...previousState, currentTurn: previousState.currentTurn + 1 };
      const gateDecision = evaluatePlaceOrderGate(pendingTurnState, input.message);
      const shouldCommitFirstHighValueConfirm =
        !gateDecision.allowed && Boolean(gateDecision.shouldRecordFirstHighValueConfirm);
      let toolMutatedState = false;
      stateStore.set(pendingTurnState);
      await ctx.repo.saveGenieState(pendingTurnState);

      // Connect to this server's own /mcp endpoint authenticated as the user (Rule 2)
      const port = process.env.PORT ?? '4000';
      const selfMcpUrl =
        process.env.SELF_MCP_URL ?? `http://127.0.0.1:${port}/mcp`;

      mcpClient = new Client({ name: 'twiggy-genie-agent', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(selfMcpUrl), {
        requestInit: {
          headers: { Authorization: `Bearer ${token}` },
        },
      });
      await mcpClient.connect(transport);
      const listed = await mcpClient.listTools();

      // Switch to SSE stream now that setup succeeded
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      // Build AI SDK tool map from MCP tools.
      // CRITICAL (Rule 8): place_order is LITERALLY OMITTED unless gateDecision.allowed === true.
      const aiTools: Record<string, any> = {};
      for (const mcpTool of listed.tools) {
        if (mcpTool.name === 'place_order' && !gateDecision.allowed) {
          continue;
        }
        aiTools[mcpTool.name] = tool({
          description: mcpTool.description ?? mcpTool.name,
          inputSchema: jsonSchema<Record<string, unknown>>(
            sanitizeSchemaForLlm(mcpTool.inputSchema),
          ),
          execute: async (args) => {
            const callId = randomUUID();
            const callStart = Date.now();
            // Enforce server-pinned confirmationId & highValueConfirmed on place_order
            const safeArgs =
              mcpTool.name === 'place_order' && gateDecision.allowed
                ? {
                    ...args,
                    confirmationId: gateDecision.confirmationId,
                    highValueConfirmed: gateDecision.highValueConfirmed,
                  }
                : args;

            writeEvent('tool_start', { id: callId, name: mcpTool.name, args: safeArgs });

            const result = await mcpClient!.callTool({
              name: mcpTool.name,
              arguments: safeArgs,
            });
            const durationMs = Date.now() - callStart;
            const isError = Boolean(result.isError);
            const rawText = (result.content as Array<{ type: string; text?: string }> | undefined)?.[0]?.text;
            const data =
              result.structuredContent ??
              (rawText
                ? (() => {
                    try {
                      return JSON.parse(rawText);
                    } catch {
                      return { text: rawText };
                    }
                  })()
                : {});

            // Update server-side confirmation gate based on actual tool outcome
            let liveState = stateStore.getOrCreate(userId, input.conversationId);
            if (!isError && (mcpTool.name === 'add_to_cart' || mcpTool.name === 'update_cart_item')) {
              toolMutatedState = true;
              liveState = clearPendingPreview(liveState);
              stateStore.set(liveState);
              await ctx.repo.saveGenieState(liveState);
              writeEvent('cart_changed', { cart: (data as any).cart ?? null });
            } else if (!isError && mcpTool.name === 'preview_order') {
              toolMutatedState = true;
              const p = data as any;
              liveState = recordPreviewShown(liveState, {
                confirmationId: p.confirmationId,
                totalPaise: p.cart?.pricing?.totalPaise ?? 0,
                requiresHighValueConfirmation: Boolean(p.requiresHighValueConfirmation),
              });
              stateStore.set(liveState);
              await ctx.repo.saveGenieState(liveState);
              writeEvent('preview', { preview: p });
            } else if (!isError && mcpTool.name === 'place_order') {
              toolMutatedState = true;
              liveState = clearPendingPreview(liveState);
              stateStore.set(liveState);
              await ctx.repo.saveGenieState(liveState);
              writeEvent('order_placed', { order: (data as any).order ?? null });
              writeEvent('cart_changed', { cart: null });
            }

            writeEvent('tool_result', {
              id: callId,
              name: mcpTool.name,
              isError,
              durationMs,
              data,
            });

            return isError ? { error: data } : data;
          },
        });
      }

      const cartNow = await getCartForUser(ctx.repo, userId, ctx.clock.now());
      const systemPrompt = buildGenieSystemPrompt(profile, gateDecision, summarizeCart(cartNow));

      const messages: ModelMessage[] = [
        ...input.history.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: input.message },
      ];

      const streamResult = streamText({
        model: llm.model,
        system: systemPrompt,
        messages,
        tools: aiTools,
        stopWhen: isStepCount(12),
        maxRetries: 1,
      });

      let fullText = '';
      let usage: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
      } | null = null;
      let streamErrorMsg: string | null = null;

      for await (const part of streamResult.fullStream) {
        if (part.type === 'text-delta') {
          fullText += part.text;
          writeEvent('text_delta', { delta: part.text });
        } else if (part.type === 'error') {
          console.error('[genie stream error]', part.error);
          const rawErr = part.error as any;
          streamErrorMsg =
            rawErr?.responseBody ||
            rawErr?.message ||
            (typeof rawErr === 'string' ? rawErr : 'LLM stream error');
          break;
        } else if (part.type === 'finish') {
          const u = part.totalUsage;
          const promptTokens = u.inputTokens ?? 0;
          const completionTokens = u.outputTokens ?? 0;
          usage = {
            promptTokens,
            completionTokens,
            totalTokens: u.totalTokens ?? promptTokens + completionTokens,
          };
        }
      }

      if (streamErrorMsg) {
        if (!toolMutatedState) {
          stateStore.set(previousState);
          await ctx.repo.saveGenieState(previousState);
        }
        writeEvent('error', {
          code: 'INTERNAL_ERROR',
          message: `LLM error (${llm.provider}/${llm.modelId}): ${String(streamErrorMsg).slice(0, 300)}`,
          suggestion: 'Check GEMINI_API_KEY / GROQ_API_KEY, model name, or network access in .env.',
        });
        res.end();
        return;
      }

      // Only commit the FIRST confirmation for > ₹2,000 orders AFTER Genie actually
      // replied to the user asking for a second explicit confirmation.
      let latestState = stateStore.getOrCreate(userId, input.conversationId);
      if (shouldCommitFirstHighValueConfirm && !toolMutatedState && fullText.trim().length > 0) {
        latestState = recordFirstHighValueConfirmation(latestState);
        stateStore.set(latestState);
        await ctx.repo.saveGenieState(latestState);
      }

      writeEvent('meta', {
        conversationId: input.conversationId,
        provider: llm.provider,
        model: llm.modelId,
        latencyMs: Date.now() - startMs,
        usage,
        pendingPreview: latestState.pendingPreview,
        gateReason: gateDecision.allowed ? 'unlocked' : gateDecision.reason,
      });
      writeEvent('done', { message: fullText });
      res.end();
    } catch (err) {
      console.error('[genie error]', err);
      const { status, body } = toStructuredError(err);
      if (!res.headersSent) {
        res.status(status).json(body);
      } else {
        writeEvent('error', body);
        res.end();
      }
    } finally {
      if (mcpClient) {
        await mcpClient.close().catch(() => undefined);
      }
    }
  });

  /** Returns current server-side confirmation state for UI banners/buttons. */
  router.get('/state/:conversationId', async (req: AuthenticatedRequest, res, next) => {
    try {
      const conversationId = String(req.params.conversationId || 'default');
      const persisted = await ctx.repo.getGenieState(req.auth!.userId, conversationId);
      const state = persisted ?? stateStore.getOrCreate(req.auth!.userId, conversationId);
      res.json({
        conversationId,
        currentTurn: state.currentTurn,
        pendingPreview: state.pendingPreview,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
