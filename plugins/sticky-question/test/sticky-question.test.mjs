import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import {
  flatten, latestQuestion, turnRowSelector, findTurnRow, findScrollRoot, scrollRowToTop,
  scrollRowIntoView, scrollBehavior, chipLabel, clip,
} from '../lib/logic.mjs'
import { buildClient } from '../scripts/build.mjs'

test('flatten collapses whitespace and tolerates missing text', () => {
  assert.equal(flatten('  hello\n\n world \t'), 'hello world')
  assert.equal(flatten(''), '')
  for (const value of [undefined, null]) assert.equal(flatten(value), '')
  assert.equal(flatten(42), '42')
})

test('latestQuestion picks the newest turn that has prompt text', () => {
  const items = [
    { turn: 0, prompt: 'first' },
    { turn: 1, prompt: '  second\nquestion ' },
    { turn: 2, prompt: '' },
  ]
  assert.deepEqual(latestQuestion(items), { turn: 1, prompt: 'second question' })
  assert.deepEqual(latestQuestion([{ turn: 9, prompt: 'only' }]), { turn: 9, prompt: 'only' })
})

test('latestQuestion rejects shapes it cannot trust', () => {
  for (const value of [undefined, null, {}, 'items', []]) assert.equal(latestQuestion(value), null)
  assert.equal(latestQuestion([{ turn: 3, prompt: '   ' }]), null)
  assert.equal(latestQuestion([{ turn: -1, prompt: 'x' }]), null)
  assert.equal(latestQuestion([{ turn: 1.5, prompt: 'x' }]), null)
  assert.equal(latestQuestion([{ turn: Number.NaN, prompt: 'x' }]), null)
  assert.equal(latestQuestion([null, undefined, 7]), null)
})

test('turnRowSelector and findTurnRow address only rendered rows', () => {
  assert.equal(turnRowSelector(4), '[data-chat-turn="4"]')
  const row = { id: 'row-4' }
  const asked = []
  const root = { querySelector: selector => { asked.push(selector); return selector === '[data-chat-turn="4"]' ? row : null } }
  assert.equal(findTurnRow(root, 4), row)
  assert.deepEqual(asked, ['[data-chat-turn="4"]'])
  assert.equal(findTurnRow(root, 5), null)
  assert.equal(findTurnRow(null, 4), null)
  assert.equal(findTurnRow({}, 4), null)
  assert.equal(findTurnRow(root, -1), null)
  assert.equal(findTurnRow(root, 2.5), null)
})

test('findScrollRoot prefers the nearest ancestor transcript over the page', () => {
  const near = { kind: 'near' }
  const far = { kind: 'far' }
  const previous = globalThis.document
  globalThis.document = { querySelector: () => far }
  try {
    // An ancestor that owns a transcript wins, so an embedded transcript elsewhere
    // on the page is never scrolled by a click on this chip.
    const parent = { querySelector: selector => (selector === '[data-conversation-scroll]' ? near : null) }
    assert.equal(findScrollRoot({ parentElement: parent }), near)
    // No owning ancestor falls back to the page document.
    assert.equal(findScrollRoot({ parentElement: null }), far)
    assert.equal(findScrollRoot(undefined), far)
    assert.equal(findScrollRoot(null), far)
    // A malformed ancestor is skipped, not fatal.
    const broken = { querySelector: () => { throw new Error('boom') }, parentElement: null }
    assert.equal(findScrollRoot({ parentElement: broken }), far)
  } finally { globalThis.document = previous }
})

