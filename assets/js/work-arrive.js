/* Work page: when the page opens at a job (work.html#job-raze, e.g. from
 * the Home map), centre that job's card on screen. Cards taller than the
 * screen show their top instead. Approved exception (Dec 2026).
 *
 * Loaded at the end of <body> (not deferred), so it runs before the first
 * paint and the cross-page fade (fade.css) lands on the centred card. The
 * CSS scroll-margin on .tl__item is the fallback without JavaScript.
 */
(() => {
  function centre() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id.startsWith("job-")) return;
    const item = document.getElementById(id);
    const card = item && item.querySelector(".role");
    if (!card) return;
    const box = card.getBoundingClientRect();
    const gap = 32;
    const top = box.height + 2 * gap > innerHeight
      ? box.top - gap                                  // tall card: show its top
      : box.top - (innerHeight - box.height) / 2;      // otherwise centre it
    scrollTo({ top: scrollY + top, behavior: "instant" });
  }
  centre();
  // The web font (and any late layout) can shift the cards after the first
  // pass, so centre again once fonts and the page have loaded, unless the
  // visitor has already started scrolling.
  let moved = false;
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    addEventListener(type, () => { moved = true; }, { once: true, passive: true });
  }
  const again = () => { if (!moved) centre(); };
  if (document.fonts) document.fonts.ready.then(again);
  addEventListener("load", again, { once: true });
  // Photos above the card can finish loading late and change height; keep
  // the card centred while the timeline settles (first few seconds only).
  const tl = document.querySelector(".tl");
  if (tl && "ResizeObserver" in window && location.hash.startsWith("#job-")) {
    const ro = new ResizeObserver(again);
    ro.observe(tl);
    setTimeout(() => ro.disconnect(), 4000);
  }
  addEventListener("hashchange", centre);
})();
