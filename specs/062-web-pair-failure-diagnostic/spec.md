# 062 — Web pairing failure diagnostic line

Status: specified; coder DeepSeek route. Owner confirms a fresh OTP and origin `https://<tailnet>:30443`,
but the iPhone PWA shows the generic “Could not pair / Could not reach that computer” message. Host-side
reproduction with the same OTP path succeeds, so the current UI needs to expose the already-computed,
redacted failure code to identify the device-side transport failure.

## Requirements

1. Web/PWA only. Native pair screen stays unchanged.
2. On a failed `pair()`/`submitOtp()` attempt, render the existing `pairFailureDetail({ code, stage })`
   line under the error text when `Platform.OS === 'web'`. The current map in `pairErrorFromCode` is
   unchanged; no new code, copy, transport option or retry behaviour is added.
3. Keep `pairFailureDetail` redaction (`redactString`) and allow only the existing short error code and
   stage vocabulary. Never render a credential, OTP, URL or Host name.
4. Preserve `pair-failure-detail` testID, all existing testIDs, OTP validation, approval state and
   same-origin WebSocket route.
5. Tests: source/pure assertions for web-only detail line, redacted output, native unchanged.
   Gates: typecheck, check:core, focused, full suite, scan-pii. Rebuild/deploy PWA. No gateway change.

## Scope

`apps/mobile-companion/src/ui/pair-panel.tsx`, app tests/spec. No plugin/gateway/contract change.
No commit/push unless separately requested.
