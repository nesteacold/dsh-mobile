// Spec 073 reviewer fixes — one-shot permission tokens and non-reused model tokens.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = readFileSync(path.join(ROOT, 'src', 'app-state.ts'), 'utf8');
const SCREEN = readFileSync(path.join(ROOT, 'app', 'session', '[id].tsx'), 'utf8');

function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = start < 0 ? -1 : text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `section ${from} .. ${to}`);
  return text.slice(start, end);
}

describe('spec 073 reviewer major 1: permission one-shot token + lifecycle generation', () => {
  const confirm = between(SCREEN, 'const confirmPermissionLower', 'const submitPendingPermission');
  const write = between(SCREEN, 'const writePermissionLower', 'const issuePermissionToken');
  const lifecycle = between(SCREEN, 'const lifecycleStart', 'const loadTeam');

  it('issues a fresh token per tap on BOTH platforms', () => {
    assert.match(confirm, /if \(isWeb\) \{\s*issuePermissionToken\(preset\);/);
    assert.match(confirm, /const token = issuePermissionToken\(preset\);/);
    assert.match(SCREEN, /token: \+\+permissionTokenCounter\.current/);
    assert.match(SCREEN, /gen: permissionLifecycleGen\.current/);
    assert.match(between(SCREEN, 'const issuePermissionToken', 'const cancelPendingPermission'), /issuePermissionToken/);
    assert.ok(SCREEN.includes('permissionLifecycleGen.current += 1'));
  });

  it('verifies and consumes the token SYNCHRONOUSLY before awaiting', () => {
    assert.match(write, /if \(permissionWritingRef\.current \|\| current === null/);
    assert.match(write, /current\.token !== token\.token\s*\|\|\s*current\.gen !== token\.gen/);
    assert.match(write, /current\.sessionId !== token\.sessionId \|\| current\.preset !== token\.preset/);
    assert.ok(write.indexOf('permissionConfirmToken.current = null') < write.indexOf('permissionWritingRef.current = true'));
    assert.ok(write.indexOf('permissionWritingRef.current = true') < write.indexOf('await controller.lowerPermission'));
    assert.match(write, /permissionLifecycleGen\.current === token\.gen/);
    assert.match(write, /permissionSessionRef\.current === sessionId/);
  });

  it('cancel/dismiss/close/session/unmount invalidate the token and bump the generation', () => {
    const cancel = between(SCREEN, 'const cancelPendingPermission', 'const confirmPermissionLower');
    assert.match(cancel, /invalidatePermissionConfirmation\(\)/);
    assert.match(SCREEN, /onDismiss: cancelPendingPermission/);
    assert.match(lifecycle, /permissionLifecycleGen\.current \+= 1/);
    assert.match(lifecycle, /permissionConfirmToken\.current = null/);
    assert.ok(lifecycle.includes('return () => {'));
  });

  it('the read is guarded by the same lifecycle generation (A -> B -> A)', () => {
    const read = between(SCREEN, 'const loadPermissionOptions', 'const lifecycleStart');
    assert.match(read, /const gen = permissionLifecycleGen\.current/);
    assert.match(read, /permissionLifecycleGen\.current === gen/);
    assert.match(read, /permissionSessionRef\.current === sessionId/);
  });
});

describe('spec 073 reviewer majors 2 and 3: non-reused model tokens', () => {
  const list = between(STATE, 'async listModels(sessionId?: string)', 'async selectModel(');
  const select = between(STATE, 'async selectModel(', 'private clearAuthoring');
  const evict = between(STATE, 'private evictSessionModels', 'private modelLabel');
  const clear = between(STATE, 'private forgetSessionModels', 'Spec 068: only the open session');

  it('uses one strictly monotonic counter and never resets it', () => {
    assert.match(STATE, /private nextModelToken = 0;/);
    assert.match(STATE, /private latestCatalogToken = 0;/);
    assert.match(STATE, /private readonly sessionModelTokens = new Map<string, number>\(\);/);
    assert.equal(STATE.includes('sessionModelVersions'), false, 'old version map removed');
    assert.ok((STATE.match(/\+\+this\.nextModelToken/g) ?? []).length >= 5);
    assert.equal((STATE.match(/nextModelToken = 0;/g) ?? []).length, 1, 'never reinitialized');
  });

  it('listModels checks the connection on BOTH paths and gates catalog and session writes', () => {
    assert.match(list, /const catalogToken = \+\+this\.nextModelToken/);
    assert.match(list, /const readToken = session === null \? null : \+\+this\.nextModelToken/);
    assert.match(list, /this\.writeSessionModelToken\(session, readToken\)/);
    assert.ok((list.match(/this\.client !== client/g) ?? []).length >= 2, 'try and catch both guard the connection');
    assert.match(list, /catalogToken === this\.latestCatalogToken/);
    assert.match(list, /this\.sessionModelTokens\.get\(session\) === readToken/);
    assert.match(list, /this\.sessionModels\.delete\(session\)/);
  });

  it('selectModel validates a non-empty session and refuses a superseded receipt', () => {
    assert.match(select, /input\.sessionId\.trim\(\) === ''/);
    assert.match(select, /const selectToken = \+\+this\.nextModelToken/);
    assert.match(select, /this\.client !== client/);
    assert.match(select, /this\.sessionModelTokens\.get\(input\.sessionId\) !== selectToken/);
    assert.match(select, /'client\/model-not-applied'/);
    assert.match(select, /this\.writeSessionModel\(input\.sessionId, selectToken, applied\)/);
  });

  it('live model/selection ignores an empty/blank session id and records a fresh token', () => {
    const event = between(STATE, 'model/selection', 'private onProjection(');
    assert.match(event, /sessionId\.trim\(\) === ''\) return/);
    assert.match(event, /const token = \+\+this\.nextModelToken/);
    assert.match(event, /this\.writeSessionModel\(sessionId, token,/);
  });

  it('bounds both maps together, keeps the open session and never revives a stale reply', () => {
    assert.match(STATE, /const MAX_SESSION_MODELS = 200/);
    assert.match(evict, /this\.sessionModelTokens\.delete\(victim\)/);
    assert.match(evict, /this\.sessionModels\.delete\(victim\)/);
    assert.match(evict, /size > MAX_SESSION_MODELS/);
    assert.match(evict, /first\.value === this\.openSessionId/);
    assert.match(clear, /this\.sessionModels\.clear\(\)/);
    assert.match(clear, /this\.sessionModelTokens\.clear\(\)/);
    assert.match(clear, /this\.latestCatalogToken = \+\+this\.nextModelToken/);
  });
});
