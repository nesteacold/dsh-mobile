// @dsh-ext/devices — server half (spec 008). Adds the `/devices` route prefix to
// the DSH web server. It listens on nothing new (FR1): the browser reaches it
// through the Host's own loopback web server, and it dials OUT, pinned, to the
// remote hosts the user pairs (FR2).
//
// State on disk (plugin data dir, default ~/.dsh/devices-page):
//   remotes.json          remote records, no secrets (id, name, pin, endpoint, ...)
//   tokens/<id>.token     one owner-only (0600 / user-only ACL) file per remote
// The token never reaches the browser, a log line or an error message (FR3).
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CLOSE_REVOKED, PinMismatchError, RemoteConnection, RemoteInputError,
  claimPairing, claimWithOtp, decodePairingString, formatVerificationCode, vetDialHost, normalizeOtp,
  otpDialUrl, resolveDialUrl,
} from './remote-client.mjs'
import { HOST_ROUTER_REVISION, assertCleanCard, createHostRouter } from './host-router.mjs'
import { createAgentBrowserPool } from './agent-browser.mjs'
import { resolveDshRuntimeVersion } from './dsh-runtime-version.mjs'
import { createPromptOutbox } from './prompt-outbox.mjs'
import { createRetentionStore, createSessionCache } from './session-cache.mjs'
import { createUploadRoute } from './upload-route.mjs'
import { advertisedPairAddress, firstDirectAddress, pairQrPayload, qrSvg, resolvePwaOrigin, tailscaleDnsName } from './pair-qr.mjs'
import { createGitRunner, createNpmCi, createSelfUpdater, defaultRepoRoot, handleSelfUpdateRoute } from './self-update.mjs'
import {
  ensureOwnerOnlyDirectory, restrictToOwnerSync, setSecureFileLogger, writeSecretFile,
} from './secure-file.mjs'

const MAX_BODY_BYTES = 64 * 1024
// A body is untrusted: cap the direct-address candidates so a hostile body cannot make
// the route scan an unbounded list (the page normally posts only two or three URLs).
const MAX_PAIR_DIRECT_CANDIDATES = 16
const MAX_REMOTES = 32
const MAX_APPROVALS_PER_REMOTE = 64
const REMOTE_ID = /^[a-f0-9-]{36}$/
const CLIENT_DEVICE_ID = /^[A-Za-z0-9._-]{8,128}$/
// A session id a cached transcript may belong to (spec 008 P2c). The id is only
// validated here; lib/session-cache.mjs hashes it before it becomes a file name,
// so the alphabet (including `:` and `.`) cannot alias another file.
const SESSION_COPY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/
// A subagent session is addressable only through its durable parent. DSH accepts
// these three modes and `unknown` skips its mode check, so a history read never has
// to guess the mode; `continuable`/`one-shot` are what a caller may name instead.
const SUBAGENT_MODES = new Set(['continuable', 'one-shot', 'unknown'])
// How long one remote's session list is reused for the parent lookup below. Short on
// purpose: a session opened later than this re-reads the list, so a child created in
// the meantime is still found.
const SESSION_LIST_TTL_MS = 5000
// Live diagnosis of remote routing: one small owner-only file under dataDir, never
// a DSH file, a prompt body, an id or a token. One rotation keeps the newest
// ~256 KiB in the live file and the previous window in `.1`.
const ROUTING_DIAGNOSTIC_FILE = 'routing-diagnostic.log'
const ROUTING_DIAGNOSTIC_MAX_BYTES = 256 * 1024

// --- request guards: copied from plugins/mobile-gateway/lib/index.mjs (isLoopback, isSameOrigin) ---
export function isLoopback(req) {
  const addr = req.socket && req.socket.remoteAddress
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

// Copied from plugins/mobile-gateway/lib/index.mjs (isForwardedRequest, isNonLocalRequest):
// a reverse proxy (e.g. `tailscale serve`) dials from this machine, so the loopback peer test
// alone would read a forwarded request as the local owner. Either signal refuses it.
const FORWARDING_HEADER_NAMES = Object.freeze(['forwarded', 'x-real-ip'])
const FORWARDING_HEADER_PREFIXES = Object.freeze(['x-forwarded-', 'tailscale-'])
const TRUSTED_LOCAL_AUTHORITY = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i

export function isForwardedRequest(req) {
  const headers = req && req.headers
  if (!headers) return false
  return Object.keys(headers).some((name) => {
    const key = name.toLowerCase()
    return FORWARDING_HEADER_NAMES.includes(key)
      || FORWARDING_HEADER_PREFIXES.some((prefix) => key.startsWith(prefix))
  })
}

export function isNonLocalRequest(req) {
  const host = req && req.headers && typeof req.headers.host === 'string' ? req.headers.host.trim() : ''
  return isForwardedRequest(req) || !TRUSTED_LOCAL_AUTHORITY.test(host)
}

/** Same-origin with the Origin header REQUIRED (missing Origin => false). */
export function hasMatchingOrigin(req) {
  return typeof req.headers.origin === 'string' && isSameOrigin(req)
}

// Spec 027: the client half always sends this marker on its two self-update POSTs
// (lib/client.js `postSelfUpdate`). It is what lets a request WITHOUT `Origin` still
// prove it came from this plugin's own page: the desktop shell serves that page as
// `dsh-app://app` and forwards each request to the Host after deleting `origin`,
// `sec-fetch-site`, `host` and `cookie` (DSH desktop `lib/main.js` forwardWebRequest,
// the `headers.delete` list) — it keeps every other header, including this one. A
// cross-site page cannot add it without a CORS preflight, and this plugin answers no
// preflight and sends no `Access-Control-Allow-*` header, so a browser never lets one
// through; a request without it (curl, a redirect-shaped form POST) is still refused.
const SELF_UPDATE_HEADER = 'x-dsh-devices-request'
const SELF_UPDATE_JSON = /^application\/json(?:[;,]|$)/

/**
 * The self-update write guard. A PRESENT Origin is judged exactly as before: it must
 * be same-origin (cross-site, `null` and a mismatched port stay refused). Only when
 * Origin is ABSENT — which a browser never does for a cross-site POST, so this is not
 * a general bypass — may the two POSTs pass, and only together with the marker above
 * and a JSON content type. Anything else is 403.
 */
export function isSelfUpdateWriteAllowed(req) {
  const origin = req.headers.origin
  if (origin !== undefined) return hasMatchingOrigin(req)
  if (req.headers[SELF_UPDATE_HEADER] !== 'self-update') return false
  const contentType = req.headers['content-type']
  return typeof contentType === 'string' && SELF_UPDATE_JSON.test(contentType.trim().toLowerCase())
}

export function isSameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  if (typeof origin !== 'string' || typeof req.headers.host !== 'string') return false
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

/** One binary body (a screencast frame); never cached, never sniffed. */
function sendBytes(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Length': body.length,
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    let bytes = 0
    let oversized = false
    req.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) oversized = true
      else data += chunk
    })
    req.on('end', () => {
      if (oversized) { reject(new RemoteInputError('request body is too large', 413, 'too-large')); return }
      try {
        const body = data === '' ? {} : JSON.parse(data)
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TypeError('expected an object')
        resolve(body)
      } catch {
        reject(new RemoteInputError('request body must be a JSON object'))
      }
    })
    req.on('error', reject)
  })
}

/** Remote records on disk; tokens live in separate per-remote files. */
function createStore(dataDir, log) {
  const remotesFile = path.join(dataDir, 'remotes.json')
  const tokensDir = path.join(dataDir, 'tokens')
  ensureOwnerOnlyDirectory(dataDir)
  ensureOwnerOnlyDirectory(tokensDir)
  let data = { version: 1, clientDeviceId: '', remotes: [] }
  try {
    const parsed = JSON.parse(fs.readFileSync(remotesFile, 'utf8'))
    if (parsed && Array.isArray(parsed.remotes)) data = { version: 1, clientDeviceId: '', ...parsed }
  } catch (error) {
    if (error && error.code !== 'ENOENT') log(`remotes.json unreadable, starting empty: ${error.code ?? 'parse error'}`)
  }
  // An install-scoped id: re-pairing the same remote reuses its device row (and
  // makes the gateway close the old sockets) instead of piling up duplicates.
  if (!CLIENT_DEVICE_ID.test(data.clientDeviceId)) data.clientDeviceId = `dshdev-${crypto.randomUUID()}`
  data.remotes = data.remotes.filter((remote) => remote && REMOTE_ID.test(remote.id) && typeof remote.publicUrl === 'string')

  const save = () => {
    fs.mkdirSync(dataDir, { recursive: true })
    writeSecretFile(remotesFile, JSON.stringify(data, null, 2))
  }
  save()
  const tokenFile = (id) => {
    if (!REMOTE_ID.test(id)) throw new RemoteInputError('invalid device id', 404, 'not-found')
    return path.join(tokensDir, `${id}.token`)
  }
  return {
    clientDeviceId: data.clientDeviceId,
    list: () => data.remotes.map((remote) => ({ ...remote })),
    get: (id) => data.remotes.find((remote) => remote.id === id),
    add(remote) { data.remotes.push(remote); save() },
    update(id, patch) {
      const remote = data.remotes.find((candidate) => candidate.id === id)
      if (!remote) return undefined
      Object.assign(remote, patch)
      save()
      return remote
    },
    remove(id) {
      const index = data.remotes.findIndex((remote) => remote.id === id)
      if (index < 0) return false
      data.remotes.splice(index, 1)
      save()
      this.wipeToken(id)
      return true
    },
    writeToken(id, token) { writeSecretFile(tokenFile(id), token) },
    readToken(id) {
      try { return fs.readFileSync(tokenFile(id), 'utf8').trim() || null } catch { return null }
    },
    hasToken(id) { return fs.existsSync(tokenFile(id)) },
    /** Overwrite then delete: a wiped credential must not linger in a recoverable file. */
    wipeToken(id) {
      const file = tokenFile(id)
      try { fs.writeFileSync(file, crypto.randomBytes(48).toString('base64url')) } catch { /* nothing to overwrite */ }
      try { fs.rmSync(file, { force: true }) } catch (error) { log(`could not delete a token file [${error.code ?? 'error'}]`) }
    },
    tokenFile,
  }
}

