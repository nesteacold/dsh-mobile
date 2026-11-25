# 073 — Web stricter-permission confirmation and per-session model selection

Status: owner report (2026-11-24). Two live PWA defects in `apps/mobile-companion`:
1. Stricter permission presets cannot be selected on the PWA.
2. The composer model picker / pill does not reflect the currently open session's model; it shows
   the model of the most recently viewed / edited session instead.

## Measured evidence

All measurements taken from `%TEMP%\mobile-gateway.log` (2026-11-24 16:31–16:38Z), stored session
JSONL logs, and source inspection:

### Defect 1 — Stricter permissions inert on PWA
1. **(a) Measured:** `permission-options read` succeeded every time the owner opened the sheet on
   `session-122e9ff3-cb97-4378-a4a9-3b4c765badc0` (`current=danger-full-access`,
   `options=read-only,workspace-write`). Zero `permission-lower` frames reached the gateway.
2. **(b) Read from source:** `app/session/[id].tsx:972-1008` (`confirmPermissionLower`) sets
   `setPermissionBusy(true)` and calls `Alert.alert(...)` directly. On `react-native-web`
   (`Platform.OS === 'web'`), `Alert.alert` is an empty no-op (`static alert() {}`), so no dialog
   opens, `controller.lowerPermission` is never called, and `permissionBusy` stays `true`
   permanently, disabling every preset row.
3. **(b) Read from source (secondary defects in the same sheet):**
   - On an accepted switch, `app/session/[id].tsx:988-990,2028-2029` rendered
     `tr('session.permissionConfirm', { preset })` (`"Switch"` / `"Chuyển"`, which has no `{preset}`
     placeholder) instead of `tr('session.permissionApplied', { preset })`
     (`"Now: {preset}"` / `"Hiện tại: {preset}"`).
   - Switching `sessionId` did not reset `permissionView`, `permissionReceipt`,
     `permissionReadFailed`, `permissionBusy`, or any pending confirmation state.
   - `PermissionSheetBody` rendered `permission-current` without an explicit theme color.

### Defect 2 — Model selection leaks the previous session's model
1. **(a) Measured:** Stored session logs prove `session-c79e62b1-2b58-4c31-a160-2d91777d9797` uses
   `r9-antigravity / ag/gemini-4-carbon`, while `session-122e9ff3-cb97-4378-a4a9-3b4c765badc0` uses
   `r9-fallback / opus55-sol61`.
2. **(a) Measured:** Gateway log shows `query ok: models` ran ONCE when opening `session-c79e62b1`
   (16:31:13Z), then ZERO `models` queries ran when switching to `session-122e9ff3` (16:36:35Z) or
   back to `session-c79e62b1` (16:38:35Z) after `select-model` ran in `session-122e9ff3` (16:37:25Z).
3. **(b) Read from source:**
   - `app/session/[id].tsx:485-490` short-circuits `if (snapshot.models.length > 0) return;`, so
     `controller.listModels(sessionId)` is NEVER called for any session after the first session
     populates the catalog.
   - `src/app-state.ts` stores `authoring.currentModel` as a global singleton with no session key,
     does not clear/switch it on `openSession()` / `closeSession()`, has no stale-response guard
     against racing `listModels()` calls or a newer `selectModel()`, drops `provider` in
     `parseCurrentModel()`, leaves stale `currentModel` when a per-session reply has no `current`,
     and ignores live `model/selection` session events in `onEvent()`.

## Requirements

### Part 1 — Web stricter-permission confirmation (`permission:lower`)
1. **Explicit confirmation before any write on every platform.** Neither tapping a preset row, nor
   closing the sheet, nor switching sessions, nor unmounting may call `controller.lowerPermission`.
2. **Native (`!isWeb`):** Keep the existing `Alert.alert` confirmation flow unchanged
   (`cancelable: true`, `onDismiss: () => setPermissionBusy(false)`, cancel releases busy, confirm
   executes the write and clears busy in `finally`).
3. **Web (`isWeb`):** Never call `Alert.alert` or `window.confirm` (standalone iOS PWA WebKit can
   suppress/break browser `confirm()`). Instead, tapping a preset opens an **in-sheet confirmation
   panel** inside the permission Modal:
   - Shows `tr('session.permissionConfirmTitle', { preset })` and
     `tr('session.permissionConfirmBody')`.
   - Provides Cancel (`testID="permission-confirm-cancel"`, `tr('common.cancel')`) and Switch
     (`testID="permission-confirm-submit"`, `tr('session.permissionConfirm')`), container
     `testID="permission-confirm-panel"`.
   - While confirming or while a write is in flight, preset rows are disabled so two taps cannot
     race.
   - Cancel clears the pending confirmation and unlocks the rows without sending anything.
   - Confirm locks the write, calls `controller.lowerPermission(sessionId, preset)`, applies the
     receipt only if the session is still the same session, clears busy and pending confirmation in
     `finally`, and reloads `loadPermissionOptions()`.
   - Closing the permission Modal cancels any unconfirmed pending preset (and unlocks rows if no
     write is in flight).
