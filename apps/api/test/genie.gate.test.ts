import { describe, expect, it } from 'vitest';
import {
  clearPendingPreview,
  createInitialConversationState,
  evaluatePlaceOrderGate,
  GenieStateStore,
  isClearAffirmation,
  recordFirstHighValueConfirmation,
  recordPreviewShown,
} from '../src/genie/gate.js';

describe('Phase 4: Genie Confirmation Gate (Rules 7 & 8)', () => {
  it('distinguishes clear affirmations from edits, questions, or negations', () => {
    expect(isClearAffirmation('yes')).toBe(true);
    expect(isClearAffirmation('Yes, go ahead and place the order')).toBe(true);
    expect(isClearAffirmation('confirm')).toBe(true);
    expect(isClearAffirmation('Place it!')).toBe(true);

    expect(isClearAffirmation('no')).toBe(false);
    expect(isClearAffirmation('wait, change it to 2')).toBe(false);
    expect(isClearAffirmation('yes but remove the paneer')).toBe(false);
    expect(isClearAffirmation('should I confirm?')).toBe(false);
    expect(isClearAffirmation("don't place it yet")).toBe(false);
    expect(isClearAffirmation('actually make it spicy')).toBe(false);
  });

  it('refuses place_order without a prior preview or in the SAME turn as preview', () => {
    let state = createInitialConversationState('u1', 'c1');
    state = { ...state, currentTurn: 1 };
    expect(evaluatePlaceOrderGate(state, 'yes')).toEqual({ allowed: false, reason: 'no_preview' });

    // Preview shown in turn 1; cannot place in turn 1 even if message says "yes"
    state = recordPreviewShown(state, {
      confirmationId: 'conf-1',
      totalPaise: 35_000,
      requiresHighValueConfirmation: false,
    });
    expect(evaluatePlaceOrderGate(state, 'yes')).toEqual({ allowed: false, reason: 'same_turn' });

    // Turn 2 with "no" / edit -> still locked
    state = { ...state, currentTurn: 2 };
    expect(evaluatePlaceOrderGate(state, 'swap it for dosa')).toEqual({
      allowed: false,
      reason: 'no_affirmation',
    });

    // Turn 3 with clear "yes" -> unlocked!
    state = { ...state, currentTurn: 3 };
    expect(evaluatePlaceOrderGate(state, 'Yes, place it')).toEqual({
      allowed: true,
      confirmationId: 'conf-1',
      highValueConfirmed: false,
    });
  });

  it('voids pending preview immediately on any cart mutation', () => {
    let state = createInitialConversationState('u1', 'c1');
    state = { ...state, currentTurn: 1 };
    state = recordPreviewShown(state, {
      confirmationId: 'conf-1',
      totalPaise: 35_000,
      requiresHighValueConfirmation: false,
    });
    state = clearPendingPreview(state);
    state = { ...state, currentTurn: 2 };
    expect(evaluatePlaceOrderGate(state, 'yes')).toEqual({ allowed: false, reason: 'no_preview' });

    // Store voidUserPreviews voids only that user's conversations
    const store = new GenieStateStore();
    let sA = store.getOrCreate('user-a', 'conv-1');
    sA = recordPreviewShown({ ...sA, currentTurn: 1 }, {
      confirmationId: 'conf-a',
      totalPaise: 30_000,
      requiresHighValueConfirmation: false,
    });
    store.set(sA);

    let sB = store.getOrCreate('user-b', 'conv-1');
    sB = recordPreviewShown({ ...sB, currentTurn: 1 }, {
      confirmationId: 'conf-b',
      totalPaise: 30_000,
      requiresHighValueConfirmation: false,
    });
    store.set(sB);

    store.voidUserPreviews('user-a');
    expect(store.getOrCreate('user-a', 'conv-1').pendingPreview).toBeNull();
    expect(store.getOrCreate('user-b', 'conv-1').pendingPreview?.confirmationId).toBe('conf-b');
  });

  it('requires TWO separate later confirmation turns for orders strictly above ₹2,000', () => {
    let state = createInitialConversationState('u1', 'c1');
    state = { ...state, currentTurn: 1 };
    state = recordPreviewShown(state, {
      confirmationId: 'conf-hv',
      totalPaise: 250_000, // ₹2,500
      requiresHighValueConfirmation: true,
    });

    // Turn 2: first "yes" records firstConfirmAtTurn, does NOT unlock place_order
    state = { ...state, currentTurn: 2 };
    const first = evaluatePlaceOrderGate(state, 'yes');
    expect(first.allowed).toBe(false);
    if (!first.allowed) {
      expect(first.reason).toBe('needs_second_high_value_confirm');
      expect(first.shouldRecordFirstHighValueConfirm).toBe(true);
    }
    state = recordFirstHighValueConfirmation(state);

    // Same turn (turn 2) cannot satisfy second confirmation
    expect(evaluatePlaceOrderGate(state, 'yes confirm')).toEqual({
      allowed: false,
      reason: 'same_turn_high_value',
    });

    // Turn 3: second explicit "yes" unlocks place_order with highValueConfirmed: true
    state = { ...state, currentTurn: 3 };
    expect(evaluatePlaceOrderGate(state, 'Yes, I confirm the order above ₹2,000')).toEqual({
      allowed: true,
      confirmationId: 'conf-hv',
      highValueConfirmed: true,
    });
  });
});
