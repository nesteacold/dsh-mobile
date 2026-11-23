window.__ModuleLoader__.load({
  id: '@dsh-ext/sticky-question',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /* LOGIC */
    const locales = /* LOCALES */
    // A monochrome pin drawn in `currentColor`, like the rest of DSH's header icon
    // set: no emoji, so it follows both themes and every platform.
    const PIN_PATH = 'M9 2h6a1 1 0 0 1 1 1v1.6c0 .3-.1.6-.4.8L14 6.6V9l1.7 1.1c.4.3.6.7.6 1.1v.6c0 .4-.3.7-.7.7H11v3.2l-.6 1.6-.6-1.6v-3.2H4.4a.7.7 0 0 1-.7-.7v-.6c0-.4.2-.8.6-1.1L6 9V6.6L4.4 5.4A1 1 0 0 1 4 4.6V3a1 1 0 0 1 1-1z'
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        function StickyQuestion({ useChat, useProjection, sessionId }) {
          // Both sources are read unconditionally so the hook order never depends
          // on props. `turnOutline` is DSH's whole-log projection and is always
          // present in a session scope; `useChat` is provided by the chat package.
          const outline = typeof useProjection === 'function' ? useProjection('turnOutline') : null
          const readChat = typeof useChat === 'function' ? useChat : () => null
          const items = readChat(snapshot => (snapshot && snapshot.navigation ? snapshot.navigation.items() : null))
          const language = React.useSyncExternalStore(
            listener => ctx.locale.subscribe(listener), () => ctx.locale.getSnapshot().active)
          const strings = locales[String(language).startsWith('vi') ? 'vi' : 'en']
          const [missing, setMissing] = React.useState(false)
          const [hover, setHover] = React.useState(false)
          const [focus, setFocus] = React.useState(false)
          const question = pickQuestion(outline, items)

          // A new session or a new turn clears a stale "not loaded" state.
          React.useEffect(() => { setMissing(false) }, [sessionId, question === null ? null : question.turn])

          // No session open: the header has no conversation to summarise.
          if (sessionId === undefined || sessionId === null) return null

          const active = hover || focus
          const buttonStyle = {
            display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0,
            // Never take more than roughly a third of a narrow window: the
            // header's title cluster is the only shrinkable item.
            maxWidth: 'min(340px, 34vw)', height: 24, padding: '0 8px',
            background: active ? 'var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12))' : 'transparent',
            border: 'none', borderRadius: 'var(--dsw-radius-md, 6px)',
            font: 'inherit', fontSize: 12, lineHeight: '16px',
            color: 'var(--dsw-alias-label-secondary, #888888)',
            cursor: 'pointer', transition: 'background 120ms ease',
          }
          const pin = h('svg', {
            width: 12, height: 12, viewBox: '0 0 20 20', fill: 'currentColor',
            'aria-hidden': true, style: { flex: 'none', display: 'block' },
          }, h('path', { d: PIN_PATH }))

          // Before the first exchange there is no question to pin. The chip still
          // shows, so the feature is discoverable and its absence from the header
          // is never ambiguous.
          if (question === null) {
            return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
              h('button', {
                type: 'button',
                title: strings.empty,
                'aria-label': strings.empty,
                'data-sticky-question': 'empty',
                disabled: true,
                style: { ...buttonStyle, cursor: 'default', opacity: 0.55 },
              }, pin, h('span', {
                style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
              }, strings.emptyLabel)),
            )
          }

          const text = clip(question.prompt, 200)
          const visible = chipLabel(strings.label, { turn: question.turn, prompt: text })
          return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
            h('button', {
              type: 'button',
              // The tooltip names the action and carries a bounded question, so
              // hovering a pasted log cannot build a huge native tooltip.
              title: chipLabel(strings.action, { turn: question.turn, prompt: clip(question.prompt, 120) }),
              'aria-label': `${visible} — ${chipLabel(strings.action, { turn: question.turn, prompt: clip(question.prompt, 120) })}`,
              'data-sticky-question': String(question.turn),
              onPointerEnter: () => setHover(true),
              onPointerLeave: () => setHover(false),
              onFocus: () => setFocus(true),
              onBlur: () => setFocus(false),
              style: buttonStyle,
              onClick(event) {
                // The chip's own ancestor chain identifies this transcript, so an
                // embedded or split transcript elsewhere on the page is not moved.
                const root = findScrollRoot(event === undefined ? null : event.currentTarget)
                const row = findTurnRow(root, question.turn)
                if (row === null) {
                  setMissing(true)
                  return
                }
                const reduced = typeof matchMedia === 'function' &&
                  matchMedia('(prefers-reduced-motion: reduce)').matches
                const behavior = scrollBehavior(reduced)
                // Land the row where DSH's own turn rail lands it, then fall back
                // to the plain scrollIntoView when the geometry is unavailable.
                if (!scrollRowToTop(root, row, behavior, TURN_SCROLL_OFFSET)) {
                  if (!scrollRowIntoView(row, behavior)) { setMissing(true); return }
                }
                setMissing(false)
              },
            }, pin, h('span', {
              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
            }, visible)),
            // The notice sits beside the label instead of replacing it, so the
            // question text never disappears, and it is announced.
            missing && h('span', {
              role: 'status', 'aria-live': 'polite',
              style: { fontSize: 11, whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-tertiary, #999999)' },
            }, chipLabel(strings.missing, question)),
          )
        }
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities', id: 'dsh-ext-sticky-question', order: 6,
        }, StickyQuestion))
      },
    }
  },
})
