// Pure logic for @dsh-ext/sticky-question, kept out of the client bundle so it
// can be unit-tested with node:test. The build script inlines this file into
// lib/client.js after stripping the `export` keywords.

/** Collapse whitespace so a multi-line question cannot stretch the chip. */
export function flatten(text) {
  return String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim()
}

/**
 * Pick the most recent turn that carries prompt text.
 *
 * The chat snapshot exposes `navigation.items()` as `{ turn, prompt, response,
 * anchor }`, ordered by turn. A turn with an empty prompt (a command turn, or a
 * turn still being recorded) is skipped rather than shown as an empty chip.
 *
 * @returns `{ turn, prompt }` or `null` when no turn has prompt text.
 */
export function latestQuestion(items) {
  if (!Array.isArray(items)) return null
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item === null || typeof item !== 'object') continue
    const turn = Number(item.turn)
    if (!Number.isSafeInteger(turn) || turn < 0) continue
    const prompt = flatten(item.prompt)
    if (prompt.length === 0) continue
    return { turn, prompt }
  }
  return null
}

/** The DOM attribute DSH puts on every transcript row of a turn. */
export function turnRowSelector(turn) {
  return `[data-chat-turn="${Number(turn)}"]`
}

/**
 * Find the transcript row that starts a turn.
 *
 * `root` is the `[data-conversation-scroll]` element; anything without a
 * `querySelector` yields `null` so a headless or mid-render call cannot throw.
 */
export function findTurnRow(root, turn) {
  if (root === null || root === undefined || typeof root.querySelector !== 'function') return null
  if (!Number.isSafeInteger(turn) || turn < 0) return null
  return root.querySelector(turnRowSelector(turn)) ?? null
}

/**
 * Find the transcript scroll container that belongs to the same conversation as
 * `node` (the chip), so a second visible transcript — an embedded subagent or a
 * split pane — is never scrolled by mistake.
 *
 * Walks up from the chip and takes the first ancestor that owns a
 * `[data-conversation-scroll]`. Falls back to `document` when the chip is not
 * attached yet, so a click on the very first frame still works.
 */
export function findScrollRoot(node) {
  let element = node && node.parentElement ? node.parentElement : null
  let guard = 0
  while (element !== null && guard < 40) {
    if (typeof element.querySelector === 'function') {
      let found = null
      try {
        found = element.querySelector('[data-conversation-scroll]')
      } catch (error) {
        found = null
      }
      if (found !== null) return found
    }
    element = element.parentElement ?? null
    guard += 1
  }
  if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
    return document.querySelector('[data-conversation-scroll]')
  }
  return null
}

/** The scroll offset DSH's own turn navigation uses when it aligns a turn. */
export const TURN_SCROLL_OFFSET = 24

/**
 * Scroll `root` so `row` sits `offset` pixels below the scrollport's top edge,
 * which is how DSH's own turn rail lands on a turn. Returns `false` when the
 * geometry is unavailable, so the caller can fall back.
 */
export function scrollRowToTop(root, row, behavior, offset) {
  const gap = Number.isFinite(offset) ? offset : TURN_SCROLL_OFFSET
  if (root === null || row === null || typeof root !== 'object' || typeof row !== 'object') return false
  if (typeof root.getBoundingClientRect !== 'function' || typeof row.getBoundingClientRect !== 'function') return false
  const box = root.getBoundingClientRect()
  const target = row.getBoundingClientRect()
  if (!Number.isFinite(box.top) || !Number.isFinite(target.top)) return false
  const delta = target.top - box.top - gap
  // Already aligned: nothing to do, and asking the browser to scroll would only
  // fight the reader.
  if (Math.abs(delta) < 1) return true
  if (typeof root.scrollBy === 'function') {
    root.scrollBy({ top: delta, behavior })
    return true
  }
  if (Number.isFinite(root.scrollTop)) {
    root.scrollTop += delta
    return true
  }
  return false
}

/** Fallback jump that needs no geometry. */
export function scrollRowIntoView(row, behavior) {
  if (row === null || row === undefined || typeof row.scrollIntoView !== 'function') return false
  row.scrollIntoView({ block: 'start', behavior })
  return true
}

/** Honours the OS reduced-motion preference. */
export function scrollBehavior(reducedMotion) {
  return reducedMotion === true ? 'auto' : 'smooth'
}

/** Fill the chip label template; unknown placeholders are left untouched. */
export function chipLabel(strings, question) {
  if (typeof strings !== 'string' || question === null || question === undefined) return ''
  return strings.replace('{turn}', String(question.turn)).replace('{question}', question.prompt)
}

/**
 * The visible part of the label. The chip ellipsises in CSS, so this only
 * guards against a pathological prompt in a non-CSS environment.
 */
export function clip(text, limit) {
  const value = String(text === undefined || text === null ? '' : text)
  const max = Number.isSafeInteger(limit) && limit > 0 ? limit : 200
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}
