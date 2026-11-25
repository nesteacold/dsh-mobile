# 065 — Native accepts a pairing link that carries `p=`

Status: MEASURED bug in the pair panel seam. A native app scanning the QR that Devices now
generates for the `Native iPhone / Android` target gets the WEB-ONLY refusal:

  "This QR is the pairing-code link for the web app. The phone app cannot pair with an 8-digit code…"

## Measured evidence

1. `plugins/devices` runtime reply for the native target: `address=<tailnet-ip>:30081`,
   `link=true`, and the rebuilt fragment carries `p=` 64-hex (`pairQrPayload`). Cert pin of the
   direct listener matches the status pin (Node TLS check: `pinMatches=true`, TLS 1.3).
2. `apps/mobile-companion/src/ui/pair-panel.tsx:236-241` computes
   `bareNativeLink = native && link !== null && link.pin === undefined` — correct — but then calls
   `planPairSubmit(web, onWeb, link !== null && (onWeb || bareNativeLink))`. For a native link WITH a
   pin this passes `link=false`… which is fine only because of the next branch, yet the refusal that
   the owner sees is `pair.error.otpLinkNative`, i.e. `planPairSubmit` returned
   `reason:'otpLinkNative'`. That means the complete native link is reaching the seam as `link=true`.
3. Consequence: a native QR with a valid `p` cannot be accepted, so the owner is forced into the
   web-only flow that has no certificate to pin.

## Requirement

A native submit of a `/pair#a=<host:port>&c=<8 digits>&p=<64 lowercase hex>` link must:
- prefill address + code + pin and require the user's explicit tap (no auto-dial), then
- open the pinned `wss://<address>/ws/mobile` socket via `planNativeOtpSubmit` and `requestId`
   proof, exactly as a manually entered address+code+pin does today.
A native link WITHOUT `p` keeps the existing refusal with the same copy.
Web keeps ignoring `a`/`p` and using its own origin.
Long pairing string (`dsh-pair.<code>`) path is untouched.

## Scope

`apps/mobile-companion/src/ui/pair-panel.tsx` (+ its tests/spec docs). No gateway, plugin, contract or
native-module change. Reviewer pass mandatory (pairing). No commit/push without owner approval.
