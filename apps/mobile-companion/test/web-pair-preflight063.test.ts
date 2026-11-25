// Spec 063 — web pairing origin preflight and shell refresh.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { pairFailureStageFromCode } from '../src/core/pair-failure';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PANEL = readFileSync(path.join(ROOT, 'src', 'ui', 'pair-panel.tsx'), 'utf8');
const I18N = readFileSync(path.join(ROOT, 'i18n', 'index.ts'), 'utf8');
const SW = readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');

describe('spec 063: web preflight', () => {
  it('probes same-origin precache.json with no-store and a bounded timeout', () => {
    assert.match(PANEL, /WEB_ORIGIN_PROBE_TIMEOUT_MS = 4_000/);
    assert.match(PANEL, /fetch\(`\/precache\.json\?probe=\$\{Date\.now\(\)\}`, \{ cache: 'no-store', signal: abort\.signal \}\)/);
    assert.match(PANEL, /Platform\.OS === 'web' && !\(await probeWebOrigin\(\)\)/);
  });

  it('does not send OTP/token/credential in the probe and refuses before pair', () => {
    const probe = PANEL.slice(PANEL.indexOf('export async function probeWebOrigin'), PANEL.indexOf('export function PairPanel'));
    assert.doesNotMatch(probe, /otp|token|credential/i);
    const guardStart = PANEL.indexOf("Platform.OS === 'web' && !(await probeWebOrigin())");
    const webGuard = PANEL.slice(guardStart, PANEL.indexOf('setBusy(true)', guardStart));
    assert.match(webGuard, /setFailure\('pair\.error\.webOffline'\)/);
    assert.match(webGuard, /client\/web-unreachable/);
    assert.equal(webGuard.includes('controller.pair('), false, 'no socket before the probe result');
  });

  it('native remains probe-free; OTP/same-origin/approval untouched', () => {
    assert.match(PANEL, /planPairSubmit\(web, true, false\)/);
    assert.match(PANEL, /planNativeOtpSubmit\(otpAddress, otpPin\)/);
    assert.equal((PANEL.match(/probeWebOrigin\(\)/g) ?? []).length, 2, 'one definition, one web-only call');
    assert.equal(pairFailureStageFromCode('client/web-unreachable'), 'connect');
  });

  it('has en+vi copy and bumps the shell cache to v8', () => {
    assert.equal((I18N.match(/'pair\.error\.webOffline':/g) ?? []).length, 2);
    assert.match(SW, /const CACHE = 'dsh-shell-v8'/);
    assert.equal(SW.includes('dsh-shell-v7'), false);
  });
});
