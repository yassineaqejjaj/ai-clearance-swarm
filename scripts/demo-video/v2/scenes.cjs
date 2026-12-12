// Full-screen motion scenes (HTML + CSS keyframes), Devoteam charter: Montserrat, Dark Grey #3C3C3A, Red Poppy #F8485E.
const fs = require('fs');
const path = require('path');
const A = path.join(__dirname, '..', 'assets');
const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(A, f)).toString('base64');

const base = (body, css = '') => `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;600;700&display=swap">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1920px;height:1080px;overflow:hidden;font-family:Montserrat,Arial,sans-serif;color:#3C3C3A;background:#fff}
.abs{position:absolute}
@keyframes up{from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:none}}
@keyframes out{to{opacity:0;transform:translateY(-30px)}}
@keyframes pop{0%{opacity:0;transform:scale(.6)}60%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}
@keyframes wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes bar{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes fadein{from{opacity:0}to{opacity:1}}
@keyframes fadeout{to{opacity:0}}
@keyframes drift{from{transform:scale(1)}to{transform:scale(1.06)}}
.k{font-size:20px;letter-spacing:.26em;text-transform:uppercase;color:#F8485E;font-weight:500}
.foot{position:absolute;left:120px;right:120px;bottom:52px;display:flex;justify-content:space-between;font-size:16px;font-weight:300;opacity:0;animation:fadein 1s .4s forwards}
${css}</style></head><body>${body}</body></html>`;

const foot = `<div class="foot"><span>AI Clearance · Devoteam</span><span>Building Agents of Change</span></div>`;

// --- Intro (≈ 15 s) ------------------------------------------------------------------------------
exports.intro = () => base(`
<div id="s1" class="abs" style="inset:0;display:flex;flex-direction:column;justify-content:center;padding-left:160px;animation:fadeout .6s 4.4s forwards">
  <div class="k" style="opacity:0;animation:up .7s .2s forwards">Banque Hexagone · fictive</div>
  <div style="display:flex;align-items:baseline;gap:30px;margin-top:20px">
    <div id="cnt" style="font-size:260px;font-weight:300;color:#F8485E;line-height:1;opacity:0;animation:pop .8s .5s forwards">0</div>
    <div style="font-size:64px;font-weight:300;opacity:0;animation:up .7s 1.4s forwards">projets d'IA<br><b style="font-weight:500">en attente du comité.</b></div>
  </div>
</div>
<div id="s2" class="abs" style="inset:0;display:flex;align-items:center;justify-content:center;gap:120px;opacity:0;animation:fadein .4s 5s forwards,fadeout .6s 9.4s forwards">
  ${[['15', 'jours', 'par diagnostic'], ['5', 'experts', 'mobilisés'], ['15 M€', '', 'ou 3 % du CA d\'amende']].map(([v, u, l], i) => `
  <div style="text-align:center;opacity:0;animation:up .7s ${5.2 + i * 0.6}s forwards">
    <div style="font-size:150px;font-weight:300;line-height:1">${v}<span style="font-size:56px;margin-left:12px">${u}</span></div>
    <div style="height:6px;background:#F8485E;margin:26px auto 22px;width:120px;transform-origin:left;transform:scaleX(0);animation:bar .6s ${5.6 + i * 0.6}s forwards"></div>
    <div style="font-size:30px;font-weight:300">${l}</div></div>`).join('')}
</div>
<div id="s3" class="abs" style="inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 160px;opacity:0;animation:fadein .5s 10s forwards,fadeout .6s 13.6s forwards">
  <div style="font-size:78px;font-weight:300;line-height:1.2">
    <span style="opacity:0;animation:up .7s 10.2s forwards;display:inline-block">Et si le comité</span>
    <span style="opacity:0;animation:up .7s 10.7s forwards;display:inline-block">était une équipe</span><br>
    <span style="opacity:0;animation:up .7s 11.3s forwards;display:inline-block;font-weight:500;color:#F8485E">d'agents Claude ?</span></div>
</div>
<div id="s4" class="abs" style="inset:0;background:#3C3C3A;opacity:0;animation:fadein .45s 14.1s forwards">
  <div class="abs" style="left:160px;top:330px">
    <div style="height:8px;width:240px;background:#F8485E;transform-origin:left;transform:scaleX(0);animation:bar .6s 14.5s forwards"></div>
    <div style="font-size:150px;font-weight:300;color:#fff;margin-top:34px;opacity:0;animation:wipe .9s 14.7s forwards">AI Clearance</div>
    <div style="font-size:38px;font-weight:300;color:#fff;margin-top:20px;opacity:0;animation:up .7s 15.5s forwards">Le go / no-go AI Act d'un projet d'IA, instruit par un essaim d'agents.</div>
  </div>
  <img src="${img('devoteam-logo-white.png')}" class="abs" style="right:160px;bottom:120px;height:66px;opacity:0;animation:fadein .8s 16.1s forwards">
</div>
<script>
  const el = document.getElementById('cnt'); let v = 0; const t0 = performance.now() + 600;
  (function tick(){ const p = Math.min(1, Math.max(0, (performance.now() - t0) / 1400)); el.textContent = Math.round(40 * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tick); })();
</script>`);
exports.INTRO_MS = 18200;

// --- Act card (≈ 3 s) -----------------------------------------------------------------------------
exports.act = (n, title, sub) => base(`
<div class="abs" style="inset:0;background:#fff">
  <div class="abs" style="left:160px;top:380px">
    <div class="k" style="opacity:0;animation:up .6s .1s forwards">Acte ${n}</div>
    <div style="font-size:96px;font-weight:300;margin-top:18px;opacity:0;animation:wipe .8s .35s forwards">${title}</div>
    <div style="height:6px;width:180px;background:#F8485E;margin-top:30px;transform-origin:left;transform:scaleX(0);animation:bar .6s .8s forwards"></div>
    <div style="font-size:34px;font-weight:300;margin-top:28px;opacity:0;animation:up .6s 1s forwards">${sub}</div>
  </div>
</div>${foot}`);
exports.ACT_MS = 3400;

