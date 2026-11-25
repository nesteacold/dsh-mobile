# 057 — One permission control: the shield

Status: specified; coder DeepSeek route. Owner asked why "stricter permission" was not kept inside the
shield instead of the extra header chip. The shield already opens the permission sheet, which shows the
current preset and all allowed lower options, and reports honestly when the capability/scope is absent.
The chip is a redundant second control and was the cause of the phone-width header overlap.

## Requirements

1. Remove the projected permission chip from the session header on ALL platforms. Keep the shield
   button (`session-permission-picker`, `session-permission-picker` accessibility label) as the only
   permission control; it opens the same sheet and the sheet still shows current value, options,
   receipt, unavailable/error/loading states and retry.
2. Keep the permission read (`session/projections` / `permission-options`) unchanged. `chipView` may
   stay only if the sheet still needs its normalized preset/label; otherwise simplify without changing
   reads or wire. No scope, approval or permission logic change.
3. Remove now-unused `PermissionChip` imports and source assertions that required the chip. Keep
   `PermissionSheetBody` test hooks (`permission-sheet`, `permission-current`, options, receipt) and
   the shield hook. Update native 055 / web 056 tests to assert there is no header chip and that the
   shield remains. Keep header layout clipping from 055/056.
4. Do not remove the dedicated `session-permission-picker` from the action row, its hit size, or its
   accessibility label. No gateway/plugin/contract change.
5. Gates: app typecheck, check:core, focused tests, full app suite, scan-pii. Rebuild/deploy PWA and
   live verify at 390px: no chip in the header, shield opens the sheet with current value/options.
   No native build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx`, app tests/specs. No commit/push unless separately requested.