test('scrollRowToTop lands the row 24px below the scrollport top', () => {
  const calls = []
  const root = {
    getBoundingClientRect: () => ({ top: 100 }),
    scrollBy: options => calls.push([options.top, options.behavior]),
  }
  const row = { getBoundingClientRect: () => ({ top: 500 }) }
  assert.equal(scrollRowToTop(root, row, 'smooth', 24), true)
  assert.deepEqual(calls, [[376, 'smooth']])
  // Already aligned: no scroll is requested at all.
  const aligned = { getBoundingClientRect: () => ({ top: 124 }) }
  assert.equal(scrollRowToTop(root, aligned, 'smooth', 24), true)
  assert.equal(calls.length, 1)
  // Missing geometry reports failure so the caller can fall back.
  assert.equal(scrollRowToTop(null, row, 'smooth', 24), false)
  assert.equal(scrollRowToTop(root, null, 'smooth', 24), false)
  assert.equal(scrollRowToTop({}, row, 'smooth', 24), false)
  assert.equal(scrollRowToTop(root, {}, 'smooth', 24), false)
  // A scrollTop-only container still works, and the default offset is 24.
  const plain = { getBoundingClientRect: () => ({ top: 0 }), scrollTop: 10 }
  assert.equal(scrollRowToTop(plain, { getBoundingClientRect: () => ({ top: 100 }) }, 'auto'), true)
  assert.equal(plain.scrollTop, 86)
})

test('scrollRowIntoView and scrollBehavior degrade safely', () => {
  const seen = []
  assert.equal(scrollRowIntoView({ scrollIntoView: options => seen.push(options) }, 'auto'), true)
  assert.equal(seen[0].block, 'start')
  assert.equal(scrollRowIntoView({}, 'auto'), false)
  assert.equal(scrollRowIntoView(null, 'auto'), false)
  assert.equal(scrollBehavior(true), 'auto')
  assert.equal(scrollBehavior(false), 'smooth')
  assert.equal(scrollBehavior(undefined), 'smooth')
})

test('chipLabel fills both placeholders and leaves unknown ones', () => {
  assert.equal(chipLabel('Turn {turn} · {question}', { turn: 2, prompt: 'why' }), 'Turn 2 · why')
  assert.equal(chipLabel('{turn}', { turn: 0, prompt: '' }), '0')
  assert.equal(chipLabel('plain', { turn: 1, prompt: 'x' }), 'plain')
  assert.equal(chipLabel('{other}', { turn: 1, prompt: 'x' }), '{other}')
  assert.equal(chipLabel(undefined, { turn: 1, prompt: 'x' }), '')
  assert.equal(chipLabel('{turn}', null), '')
})

test('clip bounds a pathological prompt', () => {
  assert.equal(clip('abc', 10), 'abc')
  assert.equal(clip('abcdef', 4), 'abc…')
  assert.equal(clip(undefined, 4), '')
  // A non-positive or non-integer limit falls back to 200.
  const long = 'x'.repeat(250)
  assert.equal(clip(long, 0), `${'x'.repeat(199)}…`)
  assert.equal(clip(long, -3), `${'x'.repeat(199)}…`)
  assert.equal(clip(long, 1.5), `${'x'.repeat(199)}…`)
})

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
test('shipped client matches source logic and locale JSON', () => assert.equal(client, buildClient()))

function harness({ items = [{ turn: 3, prompt: 'what broke?' }], language = 'en', row = null, useChat } = {}) {
  let plugin, Component
  // State cells persist across renders, like a real component instance, so a
  // hover or click handler can be observed through the next render.
  const cells = []
  const writes = []
  let cursor = 0
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useState: initial => {
      const index = cursor
      cursor += 1
      if (cells[index] === undefined) cells[index] = initial
      return [cells[index], next => { cells[index] = next; writes.push(next) }]
    },
    useEffect() {},
  }
  // The factory reads `document` and `matchMedia` from its own vm global, so the
  // sandbox object is what the test has to adjust — not `globalThis`.
  // `document.querySelector` finds the scroll container; the container answers the
  // turn-row query, exactly like the real transcript DOM.
  const scrolled = []
  const root = {
    getBoundingClientRect: () => ({ top: 0 }),
    scrollBy: options => scrolled.push(`by:${options.top}/${options.behavior}`),
    querySelector: selector => (selector === '[data-chat-turn="3"]' ? row : null),
  }
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(bundle) {
          assert.equal(bundle.id, '@dsh-ext/sticky-question')
          plugin = bundle.factory(name => { assert.equal(name, 'react'); return React })
        },
      },
    },
    document: { querySelector: selector => (selector === '[data-conversation-scroll]' ? root : null) },
    matchMedia: () => ({ matches: false }),
  }
  if (row !== null) {
    row.getBoundingClientRect = () => ({ top: 500 })
    row.scrollIntoView = options => scrolled.push(`into:${options.block}/${options.behavior}`)
  }
  vm.runInNewContext(client, sandbox)
  plugin.apply({
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: language }) },
    slots: {
      inject(slot, callback) {
        assert.equal(slot, 'conversation.session.header.utilities')
        callback()
      },
      register(options, component) {
        assert.equal(options.name, 'conversation.session.header.utilities')
        assert.equal(options.id, 'dsh-ext-sticky-question')
        assert.equal(options.order, 6)
        Component = component
      },
    },
  })
  const props = {
    sessionId: 'local',
    useChat: useChat === undefined
      ? select => select({ navigation: { items: () => items } })
      : useChat,
  }
  return {
    render() {
      cursor = 0
      return Component(props)
    },
    scrolled,
    writes,
  }
}

