// Spec 061 — minimal web header: row2 shows a localized status strip, never the host URL.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 061: minimal web status strip', () => {
  it('renders common.host on web and keeps the full host only in native/a11y metadata', () => {
    assert.match(SCREEN, /\{tr\('common\.host'\)\}/);
    assert.match(SCREEN, /\{snapshot\.activeHost\?\.name \?\? tr\('common\.host'\)\}/);
    assert.match(SCREEN, /testID="session-header-host"/);
    // Regression: a `//` line comment inside JSX children is rendered as text by React Native Web.
    assert.doesNotMatch(SCREEN, />\s*\/\/ Spec 061:/);
    assert.match(SCREEN, /accessibilityLabel=\{snapshot\.activeHost\?\.name \?\? tr\('common\.host'\)\}/);
  });

  it('keeps row2 clipping, one-line, ellipsis, 4px gap and the status/preset IDs', () => {
    assert.match(SCREEN, /overflow: 'hidden' as const, minWidth: 0, flex: 1, marginTop: 4/);
    assert.match(SCREEN, /numberOfLines=\{1\}/);
    assert.match(SCREEN, /ellipsizeMode="tail"/);
    assert.match(SCREEN, /<SessionStatusPill state=\{session\.state\} label=\{statusWord\(tr, session\.state\)\} plain centeredDot labelColor=\{chrome\.text\} mutedLabelColor=\{chrome\.textMuted\} \/>/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.match(SCREEN, /testID="session-header-metadata"/);
  });

  it('does not render URL/address text on web; native row unchanged', () => {
    const metadataBlock = SCREEN.slice(SCREEN.indexOf('const metadataRow = ('), SCREEN.indexOf('return (\n    <KeyboardAvoidingView'));
    assert.doesNotMatch(metadataBlock, /snapshot\.activeHost\?\.publicUrl/);
    assert.doesNotMatch(metadataBlock, /wss:\/\//);
    assert.match(SCREEN, /\{isWeb \? null : metadataRow\}/, 'native inline metadata kept');
  });

  it('keeps row1 IDs, behaviours, measurement and opaque web chrome', () => {
    for (const id of ['session-back', 'session-title', 'session-context-ring', 'session-permission-picker', 'session-more']) {
      assert.ok(SCREEN.includes(`testID="${id}"`), `${id} kept`);
    }
    assert.match(SCREEN, /onPress=\{\(\) => setPermissionSheetOpen\(true\)\}/);
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
  });
});
