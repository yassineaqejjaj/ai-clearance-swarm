// In-page motion layer: camera (body transform), animated cursor with click ripple, spotlight, lower-third captions.
// Installed on every document via addInitScript; driven from Playwright through window.__fx.
(() => {
  if (window.__fx) return;
  const W = () => window.innerWidth, H = () => window.innerHeight;
  const EASE = 'cubic-bezier(.65,0,.35,1)';
  const state = { s: 1, tx: 0, ty: 0 };
  let layer;

  function install() {
    if (layer && document.documentElement.contains(layer)) return;
    const css = document.createElement('style');
    css.textContent = `
#__fx{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:Montserrat,Arial,sans-serif}
#__fx .spot{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(30,30,29,.0);outline:3px solid rgba(248,72,94,0);
  transition:all 1.1s ${EASE};}
#__fx .spot.on{box-shadow:0 0 0 9999px rgba(30,30,29,.48);outline-color:rgba(248,72,94,.95);outline-offset:6px}
#__fx .spot.on::after{content:"";position:absolute;inset:-14px;border-radius:20px;border:2px solid rgba(248,72,94,.55);animation:fxpulse 1.6s ease-out infinite}
@keyframes fxpulse{0%{opacity:.9;transform:scale(.97)}100%{opacity:0;transform:scale(1.06)}}
#__fx .cur{position:fixed;left:0;top:0;width:44px;height:44px;transition:transform .95s ${EASE},opacity .4s;opacity:0;filter:drop-shadow(0 6px 10px rgba(0,0,0,.35))}
#__fx .cur.on{opacity:1}
#__fx .rip{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:4px solid #F8485E;animation:fxrip .7s ease-out forwards}
@keyframes fxrip{from{transform:scale(.4);opacity:1}to{transform:scale(4.2);opacity:0}}
#__fx .lt{position:fixed;left:56px;bottom:56px;max-width:1180px;display:flex;align-items:stretch;gap:0;
  transform:translateX(-40px);opacity:0;transition:transform .7s ${EASE},opacity .5s ease}
#__fx .lt.on{transform:none;opacity:1}
#__fx .lt .n{background:#F8485E;color:#fff;font-weight:600;font-size:34px;min-width:92px;display:flex;align-items:center;justify-content:center;border-radius:12px 0 0 12px;letter-spacing:.02em}
#__fx .lt .b{background:rgba(60,60,58,.96);color:#fff;padding:18px 30px 20px 26px;border-radius:0 12px 12px 0}
#__fx .lt .k{font-size:16px;letter-spacing:.24em;text-transform:uppercase;color:#FCA2AE;font-weight:500}
#__fx .lt .t{font-size:31px;line-height:1.32;font-weight:300;margin-top:6px}
#__fx .lt .t b{font-weight:600}
#__fx .flash{position:fixed;inset:0;background:#F8485E;opacity:0;transition:opacity .25s}
#__fx .flash.on{opacity:.22}
#__fx .badge{position:fixed;right:44px;top:22px;background:#3C3C3A;color:#fff;font-size:15px;letter-spacing:.18em;text-transform:uppercase;
  padding:9px 16px;border-radius:999px;opacity:0;transition:opacity .5s}
#__fx .badge.on{opacity:.92}
#__fx .badge i{display:inline-block;width:9px;height:9px;border-radius:50%;background:#F8485E;margin-right:10px;animation:fxblink 1.2s infinite}
@keyframes fxblink{50%{opacity:.25}}
`;
    document.documentElement.appendChild(css);
    layer = document.createElement('div');
    layer.id = '__fx';
    layer.innerHTML = `<div class="flash"></div><div class="spot"></div><div class="badge"><i></i><span></span></div>
<div class="lt"><div class="n"></div><div class="b"><div class="k"></div><div class="t"></div></div></div>
<svg class="cur" viewBox="0 0 44 44"><path d="M8 4 L8 36 L16.5 28 L22 40 L27.5 37.5 L22 26 L34 26 Z" fill="#fff" stroke="#3C3C3A" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
    document.documentElement.appendChild(layer);
    if (document.body) {
      document.body.style.transformOrigin = '0 0';
      document.body.style.transition = `transform 1.25s ${EASE}`;
      document.body.style.willChange = 'transform';
    }
  }
  const $ = (c) => (install(), layer.querySelector(c));

  // Layout rect (unzoomed coordinates) of the first element matching sel (or union of all matches when all=true).
  function layoutRect(sel, all) {
    const els = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!els.length) return null;
    const rs = (all ? els : [els[0]]).map((e) => e.getBoundingClientRect());
    const x0 = Math.min(...rs.map((r) => r.left)), y0 = Math.min(...rs.map((r) => r.top));
    const x1 = Math.max(...rs.map((r) => r.right)), y1 = Math.max(...rs.map((r) => r.bottom));
    const inv = (x, y) => [(x - state.tx) / state.s, (y - state.ty) / state.s];
    const [ax, ay] = inv(x0, y0), [bx, by] = inv(x1, y1);
    return { x: ax, y: ay, w: bx - ax, h: by - ay };
  }
  const toScreen = (r) => ({ x: state.tx + state.s * r.x, y: state.ty + state.s * r.y, w: state.s * r.w, h: state.s * r.h });

  function camera(rect, scale) {
    install();
    if (!rect || scale <= 1) { state.s = 1; state.tx = 0; state.ty = 0; }
    else {
      const s = scale, cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      let tx = W() / 2 - s * cx, ty = H() / 2 - s * cy;
      tx = Math.min(0, Math.max(W() - s * W(), tx));
      ty = Math.min(0, Math.max(H() - s * H(), ty));
      state.s = s; state.tx = tx; state.ty = ty;
    }
    if (document.body) document.body.style.transform = `translate(${state.tx}px,${state.ty}px) scale(${state.s})`;
  }

  window.__fx = {
    install,
    rect: layoutRect,
    // Zoom so that the target fills ~fill of the viewport (capped by max scale).
    focus(sel, { fill = 0.62, max = 2.2, all = false, pad = 24 } = {}) {
      const r = layoutRect(sel, all);
      if (!r) return false;
      const rr = { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad };
      const s = Math.max(1, Math.min(max, (W() * fill) / rr.w, (H() * fill) / rr.h));
      camera(rr, s);
      return true;
    },
    zoomRect(r, s) { camera(r, s); },
    wide() { camera(null, 1); },
    // Spotlight on an element, positioned for the camera's *target* state (moves with the zoom).
    spot(sel, { all = false, pad = 10 } = {}) {
      const el = $('.spot');
      if (!sel) { el.classList.remove('on'); return; }
      const r = layoutRect(sel, all);
      if (!r) { el.classList.remove('on'); return; }
      const s = toScreen({ x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad });
      Object.assign(el.style, { left: s.x + 'px', top: s.y + 'px', width: s.w + 'px', height: s.h + 'px' });
      el.classList.add('on');
    },
    // Screen point of an element (target camera state), with relative anchor (ax, ay in 0..1).
    point(sel, ax = 0.5, ay = 0.5) {
      const r = layoutRect(sel);
      if (!r) return null;
      const s = toScreen(r);
      return { x: s.x + s.w * ax, y: s.y + s.h * ay };
    },
    cursor(x, y, show = true) {
      const c = $('.cur');
      c.style.transform = `translate(${x - 8}px,${y - 4}px)`;
      c.classList.toggle('on', show);
    },
    hideCursor() { $('.cur').classList.remove('on'); },
    ripple(x, y) {
      install();
      const d = document.createElement('div'); d.className = 'rip';
      d.style.left = x + 'px'; d.style.top = y + 'px';
      layer.appendChild(d); setTimeout(() => d.remove(), 800);
    },
    caption(n, kicker, html) {
      const lt = $('.lt');
      const set = () => {
        lt.querySelector('.n').textContent = n;
        lt.querySelector('.n').style.display = n ? 'flex' : 'none';
        lt.querySelector('.b').style.borderRadius = n ? '0 12px 12px 0' : '12px';
        lt.querySelector('.k').textContent = kicker;
        lt.querySelector('.t').innerHTML = html;
        lt.classList.add('on');
      };
      if (lt.classList.contains('on')) { lt.classList.remove('on'); setTimeout(set, 420); } else set();
    },
    hideCaption() { $('.lt').classList.remove('on'); },
    flash() { const f = $('.flash'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 260); },
    badge(text) { const b = $('.badge'); if (!text) return b.classList.remove('on'); b.querySelector('span').textContent = text; b.classList.add('on'); },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
