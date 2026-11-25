// Spec 073 — web stricter-permission confirmation and per-session model selection.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseCurrentModel } from '../src/app-state';
import { MESSAGES } from '../i18n';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = readFileSync(path.join(ROOT, 'src', 'app-state.ts'), 'utf8');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');
const SHEET = readFileSync(path.join(ROOT, 'src', 'ui', 'components', 'permission-lower.tsx'), 'utf8');
const AUTHORING = readFileSync(path.join(ROOT, 'src', 'ui', 'components', 'authoring.tsx'), 'utf8');

describe('spec 073 part 1: web in-sheet permission confirmation', () => {
  it('keeps the native Alert only on the native branch', () => {
    const fn = SCREEN.slice(SCREEN.indexOf('const confirmPermissionLower'), SCREEN.indexOf('const submitPendingPermission'));
    assert.match(fn, /if \(isWeb\) \{/);
    assert.ok(fn.indexOf('if (isWeb) {') < fn.indexOf('Alert.alert('), 'web short-circuits before Alert.alert');
    assert.match(fn, /cancelable: true/);
    // Spec 073: onDismiss cancels the one-shot token, which releases the lock via cancelPendingPermission.
    assert.match(fn, /onDismiss: cancelPendingPermission/);
    // A comment may NAME it; no call expression may actually invoke it.
    assert.doesNotMatch(SCREEN, /window\.confirm\s*\(/);
  });

  it('web panel has its own testID, cancel and submit hooks', () => {
    for (const id of ['permission-confirm-panel', 'permission-confirm-cancel', 'permission-confirm-submit']) {
      assert.ok(SHEET.includes(`testID="${id}"`), `${id} present`);
    }
    assert.match(SCREEN, /webConfirm=\{isWeb \? \{/);
    assert.match(SCREEN, /session\.permissionConfirmTitle', \{ preset: pendingPermissionPreset \}/);
    assert.match(SCREEN, /session\.permissionConfirmBody/);
  });

  it('cancel unlocks without sending; confirm is the only lowerPermission path', () => {
    const cancel = SCREEN.slice(SCREEN.indexOf('const cancelPendingPermission'), SCREEN.indexOf('const submitPendingPermission'));
    assert.doesNotMatch(cancel, /lowerPermission/);
    assert.match(cancel, /permissionWritingRef\.current\) setPermissionBusy\(false\)/);
    assert.equal((SCREEN.match(/controller\.lowerPermission\(/g) ?? []).length, 1, 'one write path');
  });

  it('accepted receipt uses session.permissionApplied copy', () => {
    assert.match(SCREEN, /key: 'session\.permissionApplied'/);
    assert.equal(SCREEN.includes("{ key: 'session.permissionConfirm'"), false);
    assert.match(String(MESSAGES.en['session.permissionApplied']), /Now: \{preset\}/);
    assert.match(String(MESSAGES.vi['session.permissionApplied']), /Hiện tại: \{preset\}/);
    assert.match(SHEET, /color: colors\.textMuted \}\]\} numberOfLines=\{1\} testID="permission-current"/);
  });

  it('session switch resets sheet, receipt, busy and pending confirmation', () => {
    const lifecycle = SCREEN.slice(SCREEN.indexOf('const lifecycleStart'), SCREEN.indexOf('const loadTeam'));
    assert.match(lifecycle, /permissionLifecycleGen\.current \+= 1/);
    assert.match(lifecycle, /permissionConfirmToken\.current = null/);
    assert.match(lifecycle, /\[sessionId\]/);
    for (const reset of ['setPermissionView(null)', 'setPermissionReceipt(null)', 'setPermissionReadFailed(false)', 'setPermissionBusy(false)', 'setPermissionWriting(false)', 'setPendingPermissionPreset(null)', 'setPermissionSheetOpen(false)']) {
      assert.ok(lifecycle.includes(reset), reset);
    }
    assert.ok(lifecycle.includes('return () => {'), 'unmount cleanup');
    assert.match(SCREEN, /permissionSessionRef\.current === sessionId/);
  });
});

describe('spec 073 part 2: per-session model selection', () => {
  it('parseCurrentModel keeps optional provider', () => {
    assert.deepEqual(parseCurrentModel({ current: { provider: 'r9-fallback', model: 'opus55-sol61' } }), { id: 'opus55-sol61', provider: 'r9-fallback' });
    assert.deepEqual(parseCurrentModel({ current: { model: 'x' } }), { id: 'x' });
  });

  it('snapshot reads only the open session map, null unless ready', () => {
    assert.match(STATE, /currentModel: this\.client\?\.state === 'ready'[\s\S]{0,220}this\.sessionModels\.get\(this\.openSessionId\)/);
    assert.match(STATE, /private readonly sessionModels = new Map/);
    assert.match(STATE, /private readonly sessionModelTokens = new Map/);
    assert.match(STATE, /this\.sessionModels\.clear\(\);\s*this\.sessionModelTokens\.clear\(\);/);
    assert.match(STATE, /forget\(\): Promise<void> \{[\s\S]{0,400}forgetSessionModels\(\)/);
  });

  it('listModels guards the connection on BOTH paths and clears a null current', () => {
    const fn = STATE.slice(STATE.indexOf('async listModels(sessionId?: string)'), STATE.indexOf('async selectModel('));
    assert.match(fn, /const client = this\.client/);
    assert.match(fn, /const catalogToken = \+\+this\.nextModelToken/);
    assert.match(fn, /const readToken = session === null \? null : \+\+this\.nextModelToken/);
    assert.equal((fn.match(/this\.client !== client/g) ?? []).length, 2, 'try and catch both guard');
    assert.match(fn, /this\.sessionModelTokens\.get\(session\) === readToken/);
    assert.match(fn, /this\.sessionModels\.delete\(session\)/);
  });

  it('selectModel stores under its session and refuses a superseded receipt', () => {
    const fn = STATE.slice(STATE.indexOf('async selectModel('), STATE.indexOf('private clearAuthoring'));
    assert.match(fn, /select-model/);
    assert.match(fn, /input\.sessionId\.trim\(\) === ''/);
    assert.match(fn, /const selectToken = \+\+this\.nextModelToken/);
    assert.match(fn, /this\.client !== client/);
    assert.match(fn, /this\.sessionModelTokens\.get\(input\.sessionId\) !== selectToken/);
    assert.match(fn, /this\.writeSessionModel\(input\.sessionId, selectToken, applied\)/);
  });

  it('folds live model/selection for the open session only', () => {
    const fn = STATE.slice(STATE.indexOf('private onEvent('), STATE.indexOf('private onProjection('));
    assert.match(fn, /event\.type === 'model\/selection'/);
    assert.match(fn, /data\.model/);
    assert.match(fn, /data\.provider/);
    assert.match(fn, /data\.reasoningEffort/);
    assert.match(fn, /sessionId\.trim\(\) === ''/);
    assert.match(fn, /const token = \+\+this\.nextModelToken/);
    assert.match(fn, /this\.writeSessionModel\(sessionId, token,/);
  });

  it('screen fetches per session, refreshes on picker open, passes provider', () => {
    assert.equal(SCREEN.includes("if (snapshot.models.length > 0) return;"), false);
    assert.match(SCREEN, /onOpenModel=\{\(\) => \{[\s\S]{0,200}controller\.listModels\(sessionId\)/);
    assert.match(SCREEN, /currentProvider=\{snapshot\.currentModel\?\.provider \?\? null\}/);
  });

  it('picker is provider-aware and keys rows by provider:id', () => {
    assert.match(AUTHORING, /currentProvider\?: string \| null/);
    assert.match(AUTHORING, /item\.id === props\.currentId\s*&&\s*\(props\.currentProvider == null \|\| item\.provider == null \|\| item\.provider === props\.currentProvider\)/);
    assert.match(AUTHORING, /key=\{`\$\{group\.provider \?\? ''\}:\$\{item\.id\}`\}/);
  });
});
