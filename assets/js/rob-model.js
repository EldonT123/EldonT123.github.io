// Loads the 3D ROB viewer (three.js + the model, ~1.3 MB) only when the
// Hardware section comes near the screen. Until then, and if WebGL or JS is
// unavailable, the still image in .bot__view stays.
const root = document.querySelector('.bot');
const view = root && root.querySelector('.bot__view');

function supportsWebGL() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    return false;
  }
}

if (root && view && supportsWebGL()) {
  let started = false;
  const load = () => {
    if (started) return;
    started = true;
    import('./rob-viewer.js')
      .then((m) => m.start(root, view))
      .catch(() => root.classList.remove('is-live'));
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); load(); }
    }, { rootMargin: '800px 0px' });
    io.observe(view);
  } else {
    load();
  }
}
