// Spec 069 — tool rows name the call, not just the role/count.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseToolActivity, toolActivityLabel } from '../src/ui/conversation/tool-activity';
import { MESSAGES } from '../i18n';
import { coerceHistoryEvent } from '../src/core/history';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tr = ((key: string) => String(MESSAGES.en[key as keyof typeof MESSAGES.en] ?? key)) as never;
const GROUP = readFileSync(path.join(ROOT, 'src', 'ui', 'conversation', 'ToolGroup.tsx'), 'utf8');

describe('spec 069: pure tool parsing', () => {
  it('parses Grep pattern, Read path and Bash command', () => {
    assert.equal(toolActivityLabel(parseToolActivity('Grep {"pattern":"images"}', tr, 'call')), 'Grep · images');
    assert.equal(toolActivityLabel(parseToolActivity('Read {"path":"plugins/mobile-gateway/lib/index.mjs"}', tr, 'call')), 'Read · index.mjs');
    assert.equal(toolActivityLabel(parseToolActivity('Bash npm test', tr, 'call')), 'Bash · npm');
  });

  it('never invents a subject; results keep result meaning', () => {
    assert.equal(parseToolActivity('', tr).subject, null);
    assert.equal(parseToolActivity('Grep', tr).kind, 'result');
    const result = parseToolActivity('total 0', tr, 'result');
    assert.equal(result.kind, 'result');
    assert.equal(result.verb, 'Result');
    assert.equal(toolActivityLabel(result), 'Result · total 0');
  });

  it('never guesses a call from result-preview text', () => {
    for (const preview of ['Found 12 matches', 'Error reading file', 'Read failed']) {
      const result = parseToolActivity(preview, tr, 'result');
      assert.equal(result.kind, 'result', preview);
      assert.equal(result.verb, 'Result', preview);
    }
    // Even without metadata, a preview is never promoted to a call.
    assert.equal(parseToolActivity('Found 12 matches', tr).kind, 'result');
  });

  it('bounds subject/detail and never leaks a secret or full argument dump', () => {
    const activity = parseToolActivity(`Grep {"pattern":"${'x'.repeat(200)}","token":"Bearer secret"}`, tr);
    assert.ok((activity.subject?.length ?? 0) <= 80);
    assert.ok(activity.subject?.includes('Bearer') !== true);
    assert.ok(activity.detail?.includes('Bearer') !== true);
    const tokenFirst = parseToolActivity('Grep {"token":"sk-secret-123","path":"src/app.ts"}', tr, 'call');
    assert.equal(toolActivityLabel(tokenFirst), 'Grep · src/app.ts');
    assert.ok(JSON.stringify(tokenFirst).includes('sk-secret-123') === false);
    // Case/format variants must be skipped too; filePath/camelCase still matches the preference.
    for (const [json, value] of [
      ['{"apiKey":"apikey-value"}', 'apikey-value'],
      ['{"Authorization":"authorization-value"}', 'authorization-value'],
      ['{"accessToken":"accesstoken-value"}', 'accesstoken-value'],
      ['{"Password":"password-value"}', 'password-value'],
      ['{"client-secret":"clientsecret-value"}', 'clientsecret-value'],
    ] as const) {
      const activity = parseToolActivity(`Grep ${json}`, tr, 'call');
      assert.equal(activity.subject, null, json);
      assert.equal(activity.detail, null, json);
      assert.equal(toolActivityLabel(activity).includes(value), false, json);
    }
    assert.equal(toolActivityLabel(parseToolActivity('Read {"filePath":"a.ts"}', tr, 'call')), 'Read · a.ts');
    for (const plain of ['password=hunter2', 'token:abc']) {
      const activity = parseToolActivity(`Grep ${plain}`, tr, 'call');
      assert.equal(activity.subject, null, plain);
      assert.equal(activity.detail, null, plain);
    }
    assert.equal(toolActivityLabel(parseToolActivity('Read path=src/a.ts', tr, 'call')), 'Read · src/a.ts');
  });

  it('history stores local toolKind from the source event', () => {
    const call = coerceHistoryEvent({ type: 'tool/call', name: 'Grep', arguments: '{"pattern":"images"}' });
    const result = coerceHistoryEvent({ type: 'tool/result', preview: 'Found 12 matches' });
    assert.equal(call?.toolKind, 'call');
    assert.equal(result?.toolKind, 'result');
    assert.equal(call?.text?.includes('toolKind') ?? true, false, 'metadata is not rendered as text');
  });
});

describe('spec 069: group rendering', () => {
  it('collapsed shows verb+subject then count; expansion and single rows use the same format', () => {
    assert.match(GROUP, /parseToolActivity\(message\.text, tr, message\.toolKind\)/);
    assert.match(GROUP, /toolActivityLabel\(activity\)/);
    assert.match(GROUP, /\$\{label\} · \$\{rows\.length\}/);
    assert.match(GROUP, /rows\.map\(\(row\) =>/);
    assert.match(GROUP, /accessibilityState=\{\{ expanded: false \}\}/);
    assert.equal(GROUP.includes('session.toolsCollapsed'), false);
    assert.equal(GROUP.includes("tr('session.role.tool')"), true, 'a11y fallback only');
  });

  it('keeps en/vi fallbacks', () => {
    for (const key of ['session.toolResult', 'session.toolGrep', 'session.toolRead', 'session.toolBash'] as const) {
      assert.ok(String(MESSAGES.en[key]).length > 0);
      assert.ok(String(MESSAGES.vi[key]).length > 0);
    }
  });
});
