// Spec 065 — a pinned native /pair# link is prefill-only, never the web-only refusal.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parsePairLinkUrl } from '../src/core/pair-link';
import { planNativeOtpSubmit, planPairSubmit } from '../src/core/gateway-address';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PANEL = readFileSync(path.join(ROOT, 'src', 'ui', 'pair-panel.tsx'), 'utf8');
const PIN = 'b'.repeat(64);

describe('spec 065: native pinned pair link', () => {
  it('parses a pinned link and reaches the native OTP plan', () => {
    const link = parsePairLinkUrl(`https://x/pair#a=host:30081&c=12345678&p=${PIN}`);
    assert.equal(link?.pin, PIN);
    assert.deepEqual(planNativeOtpSubmit(link!.address, link!.pin), { kind: 'otp', url: 'wss://host:30081/ws/mobile', origin: 'host:30081', pin: PIN });
    assert.match(PANEL, /if \(link !== null && Platform\.OS !== 'web'\) \{[\s\S]{0,300}?applyPairLink\(link\)/);
  });

  it('a bare native link keeps the exact web-only refusal copy', () => {
    assert.equal(parsePairLinkUrl('https://x/pair#a=host:30081&c=12345678')?.pin, undefined);
    const branch = PANEL.slice(PANEL.indexOf("if (link !== null && Platform.OS !== 'web')"), PANEL.indexOf('const decision = planPairSubmit'));
    assert.match(branch, /link\.pin === undefined/);
    assert.match(branch, /setFailure\('pair\.error\.otpLinkNative'\)/);
    assert.match(branch, /applyPairLink\(link\)/);
  });

  it('web still ignores a/p via its own-origin seam', () => {
    const webPlan = { kind: 'same-origin' as const, url: 'wss://n.ts.net/ws/mobile', origin: 'https://n.ts.net' };
    assert.deepEqual(planPairSubmit(webPlan, true, true), { kind: 'otp', url: webPlan.url, origin: webPlan.origin });
    assert.match(PANEL, /if \(Platform\.OS !== 'web'\) \{\s*setOtpAddress\(link\.address\);/);
  });

  it('long pairing string path and pair() hook unchanged', () => {
    assert.match(PANEL, /controller\.parsePairPayload\(raw\)/);
    assert.match(PANEL, /controller\.pair\(raw\)/);
    assert.match(PANEL, /controller\.pair\('', \{ otp:/);
  });
});
