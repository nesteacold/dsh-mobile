// Spec 055 — native session header keeps text clear of the fixed action row.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 055: native header layout', () => {
  it('reserves a non-shrinking action block and clips the flexible title block', () => {
    assert.match(SCREEN, /headerActions: \{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 \}/);
    assert.match(SCREEN, /headerTitles: \{ flex: 1, minWidth: 0 \}/);
    assert.match(SCREEN, /subline: \{ flexDirection: 'row', alignItems: 'center', minWidth: 0 \}/);
    assert.match(SCREEN, /type\.subheading, \{ color: chrome\.text, minWidth: 0 \}/);
    assert.match(SCREEN, /numberOfLines=\{1\}\s+ellipsizeMode="tail"/);
  });

  it('growable subline texts are one-line and shrinkable; separators and pill stay fixed', () => {
    assert.match(SCREEN, /color: chrome\.textMuted, flexShrink: 1, minWidth: 0/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.match(SCREEN, /ellipsizeMode="tail"\s+testID="session-agent-preset"/);
    assert.match(SCREEN, /<SessionStatusPill state=\{session\.state\} label=\{statusWord\(tr, session\.state\)\} plain \/>/);
  });

  it('suppresses the projected permission chip on native only; shield button stays', () => {
    // Spec 057: no projected chip on ANY platform; the shield is the single permission control.
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
    assert.match(SCREEN, /testID="session-permission-picker"/, 'dedicated shield button survives');
    assert.match(SCREEN, /setPermissionSheetOpen\(true\)/);
  });

  it('keeps measured height, all action IDs and hit sizes unchanged', () => {
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    for (const id of ['session-back', 'session-context-ring', 'session-permission-picker', 'session-more', 'session-title', 'session-progress-indicator']) {
      assert.ok(SCREEN.includes(`testID="${id}"`), `${id} kept`);
    }
    assert.match(SCREEN, /minWidth: hit, minHeight: hit/);
    assert.match(SCREEN, /hitSlop=\{8\}/);
  });

  it('does not touch the web palette/fill path', () => {
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
  });
});