// --- Deliverables (≈ 13 s) ------------------------------------------------------------------------
exports.deliverables = () => base(`
<div class="abs" style="left:120px;top:84px">
  <div class="k" style="opacity:0;animation:up .6s .1s forwards">Le livrable · sorti d'un vrai run Claude</div>
  <div style="font-size:56px;font-weight:300;margin-top:14px;opacity:0;animation:up .7s .35s forwards">Dossier Word de 17 pages <span style="color:#F8485E">+</span> deck exécutif</div>
</div>
<div class="abs" style="left:0;right:0;top:250px;height:560px;perspective:1800px">
  ${['doc-01.png', 'doc-02.png', 'doc-04.png', 'doc-15.png', 'doc-16.png'].map((f, i) => {
    const x = 150 + i * 235, r = -18 + i * 9;
    return `<img src="${img(f)}" class="abs" style="left:${x}px;top:${20 + Math.abs(i - 2) * 22}px;width:360px;border-radius:4px;
      box-shadow:0 30px 60px rgba(60,60,58,.25);transform:rotateY(${r}deg) translateZ(-200px) translateY(500px);opacity:0;
      animation:fly${i} 1s ${0.6 + i * 0.22}s cubic-bezier(.2,.8,.2,1) forwards"><style>@keyframes fly${i}{to{opacity:1;transform:rotateY(${r}deg) translateZ(0) translateY(0)}}</style>`;
  }).join('')}
  ${['deck-1.png', 'deck-2.png', 'deck-3.png'].map((f, i) => `<img src="${img(f)}" class="abs" style="right:${130 - i * 0}px;top:${10 + i * 175}px;width:470px;border-radius:6px;
      box-shadow:0 24px 50px rgba(60,60,58,.28);transform:translateX(700px);opacity:0;animation:slidein${i} .9s ${2.4 + i * 0.35}s cubic-bezier(.2,.8,.2,1) forwards"><style>@keyframes slidein${i}{to{opacity:1;transform:none}}</style>`).join('')}
</div>
<div class="abs" style="left:120px;bottom:120px;display:flex;gap:22px">
  ${['Verdict et justification', 'Écarts et références', 'Feuille de route chiffrée', 'Vote des juristes', 'Signatures humaines'].map((t, i) =>
    `<div style="background:#EFEEEE;border-radius:999px;padding:14px 26px;font-size:24px;opacity:0;animation:up .5s ${3.8 + i * 0.3}s forwards">${t}</div>`).join('')}
</div>${foot}`);
exports.DELIV_MS = 12500;

// --- Outro (≈ 16 s) -------------------------------------------------------------------------------
exports.outro = () => base(`
<div class="abs" style="inset:0;display:flex;flex-direction:column;justify-content:center;padding-left:160px;animation:fadeout .6s 7.4s forwards">
  <div class="k" style="opacity:0;animation:up .6s .2s forwards">Impact</div>
  <div style="font-size:170px;font-weight:300;line-height:1.05;margin-top:18px">
    <span style="opacity:0;animation:up .7s .5s forwards;display:inline-block">15 jours</span>
    <span style="opacity:0;animation:pop .6s 1.4s forwards;display:inline-block;color:#F8485E">→</span>
    <span style="opacity:0;animation:up .7s 1.9s forwards;display:inline-block">&lt; 10 min</span></div>
  <div style="display:flex;gap:24px;margin-top:70px">
    ${['7 agents Claude · 4 en parallèle', '≈ 2 à 3,5 $ par dossier (runs live)', "L'expert valide au lieu de rédiger"].map((t, i) =>
      `<div style="background:#EFEEEE;border-radius:12px;padding:26px 34px;font-size:28px;opacity:0;animation:up .6s ${3 + i * 0.45}s forwards">${t}</div>`).join('')}
  </div>
</div>
<div class="abs" style="inset:0;display:flex;flex-direction:column;justify-content:center;align-items:center;opacity:0;animation:fadein .6s 7.9s forwards">
  <div style="display:flex;gap:18px;flex-wrap:wrap;justify-content:center;max-width:1500px">
    ${['Claude Managed Agents', 'Skills', 'Memory', 'MCP', 'Escalade Sonnet → Opus', 'Vote multi-agents', 'Boucle autonome', 'Word + PowerPoint'].map((t, i) =>
      `<div style="border:2px solid #3C3C3A;border-radius:999px;padding:12px 26px;font-size:26px;opacity:0;animation:pop .5s ${8.1 + i * 0.16}s forwards">${t}</div>`).join('')}
  </div>
  <div style="font-size:120px;font-weight:300;margin-top:80px;opacity:0;animation:wipe .9s 9.8s forwards">AI Clearance</div>
  <div style="height:7px;width:220px;background:#F8485E;margin-top:24px;transform:scaleX(0);animation:bar .6s 10.5s forwards"></div>
  <img src="${img('devoteam-logo.png')}" style="height:70px;margin-top:60px;opacity:0;animation:fadein .8s 11.1s forwards">
  <div style="font-size:24px;font-weight:300;margin-top:20px;letter-spacing:.2em;text-transform:uppercase;opacity:0;animation:fadein .8s 11.6s forwards">Building Agents of Change</div>
</div>`);
exports.OUTRO_MS = 15500;
