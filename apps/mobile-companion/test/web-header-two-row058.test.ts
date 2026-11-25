// Spec 058 — web header: title/actions row 1, full-width metadata row 2.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

describe('spec 058: two-row web header', () => {
  it('uses a column header on web with an explicit row1 wrapper (native header style untouched)', () => {
    assert.match(SCREEN, /flexDirection: isWeb \? 'column' : 'row'/);
    assert.match(SCREEN, /alignItems: isWeb \? 'stretch' : 'center'/);
    assert.match(SCREEN, /<View style={styles\.headerRow1}>/);
    assert.match(SCREEN, /headerRow1: \{ flexDirection: 'row', alignItems: 'center', width: '100%' \}/);
  });

  it('defines one metadata band and renders it below actions on web, inline on native', () => {
    // Spec 070: the row itself now has a web/native branch; the row2 render position is unchanged.
    assert.match(SCREEN, /const metadataRow = isWeb \? \(/);
    assert.equal((SCREEN.match(/\{isWeb \? null : metadataRow\}/g) ?? []).length, 1, 'native inline metadata');
    // Spec 060: the wrapper is now the full-width row2; the icon rail provides the text inset.
    assert.equal((SCREEN.match(/\{isWeb \? <View style=\{styles\.headerRow2\}>\{metadataRow\}<\/View> : null\}/g) ?? []).length, 1, 'web second row');
    const inline = SCREEN.indexOf('{isWeb ? null : metadataRow}');
    const actions = SCREEN.indexOf('<View style={styles.headerActions}>');
    const secondRow = SCREEN.indexOf('<View style={styles.headerRow2}>');
    assert.ok(inline < actions && actions < secondRow, 'order: title row, actions, metadata row');
  });

  it('row 2 is clipped, full width and one-line with ellipsis for host/preset', () => {
    assert.match(SCREEN, /overflow: 'hidden' as const, minWidth: 0, flex: 1, marginTop: 4/);
    assert.equal((SCREEN.match(/ellipsizeMode="tail"/g) ?? []).length >= 3, true);
    assert.match(SCREEN, /<SessionStatusPill state=\{session\.state\} label=\{statusWord\(tr, session\.state\)\} plain[^>]*\/>/);
  });

  it('actions stay in row 1 and keep IDs, labels and non-shrink layout', () => {
    const row1 = SCREEN.slice(SCREEN.indexOf('<View style={styles.headerActions}>'), SCREEN.indexOf('<View style={{ marginLeft: hit + space.sm }}>'));
    for (const id of ['session-context-ring', 'session-permission-picker', 'session-more', 'session-back', 'session-title']) {
      assert.ok(row1.includes(`testID="${id}"`) || SCREEN.slice(0, SCREEN.indexOf('<View style={styles.headerActions}>')).includes(`testID="${id}"`), `${id} in row 1`);
    }
    assert.match(SCREEN, /headerActions: \{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 \}/);
    assert.match(SCREEN, /headerTitles: \{ flex: 1, minWidth: 0 \}/);
    assert.match(SCREEN, /accessibilityLabel=\{tr\('session\.permissionPicker'\)\}/);
    assert.match(SCREEN, /onPress=\{\(\) => setPermissionSheetOpen\(true\)\}/);
  });

  it('keeps measurement, web chrome and native path untouched', () => {
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
    assert.match(SCREEN, /headerHeight \+ space\.sm/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
  });
});