const publicRemote = (remote, live, approvals) => ({
  id: remote.id,
  name: remote.name,
  address: remote.address,
  gatewayId: remote.gatewayId ?? null,
  createdAt: remote.createdAt,
  certSha256: remote.certSha256,
  device: remote.device ?? null,
  // `revoked` is persisted (the token file is gone); the others describe the live socket.
  status: remote.revoked ? 'revoked' : (live?.state ?? 'offline'),
  detail: remote.revoked ? 'the remote revoked this device; pair it again' : (live?.detail ?? null),
  approvals,
})

/** Per-context internals of an applied plugin (see the note at the end of `apply`). */
const internals = new WeakMap()

/**
 * The installed plugin version, read from this package's own manifest — never an
 * import assertion, and never a version guessed from DSH. A test (or a Host) may
 * override it with the `version` config key.
 */
function installedPluginVersion() {
  try {
    const manifest = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json')
    const version = JSON.parse(fs.readFileSync(manifest, 'utf8')).version
    return typeof version === 'string' && version !== '' ? version : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * The injected routing-diagnostics sink. host-router emits CODES, counts and a
 * hashed key only; this function is the single place that touches the plugin's
 * log file. A failed write never throws into routing and is reported via `log`.
 */
function createRoutingDiagnostics(dataDir, log) {
  const file = path.join(dataDir, ROUTING_DIAGNOSTIC_FILE)
  const rotated = `${file}.1`
  return (event) => {
    try {
      const line = `[${new Date().toISOString()}] ${JSON.stringify(event)}\n`
      const bytes = Buffer.byteLength(line)
      const size = fs.existsSync(file) ? fs.statSync(file).size : 0
      if (size + bytes > ROUTING_DIAGNOSTIC_MAX_BYTES) {
        try { fs.copyFileSync(file, rotated) } catch { /* the previous window is best-effort */ }
        fs.writeFileSync(file, line, { mode: 0o600 })
        restrictToOwnerSync(file, 'file')
        if (fs.existsSync(rotated)) restrictToOwnerSync(rotated, 'file')
      } else {
        fs.appendFileSync(file, line, { mode: 0o600 })
        if (size === 0) restrictToOwnerSync(file, 'file')
      }
    } catch (error) {
      log(`routing diagnostic log unavailable: ${error?.code ?? 'error'}`)
    }
  }
}

/** Count cached transcripts by file, without reading an id or a frame body. */
function countCachedSessions(root) {
  let count = 0
  try {
    for (const host of fs.readdirSync(root, { withFileTypes: true })) {
      if (!host.isDirectory()) continue
      for (const entry of fs.readdirSync(path.join(root, host.name), { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.jsonl')) count += 1
      }
    }
  } catch { /* a diagnostic count is never a gate */ }
  return count
}

export const plugin = {
  name: 'devices',
  inject: ['webServer'],
  async apply(ctx, config = {}) {
    const webServer = ctx.webServer
    const options = {
      dataDir: '', allowPublicRemotes: false, remoteSessions: true,
      autoReconnect: true, reconnectDelaysMs: [1000, 2000, 5000, 10000, 30000], reconnectStableMs: 10000,
      // Spec 016 Phase 3: the "Browser (agent)" tab drives an installed Chrome/Edge
      // on THIS machine. Off by default at the per-host level (consent); this switch
      // removes the whole surface, e.g. on a machine that must never run a browser.
      agentBrowser: true, agentBrowserPath: '', agentBrowserIdleMs: undefined, agentBrowserBlockedOrigins: [],
      ...config,
    }
    // Messages here never include tokens, pairing codes or request headers.
    const sink = typeof options.log === 'function' ? options.log : (line) => console.log('devices:', line)
    const log = (message) => { try { sink(`[${new Date().toISOString()}] ${message}`) } catch { /* logging must not throw */ } }
    setSecureFileLogger(log)
    const dataDir = options.dataDir || path.join(os.homedir(), '.dsh', 'devices-page')
    const store = createStore(dataDir, log)
    // Spec 016 Phase 3: the browser this machine lets a paired host drive. One
    // process per host, spawned lazily on the first command or frame, own profile
    // directory under the plugin's data, no TCP port (see lib/agent-browser.mjs).
    const browsers = options.agentBrowser === false ? null : createAgentBrowserPool({
      dataDir,
      log,
      configuredPath: options.agentBrowserPath,
      idleMs: options.agentBrowserIdleMs,
      blockedOrigins: Array.isArray(options.agentBrowserBlockedOrigins) ? options.agentBrowserBlockedOrigins : [],
      // Test seam: a fake spawn lets the suite exercise the pipes without a browser.
      spawn: options.spawnBrowser,
      platform: options.testPlatform,
      exists: options.testBrowserExists,
    })
    // Spec 008 P2c: the offline copy of a remote session's transcript, one JSONL
    // file per (host, session) under sessions/. The session follower in
    // lib/host-router.mjs writes it; the router and `…/history` replay it read-only
    // while that host is offline; "Remove local copy" deletes it.
    const sessionCache = createSessionCache({
      dir: path.join(dataDir, 'sessions'),
      log,
      maxBytes: options.sessionCacheMaxBytes,
      rotations: options.sessionCacheRotations,
    })
    // Live diagnosis of a stuck remote session: the router only emits codes and
    // counts; this plugin owns the bounded file under dataDir.
    const routingDiagnostics = createRoutingDiagnostics(dataDir, log)
    const pluginVersion = typeof options.version === 'string' && options.version !== ''
      ? options.version : installedPluginVersion()
    // Spec 038: plugin-owned snapshots of the merged workspace/session rows and the
    // durable plain-text prompt outbox. Neither touches a DSH file or state; both
    // live entirely under dataDir and survive a DSH reload.
    const retention = createRetentionStore({ dir: dataDir, log })
    const outbox = createPromptOutbox({ dir: path.join(dataDir, 'outbox'), log })
    /** @type {Map<string, {connection: RemoteConnection, state: string, detail: string|null, approvals: Map<string, object>}>} */
    const live = new Map()
    // Multi-host routing (spec 008 P2a) subscribes here: a merged workspace/follow
    // has to republish when a remote connects or drops.
    const hostListeners = new Set()
    const notifyHosts = () => {
      for (const listener of [...hostListeners]) {
        try { listener() } catch { /* routing must never break a socket */ }
      }
    }

    // Spec 008 link supervisor. A paired Host is a standing relationship, so the
    // link is re-established without a human: once when the plugin applies, then
    // with a bounded backoff whenever the Host drops it on its own (gateway
    // reload, restart, network blip). `RemoteConnection` stays a plain transport;
    // timers and policy live here. 4401 is never retried (the credential is gone),
    // a close we asked for is not a failure at all, and a certificate that no longer
    // matches the pin is terminal until the user pairs the host again.
    const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10000, 30000]
    // Every configured step is clamped into this band before jitter: under 100 ms a
    // step is a spin, and over 5 min the remote group never comes back at all.
    const MIN_RECONNECT_MS = 100
    const MAX_RECONNECT_MS = 300_000
    // How long a link must stay up before the backoff starts over. Without it a host
    // that greets and drops is redialled at the first step forever.
    const RECONNECT_STABLE_MS = 10_000
    const autoReconnect = options.autoReconnect !== false
    let tearingDown = false
    const clampMs = (value, fallback) => {
      const ms = typeof value === 'number' ? value : Number(value)
      return Number.isFinite(ms) ? Math.min(MAX_RECONNECT_MS, Math.max(MIN_RECONNECT_MS, Math.round(ms))) : fallback
    }
    const reconnectDelays = () => {
      const configured = Array.isArray(options.reconnectDelaysMs)
        ? options.reconnectDelaysMs.filter((ms) => Number.isFinite(ms) && ms > 0).map((ms) => clampMs(ms, RECONNECT_DELAYS_MS[0]))
        : []
      // An empty or wholly invalid list is a configuration mistake, not a request
      // for "no backoff": fall back to the default sequence instead of dialling flat out.
      return configured.length ? configured : RECONNECT_DELAYS_MS
    }
    const reconnectStableMs = () => clampMs(options.reconnectStableMs, RECONNECT_STABLE_MS)
    const clearStability = (entry) => {
      if (!entry?.stability) return
      clearTimeout(entry.stability)
      entry.stability = null
    }
    // One unref'd timer per entry: it resets the sequence only if the link is STILL
    // online when it fires, so a greeted-then-dropped link keeps climbing the backoff.
    const armStability = (remote, entry) => {
      clearStability(entry)
      const timer = setTimeout(() => {
        if (entry.stability === timer) entry.stability = null
        if (live.get(remote.id) !== entry || entry.connection.state !== 'online') return
        const was = entry.retryAttempt ?? 0
        entry.retryAttempt = 0
        if (was > 0) log(`remote ${remote.id}: link stable, retry sequence reset (was attempt ${was})`)
      }, reconnectStableMs())
      timer.unref?.()
      entry.stability = timer
    }
    const cancelRedial = (entry) => {
      if (!entry) return
      clearStability(entry)
      if (!entry.redial) return
      clearTimeout(entry.redial.timer)
      entry.redial = null
    }
    // 1s, 2s, 5s, 10s, 30s, then the last step forever; ±20% so hosts that were
    // cut off together do not come back in lockstep.
    const redialDelay = (attempt) => {
      const delays = reconnectDelays()
      const base = delays[Math.min(attempt, delays.length) - 1]
      return Math.max(1, Math.round(base * (0.8 + Math.random() * 0.4)))
    }
    /**
     * Why a failure stops the loop instead of scheduling the next step. `pin-mismatch`
     * is the one that needs a reason on the row: the peer presented a certificate that
     * is not the pin this pairing recorded, so retrying can only fail the same way.
     * `auth/required` and the revoked credential are equally terminal.
     * @returns {boolean} true when the caller must not schedule another dial
     */
    const terminalFailure = (remote, entry, error) => {
      if (error?.code === 'pin-mismatch') {
        cancelRedial(entry)
        entry.linkError = 'pin-mismatch'
        log(`remote ${remote.id}: certificate pin mismatch, automatic reconnect stopped`)
        notifyHosts()
        return true
      }
      if (error?.code === 'auth/required' || error?.code === 'auth/revoked') { cancelRedial(entry); return true }
      return false
    }
    const scheduleRedial = (remote, entry) => {
      if (!autoReconnect || tearingDown || entry.redial) return
      // A terminal reason stays terminal until a new pairing (or a manual dial that
      // succeeds) clears it; a timer would only repeat a failure we already know.
      if (entry.linkError) return
      // A removed or re-paired remote replaced its live entry: that entry's timer
      // must never dial the new pairing (or a deleted record).
      if (live.get(remote.id) !== entry) return
      const record = store.get(remote.id)
      if (!record || record.revoked) return
      // The attempt number is the position in the sequence and stops at its last
      // step, which then repeats forever: `retry.attempt` stays bounded too.
      const attempt = Math.min((entry.retryAttempt ?? 0) + 1, reconnectDelays().length)
      entry.retryAttempt = attempt
      const delayMs = redialDelay(attempt)
      const timer = setTimeout(() => {
        entry.redial = null
        if (tearingDown || live.get(remote.id) !== entry) return
        const current = store.get(remote.id)
        if (!current || current.revoked) return
        if (entry.connection.state === 'online' || entry.connection.state === 'connecting') return
        log(`remote ${remote.id}: redialling (attempt ${attempt})`)
        entry.connection.connect().catch((error) => {
          // A missing or revoked credential and a changed certificate are terminal;
          // the state event above already scheduled a step, so it is cancelled here.
          terminalFailure(remote, entry, error)
        })
      }, delayMs)
      // A pending retry must never keep the Host process alive by itself.
      timer.unref?.()
      entry.redial = { attempt, nextAt: Date.now() + delayMs, timer }
      log(`remote ${remote.id}: redial in ${delayMs} ms (attempt ${attempt})`)
    }
    const onLinkState = (remote, entry, state, detail) => {
      if (state === 'online') {
        const attempts = entry.retryAttempt ?? 0
        // The sequence is NOT reset here: only a link that stays up for
        // `reconnectStableMs` proves it (see armStability).
        entry.linkError = null
        cancelRedial(entry)
        armStability(remote, entry)
        if (attempts > 0) log(`remote ${remote.id}: link back online (attempt ${attempts})`)
        return
      }
      // Any other state means the link is down, so a pending stability window no
      // longer describes it.
      clearStability(entry)
      // `error` is a failed dial; `offline` WITH a detail is a close this side did
      // not ask for (#onClose passes one only then). Both are retried.
      if (state === 'error' || (state === 'offline' && detail)) { scheduleRedial(remote, entry); return }
      // `offline` without a detail is our own close, `revoked` means the token is
      // gone, `connecting` means a dial is already running: cancel, never retry.
      cancelRedial(entry)
    }

    // Dial-time address policy (every dial resolves and vets the host; see vetDialHost).
    const dialPolicy = { allowPublic: options.allowPublicRemotes === true, lookup: options.dnsLookup }
    const attach = (remote) => {
      let entry = live.get(remote.id)
      if (entry) return entry
      const connection = new RemoteConnection({
        remote: { ...remote, clientDeviceId: store.clientDeviceId },
        readToken: () => store.readToken(remote.id),
        log,
        WebSocketImpl: options.WebSocketImpl,
        ...dialPolicy,
        requestTimeoutMs: options.requestTimeoutMs,
        // Spec 016 Phase 3: the owner's setting is read per dial (it decides whether
        // the hello advertises `browser-agent:1`) and per command (a change applies
        // at once, without waiting for a redial).
        browserConsent: () => store.get(remote.id)?.browserConsent === true,
        browserAgent: browsers ? () => browsers.forHost(remote.id) : undefined,
      })
      entry = { connection, state: 'offline', detail: null, approvals: new Map(), redial: null, retryAttempt: 0, stability: null, linkError: null }
      // A replaced entry (re-pair in place, DELETE, teardown) must be deaf: its
      // socket, waiters and timers belong to the pairing that is gone, and a late
      // `revoked` from it would otherwise wipe the token of the pairing that took
      // its id over (or mark that row revoked) from a connection nobody is using.
      const stale = () => live.get(remote.id) !== entry
      connection.on('state', (state, detail) => {
        if (stale()) return
        entry.state = state
        entry.detail = detail ?? null
        onLinkState(remote, entry, state, detail ?? null)
        notifyHosts()
      })
      connection.on('approval', (frame) => {
        if (stale()) return
        if (typeof frame.rpcId !== 'string') return
        // The card's ids are remote data: the WHOLE frame is validated before it
        // is buffered, so a hostile `approvalId` can never be echoed back on a
        // decision or reach the native UI through `view()`/`pending()`.
        try { assertCleanCard(remote.id, frame) } catch (error) {
          log(`approval card from ${remote.id} refused: ${error?.code ?? 'error'}`)
          return
        }
        entry.approvals.set(frame.rpcId, frame)
        while (entry.approvals.size > MAX_APPROVALS_PER_REMOTE) entry.approvals.delete(entry.approvals.keys().next().value)
      })
      connection.on('resolved', (frame) => {
        if (stale()) return
        entry.approvals.delete(frame.rpcId)
      })
      connection.on('revoked', () => {
        // The stale check above runs first in `stale`: a 4401 from a superseded
        // socket says nothing about the pairing that now holds this id.
        if (stale()) return
        // Contract §3/§6: 4401 = the credential is gone. Wipe it and say so; never auto-retry.
        store.wipeToken(remote.id)
        store.update(remote.id, { revoked: true })
        entry.approvals.clear()
        // The grant is gone, so the retained rows are too: they are not "a host that
        // is briefly away", they are sessions this device may no longer read.
        hostRouter?.forgetHost(remote.id)
        sessionListCache.delete(remote.id)
        log(`remote ${remote.id} revoked this device (4401); token wiped`)
      })
      live.set(remote.id, entry)
      return entry
    }

    const view = (remote) => {
      const entry = live.get(remote.id)
      // A call this Host refused (e.g. `auth/forbidden-scope` for `harness:remote`)
      // is shown on that remote's row: a failing host contributes no merged rows,
      // which is otherwise indistinguishable from a host that simply has none.
      const hostError = hostRouter?.status().hosts.find((host) => host.hostId === remote.id)?.error ?? null
      // `retry` tells "offline, coming back by itself" apart from plain offline;
      // the page only needs the attempt number and when the next dial is due.
      const retry = entry?.redial ? { attempt: entry.redial.attempt, nextAt: entry.redial.nextAt } : null
      // A terminal reason (a changed certificate) is the opposite of a retry: the
      // loop stopped, `retry` is null, and the row says why.
      const linkError = entry?.linkError ?? null
      // Spec 016 Phase 3: the owner's per-host consent and the browser's live state
      // (so the card's toggle and the tab's Stop can tell "off" from "running").
      const browserConsent = remote.browserConsent === true
      const agentBrowser = browsers ? browsers.status(remote.id) : null
      return { ...publicRemote(remote, entry, entry ? [...entry.approvals.values()] : []), hostError, retry, linkError, browserConsent, agentBrowser }
    }

    const requireRemote = (id) => {
      const remote = REMOTE_ID.test(id) ? store.get(id) : undefined
      if (!remote) throw new RemoteInputError('unknown remote device', 404, 'not-found')
      return remote
    }
    const connected = async (remote) => {
      if (remote.revoked) throw new RemoteInputError('the remote revoked this device; pair it again', 401, 'auth/revoked')
      const entry = attach(remote)
      // A human (or a route) asking now wins over a pending backoff step;
      // connect() dedupes a dial already in flight.
      cancelRedial(entry)
      try {
        await entry.connection.connect()
      } catch (error) {
        // This attempt may still fail the same way (a changed certificate is not
        // fixable by dialling again), so it is what keeps the row's reason honest.
        terminalFailure(remote, entry, error)
        throw error
      }
      return entry
    }
    const unwrap = (frame, kind) => {
      if (frame?.kind === 'error') {
        const error = new RemoteInputError(`the remote refused ${frame.requestType ?? 'the request'}: ${frame.code ?? 'error'}`,
          frame.code === 'auth/forbidden-scope' ? 403 : 502, frame.code ?? 'remote-error')
        throw error
      }
      if (frame?.kind !== kind) throw new RemoteInputError(`unexpected answer from the remote (${String(frame?.kind)})`, 502, 'remote-error')
      return frame
    }
    /** A dead or unreachable host is not a 502: the UI needs the offline banner. */
    const remoteOffline = (remote, action) => new RemoteInputError(
      `${remote.name} is offline; ${action}`, 409, 'remote/host-offline')
    /**
     * The subagent address a history read carries, as the CALLER sent it: both
     * history routes accept `parentSessionId` (and an optional `subagentMode`).
     * Validated here, before anything is dialled — a malformed id or mode must be a
     * 400, never a request carrying garbage.
     */
    const subagentParam = (url, sessionId) => {
      const parentSessionId = url.searchParams.get('parentSessionId')
      if (parentSessionId === null) {
        // A mode without a parent is exactly what the gateway refuses; refuse it here,
        // before a dial, so the caller sees why.
        if (url.searchParams.has('subagentMode')) throw new RemoteInputError('subagentMode needs a parentSessionId')
        return null
      }
      if (!SESSION_COPY_ID.test(parentSessionId)) throw new RemoteInputError('invalid parentSessionId')
      if (parentSessionId === sessionId) throw new RemoteInputError('parentSessionId must name a different session')
      const subagentMode = url.searchParams.get('subagentMode') ?? 'unknown'
      if (!SUBAGENT_MODES.has(subagentMode)) throw new RemoteInputError('invalid subagentMode')
      return { parentSessionId, subagentMode }
    }
    /** remote id -> the rows of its last `{ type: 'sessions' }` answer. */
    const sessionListCache = new Map()
    /**
     * Why this lookup exists: DSH's session-history `validateAddress` refuses an
     * address of `kind:'session'` with `session/agent-busy` ("subagent Sessions
     * require their durable parent address") for every header whose `origin` is
     * `subagent` — running or not. The row in that Host's OWN session list carries the
     * durable parent, so the plain route stays readable for any caller.
     * Reuses the same `{ type: 'sessions' }` request the `…/sessions` route makes and
     * keeps its rows for SESSION_LIST_TTL_MS: several hundred rows (491 of 517 on the
     * reference Host are subagent children) must not be re-listed per session opened.
     */
    const sessionRowOf = async (remote, entry, sessionId) => {
      let cached = sessionListCache.get(remote.id)
      if (!cached || Date.now() - cached.at > SESSION_LIST_TTL_MS) {
        const frame = await entry.connection.request({ type: 'sessions' })
        if (frame?.kind !== 'sessions' || !Array.isArray(frame.items)) return null
        const rows = new Map()
        for (const item of frame.items) {
          if (typeof item?.sessionId === 'string' && !rows.has(item.sessionId)) rows.set(item.sessionId, item)
        }
        // Bounded like the remote list itself: one entry per paired remote at most.
        if (sessionListCache.size >= MAX_REMOTES) sessionListCache.delete(sessionListCache.keys().next().value)
        cached = { at: Date.now(), rows }
        sessionListCache.set(remote.id, cached)
      }
      return cached.rows.get(sessionId) ?? null
    }
    /**
     * `GET …/history`: the live page when the host answers, else the local copy
     * (spec 008 P2c). Never dials for a session that is already cached and offline.
     * `beforeSeq` is forwarded only when the caller actually sent it (`Number(null)`
     * would be 0, which is not a valid cursor).
     * A subagent child travels with its durable parent address, from the caller when
     * given and from this Host's own list otherwise; a Host that still refuses
     * surfaces its code verbatim (`session/agent-busy` is not translated).
     */
    const serveHistory = async (remote, sessionId, beforeSeq, subagent) => {
      let entry
      try {
        entry = await connected(remote)
      } catch (error) {
        if (error instanceof RemoteInputError) throw error
        const cached = sessionCache.history(remote.id, sessionId)
        if (cached) return cached
        throw remoteOffline(remote, 'this session has no cached copy to read')
      }
      let address = subagent
      if (!address) {
        try {
          const row = await sessionRowOf(remote, entry, sessionId)
          // Never guess: a row that is not a subagent child, or names no parent, keeps
          // the plain request (a Host that cannot list leaves exactly the old behaviour).
          if (row?.origin === 'subagent' && typeof row.parentSessionId === 'string'
            && row.parentSessionId !== sessionId && SESSION_COPY_ID.test(row.parentSessionId)) {
            address = { parentSessionId: row.parentSessionId, subagentMode: 'unknown' }
          }
        } catch { /* the lookup is an optimisation: the plain request below is the old behaviour */ }
      }
      // `subagentMode` never travels without a parent (the gateway refuses that).
      const request = { type: 'history', sessionId,
        ...(address ? { parentSessionId: address.parentSessionId, subagentMode: address.subagentMode } : {}) }
      if (beforeSeq !== null && beforeSeq !== undefined && Number.isFinite(beforeSeq)) request.beforeSeq = beforeSeq
      return unwrap(await entry.connection.request(request), 'history')
    }
    /**
     * Delete the single-page copy an older build (spec 008 P2b) wrote at
     * `sessions/<remoteId>/<sessionId>.json`, before the cache kept one JSONL file
     * per (host, session). "Remove local copy" has to take that file too, or a
     * transcript stays readable on disk after the button was pressed.
     *
     * The path is built from the raw ids, which is safe only because both are
     * validated before this runs: the remote id is a UUID (`requireRemote`) and the
     * session id is `SESSION_COPY_ID` (no separator, no leading dot, no `..`), so
     * the join cannot leave the cache directory.
     */
    const removeLegacyCopy = (remoteId, sessionId) => {
      try {
        fs.rmSync(path.join(dataDir, 'sessions', remoteId, `${sessionId}.json`))
        return true
      } catch (error) {
        if (error?.code !== 'ENOENT') log(`an old single-page copy could not be removed [${error.code ?? 'error'}]`)
        return false
      }
    }

    // Spec 008 P2a: the native UI talks to ONE typertGateway, so remote Hosts are
    // addressed by tagging their ids (`h:<hostId>:<id>`, lib/host-router.mjs). The
    // router patches the gateway in place; on a carrier mismatch it patches
    // nothing and reports why, and the UI keeps working locally.
    //
    // Both A1.1 wrappers (the carrier and, since revision 8, the attachment route)
    // are self-tested against the SAME pinned version, resolved once so the two
    // can never disagree about which DSH they are running on. `testDshVersion` is
    // the same kind of seam as the gateway's `testActivationHold`: test-only,
    // never a config key.
    const dshVersion = typeof options.testDshVersion === 'string' ? options.testDshVersion : resolveDshRuntimeVersion()
    const hostRouter = options.remoteSessions === false ? null : createHostRouter({
      gateway: typeof ctx.get === 'function' ? ctx.get('typertGateway', false) : undefined,
      // Only a live connection can serve a routed call; an offline or unknown id
      // is `remote/host-offline`, never a silent Local fallback.
      hosts: () => {
        const hosts = []
        for (const [id, entry] of live) {
          if (entry.connection.state !== 'online') continue
          hosts.push({ hostId: id, hostName: store.get(id)?.name ?? id, connection: entry.connection, online: true })
        }
        return hosts
      },
      // Every PAIRED host, connected or not: the router keeps a disconnected host's
      // last-known session rows in the merged list, so losing the link stops
      // vanishing the user's sessions from the native sidebar. Only a forget or a
      // revoke takes them away (`hostRouter.forgetHost`), never a transient drop.
      knownHosts: () => store.list()
        .filter((remote) => !remote.revoked)
        .map((remote) => ({ hostId: remote.id, hostName: remote.name })),
      onHostsChanged: (listener) => {
        hostListeners.add(listener)
        return () => hostListeners.delete(listener)
      },
      // A remote `$events/result` must echo the argsHash of the card the Host
      // issued (the bridge refuses an unbound decision); the buffered card is it.
      approvals: {
        card(hostId, ids) {
          const entry = live.get(hostId)
          if (!entry) return undefined
          for (const key of [ids?.rpcId, ids?.eventId, ids?.approvalId]) {
            if (typeof key === 'string' && entry.approvals.has(key)) return entry.approvals.get(key)
          }
          return undefined
        },
        // Cards buffered while no `$events` stream was open (a reload, a second
        // window) are seeded into the merged stream so they stay answerable.
        pending(hostId) {
          const entry = live.get(hostId)
          return entry ? [...entry.approvals.values()] : []
        },
      },
      // Every remote `session/follow` frame lands here (spec 008 P2c).
      cache: sessionCache,
      // Spec 038: retention/outbox are plugin-owned; no DSH object is wrapped.
      retention,
      outbox,
      // Constitution A1.1: the wrapper is enabled only on the pinned `engines.dsh`
      // the self-test was written for; an unknown or different version means no
      // wrap and a reason the Devices page shows.
      dshVersion,
      log,
      // Diagnostics are INJECTED: this file owns the disk, the router only emits
      // stable codes, counts and a hashed key. No DSH object or file is touched.
      version: pluginVersion,
      diagnostics: routingDiagnostics,
      cachedSessionCount: () => countCachedSessions(sessionCache.dir),
    })
    hostRouter?.install()
    if (hostRouter) log(`multi-host routing: ${hostRouter.status().remote ? 'active' : `off (${hostRouter.status().reason})`}`)

    // Spec 013 (contract revision 8, A1.1 amendment v1.3.0): the native composer
    // uploads attachment bytes over `POST /api/session/uploadFileBinary`, outside
    // `dispatchRpc`, so the carrier wrapper cannot see them. This one wraps that
    // route's live record on the `connection` service — nothing else — and only a
    // host-tagged `sessionId` leaves the local Host.
    //
    // Installing it at apply time cannot work: `connection` is provided LATER than
    // this plugin (its plugin awaits BrowserAuth.create first, dsh-client-connection
    // lib/index.js:1034), and a one-shot `ctx.get` answers `undefined` before
    // anything notifies it. So the install waits in a CHILD context whose required
    // service is `connection`: Cordis starts that fiber once the service is
    // available, re-starts it when the provider is replaced, and unloads it when
    // the service withdraws — each leg is an install or an exact restore.
    // `fileUploads` is the owner of that route: without it the route record never
    // exists, so waiting for `connection` alone would install onto nothing.
    const uploadRoute = options.remoteSessions === false ? null : createUploadRoute({
      // The guarded dial every other remote route uses: an unpaired, revoked
      // or unreachable host throws, and the upload answers in the route's own
      // envelope instead of waiting for bytes that will never go.
      connect: async (hostId) => {
        const remote = REMOTE_ID.test(hostId) ? store.get(hostId) : undefined
        if (!remote) throw new RemoteInputError(`${hostId} is not one of this Host's paired remotes`, 404, 'not-found')
        const entry = await connected(remote)
        return { connection: entry.connection, name: remote.name }
      },
      // Read through the install fiber, never from `apply`'s time.
      service: (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined),
      mock: () => typeof ctx.get !== 'function',
      dshVersion,
      log,
    })
    if (uploadRoute) {
      // The page reads the route through `internalsFor(ctx)`, which `apply`
      // publishes only at its very end. Both paths write into the CURRENT record,
      // so whichever runs last wins without erasing what the other holds.
      const waitForUploadRoute = () => internals.set(ctx, { ...internals.get(ctx), uploads: uploadRoute })
      waitForUploadRoute()
      ctx.inject(['connection', 'fileUploads'], (uploadCtx) => {
        // Runs when Cordis starts this fiber (both services live). A later
        // provider replacement unloads the previous fiber (restoring exactly what
        // it wrapped) before this one starts, so the re-entry installs onto the
        // fresh record.
        uploadRoute.install()
        const status = uploadRoute.status()
        log(`remote attachments: ${status.wrapped ? 'active' : `off (${status.reason})`}`)
        waitForUploadRoute()
        // The fiber's own cleanup: the exact restore, on withdrawal or plugin teardown.
        return () => {
          uploadRoute.uninstall()
          log('remote attachments: off (the connection or file-upload service withdrew)')
          waitForUploadRoute()
        }
      })
    }

    for (const remote of store.list()) if (!remote.revoked) attach(remote)

    // Spec 008 P1b: pairing waits for the Host user's Approve (up to ~5 min), so
    // it runs as a server-side session the page polls and can cancel. Nothing
    // secret (OTP, token) is ever part of a session's public view.
    /** @type {Map<string, {id: string, state: string, verificationCode: string|null, error: string|null, code: string|null, remoteId: string|null, address: string, controller: AbortController, createdAt: number}>} */
    const pairings = new Map()
    const MAX_PAIRINGS = 8
    const pairingView = (session) => ({
      id: session.id, state: session.state, address: session.address,
      verificationCode: session.verificationCode ? formatVerificationCode(session.verificationCode) : null,
      error: session.error, code: session.code, remoteId: session.remoteId,
    })
    const prunePairings = () => {
      const now = Date.now()
      for (const [id, session] of pairings) {
        if (session.state !== 'pending' && session.state !== 'connecting' && now - session.createdAt > 10 * 60_000) pairings.delete(id)
      }
    }

    const startPairing = async (body) => {
      prunePairings()
      if (store.list().length >= MAX_REMOTES) throw new RemoteInputError('too many remote devices', 409, 'limit')
      if ([...pairings.values()].filter((s) => s.state === 'connecting' || s.state === 'pending').length >= MAX_PAIRINGS) {
        throw new RemoteInputError('too many pairings in progress', 429, 'limit')
      }
      const hasOtp = body.otp !== undefined && body.otp !== ''
      const hasString = typeof body.pairingString === 'string' && body.pairingString.trim() !== ''
      if (hasOtp === hasString) throw new RemoteInputError('give either the 8-digit pairing code or an advanced pairing string')
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : ''
      let run
      let url
      if (hasOtp) {
        url = await otpDialUrl(body.address, { allowPublic: options.allowPublicRemotes === true, lookup: options.dnsLookup })
        // Validated here, not inside the async run, so a typo is a 400 and nothing is dialled.
        const otp = normalizeOtp(body.otp)
        run = (hooks) => claimWithOtp({ url, otp, clientDeviceId: store.clientDeviceId, deviceName: options.deviceName || os.hostname(), ...dialPolicy,
          WebSocketImpl: options.WebSocketImpl, ...hooks }).then((claimed) => ({ claimed, certSha256: claimed.certSha256, payload: {} }))
      } else {
        const payload = decodePairingString(body.pairingString)
        url = await resolveDialUrl(body.address, payload, { allowPublic: options.allowPublicRemotes === true, lookup: options.dnsLookup })
        run = (hooks) => claimPairing({ url, payload, clientDeviceId: store.clientDeviceId, deviceName: options.deviceName || os.hostname(), ...dialPolicy,
          WebSocketImpl: options.WebSocketImpl, ...hooks }).then((claimed) => ({ claimed, certSha256: payload.certSha256, payload }))
      }
      const session = { id: crypto.randomUUID(), state: 'connecting', verificationCode: null, error: null, code: null, remoteId: null,
        address: new URL(url).host, controller: new AbortController(), createdAt: Date.now() }
      pairings.set(session.id, session)
      run({ signal: session.controller.signal, onPending: (code) => { session.state = 'pending'; session.verificationCode = code } })
        .then(({ claimed, certSha256, payload }) => {
          if (session.state === 'cancelled') return // the user gave up; the token is simply dropped
          const record = commitRemote({ url, name, claimed, certSha256, payload })
          session.remoteId = record.id
          session.state = 'approved'
        })
        .catch((error) => {
          if (session.state === 'cancelled') return
          session.state = error?.code === 'pairing/rejected' ? 'rejected' : 'failed'
          session.error = error instanceof RemoteInputError ? error.message : 'the remote device could not be reached'
          session.code = error?.code ?? null
          log(`pairing with ${session.address} ended: ${error instanceof PinMismatchError ? 'pin mismatch' : (error?.code ?? 'error')}`)
        })
      return session
    }

    /** Persist a freshly paired remote (token file + record) and start its live connection. */
    const commitRemote = ({ url, name: typedName, claimed, certSha256, payload }) => {
      const gatewayId = payload.gatewayId ?? claimed.gatewayId ?? null
      const name = typedName || String(payload.gatewayName || claimed.gatewayName || 'Remote host').slice(0, 80)
      // Same installation + same gateway = re-pair in place (the gateway closes the old sockets).
      const existing = store.list().find((remote) => remote.gatewayId && remote.gatewayId === gatewayId)
      const id = existing?.id ?? crypto.randomUUID()
      store.writeToken(id, claimed.token)
      const record = {
        id, name, address: new URL(url).host, publicUrl: url, certSha256,
        gatewayId, createdAt: existing?.createdAt ?? Date.now(),
        device: claimed.device ? { id: claimed.device.id, kind: claimed.device.kind, scopes: claimed.device.scopes } : null,
        revoked: false,
      }
      if (existing) {
        const previous = live.get(id)
        if (previous) { cancelRedial(previous); previous.connection.close() }
        live.delete(id)
        store.update(id, record)
      } else store.add(record)
      log(`paired with ${record.address} as ${record.device?.kind ?? 'device'} (scopes: ${(record.device?.scopes ?? []).join(', ')})`)
      const entry = attach(store.get(id))
      entry.connection.connect().catch(() => { /* status shows the failure; the user can retry */ })
      return store.get(id)
    }

    const addRemote = async (body) => {
      if (store.list().length >= MAX_REMOTES) throw new RemoteInputError('too many remote devices', 409, 'limit')
      const payload = decodePairingString(body.pairingString)
      const url = await resolveDialUrl(body.address, payload, { allowPublic: options.allowPublicRemotes === true, lookup: options.dnsLookup })
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80)
        : String(payload.gatewayName || 'Remote host').slice(0, 80)
      // Same installation + same gateway = re-pair in place (the gateway closes the old sockets).
      const existing = store.list().find((remote) => remote.gatewayId && remote.gatewayId === payload.gatewayId)
      let claimed
      try {
        claimed = await claimPairing({
          url, payload, clientDeviceId: store.clientDeviceId, deviceName: options.deviceName || os.hostname(), ...dialPolicy,
          WebSocketImpl: options.WebSocketImpl,
        })
      } catch (error) {
        log(`pairing with ${new URL(url).host} failed: ${error instanceof PinMismatchError ? 'pin mismatch' : (error.code ?? 'error')}`)
        throw error
      }
      const id = existing?.id ?? crypto.randomUUID()
      store.writeToken(id, claimed.token)
      const record = {
        id, name, address: new URL(url).host, publicUrl: url, certSha256: payload.certSha256,
        gatewayId: payload.gatewayId ?? claimed.gatewayId ?? null, createdAt: existing?.createdAt ?? Date.now(),
        device: claimed.device ? { id: claimed.device.id, kind: claimed.device.kind, scopes: claimed.device.scopes } : null,
        revoked: false,
      }
      if (existing) {
        const previous = live.get(id)
        if (previous) { cancelRedial(previous); previous.connection.close() }
        live.delete(id)
        store.update(id, record)
      } else store.add(record)
      log(`paired with ${record.address} as ${record.device?.kind ?? 'device'} (scopes: ${(record.device?.scopes ?? []).join(', ')})`)
      const entry = attach(store.get(id))
      entry.connection.connect().catch(() => { /* status shows the failure; the user can retry */ })
      return view(store.get(id))
    }

    /**
     * The `wss://` endpoint an address edit (`PATCH /devices/remotes/:id`) may store.
     * Same rules the add-remote path applies (`otpDialUrl`/`resolveDialUrl`): wss only,
     * no credentials/query/fragment, private networks unless public remotes are enabled.
     * An edit names a listener rather than a pairing offer, so the port is mandatory —
     * the port is exactly what a Tailscale move changes. A bare `host:port` keeps the
     * pairing's own path, so a custom gateway path is not silently reset to `/ws/mobile`.
     */
    const editDialUrl = async (value, remote) => {
      const typed = typeof value === 'string' ? value.trim() : ''
      if (!typed) throw new RemoteInputError('an address (ip:port) is required')
      let url
      try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `wss://${typed}`)
        if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash) throw new Error('parts')
      } catch { throw new RemoteInputError('the address must look like 192.168.1.20:3081') }
      // The URL parser drops a default port (`:443` -> ''), so test what was TYPED: an
      // explicit `:<digits>` (after the optional `[v6]` bracket) in the authority counts.
      const authority = typed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0].replace(/^[^@]*@/, '')
      // Bracketed IPv6 (`[::1]:3081`) or a single-colon `host:port`; a bare IPv6 has no port.
      if (!/^(?:\[[^\]]*\]|[^:[\]]*):\d+$/.test(authority)) {
        throw new RemoteInputError('the address must include a port')
      }
      if (!options.allowPublicRemotes) await vetDialHost(url.hostname, { lookup: options.dnsLookup })
      if (url.pathname === '/' || url.pathname === '') {
        try { url.pathname = new URL(remote.publicUrl).pathname } catch { /* keep the default path */ }
      }
      return url.toString()
    }

    // Spec 027: owner-only self-update of this linked checkout.
    const selfUpdater = options.selfUpdate === false ? null : (() => {
      const root = options.selfUpdateRoot ?? defaultRepoRoot()
      return createSelfUpdater({ git: options.selfUpdateGit ?? createGitRunner({ cwd: root }),
        dshVersion: resolveDshRuntimeVersion(), npmCi: createNpmCi({ cwd: root }), log })
    })()

    const handler = async (req, res) => {
      try {
        // FR5: every request, read or write, comes from this machine. The
        // plugin itself never opens a listener, but the Host web server may
        // be bound wider; a remote device must not reach these routes.
        if (isNonLocalRequest(req)) {
          sendJson(res, 403, { error: 'forbidden', message: isForwardedRequest(req)
            ? 'devices API is not reachable through a proxy' : 'devices API is loopback-only' })
          return
        }
        if (!isLoopback(req)) {
          sendJson(res, 403, { error: 'forbidden', message: 'devices API is loopback-only' })
          return
        }
        // Same-origin on EVERY request (stricter than /mgw, which exempts GET):
        // the list exposes remote hosts and pending approvals to the page.
        if (!isSameOrigin(req)) {
          sendJson(res, 403, { error: 'forbidden', message: 'cross-origin devices request rejected' })
          return
        }
        // A path segment of `.`/`..` is refused BEFORE the URL parser folds it into a
        // different route: `…/remotes/<id>/sessions/..` would otherwise become
        // `…/remotes/<id>` and delete the host. Percent-encoded dots are folded too.
        const rawPath = String(req.url || '/').split('?')[0]
        let decodedPath = rawPath
        try { decodedPath = decodeURIComponent(rawPath) } catch { decodedPath = rawPath }
        if (decodedPath.split('/').some((segment) => segment === '.' || segment === '..')) {
          sendJson(res, 400, { error: 'bad-request', message: 'invalid path segment' })
          return
        }
        const url = new URL(req.url || '/', 'http://x')
        const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean) // ['devices', 'remotes', id, action]
        // Spec 008 P1b: pairing sessions. POST starts one (OTP or advanced string),
        // GET polls it, DELETE cancels it. Same loopback + same-origin guards as above.
        if (parts[0] === 'devices' && parts[1] === 'pairings') {
          if (parts.length === 2 && req.method === 'POST') {
            sendJson(res, 201, { pairing: pairingView(await startPairing(await readBody(req))) })
            return
          }
          const session = parts.length === 3 && /^[a-f0-9-]{36}$/.test(parts[2]) ? pairings.get(parts[2]) : undefined
          if (!session) { sendJson(res, 404, { error: 'not-found', message: 'unknown pairing' }); return }
          if (req.method === 'GET') { sendJson(res, 200, { pairing: pairingView(session) }); return }
          if (req.method === 'DELETE') {
            if (session.state === 'connecting' || session.state === 'pending') {
              session.state = 'cancelled'
              session.controller.abort()
            }
            sendJson(res, 200, { pairing: pairingView(session) })
            return
          }
          sendJson(res, 404, { error: 'not-found' })
          return
        }
        // Pairing-code QR (lib/pair-qr.mjs): the dialog posts the code it already shows and the
        // listener's bind host; the reply is a locally rendered SVG plus the reachable address.
        // Same loopback + same-origin guards; nothing here is logged.
        if (parts[0] === 'devices' && parts[1] === 'pair-qr' && parts.length === 2 && req.method === 'POST') {
          const body = await readBody(req)
          const otp = String(body?.otp ?? '').replace(/\D/g, '')
          if (!/^\d{8}$/.test(otp)) throw new RemoteInputError('otp must be 8 digits')
          const dnsName = await (options.tailscaleDnsName ?? tailscaleDnsName)()
          const pwaOrigin = resolvePwaOrigin({ pwaUrl: options.pwaUrl, dnsName })
          // `directAddresses` is an optional plugin option: host:port/URL strings the Host
          // reports as directly dialable (e.g. its Tailscale URL). Configured candidates are
          // tried FIRST, then the page's reported listener URLs, so a hostile body cannot
          // outvote config. BOTH lists are filtered by the same firstDirectAddress rule
          // (loopback/serve-port/wrong-scheme/junk refused), so extra entries cannot
          // smuggle anything the config path could not. An empty candidate set yields
          // `address: null` (the card then shows the no-direct copy). The route never
          // consults pwaOrigin/dnsName for the direct address — those serve the PWA.
          const candidates = (value) => (Array.isArray(value) ? value : []).slice(0, MAX_PAIR_DIRECT_CANDIDATES)
          const address = advertisedPairAddress({ advertisedAddress: options.advertisedAddress })
            ?? firstDirectAddress([...candidates(options.directAddresses), body?.fallbackAddress, ...candidates(body?.directAddresses)])
          // Spec 054: the pin travels from the offer to the native link's fragment. It is never in
          // the query, the reply's URL text or a log: only the SVG payload carries it.
          const pin = typeof body?.pin === 'string' && /^[0-9a-f]{64}$/i.test(body.pin.trim())
            ? body.pin.trim().toLowerCase() : undefined
          const payload = pairQrPayload({ pwaOrigin, address, otp, pin })
          sendJson(res, 200, { svg: qrSvg(payload), address, link: pwaOrigin !== null, pwaOrigin })
          return
        }
        // Spec 016 Phase 3: the "Browser (agent)" tab. `frame` is the screencast the
        // tab polls, `stop` is the kill switch. Both are useless without this host's
        // consent, which is re-read on every request.
        if (parts[0] === 'devices' && parts[1] === 'browser') {
          if (!browsers) throw new RemoteInputError('the agent browser is disabled on this machine', 404, 'not-found')
          const remote = requireRemote(parts[2])
          if (remote.browserConsent !== true) {
            throw new RemoteInputError('this host is not allowed to drive a browser on this machine', 403, 'browser/denied')
          }
          if (parts.length === 4 && parts[3] === 'frame' && req.method === 'GET') {
            // The tab polls from the DSH page itself, so this request's Host is the
            // app's own origin: the agent may never open it (the same rule the native
            // embedded browser applies to DSH itself).
            browsers.blockOrigin(req.headers.host)
            const frame = await browsers.forHost(remote.id).start().then((browser) => browser.frame(), (error) => {
              throw error instanceof RemoteInputError ? error : new RemoteInputError(
                error?.message ?? 'the agent browser could not start', 503, error?.code ?? 'browser/not-supported')
            })
            if (!frame) {
              // No frame yet: the tab keeps its placeholder instead of an error.
              res.writeHead(204, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
              res.end()
              return
            }
            sendBytes(res, 200, 'image/jpeg', frame.data)
            return
          }
          if (parts.length === 4 && parts[3] === 'stop' && req.method === 'POST') {
            // Exactly one answer for a command in flight: the owner's Stop is a
            // cancel, so the host learns why no result came instead of timing out.
            live.get(remote.id)?.connection.browser?.cancelAll('the owner stopped the agent browser')
            browsers.stopHost(remote.id)
            log(`agent browser for ${remote.id}: stopped by the owner`)
            sendJson(res, 200, { stopped: true })
            return
          }
          sendJson(res, 404, { error: 'not-found' })
          return
        }
        // Spec 027: a self-update write must be same-origin. The desktop shell forwards
        // it without Origin (see `isSelfUpdateWriteAllowed`), so an absent Origin is
        // accepted for these two POSTs only with the client's own marker and a JSON
        // body; a present Origin keeps the original rule.
        if (selfUpdater && parts[0] === 'devices' && parts[1] === 'self-update'
          && req.method !== 'GET' && req.method !== 'HEAD' && !isSelfUpdateWriteAllowed(req)) {
          sendJson(res, 403, { error: 'forbidden', message: 'self-update requires a same-origin Origin header, or the client request marker' })
          return
        }
        if (selfUpdater && await handleSelfUpdateRoute(selfUpdater, parts, req, readBody, (s, v) => sendJson(res, s, v))) return
        if (parts[0] !== 'devices' || parts[1] !== 'remotes') { sendJson(res, 404, { error: 'not-found' }); return }
        const id = parts[2]
        const action = parts[3]

        if (parts.length === 2) {
          if (req.method === 'GET') {
            // `routing` tells the page whether remote sessions are live (and why not).
            sendJson(res, 200, {
              remotes: store.list().map(view),
              routing: hostRouter ? hostRouter.status() : {
                remote: false, reason: 'disabled', hosts: [], merged: [],
                pluginVersion, revision: HOST_ROUTER_REVISION, cacheConfigured: false,
                cachedSessionCount: countCachedSessions(sessionCache.dir), lastFollowDiagnostic: null,
              },
              // Spec 013: whether attachment bytes can reach a remote Host, and why
              // not (A1.1 requires the failure mode to be visible).
              uploads: uploadRoute ? uploadRoute.status() : { route: null, wrapped: false, reason: 'disabled' },
            })
            return
          }
          if (req.method === 'POST') { sendJson(res, 201, { remote: await addRemote(await readBody(req)) }); return }
        } else if (parts.length === 3) {
          if (req.method === 'GET') { sendJson(res, 200, { remote: view(requireRemote(id)) }); return }
          // The other machine's Tailscale IP moved: edit the endpoint in place instead
          // of forgetting the host and pairing it again. `id`, `name` and the pin stay
          // exactly as the pairing recorded them — only `address`/`publicUrl` change.
          if (req.method === 'PATCH') {
            const remote = requireRemote(id)
            const body = await readBody(req)
            const publicUrl = await editDialUrl(body.url, remote)
            // The pin is what the pairing proved; an address edit must never re-pin
            // (a different certificate then fails the dial as `pin-mismatch`).
            if (body.certSha256 !== undefined && String(body.certSha256).toLowerCase() !== String(remote.certSha256).toLowerCase()) {
              throw new RemoteInputError('an address edit never changes the certificate pin', 409, 'pin-immutable')
            }
            // Persist FIRST (one atomic rename, the same writer every other mutation
            // uses): if the write throws, the record and the live link are untouched,
            // so the edit cannot be half-applied.
            const updated = store.update(id, { address: new URL(publicUrl).host, publicUrl })
            // A DELETE can land while the body was being read (`requireRemote` ran before it).
            if (!updated) throw new RemoteInputError('unknown remote device', 404, 'not-found')
            // Then replace the live link: `attach()` captured the old `publicUrl` when
            // the entry was built, so a surviving entry would keep dialling the address
            // the owner just replaced. A revoked pairing has no token left to dial with.
            const previous = live.get(id)
            if (previous) { cancelRedial(previous); previous.connection.close() }
            live.delete(id)
            let entry = null
            if (!updated.revoked) {
              entry = attach(updated)
              entry.connection.connect().catch((error) => { terminalFailure(store.get(id), entry, error) })
            }
            log(`remote ${id}: address updated to ${updated.address}`)
            sendJson(res, 200, { remote: view(store.get(id)), state: entry ? entry.connection.state : 'offline' })
            return
          }
          if (req.method === 'DELETE') {
            requireRemote(id)
            const entry = live.get(id)
            if (entry) { cancelRedial(entry); entry.connection.close() }
            live.delete(id)
            // A paired host that is forgotten must not leave its browser running,
            // nor its last-known session rows in the merged list: this is the one
            // explicit removal the retention answers to.
            browsers?.stopHost(id)
            hostRouter?.forgetHost(id)
            sessionListCache.delete(id)
            store.remove(id)
            log(`removed remote ${id}`)
            sendJson(res, 200, { removed: true })
            return
          }
        } else if (parts.length === 4) {
          const remote = requireRemote(id)
          // The composer chip's "Reconnect": dial again through the same guarded
          // path the session list uses, then answer with the fresh view.
          if (req.method === 'POST' && action === 'connect') {
            const entry = await connected(remote)
            sendJson(res, 200, { remote: view(store.get(id)), state: entry.connection.state })
            return
          }
          // Spec 016 Phase 3: "Allow <host> to drive a browser on this machine".
          // Off by default, per host, stored with the remote record. Turning it on or
          // off redials the link when it is up, because the capability is advertised
          // in `client-hello` and a stale hello would keep the host guessing.
          if (req.method === 'POST' && action === 'browser') {
            if (!browsers) throw new RemoteInputError('the agent browser is disabled on this machine', 404, 'not-found')
            const body = await readBody(req)
            if (typeof body.allow !== 'boolean') throw new RemoteInputError('allow must be true or false')
            store.update(id, { browserConsent: body.allow })
            if (!body.allow) {
              live.get(id)?.connection.browser?.cancelAll('the owner withdrew browser consent')
              browsers.stopHost(id)
            }
            const entry = live.get(id)
            if (entry && entry.connection.state === 'online') {
              // A fresh hello is the only way the capability changes on this link.
              entry.connection.close()
              entry.connection.connect().catch((error) => { terminalFailure(store.get(id), entry, error) })
            }
            log(`browser consent for ${remote.id}: ${body.allow ? 'on' : 'off'}`)
            sendJson(res, 200, { remote: view(store.get(id)) })
            return
          }
          if (req.method === 'GET' && action === 'sessions') {            const entry = await connected(remote)
            const frame = unwrap(await entry.connection.request({ type: 'sessions' }), 'sessions')
            sendJson(res, 200, { sessions: frame.items ?? [], approvals: [...entry.approvals.values()] })
            return
          }
          if (req.method === 'GET' && action === 'history') {
            const sessionId = url.searchParams.get('sessionId')
            if (!sessionId || sessionId.length > 256) throw new RemoteInputError('sessionId is required')
            const before = url.searchParams.has('beforeSeq') ? Number(url.searchParams.get('beforeSeq')) : null
            // Parsed before the call so a bad address is a 400 and nothing is dialled.
            const subagent = subagentParam(url, sessionId)
            sendJson(res, 200, { history: await serveHistory(remote, sessionId, before, subagent) })
            return
          }
          if (req.method === 'POST' && action === 'prompt') {
            const body = await readBody(req)
            if (typeof body.sessionId !== 'string' || !body.sessionId || typeof body.text !== 'string' || !body.text.trim()) {
              throw new RemoteInputError('sessionId and text are required')
            }
            if (body.text.length > 32_000) throw new RemoteInputError('text is too long', 413, 'too-large')
            let entry
            try {
              entry = await connected(remote)
            } catch (error) {
              if (error instanceof RemoteInputError) throw error
              // A prompt is a write: it is never queued against the local copy.
              throw remoteOffline(remote, 'the prompt was not sent')
            }
            const sent = unwrap(await entry.connection.request({
              type: 'message', sessionId: body.sessionId, text: body.text,
              clientMsgId: typeof body.clientMsgId === 'string' && body.clientMsgId.length <= 128 ? body.clientMsgId : crypto.randomUUID(),
            }), 'sent')
            sendJson(res, 200, { sent })
            return
          }
          if (req.method === 'POST' && action === 'approval') {
            const body = await readBody(req)
            for (const key of ['rpcId', 'sessionId', 'approvalId']) {
              if (typeof body[key] !== 'string' || !body[key]) throw new RemoteInputError(`${key} is required`)
            }
            if (body.outcome !== 'allowed-once' && body.outcome !== 'rejected') throw new RemoteInputError('outcome must be allowed-once or rejected')
            const entry = await connected(remote)
            // The decision binds the exact content shown: echo the hash we buffered,
            // never one supplied only by the page. A null hash is desktop-only.
            const pending = entry.approvals.get(body.rpcId)
            if (!pending) throw new RemoteInputError('that approval is no longer pending', 409, 'not-pending')
            if (typeof pending.argsHash !== 'string') throw new RemoteInputError('this approval cannot be decided remotely (no content hash)', 409, 'desktop-only')
            if (typeof body.argsHash === 'string' && body.argsHash !== pending.argsHash) {
              throw new RemoteInputError('the approval content changed; reload and review it again', 409, 'hash-mismatch')
            }
            const receipt = unwrap(await entry.connection.request({
              type: 'approval-response', rpcId: pending.rpcId, sessionId: pending.sessionId,
              approvalId: pending.approvalId, argsHash: pending.argsHash, outcome: body.outcome,
            }), 'approval-response')
            if (receipt.accepted) entry.approvals.delete(pending.rpcId)
            sendJson(res, 200, { receipt })
            return
          }
        } else if (parts.length === 5 && parts[3] === 'sessions' && req.method === 'DELETE') {
          // "Remove local copy" (spec 008 P2b): delete OUR cache of that remote
          // session. It never talks to the remote — the host may be offline or gone,
          // which is exactly when the banner shows — and it is an idempotent no-op
          // when nothing is cached.
          const remote = requireRemote(id)
          let sessionId
          try { sessionId = decodeURIComponent(parts[4]) } catch { sessionId = '' }
          if (!SESSION_COPY_ID.test(sessionId)) throw new RemoteInputError('invalid session id', 400, 'bad-request')
          // Every copy this plugin wrote for the session goes: the hashed JSONL
          // cache (live file + rotations) and the single-page `.json` older builds
          // left behind. Anything less would make the button's promise false.
          const cached = sessionCache.remove(remote.id, sessionId)
          const removed = removeLegacyCopy(remote.id, sessionId) || cached
          log(`local copy of a ${remote.name} session ${removed ? 'removed' : 'was not cached'}`)
          sendJson(res, 200, { removed, sessionId })
          return
        } else if (parts.length === 6 && parts[3] === 'sessions' && parts[5] === 'history' && req.method === 'GET') {
          // The path form of the route above (`…/sessions/:sid/history`), same
          // answer: live when the host is up, the local copy when it is not.
          const remote = requireRemote(id)
          let sessionId
          try { sessionId = decodeURIComponent(parts[4]) } catch { sessionId = '' }
          if (!SESSION_COPY_ID.test(sessionId)) throw new RemoteInputError('invalid session id', 400, 'bad-request')
          const before = url.searchParams.has('beforeSeq') ? Number(url.searchParams.get('beforeSeq')) : null
          // Same explicit address as the query-string route above (validated pre-dial).
          const subagent = subagentParam(url, sessionId)
          sendJson(res, 200, { history: await serveHistory(remote, sessionId, before, subagent) })
          return
        }
        sendJson(res, 404, { error: 'not-found' })
      } catch (error) {
        const status = Number.isInteger(error?.status) ? error.status : 500
        // Only our own typed errors carry user-safe text; anything else is generic.
        const safe = error instanceof RemoteInputError || error?.closeCode !== undefined
        if (status >= 500 || !safe) log(`route failed: ${error?.code ?? error?.name ?? 'error'}`)
        sendJson(res, safe ? status : 502, {
          error: error?.code ?? (status < 500 ? 'bad-request' : 'internal'),
          message: safe ? error.message : 'the remote device could not be reached',
          ...(error?.closeCode === CLOSE_REVOKED ? { revoked: true } : {}),
        })
      }
    }

    const dispose = webServer.register({ kind: 'prefix', path: '/devices', handler })
    log(`routes registered: /devices (loopback-only, same-origin); data=${path.basename(dataDir)}; remotes=${store.list().length}`)

    // Spec 008 link supervisor: every stored pairing is dialled once here, so a
    // remote Host's workspace group returns after either side restarts instead of
    // waiting for a human to press Reconnect. Fire-and-forget: a Host that is down
    // costs one rejected promise, and its state event schedules the first backoff.
    if (autoReconnect) {
      for (const remote of store.list()) {
        if (remote.revoked) continue
        const entry = attach(remote)
        entry.connection.connect().catch((error) => { terminalFailure(remote, entry, error) })
      }
    }

    const teardown = () => {
      // First: stop routing, so no merged stream or remote call starts against
      // connections that are about to be closed. The upload route goes with it, so
      // a request that arrives after teardown reaches the native handler again.
      tearingDown = true
      uploadRoute?.uninstall()
      hostRouter?.uninstall()
      hostListeners.clear()
      dispose?.()
      for (const session of pairings.values()) {
        if (session.state === 'connecting' || session.state === 'pending') { session.state = 'cancelled'; session.controller.abort() }
      }
      for (const entry of live.values()) { cancelRedial(entry); entry.connection.close() }
      live.clear()
      // Spec 016 Phase 3: no browser outlives the plugin.
      browsers?.dispose()
    }
    ctx.effect(() => teardown)
    // Cordis collects an `apply` result as a disposer: an async apply that
    // resolves to a plain object is rejected with `TypeError: Invalid effect`
    // (cordis lib/index.js `_execute` -> `safeCollect`). So the plugin exposes
    // its internals through this WeakMap instead of returning them, and the
    // teardown is registered exactly once, through the effect above.
    internals.set(ctx, { store, live, handler, teardown, router: hostRouter, uploads: uploadRoute, browsers })
  },
}

/**
 * The internals an `apply` produced for a given plugin context. Exists because
 * an async `apply` may not resolve to an object (see the note above); tests and
 * the live profile read the same values through it.
 * @param {object} ctx the context `apply` was called with
 * @returns {{store: object, live: Map<string, object>, handler: Function,
 *   teardown: Function, router: object|undefined, uploads: object|undefined,
 *   browsers: object|null}|undefined}
 */
export function internalsFor(ctx) {
  return internals.get(ctx)
}

export { restrictToOwnerSync }
export default plugin
