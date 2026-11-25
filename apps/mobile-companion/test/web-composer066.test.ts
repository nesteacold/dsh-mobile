// Spec 066 — web composer containment and row1 optical alignment.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 066: web composer row containment', () => {
  it('constrains the composer action row to the capsule content width on web', () => {
    assert.match(SCREEN, /styles\.composerRow, \{ gap: space\.sm, \.\.\.\(isWeb \? \{ width: '100%' as const, minWidth: 0, flexShrink: 1 \} : \{\}\) \}/);
    assert.match(SCREEN, /\{isWeb \? null : <View style=\{\{ flex: 1 \}\} \/>\}/);
    // Spec 066b: the leading model pill must be shrinkable on web, or it pushes send out.
    assert.match(SCREEN, /<View style=\{isWeb \? \{ flexShrink: 1, minWidth: 0 \} : null\}>/);
    assert.match(SCREEN, /paddingHorizontal: space\.md/);
  });

  it('keeps hit size, colours, disabled state and send ID', () => {
    const send = SCREEN.slice(SCREEN.indexOf('testID="session-send"') - 700, SCREEN.indexOf('testID="session-send"'));
    assert.match(send, /minWidth: hit/);
    assert.match(send, /minHeight: hit/);
    assert.match(send, /width: hit/);
    assert.match(send, /height: hit/);
    assert.match(send, /borderRadius: radius\.circle/);
    assert.match(send, /disabled=\{!canSend\}/);
    assert.match(send, /backgroundColor: canSend \? colors\.accent : colors\.disabledFill/);
  });

  it('gives the web context ring the same round surface as the other controls', () => {
    const ring = SCREEN.slice(SCREEN.indexOf('testID="session-context-ring"') - 500, SCREEN.indexOf('testID="session-context-ring"'));
    assert.match(ring, /\.\.\.\(isWeb \? \{ width: hit, height: hit, borderRadius: radius\.circle, backgroundColor: colors\.surface \} : \{\}\)/);
    assert.match(SCREEN, /styles\.headerTitles, \{ marginHorizontal: space\.sm, \.\.\.\(isWeb \? \{ justifyContent: 'center' as const \} : \{\}\) \}/);
  });

  it('keeps all IDs, measurement, web chrome and native paths', () => {
    for (const id of ['session-back', 'session-title', 'session-context-ring', 'session-permission-picker', 'session-more', 'session-attach', 'session-send', 'session-composer']) {
      assert.ok(SCREEN.includes(`testID="${id}"`), `${id} kept`);
    }
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
  });
});
