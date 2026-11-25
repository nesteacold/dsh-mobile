// Spec 056 — web session subline must clip before it reaches the permission chip/action row.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 056: web-only clipped subline', () => {
  it('clips the web subline without changing the native one', () => {
    // Spec 058 supersedes the inline subline with a second full-width row on web.
    // Spec 059: metadata fills the remaining width of an inset wrapper instead of the full header.
    // Spec 070: web row is grouped; clipping/minWidth are preserved on the web branch.
    assert.match(SCREEN, /styles\.subline, \{ overflow: 'hidden' as const, minWidth: 0, flex: 1, marginTop: 4/);
    assert.match(SCREEN, /headerTitles: \{ flex: 1, minWidth: 0 \}/);
    assert.match(SCREEN, /headerActions: \{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 \}/);
  });

  it('growable host and preset text stay one-line with minWidth/flexShrink/ellipsis', () => {
    assert.match(SCREEN, /color: chrome\.textMuted, flexShrink: 1, minWidth: 0/);
    assert.match(SCREEN, /ellipsizeMode="tail"/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.match(SCREEN, /ellipsizeMode="tail"\s+testID="session-agent-preset"/);
  });

  it('web permission chip keeps a bounded width and cannot shrink under text', () => {
    // Spec 057: the chip is gone on every platform; no width bound is needed any more.
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
    assert.equal(SCREEN.includes('headerChip'), false);
    assert.match(SCREEN, /setPermissionSheetOpen\(true\)/);
  });

  it('keeps every header hook, measured height and opaque web chrome', () => {
    for (const id of ['session-title', 'session-agent-preset', 'session-context-ring', 'session-permission-picker', 'session-more']) {
      assert.ok(SCREEN.includes(`testID="${id}"`), `${id} kept`);
    }
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
  });
});
