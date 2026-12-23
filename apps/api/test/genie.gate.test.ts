import { describe, expect, it } from 'vitest';
import {
  applyToolResultsToGate,
  commitFirstHighValueConfirmationIfNeeded,
  createInitialGateState,
  evaluatePlaceOrderGate,
  isAffirmativeMessage,
} from '../src/genie/gate.js';

describe('Phase 4: Genie Confirmation Gate (Rules 7 & 8) + Hinglish', () => {
  it('recognizes English and Hinglish affirmations while rejecting negations/edits', () => {
    // English
    expect(isAffirmativeMessage('yes')).toBe(true);
    expect(isAffirmativeMessage('Yes, please!')).toBe(true);
    expect(isAffirmativeMessage('looks good')).toBe(true);
    expect(isAffirmativeMessage('go ahead')).toBe(true);
    expect(isAffirmativeMessage('confirm')).toBe(true);
    expect(isAffirmativeMessage('yes please place the order')).toBe(true);
    expect(isAffirmativeMessage('place my order')).toBe(true);
    expect(isAffirmativeMessage('confirm my order')).toBe(true);
    expect(isAffirmativeMessage('yes confirm my order')).toBe(true);
    expect(isAffirmativeMessage('go ahead and place the order')).toBe(true);
    expect(isAffirmativeMessage('okay go ahead and order')).toBe(true);

    // Hinglish
    expect(isAffirmativeMessage('haan')).toBe(true);
    expect(isAffirmativeMessage('haanji')).toBe(true);
    expect(isAffirmativeMessage('theek hai')).toBe(true);
    expect(isAffirmativeMessage('haan kar do')).toBe(true);
    expect(isAffirmativeMessage('haan ji order kar do')).toBe(true);
    expect(isAffirmativeMessage('order kar do')).toBe(true);
    expect(isAffirmativeMessage('bilkul')).toBe(true);
    expect(isAffirmativeMessage('pakka')).toBe(true);

    // Must reject negations, questions, edits, bare nouns
    expect(isAffirmativeMessage('no')).toBe(false);
    expect(isAffirmativeMessage('nahi')).toBe(false);
    expect(isAffirmativeMessage('wait')).toBe(false);
    expect(isAffirmativeMessage('ruko')).toBe(false);
    expect(isAffirmativeMessage('yes but swap paneer')).toBe(false);
    expect(isAffirmativeMessage('haan lekin ek aur add karo')).toBe(false);
    expect(isAffirmativeMessage('yes?')).toBe(false);
    expect(isAffirmativeMessage('please')).toBe(false);
    expect(isAffirmativeMessage('order')).toBe(false);
    expect(isAffirmativeMessage('my order')).toBe(false);
    expect(isAffirmativeMessage('maybe later')).toBe(false);
  });

  it('keeps place_order locked until a later user turn clearly says yes/haan', () => {
    let state = createInitialGateState();
    state.currentTurn = 1;
    expect(evaluatePlaceOrderGate(state, 'order biryani').allowed).toBe(false);

    // Preview succeeds on turn 1
    state = applyToolResultsToGate(state, [
      {
        toolName: 'preview_order',
        isError: false,
        result: {
          confirmationId: '11111111-1111-1111-1111-111111111111',
          requiresHighValueConfirmation: false,
          cart: { pricing: { totalPaise: 25000 } },
        },
      },
    ]).state;
    // Same turn CANNOT unlock place_order
    expect(evaluatePlaceOrderGate(state, 'yes').allowed).toBe(false);

    // Later turn with ambiguous message stays locked
    state.currentTurn = 2;
    expect(evaluatePlaceOrderGate(state, 'maybe later').allowed).toBe(false);

    // Later turn with Hinglish affirmation unlocks!
    expect(evaluatePlaceOrderGate(state, 'haan order kar do')).toMatchObject({
      allowed: true,
      confirmationId: '11111111-1111-1111-1111-111111111111',
      highValueConfirmed: false,
    });
  });

  it('requires TWO separate confirming turns above ₹2,000 and ignores empty/failed replies', () => {
    let state = createInitialGateState();
    state.currentTurn = 1;
    state = applyToolResultsToGate(state, [
      {
        toolName: 'preview_order',
        isError: false,
        result: {
          confirmationId: '22222222-2222-2222-2222-222222222222',
          requiresHighValueConfirmation: true,
          cart: { pricing: { totalPaise: 350000 } },
        },
      },
    ]).state;

    // Turn 2: first yes → still NOT allowed, asks for second confirmation
    state.currentTurn = 2;
    expect(evaluatePlaceOrderGate(state, 'yes')).toMatchObject({
      allowed: false,
      needsSecondConfirmation: true,
    });

    // Empty reply (simulating transient LLM error) must NOT record firstConfirmAtTurn
    const afterFailed = commitFirstHighValueConfirmationIfNeeded(state, 'yes', '');
    expect(afterFailed.firstConfirmAtTurn).toBeNull();

    // Non-empty reply commits first confirmation
    state = commitFirstHighValueConfirmationIfNeeded(
      state,
      'yes',
      'This order exceeds ₹2,000. Please confirm a second time.',
    );
    expect(state.firstConfirmAtTurn).toBe(2);

    // Same turn 2 still locked
    expect(evaluatePlaceOrderGate(state, 'yes').allowed).toBe(false);

    // Turn 3: second explicit Hinglish confirmation unlocks with highValueConfirmed: true
    state.currentTurn = 3;
    expect(evaluatePlaceOrderGate(state, 'haan pakka')).toMatchObject({
      allowed: true,
      confirmationId: '22222222-2222-2222-2222-222222222222',
      highValueConfirmed: true,
    });
  });

  it('voids pending confirmation on any cart modification', () => {
    let state = createInitialGateState();
    state.currentTurn = 1;
    state = applyToolResultsToGate(state, [
      {
        toolName: 'preview_order',
        isError: false,
        result: {
          confirmationId: '33333333-3333-3333-3333-333333333333',
          requiresHighValueConfirmation: false,
        },
      },
    ]).state;

    state.currentTurn = 2;
    state = applyToolResultsToGate(state, [
      { toolName: 'update_cart_item', isError: false, result: {} },
    ]).state;

    state.currentTurn = 3;
    expect(evaluatePlaceOrderGate(state, 'yes').allowed).toBe(false);
  });
});
