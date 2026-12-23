import type { GenieGateState } from '@twiggy/core';

export interface GateToolTrace {
  toolName: string;
  isError: boolean;
  result?: unknown;
}

export function createInitialGateState(): GenieGateState {
  return {
    currentTurn: 0,
    lastPreviewTurn: null,
    lastPreviewConfirmationId: null,
    lastPreviewCartHash: null,
    lastPreviewRequiresHighValue: false,
    lastPreviewTotalPaise: null,
    firstConfirmAtTurn: null,
    lastCartChangeTurn: -1,
  };
}

const NEGATION_OR_MODIFIER_RE =
  /\b(no|nope|nah|nahi|nhi|mat|na|not|wait|ruko|ruk|hold|stop|cancel|band|never|change|badal|swap|instead|but|lekin|par|magar|except|add|remove|hatao|hatado|delete|reduce|increase|make it|zyada|kam|less|more|spicy|mild|extra|without|bina|different|dusra|doosra)\b/i;

const AFFIRMATIVE_TOKENS = new Set([
  // English confirmations
  'yes', 'yep', 'yeah', 'yup', 'ok', 'okay', 'okey', 'k', 'sure', 'done',
  'confirm', 'confirmed', 'proceed', 'go', 'ahead', 'and', 'place', 'order',
  'book', 'it', 'this', 'that', 'the', 'my', 'now', 'do', 'looks', 'look',
  'sounds', 'sound', 'good', 'great', 'perfect', 'awesome', 'fine', 'alright',
  'please', 'plz', 'pls', 'finalize', 'finalise',
  // Hinglish confirmations
  'haan', 'haanji', 'han', 'hanji', 'ha', 'ji', 'theek', 'thik', 'hai',
  'kar', 'kardo', 'karo', 'de', 'dijiye', 'bhej', 'bhejo', 'laga', 'bilkul',
  'pakka', 'sahi', 'chalo', 'chalega', 'bhai', 'yaar',
]);

const CORE_AFFIRMATIVE_WORD_RE =
  /^(?:haan+|han+|ha|haanji|hanji|yes|yep|yeah|yup|ok|okay|okey|k|sure|done|bilkul|pakka|sahi|theek|thik|chalo|chalega|confirm|confirmed|proceed|finalize|finalise|perfect|great|awesome|fine|alright|kardo|bhej|bhejo|laga)$/i;

const ACTION_PHRASE_RE =
  /\b(?:place\s+(?:it|the\s+order|my\s+order|order|this|that)|book\s+(?:it|the\s+order|my\s+order|order)|order\s+(?:it|now|kar\s*do|kardo|karo|de(?:\s+do)?|dijiye)|go\s+ahead|looks?\s+good|sounds?\s+good|kar\s*do|karo)\b/i;

/**
 * Checks whether a user reply is a clear, unambiguous affirmation in English or Hinglish.
 * Any question mark, negation, or modification request returns false.
 * Every token must be part of a clean confirmation vocabulary, and at least one
 * core affirmative word must be present (rejects bare "please", "bhai", "my order", etc.).
 */
