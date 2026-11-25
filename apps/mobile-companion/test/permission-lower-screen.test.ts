// Spec 019 Wave 3 — the session screen's permission surface, as a SOURCE test.
//
// There is no component renderer in this repo (see `test/ui-test-hooks.test.ts`), so the wiring in
// `app/session/[id].tsx` is pinned by reading it. What must not drift:
//   * the chip is drawn from `chipView` (capability + the preset the `permission-options` read named),
//     never from a label and never from the session row (the row carries no preset);
//   * tapping the chip opens the sheet, which reads `permission-options` through the CONTROLLER
//     accessor — the screen never touches the client object or the plugin module;
//   * a row tap asks the confirmation Alert first, and only its confirm sends `permission-lower`
//     (through `controller.lowerPermission`), with the receipt rendered from fixed i18n copy;
//   * the Host's message is never interpolated into the receipt.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MESSAGES } from '../i18n';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const SCREEN = path.join(APP_DIR, 'session', '[id].tsx');
const source = readFileSync(SCREEN, 'utf8');
const COMPONENT = path.join(APP_DIR, '..', 'src', 'ui', 'components', 'permission-lower.tsx');
const component = readFileSync(COMPONENT, 'utf8');

const count = (needle: string): number => source.split(needle).length - 1;

describe('permission control (spec 057: shield only)', () => {
  it('has no header chip on any platform; the shield is the single control', () => {
    assert.match(source, /import \{ canLowerPermission, optionRows \} from '..\/..\/src\/ui\/permission-lower'/);
    assert.match(source, /import \{ PermissionSheetBody \} from '..\/..\/src\/ui\/components\/permission-lower'/);
    assert.equal(/chipView\(/.test(source), false, 'no projected chip view');
    assert.equal(source.includes('PermissionChip'), false, 'no second permission control');
    assert.equal(source.includes('testID="session-permission-chip"'), false);
    assert.match(source, /if \(!canLowerPermission\(snapshot\.capabilities\)\) return;\s*void loadPermissionOptions\(\)/);
    assert.match(source, /testID="session-permission-picker"/, 'shield survives');
    // The sheet keeps its static hook for `e2e/check-flows.mjs`.
    assert.equal(component.split('testID="permission-chip"').length - 1, 1, 'sheet hook intact');
  });
});

describe('permission sheet (spec 019)', () => {
  it('reads through the controller accessor, never the client or the plugin', () => {
    assert.match(source, /awa(it|t) controller\.readPermissionOptions\(sessionId\)/);
    assert.equal(source.includes("from '../../plugins"), false, 'the app never imports the plugin');
    assert.equal(source.includes('client.request'), false, 'the screen never touches the client object');
  });

  it('asks before switching, then sends the preset through the controller', () => {
    assert.match(source, /Alert\.alert\(\s*tr\('session\.permissionConfirmTitle', \{ preset \}\)/);
    assert.match(source, /tr\('session\.permissionConfirm'\)/);
    assert.match(source, /controller\.lowerPermission\(sessionId, preset\)/);
    // The write happens in the Alert's confirm, not on the row tap.
    const rowTap = source.indexOf("onChoose={confirmPermissionLower}");
    assert.ok(rowTap > 0, 'a row tap goes to the confirmation, not to the wire');
    // The chip renders from the read, so a switch (accepted or refused) must re-read it.
    const confirmLower = source.indexOf('const confirmPermissionLower = useCallback(');
    assert.ok(source.indexOf('void loadPermissionOptions()', confirmLower) > confirmLower && confirmLower > 0,
      'the confirm reloads the presets');
  });

  it('releases the rows lock when the Alert is dismissed without a button', () => {
    // Backdrop tap and Android back reach neither button: only `options.onDismiss` reports them, and
    // without it `permissionBusy` stays true for the whole visit.
    // Spec 073: onDismiss cancels the one-shot confirmation token, which releases the rows and
    // invalidates any retained native Alert callback — stronger than merely clearing busy.
    assert.match(source, /cancelable: true,/);
    assert.match(source, /onDismiss: cancelPendingPermission,/);
    assert.match(source, /const cancelPendingPermission = useCallback\(\(\) => \{[\s\S]{0,240}?invalidatePermissionConfirmation\(\);[\s\S]{0,240}?if \(!permissionWritingRef\.current\) setPermissionBusy\(false\)/);
    assert.match(source, /style: 'cancel', onPress: cancelPendingPermission \}/);
    // Spec 073: the shared write clears it in its `finally` (the web panel unlocks through it too).
    assert.match(source, /finally \{\s*if \(stillCurrent\(\)\) \{[\s\S]{0,240}?setPermissionBusy\(false\)/);
  });

  it('renders a receipt from fixed copy only', () => {
    assert.equal(component.split('testID="permission-receipt"').length - 1, 1);
    assert.equal(component.split('testID="permission-sheet"').length - 1, 1);
    assert.equal(component.split('testID={`permission-option-${row.preset}`}').length - 1, 1);
    assert.match(source, /function permissionErrorKey/);
    for (const key of [
      'session.permissionNotStricter',
      'session.permissionCustomCurrent',
      'session.permissionRaced',
      'session.permissionUnavailable',
      'session.permissionError',
    ]) {
      assert.equal(source.includes(`'${key}'`), true, `${key} must be reachable from the screen`);
    }
  });

  it('every sentence the screen can show exists in BOTH locales', () => {
    for (const locale of ['en', 'vi'] as const) {
      for (const key of [
        'session.permissionTitle',
        'session.permissionCurrent',
        'session.permissionEmpty',
        'session.permissionUnavailable',
        'session.permissionLoadFailed',
        'session.permissionConfirmTitle',
        'session.permissionConfirmBody',
        'session.permissionConfirm',
        'session.permissionPair',
        'session.permissionNotStricter',
        'session.permissionCustomCurrent',
        'session.permissionRaced',
        'session.permissionError',
      ] as const) {
        assert.equal(typeof MESSAGES[locale][key], 'string', `${locale} is missing ${key}`);
      }
    }
  });
});
