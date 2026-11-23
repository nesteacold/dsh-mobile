import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import {
  flatten, latestOutlineQuestion, latestQuestion, pickQuestion, turnRowSelector, findTurnRow,
  findScrollRoot, scrollRowToTop, scrollRowIntoView, scrollBehavior, chipLabel, clip,
} from '../lib/logic.mjs'
import { buildClient } from '../scripts/build.mjs'

test('flatten collapses whitespace and tolerates missing text', () => {
  assert.equal(flatten('  hello\n\n world \t'), 'hello world')
  assert.equal(flatten(''), '')
  for (const value of [undefined, null]) assert.equal(flatten(value), '')
  assert.equal(flatten(42), '42')
})

test('latestOutlineQuestion reads the turnOutline projection', () => {
  const outline = { turns: [{ turn: 0, seq: 1, prompt: 'first', response: '' }, { turn: 1, seq: 9, prompt: ' second  question ', response: '' }], draft: '' }
  assert.deepEqual(latestOutlineQuestion(outline), { turn: 1, prompt: 'second question' })
  // A turn whose prompt has not landed yet is skipped, not shown blank.
  assert.deepEqual(
    latestOutlineQuestion({ turns: [{ turn: 0, prompt: 'a' }, { turn: 1, prompt: '' }], draft: '' }),
    { turn: 0, prompt: 'a' },
  )
  for (const value of [undefined, null, {}, { turns: null }, { turns: 'x' }]) assert.equal(latestOutlineQuestion(value), null)
  assert.equal(latestOutlineQuestion({ turns: [] }), null)
  assert.equal(latestOutlineQuestion({ turns: [{ turn: -1, prompt: 'x' }] }), null)
  assert.equal(latestOutlineQuestion({ turns: [{ turn: 1.5, prompt: 'x' }] }), null)
  assert.equal(latestOutlineQuestion({ turns: [{ turn: Number.NaN, prompt: 'x' }] }), null)
})

test('latestQuestion reads the chat navigation list', () => {
  const items = [
    { turn: 0, prompt: 'first' },
    { turn: 1, prompt: '  second\nquestion ' },
    { turn: 2, prompt: '' },
  ]
  assert.deepEqual(latestQuestion(items), { turn: 1, prompt: 'second question' })
  for (const value of [undefined, null, {}, 'items', []]) assert.equal(latestQuestion(value), null)
  assert.equal(latestQuestion([null, undefined, 7]), null)
})

test('pickQuestion prefers the projection and falls back to navigation', () => {
  const outline = { turns: [{ turn: 4, prompt: 'from outline' }] }
  const items = [{ turn: 4, prompt: 'from navigation' }]
  assert.deepEqual(pickQuestion(outline, items), { turn: 4, prompt: 'from outline' })
  // The projection is the whole-log source: an older turn still wins over a
  // navigation list that has not paged that far.
  assert.deepEqual(pickQuestion({ turns: [{ turn: 2, prompt: 'older but known' }] }, items), { turn: 2, prompt: 'older but known' })
  assert.deepEqual(pickQuestion({ turns: [] }, items), { turn: 4, prompt: 'from navigation' })
  assert.deepEqual(pickQuestion(null, items), { turn: 4, prompt: 'from navigation' })
  assert.equal(pickQuestion(undefined, undefined), null)
  assert.equal(pickQuestion({ turns: [] }, []), null)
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
    const parent = { querySelector: selector => (selector === '[data-conversation-scroll]' ? near : null) }
    assert.equal(findScrollRoot({ parentElement: parent }), near)
    assert.equal(findScrollRoot({ parentElement: null }), far)
    assert.equal(findScrollRoot(undefined), far)
    assert.equal(findScrollRoot(null), far)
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
  const aligned = { getBoundingClientRect: () => ({ top: 124 }) }
  assert.equal(scrollRowToTop(root, aligned, 'smooth', 24), true)
  assert.equal(calls.length, 1)
  assert.equal(scrollRowToTop(null, row, 'smooth', 24), false)
  assert.equal(scrollRowToTop(root, null, 'smooth', 24), false)
  assert.equal(scrollRowToTop({}, row, 'smooth', 24), false)
  assert.equal(scrollRowToTop(root, {}, 'smooth', 24), false)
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
  const long = 'x'.repeat(250)
  assert.equal(clip(long, 0), `${'x'.repeat(199)}…`)
  assert.equal(clip(long, -3), `${'x'.repeat(199)}…`)
  assert.equal(clip(long, 1.5), `${'x'.repeat(199)}…`)
})

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
test('shipped client matches source logic and locale JSON', () => assert.equal(client, buildClient()))

