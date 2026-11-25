// Spec 071 — pending questions surface as a modal popup, oldest first.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { orderedPendingQuestions } from '../app/session/[id]';
import { MESSAGES } from '../i18n';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');
const STATE = readFileSync(path.join(ROOT, 'src', 'app-state.ts'), 'utf8');

describe('spec 071: question popup', () => {
  it('refreshes questions on openSession via the single mapping', () => {
    const call = STATE.slice(STATE.indexOf('openSession(sessionId: string): void {'), STATE.indexOf('closeSession(): void {'));
    assert.match(call, /this\.syncOpenQuestions\(\)/);
    assert.match(STATE, /private syncOpenQuestions\(\): void \{[\s\S]{0,160}this\.questions\.forSession\(sessionId\)/);
  });

  it('store-driven oldest-first: answering stays, settled cards leave, none skipped', () => {
    interface Card { rpcId: string; status: string; notice?: string }
    const cards: Card[] = [
      { rpcId: 'q1', status: 'pending' },
      { rpcId: 'q2', status: 'pending' },
      { rpcId: 'q3', status: 'pending' },
    ];
    const asCards = (list: readonly Card[]) => list as unknown as Parameters<typeof orderedPendingQuestions>[0];
    // A snapshot bump while Q1 is in flight keeps it visible (no flash/advance).
    const inFlight: Card[] = cards.map((card, index) => index === 0 ? { ...card, status: 'answering' } : card);
    assert.deepEqual(orderedPendingQuestions(asCards(inFlight)).map((card) => card.rpcId), ['q1', 'q2', 'q3']);
    // A refused send leaves the card pending WITH its notice — still at index 0, nothing hidden.
    const first = cards[0];
    assert.ok(first !== undefined);
    const refused: Card[] = [{ ...first, notice: 'permission refused' }, ...cards.slice(1)];
    const refusedFirst = orderedPendingQuestions(asCards(refused))[0];
    assert.equal(refusedFirst?.rpcId, 'q1');
    assert.equal(refusedFirst?.notice, 'permission refused');
    // The store drops each settled card; the next oldest becomes index 0, then the next, then none.
    let remaining = cards;
    const shown: string[] = [];
    while (orderedPendingQuestions(asCards(remaining)).length > 0) {
      const current = orderedPendingQuestions(asCards(remaining))[0];
      assert.ok(current !== undefined);
      shown.push(current.rpcId);
      remaining = remaining.filter((card) => card.rpcId !== current.rpcId);
    }
    assert.deepEqual(shown, ['q1', 'q2', 'q3']);
    // A later question arriving after all three are settled shows again (no null cursor trap).
    assert.equal(orderedPendingQuestions(asCards([{ rpcId: 'q4', status: 'pending' }]))[0]?.rpcId, 'q4');
  });

  it('renders the overlay outside the ScrollView with stable hooks', () => {
    const inline = SCREEN.indexOf('snapshot.openQuestions.map');
    assert.equal(inline, -1, 'no inline transcript cards');
    assert.equal(SCREEN.includes('questionCursor'), false, 'no local cursor');
    assert.equal(SCREEN.includes('advanceQuestionCursor'), false, 'no local advance rule');
    assert.ok(SCREEN.includes('visible={activeQuestion !== null}'), 'modal visibility');
    assert.ok(SCREEN.includes('testID="question-overlay"'));
    assert.ok(SCREEN.includes('testID="question-counter"'));
    assert.ok(SCREEN.includes('question-card-${card.rpcId}'), 'question-card hook kept');
    assert.ok(SCREEN.includes('testID={`question-option-'), 'option hook kept');
    assert.ok(SCREEN.includes('insets.top'));
    assert.ok(SCREEN.includes('keyboardShouldPersistTaps="handled"'));
  });

  it('advances only through decideQuestion and keeps en/vi counter', () => {
    assert.equal((SCREEN.match(/controller\.decideQuestion\(/g) ?? []).length, 2, 'submit and skip only');
    assert.match(String(MESSAGES.en['question.counter']), /of/);
    assert.match(String(MESSAGES.vi['question.counter']), /\//);
  });
});
