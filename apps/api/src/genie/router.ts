import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  jsonSchema,
  stepCountIs,
  streamText,
  tool,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import { Router } from 'express';
import { AppError, getUsualOrderForUser } from '@twiggy/core';
import { GenieChatInputSchema } from '@twiggy/shared';
import type { AppContext } from '../context.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  applyToolResultsToGate,
  commitFirstHighValueConfirmationIfNeeded,
  createInitialGateState,
  evaluatePlaceOrderGate,
  type GateToolTrace,
} from './gate.js';
import { buildGenieSystemPrompt } from './prompts.js';

const MAX_HISTORY_MESSAGES = 24;
const conversationHistory = new Map<string, ModelMessage[]>();

function getHistory(userId: string, conversationId: string): ModelMessage[] {
  const key = `${userId}::${conversationId}`;
  return conversationHistory.get(key) ?? [];
}

function saveHistory(userId: string, conversationId: string, messages: ModelMessage[]): void {
  const key = `${userId}::${conversationId}`;
  const trimmed = messages.slice(-MAX_HISTORY_MESSAGES);
  conversationHistory.set(key, trimmed);
}

function getModel(ctx: AppContext) {
  if (ctx.config.llmProvider === 'groq') {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new AppError(
        'INTERNAL_ERROR',
        'GROQ_API_KEY is not configured on the server.',
        'Set GROQ_API_KEY in .env or switch LLM_PROVIDER=gemini.',
        503,
      );
    }
    const provider = createGroq({ apiKey });
    return provider(ctx.config.llmModel);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError(
      'INTERNAL_ERROR',
      'GEMINI_API_KEY is not configured on the server.',
      'Set GEMINI_API_KEY in .env or switch LLM_PROVIDER=groq.',
      503,
    );
  }
  const provider = createGoogleGenerativeAI({ apiKey });
  return provider(ctx.config.llmModel);
}

function parseMcpResult(raw: Awaited<ReturnType<Client['callTool']>>) {
  const isError = Boolean(raw.isError);
  const contentArr = Array.isArray(raw.content)
    ? (raw.content as Array<{ type: string; text?: string }>)
    : [];
  const textPart = contentArr.find((c) => c.type === 'text');
  let parsed: unknown = raw.structuredContent ?? null;
  if (!parsed && textPart?.text) {
    try {
      parsed = JSON.parse(textPart.text);
    } catch {
      parsed = { text: textPart.text };
    }
  }
  return { isError, parsed };
}

function extractRetryableStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as Record<string, unknown>;
  if (typeof e.statusCode === 'number') return e.statusCode;
  if (typeof e.status === 'number') return e.status;
  return null;
}