export function isAffirmativeMessage(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 100) return false;
  if (cleaned.includes('?')) return false;
  if (NEGATION_OR_MODIFIER_RE.test(cleaned)) return false;

  const words = cleaned
    .replace(/[.,!;:()'"-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 10) return false;

  const normalizedWords = words.map((w) => w.replace(/^haan+$/, 'haan').replace(/^han+$/, 'han'));
  if (!normalizedWords.every((w) => AFFIRMATIVE_TOKENS.has(w))) return false;

  const hasCoreWord = normalizedWords.some((w) => CORE_AFFIRMATIVE_WORD_RE.test(w));
  const hasActionPhrase = ACTION_PHRASE_RE.test(normalizedWords.join(' '));
  if (!hasCoreWord && !hasActionPhrase) return false;

  return true;
}

/**
 * Returns true if there is an active, un-voided preview from an EARLIER turn.
 */
export function hasValidPreviewFromEarlierTurn(state: GenieGateState): boolean {
  if (!state.lastPreviewConfirmationId || state.lastPreviewTurn === null) return false;
  if (state.lastPreviewTurn >= state.currentTurn) return false;
  if (state.lastCartChangeTurn >= state.lastPreviewTurn) return false;
  return true;
}

export interface PlaceOrderGateDecision {
  allowed: boolean;
  reason: string;
  needsFirstConfirmation: boolean;
  needsSecondConfirmation: boolean;
  confirmationId: string | null;
  highValueConfirmed: boolean;
}

/**
 * Enforces Rules 7 & 8 strictly in code:
 * - Normal orders (<= ₹2,000): preview in an earlier turn + clear yes in a LATER turn.
 * - High-value orders (> ₹2,000): preview + first clear yes + SECOND clear yes in a LATER turn.
 */
export function evaluatePlaceOrderGate(
  state: GenieGateState,
  userMessage: string,
): PlaceOrderGateDecision {
  if (!hasValidPreviewFromEarlierTurn(state)) {
    return {
      allowed: false,
      reason: 'No valid preview from an earlier turn.',
      needsFirstConfirmation: true,
      needsSecondConfirmation: false,
      confirmationId: null,
      highValueConfirmed: false,
    };
  }

  const affirming = isAffirmativeMessage(userMessage);
  if (!affirming) {
    return {
      allowed: false,
      reason: 'User message is not a clear yes/haan confirmation.',
      needsFirstConfirmation: !state.lastPreviewRequiresHighValue || state.firstConfirmAtTurn === null,
      needsSecondConfirmation: state.lastPreviewRequiresHighValue && state.firstConfirmAtTurn !== null,
      confirmationId: state.lastPreviewConfirmationId,
      highValueConfirmed: false,
    };
  }

  if (state.lastPreviewRequiresHighValue) {
    if (
      state.firstConfirmAtTurn === null ||
      state.firstConfirmAtTurn <= state.lastPreviewTurn! ||
      state.firstConfirmAtTurn >= state.currentTurn
    ) {
      return {
        allowed: false,
        reason: 'Order exceeds ₹2,000: this is only the first confirmation; ask again explicitly.',
        needsFirstConfirmation: false,
        needsSecondConfirmation: true,
        confirmationId: state.lastPreviewConfirmationId,
        highValueConfirmed: false,
      };
    }

    return {
      allowed: true,
      reason: 'Second explicit confirmation received for high-value order (> ₹2,000).',
      needsFirstConfirmation: false,
      needsSecondConfirmation: false,
      confirmationId: state.lastPreviewConfirmationId,
      highValueConfirmed: true,
    };
  }

  return {
    allowed: true,
    reason: 'Explicit confirmation received after preview.',
    needsFirstConfirmation: false,
    needsSecondConfirmation: false,
    confirmationId: state.lastPreviewConfirmationId,
    highValueConfirmed: false,
  };
}

export function applyToolResultsToGate(
  initial: GenieGateState,
  traces: GateToolTrace[],
): { state: GenieGateState; mutated: boolean } {
  const next: GenieGateState = { ...initial };
  let mutated = false;

  for (const trace of traces) {
    if (trace.isError) continue;

    if (trace.toolName === 'add_to_cart' || trace.toolName === 'update_cart_item') {
      next.lastCartChangeTurn = next.currentTurn;
      next.lastPreviewTurn = null;
      next.lastPreviewConfirmationId = null;
      next.lastPreviewCartHash = null;
      next.lastPreviewRequiresHighValue = false;
      next.lastPreviewTotalPaise = null;
      next.firstConfirmAtTurn = null;
      mutated = true;
    } else if (trace.toolName === 'preview_order' && trace.result && typeof trace.result === 'object') {
      const p = trace.result as Record<string, unknown>;
      if (typeof p.confirmationId === 'string') {
        const cartObj = p.cart as { pricing?: { totalPaise?: number } } | undefined;
        next.lastPreviewTurn = next.currentTurn;
        next.lastPreviewConfirmationId = p.confirmationId;
        next.lastPreviewRequiresHighValue = Boolean(p.requiresHighValueConfirmation);
        next.lastPreviewTotalPaise =
          typeof cartObj?.pricing?.totalPaise === 'number' ? cartObj.pricing.totalPaise : null;
        next.firstConfirmAtTurn = null;
        mutated = true;
      }
    } else if (trace.toolName === 'place_order') {
      next.lastPreviewTurn = null;
      next.lastPreviewConfirmationId = null;
      next.lastPreviewCartHash = null;
      next.lastPreviewRequiresHighValue = false;
      next.lastPreviewTotalPaise = null;
      next.firstConfirmAtTurn = null;
      mutated = true;
    }
  }

  return { state: next, mutated };
}

/**
 * Commits firstConfirmAtTurn ONLY after a non-empty assistant reply succeeds.
 * Prevents a failed/retried LLM turn from acting as a second confirmation.
 */
export function commitFirstHighValueConfirmationIfNeeded(
  state: GenieGateState,
  userMessage: string,
  assistantText: string,
): GenieGateState {
  if (!assistantText.trim()) return state;
  if (!hasValidPreviewFromEarlierTurn(state)) return state;
  if (!state.lastPreviewRequiresHighValue) return state;
  if (state.firstConfirmAtTurn !== null) return state;
  if (!isAffirmativeMessage(userMessage)) return state;

  return {
    ...state,
    firstConfirmAtTurn: state.currentTurn,
  };
}
