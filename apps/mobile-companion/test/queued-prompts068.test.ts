// Spec 068 — Host-side queued prompts: decode, display-safe snapshot, read-only section.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { decodeSessionQueueFrame } from '../src/core/client';
import { MESSAGES } from '../i18n';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');
const ITEM = { id: 'q1', placement: 'queued', rpcId: 'rpc-1', message: { id: 'm1', textParts: ['xem anh'], content: [{ type: 'image', attachment: { attachmentId: 'secret', bytes: 99 } }] } };

describe('spec 068: queue frame decode', () => {
  it('decodes baseline and per-session frames, text only', () => {
    assert.deepEqual(decodeSessionQueueFrame({ kind: 'session-queue', sessionId: 's1', items: [ITEM] }), [
      { sessionId: 's1', items: [{ id: 'q1', placement: 'queued', rpcId: 'rpc-1', text: 'xem anh', hasQuote: false }] },
    ]);
    const baseline = decodeSessionQueueFrame({ kind: 'session-queues', queues: { s1: [ITEM], s2: [] } });
    assert.equal(baseline.length, 1, 'baseline is ONE transactional push');
    const b0 = baseline[0];
    assert.ok(b0 !== undefined && 'queues' in b0, 'baseline carries the whole map');
    assert.deepEqual(Object.keys(b0.queues), ['s1', 's2'], 'both sessions kept');
    // An empty baseline is still emitted, so the controller can wipe all stale queues.
    const empty = decodeSessionQueueFrame({ kind: 'session-queues', queues: {} });
    assert.deepEqual(empty, [{ baseline: true, queues: {} }]);
    assert.equal(JSON.stringify(baseline).includes('secret'), false);
    assert.equal(JSON.stringify(baseline).includes('attachment'), false);
  });

  it('ignores malformed frames and items without throwing', () => {
    assert.deepEqual(decodeSessionQueueFrame({ kind: 'session-queues', queues: null }), []);
    assert.deepEqual(decodeSessionQueueFrame({ kind: 'session-queue', items: [ITEM] }), []);
    assert.deepEqual(decodeSessionQueueFrame({ kind: 'session-queue', sessionId: 's1', items: [{ id: 'x', placement: 'nope' }] }), [{ sessionId: 's1', items: [] }]);
  });

  it('exposes only open session with outbox dedupe', () => {
    const state = readFileSync(path.join(ROOT, 'src', 'app-state.ts'), 'utf8');
    assert.match(state, /client\.on\('queue', \(frame\) =>/);
    assert.match(state, /queued: this\.queuedPromptsForOpenSession\(\)/);
    assert.match(state, /if \(open === null\) return \[\]/);
    assert.match(state, /item\.rpcId !== undefined && byRpc\.has\(item\.rpcId\)/);
    assert.match(state, /this\.sessionQueues\.get\(open\)/);
    // Reviewer: baseline replaces the whole map; teardown/forget clear it for offline/switch.
    assert.match(state, /if \(frame\.baseline === true\) \{[\s\S]{0,200}?this\.sessionQueues\.clear\(\)/);
    assert.match(state, /\/\/ Spec 068: a queue belongs to the connection[\s\S]{0,120}this\.sessionQueues\.clear\(\)/);
    assert.match(state, /Spec 068: a forgotten host's queue must never survive into a re-pair\./);
  });

  it('renders a read-only section above the composer, hidden when empty', () => {
    assert.match(SCREEN, /snapshot\.queued\.length === 0 \? null : \(/);
    assert.match(SCREEN, /testID="session-queued-prompts"/);
    assert.match(SCREEN, /testID="session-queued-prompt"/);
    assert.match(SCREEN, /tr\('session\.queuedTitle'\)/);
    assert.match(SCREEN, /tr\(item\.placement === 'steering' \? 'session\.queuedSteering' : 'session\.queuedContext'\)/);
    assert.equal(SCREEN.includes('session-permission-chip'), false);
  });

  it('has en/vi copy', () => {
    for (const key of ['session.queuedTitle', 'session.queuedSteering', 'session.queuedContext'] as const) {
      assert.ok(String(MESSAGES.en[key]).length > 0);
      assert.ok(String(MESSAGES.vi[key]).length > 0);
    }
    assert.equal(String(MESSAGES.vi['session.queuedTitle']), 'Đang chờ');
  });
});
