// Spec 060 — web header three-zone grid: rail | text column | actions.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');
const SW = readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');

describe('spec 060: web text column', () => {
  it('row2 Monitor is in a fixed left rail, not inside the text column', () => {
    // The subline gap follows the rail; subtracting it makes host.x === title.x exactly.
    assert.match(SCREEN, /width: hit \+ space\.sm - space\.xs, flexShrink: 0, alignItems: 'center', justifyContent: 'center'/);
    assert.match(SCREEN, /Spec 070 — web groups host \/ status \/ agent/);
    assert.match(SCREEN, /headerRow2: \{ flexDirection: 'row', alignItems: 'center', width: '100%' \}/);
    assert.match(SCREEN, /\{isWeb \? <View style=\{styles\.headerRow2\}>\{metadataRow\}<\/View> : null\}/);
  });

  it('host text has a stable testID and the text column keeps clipping/ellipsis', () => {
    assert.match(SCREEN, /testID="session-header-host"/);
    assert.match(SCREEN, /testID="session-header-host"/);
    assert.match(SCREEN, /ellipsizeMode="tail"/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.match(SCREEN, /overflow: 'hidden' as const, minWidth: 0, flex: 1, marginTop: 4/);
  });

  it('row1 actions, IDs and native path unchanged', () => {
    for (const id of ['session-back', 'session-title', 'session-context-ring', 'session-permission-picker', 'session-more', 'session-header-metadata', 'session-agent-preset']) {
      assert.ok(SCREEN.includes(`testID="${id}"`), `${id} kept`);
    }
    assert.match(SCREEN, /headerRow1: \{ flexDirection: 'row', alignItems: 'center', width: '100%' \}/);
    assert.match(SCREEN, /flexDirection: isWeb \? 'column' : 'row'/);
    assert.match(SCREEN, /onPress=\{\(\) => setPermissionSheetOpen\(true\)\}/);
    assert.match(SCREEN, /\{isWeb \? null : metadataRow\}/, 'native inline metadata path kept');
    assert.match(SCREEN, /onLayout=\{\(event\) => setHeaderMeasured\(event\.nativeEvent\.layout\.height\)\}/);
    assert.match(SCREEN, /backgroundColor: isWeb \? chrome\.surface : resolveHeaderBackground\(colors, false\)/);
    assert.equal(SCREEN.includes('testID="session-permission-chip"'), false);
  });

  it('service worker cache bumped to v7', () => {
    assert.match(SW, /const CACHE = 'dsh-shell-v8'/);
    assert.equal(SW.includes('dsh-shell-v6'), false);
  });
});
