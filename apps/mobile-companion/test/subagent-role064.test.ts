// Spec 064 — sub-agent briefs and model-change notices are not owner bubbles.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { coerceHistoryEvent, type HistoryMessage } from '../src/core/history';

const text = (body: string) => ({ type: 'text', text: body });

function rawUser(input: { text: string; source?: string; requestId?: string; dataSource?: { kind: string; rpcId?: string } }): object {
  return {
    type: 'user/message',
    text: input.text,
    ...(input.source === undefined ? {} : { source: input.source }),
    ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
    data: {
      message: { content: [text(input.text)] },
      ...(input.dataSource === undefined ? {} : { source: input.dataSource }),
    },
  };
}

function roleOf(raw: object): HistoryMessage['role'] | null {
  return coerceHistoryEvent(raw)?.role ?? null;
}

describe('spec 064: user/message source roles', () => {
  it('maps live wire non-user source and user source without requestId to system', () => {
    assert.equal(roleOf(rawUser({ text: '[model changed: opus]', source: 'model-selection' })), 'system');
    assert.equal(roleOf(rawUser({ text: 'brief from subagent' })), 'user', 'no source metadata stays legacy');
    assert.equal(roleOf(rawUser({ text: 'brief from subagent', source: 'user' })), 'system');
  });

  it('maps history raw data.source kinds the same way', () => {
    assert.equal(roleOf(rawUser({ text: '[model changed: opus]', dataSource: { kind: 'model-selection' } })), 'system');
    assert.equal(roleOf(rawUser({ text: 'subagent brief', dataSource: { kind: 'user' } })), 'system');
    assert.equal(roleOf(rawUser({ text: 'team notice', dataSource: { kind: 'team-message' } })), 'system');
  });

  it('keeps real RPC prompts as user, with text untouched', () => {
    const live = coerceHistoryEvent(rawUser({ text: 'please fix it', source: 'user', requestId: 'req-1' }));
    assert.equal(live?.role, 'user');
    assert.equal(live?.text, 'please fix it');
    const history = coerceHistoryEvent(rawUser({ text: 'please fix it', dataSource: { kind: 'user', rpcId: 'rpc-1' } }));
    assert.equal(history?.role, 'user');
    assert.equal(history?.text, 'please fix it');
  });

  it('keeps contract rows, host marker drops and completion notices unchanged', () => {
    assert.equal(roleOf({ role: 'user', text: 'owner' }), 'user');
    assert.equal(roleOf({ role: 'assistant', text: 'reply' }), 'assistant');
    assert.equal(coerceHistoryEvent({ type: 'user/message', text: '<system-reminder>x</system-reminder>' }), null);
    assert.equal(roleOf(rawUser({ text: 'Background subagent finished and will do no further work.' })), 'system');
    assert.equal(roleOf({ type: 'tool/call', name: 'ls' }), 'tool');
  });
});
