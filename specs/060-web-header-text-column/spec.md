# 060 — Web header text column and cache refresh

Status: specified; coder DeepSeek route. Owner still sees the header as not aligned. Measured cause:
`session-title.x = 64`, but the host text starts at `x = 88` because the `Monitor` icon sits inside the
metadata flex row before the text. The outer metadata box was aligned, but the actual text column was
not. The installed PWA can also keep an older shell because the service-worker cache name is unchanged.

## Requirements

1. Web/PWA only; native header from spec 055 stays unchanged.
2. Use a three-zone grid with the same horizontal rhythm on both web rows:
   - left rail: Back button on row 1, Monitor icon on row 2, both starting at the content padding;
   - text column: session title on row 1, host/status/agent preset on row 2, all starting at the same x;
   - right rail: the three action buttons on row 1 only.
3. On web, the row-2 Monitor icon must not consume text-column width. Put it in a left rail of width
   `hit + space.sm`; the metadata text content starts immediately after that rail, aligned to
   `session-title`. Keep the row-2 right edge aligned to `session-more.right`, clipping/ellipsis, 4px
   vertical gap, and all IDs/behaviour.
4. Add a stable `testID="session-header-host"` to the host text so live DOM can measure the text column.
   Keep `session-header-metadata`, `session-agent-preset`, title and action IDs unchanged.
5. Bump service-worker cache name `dsh-shell-v6` -> `dsh-shell-v7` so installed PWAs drop the old shell.
   Keep the narrow shell allowlist, WASM path and push logic unchanged.
6. Tests: source/pure-layout assertions for the three-zone grid, icon rail, aligned text column,
   host testID, SW cache v7, unchanged native path, IDs/behaviour. Gates: typecheck, check:core,
   focused, full suite, scan-pii. Rebuild/deploy PWA and verify at 390px with live data:
   host.x == title.x, metadata.right == more.right, action bottom -> metadata gap >= 4, shield opens
   sheet. No native build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx`, `apps/mobile-companion/public/sw.js`, app tests/spec.
No plugin/gateway/contract change. No commit/push unless separately requested.