test('header chip renders the latest question and jumps to its turn', () => {
  const h = harness({ row: {} })
  const chip = h.render().children[0]
  assert.equal(chip.type, 'button')
  assert.equal(chip.children[1].children[0], 'Turn 3 · what broke?')
  assert.equal(chip.props.title, 'Jump to your question in turn 3: what broke?')
  assert.match(chip.props['aria-label'], /^Turn 3 · what broke\? — /)
  assert.equal(chip.props['data-sticky-question'], 'true')
  chip.props.onClick({ currentTarget: { parentElement: null } })
  // Landed like DSH's own rail: 500 - 0 - 24.
  assert.deepEqual(h.scrolled, ['by:476/smooth'])
})

test('chip hides without a question and uses Vietnamese strings', () => {
  assert.equal(harness({ items: [{ turn: 1, prompt: ' ' }] }).render(), null)
  const chip = harness({ language: 'vi-VN', row: {} }).render().children[0]
  assert.equal(chip.children[1].children[0], 'Lượt 3 · what broke?')
  assert.equal(chip.props.title, 'Quay lại câu hỏi của bạn ở lượt 3: what broke?')
})

test('an unrendered turn reports it beside the label and keeps the question', () => {
  const h = harness({ row: null })
  const chip = h.render().children[0]
  assert.deepEqual(h.scrolled, [])
  chip.props.onClick({ currentTarget: { parentElement: null } })
  assert.deepEqual(h.scrolled, [])
  // The notice is its own state cell, and the label is untouched.
  assert.deepEqual(h.writes, [true])
  const after = h.render()
  assert.equal(after.children[0].children[1].children[0], 'Turn 3 · what broke?')
  assert.equal(after.children[1].children[0], 'Turn 3 is not loaded — scroll up to load it')
  assert.equal(after.children[1].props.role, 'status')
})

test('hover and focus paint the chip, and releasing them restores it', () => {
  const h = harness({ row: {} })
  assert.equal(h.render().children[0].props.style.background, 'transparent')
  h.render().children[0].props.onPointerEnter()
  assert.match(String(h.render().children[0].props.style.background), /interactive-bg-hover/)
  h.render().children[0].props.onPointerLeave()
  assert.equal(h.render().children[0].props.style.background, 'transparent')
  h.render().children[0].props.onFocus()
  assert.match(String(h.render().children[0].props.style.background), /interactive-bg-hover/)
  h.render().children[0].props.onBlur()
  assert.equal(h.render().children[0].props.style.background, 'transparent')
})

test('the chip never claims more than a third of the viewport', () => {
  const chip = harness({ row: {} }).render().children[0]
  assert.equal(chip.props.style.maxWidth, 'min(340px, 34vw)')
  assert.equal(chip.props.style.height, 24)
})

test('a missing chat hook or snapshot renders nothing instead of throwing', () => {
  assert.equal(harness({ useChat: null }).render(), null)
  assert.equal(harness({ useChat: select => select(null) }).render(), null)
  assert.equal(harness({ useChat: select => select({}) }).render(), null)
})