export function createGenieRouter(ctx: AppContext): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(ctx);

  router.delete(
    '/conversations/:conversationId',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.userId;
        const convId = req.params.conversationId;
        conversationHistory.delete(`${userId}::${convId}`);
        await ctx.repo.upsertGenieState(userId, convId, createInitialGateState(), ctx.clock.now());
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/chat', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    const startedAt = Date.now();
    try {
      const input = GenieChatInputSchema.parse(req.body);
      const userId = req.auth!.userId;
      const bearerToken = req.auth!.token;
      const now = ctx.clock.now();

      const profile = await ctx.repo.getProfile(userId);
      if (!profile) {
        throw new AppError('NOT_FOUND', 'Profile not found.', 'Sign in again.', 404);
      }

      // Build model first so missing API key fails cleanly before starting SSE stream
      const model = getModel(ctx);

      const priorState =
        (await ctx.repo.getGenieState(userId, input.conversationId)) ?? createInitialGateState();
      const turnState = {
        ...priorState,
        currentTurn: priorState.currentTurn + 1,
      };
      const gateDecision = evaluatePlaceOrderGate(turnState, input.message);

      // Persist incremented turn? Wait — only commit at the end (or if a tool mutates state),
      // so a failed/retried LLM turn NEVER looks like a second confirmation!
      const usualOrder = await getUsualOrderForUser(ctx.repo, userId);

      // Determine loopback MCP URL dynamically from the live Express server port if not fixed
      const addr = req.socket.localPort;
      const mcpUrl = addr
        ? `http://127.0.0.1:${addr}/mcp`
        : ctx.config.mcpLoopbackUrl ?? 'http://127.0.0.1:4000/mcp';

      // Connect to our OWN /mcp endpoint authenticated strictly as this user (no backdoor!)
      const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
        requestInit: { headers: { Authorization: `Bearer ${bearerToken}` } },
      });
      const mcpClient = new Client({ name: 'twiggy-genie-agent', version: '1.0.0' });
      await mcpClient.connect(transport);

      // Stream newline-delimited JSON events (readable tool traces + text + cart/preview/order)
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event: Record<string, unknown>) => {
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(event)}\n`);
        }
      };

      sendEvent({
        type: 'gate',
        turn: turnState.currentTurn,
        placeOrderAllowed: gateDecision.allowed,
        needsSecondConfirmation: gateDecision.needsSecondConfirmation,
      });

      const traces: GateToolTrace[] = [];

      try {
        const { tools: mcpTools } = await mcpClient.listTools();
        const aiTools: ToolSet = {};

        for (const t of mcpTools) {
          // Rules 7 & 8 enforced in code: OMIT place_order unless the gate explicitly unlocks it!
          if (t.name === 'place_order' && !gateDecision.allowed) {
            continue;
          }

          aiTools[t.name] = tool({
            description: t.description ?? t.name,
            inputSchema: jsonSchema<Record<string, unknown>>(
              (t.inputSchema as Parameters<typeof jsonSchema>[0]) ?? {
                type: 'object',
                properties: {},
              },
            ),
            execute: async (args: Record<string, unknown>) => {
              // Pin confirmationId and highValueConfirmed on place_order from server gate state
              const safeArgs =
                t.name === 'place_order'
                  ? {
                      ...args,
                      confirmationId: gateDecision.confirmationId,
                      highValueConfirmed: gateDecision.highValueConfirmed,
                    }
                  : args;

              sendEvent({ type: 'tool_call', toolName: t.name, args: safeArgs });
              const rawResult = await mcpClient.callTool({ name: t.name, arguments: safeArgs });
              const { isError, parsed } = parseMcpResult(rawResult);

              traces.push({ toolName: t.name, isError, result: parsed });
              sendEvent({ type: 'tool_result', toolName: t.name, isError, result: parsed });

              // Push convenience UI updates for live cart, preview card, and order tracker
              if (!isError && parsed && typeof parsed === 'object') {
                const obj = parsed as Record<string, unknown>;
                if (obj.cart) {
                  sendEvent({ type: 'cart', cart: obj.cart });
                }
                if (t.name === 'preview_order' && typeof obj.confirmationId === 'string') {
                  sendEvent({ type: 'preview', preview: obj });
                }
                if (
                  (t.name === 'place_order' ||
                    t.name === 'track_order' ||
                    t.name === 'cancel_order') &&
                  obj.order
                ) {
                  sendEvent({ type: 'order', order: obj.order });
                }
              }

              return { isError, result: parsed };
            },
          });
        }

        const systemPrompt = buildGenieSystemPrompt({
          profile,
          now,
          gateDecision,
          usualOrder,
        });

        const history = getHistory(userId, input.conversationId);
        const messages: ModelMessage[] = [
          ...history,
          { role: 'user', content: input.message },
        ];

        const result = streamText({
          model,
          system: systemPrompt,
          messages,
          tools: aiTools,
          stopWhen: stepCountIs(12),
          maxOutputTokens: 1024,
        });

        let fullText = '';
        let streamError: unknown = null;
        for await (const part of result.fullStream) {
          if (part.type === 'text-delta') {
            fullText += part.text;
            sendEvent({ type: 'text', delta: part.text });
          } else if (part.type === 'error') {
            streamError = part.error;
          }
        }

        if (streamError) {
          throw streamError;
        }

        const usage = await result.totalUsage;
        const { state: postToolState, mutated } = applyToolResultsToGate(turnState, traces);
        const finalState = commitFirstHighValueConfirmationIfNeeded(
          postToolState,
          input.message,
          fullText,
        );

        // Persist gate state only on non-empty reply or tool state mutation
        if (fullText.trim() || mutated) {
          await ctx.repo.upsertGenieState(userId, input.conversationId, finalState, ctx.clock.now());
        }

        if (fullText.trim()) {
          saveHistory(userId, input.conversationId, [
            ...messages,
            { role: 'assistant', content: fullText },
          ]);
        }

        sendEvent({
          type: 'usage',
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
          latencyMs: Date.now() - startedAt,
        });

        sendEvent({
          type: 'done',
          toolCallsCount: traces.length,
          latencyMs: Date.now() - startedAt,
          gate: {
            needsSecondConfirmation:
              finalState.lastPreviewRequiresHighValue &&
              finalState.firstConfirmAtTurn !== null,
            hasPendingPreview: finalState.lastPreviewConfirmationId !== null,
          },
        });
      } catch (err) {
        const { state: postToolState, mutated } = applyToolResultsToGate(turnState, traces);
        // If a tool already mutated DB state (e.g. cart changed or order placed), persist that mutation;
        // otherwise roll back completely so retries never falsely advance confirmation turns!
        if (mutated) {
          await ctx.repo.upsertGenieState(userId, input.conversationId, postToolState, ctx.clock.now());
        }
        const statusCode = extractRetryableStatus(err);
        console.error('[Genie Error]', err);
        sendEvent({
          type: 'error',
          code: statusCode === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR',
          statusCode: statusCode ?? 500,
          message:
            err instanceof Error
              ? err.message
              : 'Genie encountered an error while handling your request.',
        });
      } finally {
        await mcpClient.close();
        if (!res.writableEnded) res.end();
      }
    } catch (err) {
      next(err);
    }
  });

  return router;
}
