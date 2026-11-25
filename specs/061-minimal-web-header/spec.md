# 061 — Minimal PWA session header

Status: specified; coder DeepSeek route. Owner still sees the PWA header as misaligned/overlapping even
though DOM measurements pass. The remaining visual noise is the long host URL on row 2 competing with
the title and the three action buttons. Simplify instead of squeezing more text.

## Requirements

1. Web/PWA only; native header from spec 055 stays unchanged.
2. Row 1 stays exactly: Back | session title | context ring | shield | more. All IDs, labels, hit sizes
   and behaviours unchanged.
3. Row 2 becomes a short status strip aligned to the same text column as the title:
   `Computer · Idle · <agent preset>` (localized `common.host` for the first word, real status word,
   preset label). Do NOT render the full host URL on web. Keep the full host name in the status strip's
   accessibilityLabel / test metadata if needed for diagnosis; never log it.
4. The status strip must be one line, clipped, `minWidth: 0`, `overflow: 'hidden'`, with ellipsis only
   on the preset. It must never reach under an action button. Keep the 4px vertical gap and the measured
   header height so transcript/panel clearance stays correct.
5. Keep opaque dark web chrome/composer, shield sheet, ring/menu, all existing testIDs except the now
   unused host testID may remain on a hidden/non-visible node only if tests require it. No permission,
   gateway, wire or scope change.
6. Tests: source/pure-layout assertions for minimal row 2, no URL text on web, aligned columns,
   unchanged IDs/behaviour, native unchanged. Gates: typecheck, check:core, focused, full suite,
   scan-pii. Rebuild/deploy PWA and verify at 390px: title.x == status.x, status.right <= more.right,
   gap >= 4, no host URL in header body, shield opens sheet. No native build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx` plus app tests/spec. No plugin/gateway/contract.
No commit/push unless separately requested.
