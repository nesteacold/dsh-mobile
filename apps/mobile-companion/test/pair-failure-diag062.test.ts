// Spec 062 — web pairing failure diagnostic line; native unchanged.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { pairFailureDetail } from '../src/core/pair-failure';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PANEL = readFileSync(path.join(ROOT, 'src', 'ui', 'pair-panel.tsx'), 'utf8');

describe('spec 062: web pair failure detail', () => {
  it('renders the detail under the error text on web for any failed attempt', () => {
    assert.match(PANEL, /: Platform\.OS === 'web'\s*\/\/ Spec 062/);
    assert.match(PANEL, /pairFailureDetail\(\{ demo: true, code: failureCode\.code, stage: failureCode\.stage \}\)/);
    assert.match(PANEL, /<Text style={styles\.failureDetail} testID="pair-failure-detail">\{failureDetail\}<\/Text>/);
  });

  it('keeps native demo-only behaviour and all existing hooks', () => {
    assert.match(PANEL, /pairFailureDetail\(\{ demo: controller\.demoMode, code: failureCode\.code, stage: failureCode\.stage \}\)/);
    for (const id of ['pair-failure-detail', 'pair-mode-code', 'pair-mode-otp', 'pair-submit', 'pair-otp-submit']) {
      assert.ok(PANEL.includes(`testID="${id}"`), `${id} kept`);
    }
  });

  it('native production (demoMode false) shows NO detail, even on a generic failure', () => {
    const branch = PANEL.slice(PANEL.indexOf(': failure === \'pair.error.generic\''));
    assert.match(branch, /demo: controller\.demoMode/);
    assert.equal(pairFailureDetail({ demo: false, code: 'client/connect-failed', stage: 'connect' }), null);
    // The only hard-coded `demo: true` is inside the web branch, before the native branch starts.
    assert.ok(PANEL.indexOf('demo: true') < PANEL.indexOf(': failure === \'pair.error.generic\''));
  });

  it('uses the existing redacted detail formatter only', () => {
    assert.equal(pairFailureDetail({ demo: false, code: 'client/connect-failed', stage: 'connect' }), null);
    const line = pairFailureDetail({ demo: true, code: 'client/connect-failed', stage: 'connect' });
    assert.equal(line, 'client/connect-failed · stage=connect');
    assert.equal(line?.includes('wss://'), false);
    assert.equal(line?.includes('dsh-pair.'), false);
  });
});
