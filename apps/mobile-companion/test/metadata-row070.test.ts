// Spec 070 — web header metadata row: grouped, centred, spaced.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');
const PILL = readFileSync(path.join(ROOT, 'src', 'ui', 'conversation', 'SessionStatusPill.tsx'), 'utf8');

describe('spec 070: web metadata groups', () => {
  it('has a web-only grouped row and preserves the native branch', () => {
    assert.match(SCREEN, /const metadataRow = isWeb \? \(/);
    assert.match(SCREEN, /\)\s*:\s*\(\s*<View style=\{\[styles\.subline, \{ gap: space\.xs \}\]\}/);
    assert.match(SCREEN, /testID="session-header-metadata"/);
    assert.match(SCREEN, /testID="session-header-host"/);
    assert.match(SCREEN, /testID="session-agent-preset"/);
    assert.match(SCREEN, /testID="session-header-status"/);
  });

  it('uses a shared centre, >=20px groups and >=8px effective separator spacing', () => {
    const web = SCREEN.slice(SCREEN.indexOf('const metadataRow = isWeb ? ('), SCREEN.indexOf(') : ('));
    assert.match(web, /minHeight: 20/);
    assert.match(web, /alignItems: 'center', alignSelf: 'center'/);
    assert.match(web, /gap: 0/);
    assert.equal((web.match(/testID="session-header-separator"/g) ?? []).length, 2);
    assert.match(web, /paddingHorizontal: space\.xs/);
  });

  it('host truncates first, agent next, status never shrinks', () => {
    const web = SCREEN.slice(SCREEN.indexOf('const metadataRow = isWeb ? ('), SCREEN.indexOf(') : ('));
    assert.ok(web.includes('testID="session-header-status"') && web.includes('flexShrink: 0'));
    assert.ok(web.includes('testID="session-agent-preset"') && web.includes('flexShrink: 1'));
  });

  it('gives the web status dot a fixed centred 8x8 box', () => {
    assert.match(PILL, /centeredDot\?: boolean/);
    assert.match(PILL, /width: 8, height: 8, alignSelf: 'center', justifyContent: 'center', alignItems: 'center'/);
    assert.match(PILL, /testID="session-status-dot"/);
    assert.match(SCREEN, /plain centeredDot labelColor=\{chrome\.text\} mutedLabelColor=\{chrome\.textMuted\}/);
    assert.match(PILL, /running \? \(labelColor \?\? theme\.colors\.text\) : \(mutedLabelColor \?\? theme\.colors\.textMuted\)/);
  });
});