// Options are read off the bag by key so an explicit `undefined` (a missing
// session, a missing projection) survives instead of falling back to a default.
function harness(options = {}) {
  const outline = 'outline' in options ? options.outline : { turns: [{ turn: 3, prompt: 'what broke?' }] }
  const items = 'items' in options ? options.items : null
  const language = 'language' in options ? options.language : 'en'
  const row = 'row' in options ? options.row : null
  const sessionId = 'sessionId' in options ? options.sessionId : 'local'
  const omit = 'omit' in options ? options.omit : []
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
  const props = { sessionId }
  if (!omit.includes('useProjection')) props.useProjection = key => (key === 'turnOutline' ? outline : undefined)
  if (!omit.includes('useChat')) {
    props.useChat = select => select({ navigation: { items: () => items } })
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

test('header chip renders the projection question and jumps to its turn', () => {
  const h = harness({ row: {} })
  const chip = h.render().children[0]
  assert.equal(chip.type, 'button')
  assert.equal(chip.children[1].children[0], 'Turn 3 · what broke?')
  assert.equal(chip.props.title, 'Jump to your question in turn 3: what broke?')
  assert.match(chip.props['aria-label'], /^Turn 3 · what broke\? — /)
  assert.equal(chip.props['data-sticky-question'], '3')
  chip.props.onClick({ currentTarget: { parentElement: null } })
  // Landed like DSH's own rail: 500 - 0 - 24.
  assert.deepEqual(h.scrolled, ['by:476/smooth'])
})

test('the chip still works without the chat hook, which is the 0.2.3 fallback', () => {
  const h = harness({ omit: ['useChat'], row: {} })
  const chip = h.render().children[0]
  assert.equal(chip.children[1].children[0], 'Turn 3 · what broke?')
  chip.props.onClick({ currentTarget: { parentElement: null } })
  assert.deepEqual(h.scrolled, ['by:476/smooth'])
})

test('the chip falls back to chat navigation when the projection is empty', () => {
  const h = harness({ outline: { turns: [] }, items: [{ turn: 7, prompt: 'from navigation' }] })
  assert.equal(h.render().children[0].children[1].children[0], 'Turn 7 · from navigation')
})

test('with no question yet the chip is a disabled placeholder, not absent', () => {
  const h = harness({ outline: { turns: [] }, items: [] })
  const chip = h.render().children[0]
  assert.equal(chip.props.disabled, true)
  assert.equal(chip.props['data-sticky-question'], 'empty')
  assert.equal(chip.props.title, 'No question yet — send a message and it appears here')
  assert.equal(chip.children[1].children[0], 'No question yet')
})

test('no session open renders nothing', () => {
  assert.equal(harness({ sessionId: undefined }).render(), null)
  assert.equal(harness({ sessionId: null }).render(), null)
})

test('Vietnamese strings follow the active locale', () => {
  const chip = harness({ language: 'vi-VN', row: {} }).render().children[0]
  assert.equal(chip.children[1].children[0], 'Lượt 3 · what broke?')
  assert.equal(chip.props.title, 'Quay lại câu hỏi của bạn ở lượt 3: what broke?')
  const empty = harness({ language: 'vi', outline: { turns: [] }, items: [] }).render().children[0]
  assert.equal(empty.children[1].children[0], 'Chưa có câu hỏi')
})

test('an unrendered turn reports it beside the label and keeps the question', () => {
  const h = harness({ row: null })
  const chip = h.render().children[0]
  assert.deepEqual(h.scrolled, [])
  chip.props.onClick({ currentTarget: { parentElement: null } })
  assert.deepEqual(h.scrolled, [])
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

test('a missing hook or snapshot renders the placeholder instead of throwing', () => {
  const none = harness({ omit: ['useChat', 'useProjection'], outline: undefined, items: undefined })
  assert.equal(none.render().children[0].props.disabled, true)
  assert.equal(none.render().children[0].props['data-sticky-question'], 'empty')
  const snapshotless = harness({ useChat: null, items: null, outline: undefined })
  assert.equal(snapshotless.render().children[0].props.disabled, true)
})
