# 059 — Web header grid alignment

Status: specified; coder DeepSeek route. Owner still finds the two-row PWA header visually messy:
row 2 starts at the screen padding (under the Back button) while the title starts after Back, and the
metadata runs to a different right edge than the action buttons. This is alignment, not new features.

## Requirements

1. Web/PWA only. Native header from spec 055 stays unchanged.
2. Keep the two rows from spec 058, but make both rows share one grid:
   - left content column starts immediately after the Back button plus its existing gap — the same x
     as `session-title`;
   - right edge ends at the same x as the last action button (`session-more`) right edge.
3. Row 1 stays Back | title | actions. Row 2 is wrapped in a full-width container with a left inset
   equal to Back width + gap; the metadata view fills the remaining width. Do not overlap the Back
   button or the action buttons.
4. Keep `session-header-metadata`, host, status, `session-agent-preset`, `session-back`,
   `session-title`, `session-context-ring`, `session-permission-picker`, `session-more` testIDs,
   labels and behaviour. Shield still opens the same sheet. No permission/gateway/wire change.
5. Keep clipping/ellipsis from 055/056/058, the 4px vertical gap, onLayout measurement, opaque web
   chrome/composer, and transcript clearance.
6. Tests: source/pure-layout assertions for row2 wrapper/left inset, aligned grid, unchanged IDs,
   native path unchanged, and no removed behaviour.
7. Gates: typecheck, check:core, focused, full suite, scan-pii. Rebuild/deploy PWA and verify at 390px:
   metadata.x == title.x, metadata.right == more.right, metadata.y > action bottom, shield opens sheet.
   No native build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx` plus app tests/spec. No plugin/gateway/contract change.
No commit/push unless separately requested.
