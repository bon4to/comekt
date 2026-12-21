/**
 * Marks what is scrolling, so index.css can drop the work a scroll would otherwise redo every frame: the element
 * gets `data-scrolling` while it moves, and the page gets the `scrolling` class. Both clear 150ms after the last
 * scroll event, which a trackpad's momentum keeps sending until it stops.
 */
export function markScrolling(root = document.documentElement) {
  const timers = new Map<Element, number>()
  const onScroll = (e: Event) => {
    const el = e.target instanceof Element ? e.target : root
    // Glisse's stand-in scrollbar follows the view every frame; the view's own event covers it.
    if (el.classList.contains('lg-scroller')) return
    if (!timers.has(el)) {
      el.setAttribute('data-scrolling', '')
      root.classList.add('scrolling')
    }
    clearTimeout(timers.get(el))
    timers.set(
      el,
      window.setTimeout(() => {
        timers.delete(el)
        el.removeAttribute('data-scrolling')
        if (!timers.size) root.classList.remove('scrolling')
      }, 150),
    )
  }
  addEventListener('scroll', onScroll, { capture: true, passive: true })
  return () => removeEventListener('scroll', onScroll, { capture: true })
}
