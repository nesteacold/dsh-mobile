# 063 — Web pairing origin preflight and shell refresh

Status: specified; coder DeepSeek route. Owner still gets “Could not pair / Could not reach that
computer” on the iPhone PWA while a fresh OTP succeeds from a headless PWA at the same origin. The
likely remaining cause is an installed PWA running its cached shell while the Tailnet origin is not
actually reachable. Today the pair form consumes the OTP before discovering that, and the error copy
wrongly talks about “same network”.

## Requirements

1. Web/PWA only. Native pairing and i18n copy for native remain unchanged.
2. Before `controller.pair()` in `submitOtp()` on web, perform a same-origin reachability probe with a
   non-cacheable path that the service worker does NOT serve from cache (`/precache.json?probe=<time>`,
   `cache: 'no-store'`) and a bounded timeout (about 4 seconds).
3. If the probe fails, do not open a pairing socket and do not spend the OTP: show a web-only error key
   (`pair.error.webOffline`) with action copy: keep Tailscale connected, reopen the PWA from the HTTPS
   origin, then request a new code. Record a redacted diagnostic code (`client/web-unreachable`) so the
   existing web diagnostic line can identify this case.
4. Keep `planPairSubmit` same-origin/Tailnet decision, OTP validation, `pairErrorFromCode`, approval,
   transport, scope set and all existing testIDs unchanged. The probe must not send the OTP, token or
   any credential in the URL/body.
5. Bump service-worker cache name `dsh-shell-v7` -> `dsh-shell-v8` so installed PWAs drop the old shell.
   Keep the narrow allowlist, WASM path, navigation strategy and push logic unchanged.
6. Tests: source/pure assertions for web-only preflight, no OTP in probe, web i18n key en/vi, SW v8
   upgrade, unchanged native path/probe absence and unchanged transport/approval. Gates: typecheck,
   check:core, focused, full suite, scan-pii. Rebuild/deploy PWA. Verify at 390px online pairing still
   succeeds and offline preflight refuses before pending.
7. Reviewer pass mandatory (pairing/network exposure) before deploy.

## Scope

`apps/mobile-companion/src/ui/pair-panel.tsx`, `apps/mobile-companion/i18n/index.ts`,
`apps/mobile-companion/public/sw.js`, app tests/spec. No plugin/gateway/contract change.
No commit/push unless separately requested.
