/** A mouse wheel scrolls vertically; over a sideways-scrolling row it should wind the row instead.
 * Takes the wheel only while the row can still move that way, so at either end the page scrolls on.
 * Returns the cleanup. Non-passive so it can take over the scroll, which an onwheel attribute cannot. */
export function wheelToX(el: HTMLElement): () => void {
  const onWheel = (e: WheelEvent) => {
    if (e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    const max = el.scrollWidth - el.clientWidth;
    if ((delta < 0 && el.scrollLeft <= 0) || (delta > 0 && el.scrollLeft >= max - 1)) return;
    el.scrollLeft += delta;
    e.preventDefault();
  };
  el.addEventListener("wheel", onWheel, { passive: false });
  return () => el.removeEventListener("wheel", onWheel);
}

/** Svelte action for a sideways-scrolling row: wheel winds it, and the classes `can-left` /
 * `can-right` say whether more of it lies off that edge (for edge fades and wind buttons). */
export function hscroll(el: HTMLElement) {
  const update = () => {
    el.classList.toggle("can-left", el.scrollLeft > 0);
    el.classList.toggle("can-right", el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
  };
  const stopWheel = wheelToX(el);
  el.addEventListener("scroll", update, { passive: true });
  const ro = new ResizeObserver(update);
  ro.observe(el);
  // Children come and go (a keyed list), which changes scrollWidth without resizing the row.
  const mo = new MutationObserver(update);
  mo.observe(el, { childList: true });
  update();
  return {
    destroy() {
      stopWheel();
      el.removeEventListener("scroll", update);
      ro.disconnect();
      mo.disconnect();
    },
  };
}

/** Scrolls a row sideways the least distance that shows `child` whole. The row must be
 * positioned, so it is the child's offsetParent and offsetLeft is measured within its content. */
export function revealX(row: HTMLElement, child: HTMLElement): void {
  const left = child.offsetLeft;
  const right = left + child.offsetWidth;
  if (left < row.scrollLeft) row.scrollLeft = left;
  else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
}
