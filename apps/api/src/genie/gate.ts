export interface PendingPreviewState {
  confirmationId: string;
  totalPaise: number;
  requiresHighValueConfirmation: boolean;
  shownAtTurn: number;
  /** For orders strictly > ₹2,000, records the turn index of the first explicit "yes" */
  firstConfirmAtTurn: number | null;
}

export interface GenieConversationState {
  conversationId: string;
  userId: string;
  currentTurn: number;
  pendingPreview: PendingPreviewState | null;
}

export type GateDecision =
  | {
      allowed: true;
      confirmationId: string;
      highValueConfirmed: boolean;
    }
  | {
      allowed: false;
      reason:
        | 'no_preview'
        | 'same_turn'
        | 'no_affirmation'
        | 'needs_second_high_value_confirm'
        | 'same_turn_high_value';
      shouldRecordFirstHighValueConfirm?: boolean;
    };

const DISQUALIFYING_PATTERNS = [
  /\b(no|nope|nah|cancel|stop|wait|hold on|never mind|nevermind|don'?t|do not|change|swap|replace|remove|delete|add|instead|actually|unless|but|however|maybe|not yet|hold off)\b/i,
  /\?/,
];

const AFFIRMATIVE_PATTERNS = [
  /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|approve|approved|proceed|go ahead|place it|order it|do it|book it|looks good|sounds good|perfect)\b/i,
  /\b(yes[,\s]+(please|confirm|go ahead|place|order|proceed|i confirm|approve))\b/i,
  /\b(confirm\s+(the\s+)?order|place\s+(the\s+|my\s+)?order|go ahead and (place|order)|approve\s+(the\s+|this\s+)?(order|high[- ]value|total))\b/i,
  /\bi\s+(explicitly\s+)?confirm\b/i,
];

/**
 * Strict, fail-closed detector for an explicit user "yes" confirmation message.
 * Any hedging, negation, edit intent, or question returns false.
 */
export function isClearAffirmation(rawMessage: string): boolean {
  const text = rawMessage.trim();
  if (!text || text.length > 200) return false;
  if (DISQUALIFYING_PATTERNS.some((re) => re.test(text))) return false;
  return AFFIRMATIVE_PATTERNS.some((re) => re.test(text));
}

export function createInitialConversationState(
  userId: string,
  conversationId: string,
): GenieConversationState {
  return {
    conversationId,
    userId,
    currentTurn: 0,
    pendingPreview: null,
  };
}

/**
 * Evaluates Rule 7 & Rule 8:
 * - `place_order` is ONLY unlocked when a preview was shown in an EARLIER user turn,
 *   no cart mutation occurred since, and the current user message clearly affirms.
 * - For orders strictly above ₹2,000, a FIRST later affirmation records `firstConfirmAtTurn`
 *   and asks for a SECOND explicit confirmation on a subsequent turn.
 */
export function evaluatePlaceOrderGate(
  state: GenieConversationState,
  userMessage: string,
): GateDecision {
  const pending = state.pendingPreview;
  if (!pending) {
    return { allowed: false, reason: 'no_preview' };
  }
  if (state.currentTurn <= pending.shownAtTurn) {
    return { allowed: false, reason: 'same_turn' };
  }
  if (!isClearAffirmation(userMessage)) {
    return { allowed: false, reason: 'no_affirmation' };
  }

  if (!pending.requiresHighValueConfirmation) {
    return {
      allowed: true,
      confirmationId: pending.confirmationId,
      highValueConfirmed: false,
    };
  }

  // Strictly > ₹2,000 requires two separate later confirmation turns
  if (pending.firstConfirmAtTurn === null) {
    return {
      allowed: false,
      reason: 'needs_second_high_value_confirm',
      shouldRecordFirstHighValueConfirm: true,
    };
  }
  if (state.currentTurn <= pending.firstConfirmAtTurn) {
    return { allowed: false, reason: 'same_turn_high_value' };
  }

  return {
    allowed: true,
    confirmationId: pending.confirmationId,
    highValueConfirmed: true,
  };
}

export function recordPreviewShown(
  state: GenieConversationState,
  preview: {
    confirmationId: string;
    totalPaise: number;
    requiresHighValueConfirmation: boolean;
  },
): GenieConversationState {
  return {
    ...state,
    pendingPreview: {
      confirmationId: preview.confirmationId,
      totalPaise: preview.totalPaise,
      requiresHighValueConfirmation: preview.requiresHighValueConfirmation,
      shownAtTurn: state.currentTurn,
      firstConfirmAtTurn: null,
    },
  };
}

export function clearPendingPreview(state: GenieConversationState): GenieConversationState {
  return {
    ...state,
    pendingPreview: null,
  };
}

export function recordFirstHighValueConfirmation(
  state: GenieConversationState,
): GenieConversationState {
  if (!state.pendingPreview) return state;
  return {
    ...state,
    pendingPreview: {
      ...state.pendingPreview,
      firstConfirmAtTurn: state.currentTurn,
    },
  };
}

/**
 * In-memory conversation gate store keyed by `${userId}:${conversationId}`.
 * Isolated per authenticated userId so one user can never unlock another's confirmation.
 */
export class GenieStateStore {
  private readonly states = new Map<string, GenieConversationState>();

  private key(userId: string, conversationId: string): string {
    return `${userId}::${conversationId}`;
  }

  getOrCreate(userId: string, conversationId: string): GenieConversationState {
    const k = this.key(userId, conversationId);
    const existing = this.states.get(k);
    if (existing) return existing;
    const fresh = createInitialConversationState(userId, conversationId);
    this.states.set(k, fresh);
    return fresh;
  }

  set(state: GenieConversationState): void {
    this.states.set(this.key(state.userId, state.conversationId), state);
  }

  /** Called whenever a user's cart changes via REST so Genie's pending preview is immediately voided. */
  voidUserPreviews(userId: string): void {
    const prefix = `${userId}::`;
    for (const [k, state] of this.states.entries()) {
      if (k.startsWith(prefix) && state.pendingPreview !== null) {
        this.states.set(k, clearPendingPreview(state));
      }
    }
  }
}