4. **Accepted receipt copy:** Render `tr('session.permissionApplied', { preset })`
   (`"Now: {preset}"` / `"Hiện tại: {preset}"`), never `session.permissionConfirm`. Never interpolate
   raw Host error messages.
5. **Session-change cleanup:** Changing `sessionId` resets `permissionView`, `permissionReceipt`,
   `permissionReadFailed`, `permissionBusy`, `pendingPermissionPreset`, and closes the sheet; an
   in-flight write or read from the previous session must not update state for the new session.
6. **Theme color:** `permission-current` text uses `{ color: colors.textMuted }`.
7. **No gateway/contract/scope change.** `controller.lowerPermission` remains the sole write path.
   Mandatory reviewer pass (`permission:lower` authorization surface).

### Part 2 — Per-session model selection
1. **Per-session current model state in `AppController` (`src/app-state.ts`):**
   - Preserve optional `provider?: string` in `parseCurrentModel(answer)` and `CurrentModel`.
   - Keep a per-session map `sessionModels` (cleared on `clearAuthoring()`, `teardownConnection()`,
     and `forget()`), plus a per-session monotonic version counter to prevent stale async replies
     from overwriting newer state.
   - `snapshot().currentModel`:
     - `null` when `this.client?.state !== 'ready'`.
     - When `this.openSessionId !== null`: strictly `this.sessionModels.get(this.openSessionId) ?? null`
       (never leaks another session's model).
     - When `this.openSessionId === null`: `this.authoring.currentModel` (cleared by
       `closeSession()` and `clearAuthoring()`, keeping backward compatibility for callers that invoke
       `listModels(sessionId)` without calling `openSession`).
2. **Stale-reply and cross-session isolation in `listModels(sessionId)` and `selectModel()`:**
   - `listModels(sessionId)` captures the connection + per-session version before the request.
     On reply, if the connection changed it discards the reply; if `sessionId !== undefined` and the
     session's version advanced (e.g., `selectModel`, a newer `listModels`, or a live
     `model/selection` event landed meanwhile), it keeps the newer model for that session.
   - When `sessionId !== undefined` and `parseCurrentModel(answer)` is `null`, delete
     `sessionModels.delete(sessionId)` rather than retaining an older model.
   - Label lookup matches `(provider && id)` first, then falls back to `id`.
   - `selectModel` stores the confirmed model (with `provider`) under `input.sessionId`, advances
     that session's version, and only updates `authoring.currentModel` when
     `openSessionId === null || openSessionId === input.sessionId`.
3. **Live `model/selection` event folding in `onEvent()`:**
   - When a live `session/event` has `type === 'model/selection'` and a valid `sessionId`, extract
     `model`, optional `provider`, optional `reasoningEffort` from `payload.data` (or `payload`),
     resolve label from the loaded catalog, advance that session's version, store in
     `sessionModels`, and `bump()` when `sessionId === this.openSessionId`.
4. **Always fetch per-session models on session open / switch and picker open:**
   - In `app/session/[id].tsx`, remove `if (snapshot.models.length > 0) return;` from the
     `listModels(sessionId)` effect so every non-subagent session fetches its own current model on
     open, session switch, and reconnect.
   - Also refresh `void controller.listModels(sessionId)` when opening `ModelPicker`.
   - Pass `currentProvider={snapshot.currentModel?.provider ?? null}` into `ModelPicker`; match the
     active checkmark by `id` (and `provider` when both sides have one) and key rows by
     `${group.provider ?? ''}:${item.id}` so duplicate model ids across providers never collide.
5. **No gateway/contract change.**

## Scope & Verification

- Scope: `apps/mobile-companion/src/app-state.ts`,
  `apps/mobile-companion/app/session/[id].tsx`,
  `apps/mobile-companion/src/ui/components/permission-lower.tsx`,
  `apps/mobile-companion/src/ui/components/authoring.tsx`,
  app tests. No gateway, contract, or host edits.
- Tests:
  - Pure / controller tests for per-session model isolation (`openSession(A)` → `listModels(A)` →
    `openSession(B)` hides A's model immediately → `listModels(B)` shows B's model; racing
    `listModels(A)` resolving after `openSession(B)` never leaks into B; stale `listModels(A)`
    resolving after `selectModel(A)` never reverts A; `current === null` clears stale model;
    live `model/selection` updates the open session only; provider-aware matching).
  - Source / pure tests for web in-sheet permission confirmation (no bare `Alert.alert` on web,
    cancel unlocks without sending, confirm calls `controller.lowerPermission`, accepted receipt
    uses `session.permissionApplied`, session switch resets permission state, native `Alert.alert`
    preserved).
- Gates: `typecheck`, `check:core`, focused tests, full test suite, `e2e/check-flows.mjs`,
  `scan-pii.mjs`.
- Reviewer pass (`sol61-opus55`) mandatory before deploy.
- Live PWA verification at 390px after deploy (verify `models` requested per session + model pill
  matches each session; verify permission sheet shows confirmation panel on web tap without locking
  dead).
- No commit/push without explicit owner approval.
