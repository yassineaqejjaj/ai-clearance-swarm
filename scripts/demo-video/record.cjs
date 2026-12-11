// Records the AI Clearance demo video (replay engine, so it is deterministic) with French captions.
// usage: node record.cjs  (server on http://localhost:3300)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const cards = require('./cards.cjs');

const BASE = 'http://localhost:3300';
const OUT = path.join(__dirname, 'video');
const W = 1920, H = 1080;
const SPEED_CS = 1.6;   // CreditSense: ~146 s recorded -> ~90 s
const SPEED_CP = 2.4;

// Caption overlay + first-appearance watcher, installed on every document.
const INIT = `(() => {
  const CAPS = window.__CAPS = window.__CAPS || {};
  const install = () => {
    if (document.getElementById('__cap')) return;
    const s = document.createElement('style');
    s.textContent = '#__cap{position:fixed;left:0;right:0;margin:0 auto;width:fit-content;bottom:34px;z-index:2147483647;max-width:1500px;'
      + 'background:rgba(60,60,58,.94);color:#fff;font:400 27px/1.38 Montserrat,Arial,sans-serif;padding:18px 34px 18px 30px;'
      + 'border-left:8px solid #F8485E;border-radius:8px;opacity:0;transition:opacity .35s ease;pointer-events:none}'
      + '#__cap b{font-weight:600}#__cap.on{opacity:1}';
    document.documentElement.appendChild(s);
    const d = document.createElement('div'); d.id = '__cap'; document.documentElement.appendChild(d);
  };
  let queue = [], showing = false, until = 0;
  const pump = () => {
    if (showing && Date.now() < until) return;
    const next = queue.shift();
    const el = document.getElementById('__cap'); if (!el) return;
    if (!next) { if (showing && Date.now() >= until + 2500) { el.classList.remove('on'); showing = false; } return; }
    el.innerHTML = next.html; el.classList.add('on'); showing = true; until = Date.now() + (next.hold || 4200);
  };
  window.__caption = (html, hold) => { install(); queue.push({ html, hold }); pump(); };
  window.__captionNow = (html, hold) => { install(); queue = []; showing = false; window.__caption(html, hold); };
  window.__watch = (rules) => { window.__rules = rules; window.__fired = {}; };
  setInterval(() => {
    install(); pump();
    for (const r of (window.__rules || [])) {
      if (window.__fired[r.id]) continue;
      let hit = false;
      try { hit = r.js ? Function('return (' + r.js + ')')() : !!document.querySelector(r.sel); } catch {}
      if (hit) { window.__fired[r.id] = true; window.__caption(r.html, r.hold); }
    }
  }, 150);
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function card(page, html, ms) {
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(ms);
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } }, acceptDownloads: true });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const mark = (s) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), s);

  // 1. Title + problem + team ------------------------------------------------------------------
  mark('title'); await card(page, cards.title(), 6500);
  mark('problem'); await card(page, cards.problem(), 7500);
  mark('team'); await card(page, cards.team(), 8000);

  // 2. Lobby ---------------------------------------------------------------------------------
  mark('lobby');
  await page.goto(`${BASE}/?case=creditsense&engine=replay&speed=${SPEED_CS}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('lobby').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.__captionNow("Le cas : <b>CreditSense</b>, un score de crédit avec explications générées par un LLM. Mémoire vide : premier dossier de la banque.", 6000));
  await sleep(6500);
  await page.mouse.move(W / 2, H / 2);
  const launch = page.getByTestId('launch');
  const box = await launch.boundingBox();
  if (box) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 }); await sleep(500); }
  await launch.click();

  // 3. War room CreditSense ---------------------------------------------------------------------
  await page.getByTestId('war-room').waitFor({ timeout: 20000 });
  mark('war room');
  await page.evaluate(() => {
    window.__captionNow("Le coordinateur envoie <b>les 4 briefs dans un seul message</b> : les spécialistes travaillent en parallèle.", 5000);
    window.__watch([
      { id: 'mcp', sel: '[data-testid="mcp-call"]', html: "Les agents interrogent le <b>registre IA de la banque</b> via un serveur MCP : inventaire, précédents, fournisseurs DORA." },
      { id: 'esc', sel: '[data-testid="escalation-strip"],[data-testid="escalation"]', html: "Haut risque en vue : le Juriste (Sonnet) <b>escalade vers l'associé·e senior</b> (Opus)." },
      { id: 'audit', sel: '[data-testid="challenge"]', html: "L'<b>auditeur</b> relit les 4 analyses et <b>conteste</b> : c'est la revue d'associé, entre agents." },
      { id: 'flip', js: 'Number(document.querySelector(\'[data-testid="verdict-banner"]\')?.getAttribute("data-flips")||0)>=1', html: "Le verdict bascule : scoring crédit = <b>Annexe III, point 5(b)</b> → <b>HAUT RISQUE</b>.", hold: 5200 },
      { id: 'vote', sel: '[data-testid="vote-card"]', html: "Question litigieuse : <b>trois juristes votent en parallèle</b> (prudent, équilibré, offensif). Le coordinateur tranche.", hold: 5500 },
      { id: 'voice', sel: '[data-testid="skill-applied"]', html: "Rédaction du dossier avec la skill <b>« voix Devoteam »</b>." },
      { id: 'deep', sel: '[data-testid="deep-dive"]', html: "Boucle autonome : « <b>quelle est l'hypothèse la plus risquée ?</b> » Le coordinateur relance une enquête, puis décide de s'arrêter.", hold: 5500 },
      { id: 'mem', sel: '[data-testid="memory-op"]', html: "L'équipe <b>mémorise</b> les faits de la banque et les leçons du cabinet (Memory tool)." },
    ]);
  });
  // Side tabs: show the MCP / Slack feed once it has content.
  page.getByTestId('mcp-call').first().waitFor({ state: 'attached', timeout: 120000 }).then(async () => {
    await sleep(1200);
    await page.getByTestId('tab-registry').click().catch(() => {});
    await sleep(7000);
    await page.getByTestId('tab-channel').click().catch(() => {});
    await page.evaluate(() => window.__caption("Le <b>Messager</b> (Haiku) poste l'avancement dans le fil Slack <b>#comite-ia</b>.", 4000));
  }).catch(() => {});

  const finale = page.getByTestId('finale');
  await finale.waitFor({ state: 'visible', timeout: 300000 });
  mark('finale');
  await page.evaluate(() => window.__captionNow("Dossier prêt : <b>GO sous conditions</b>, haut risque, écarts, feuille de route chiffrée, signatures humaines.", 6000));
  await sleep(4500);
  for (const id of ['download-docx', 'download-pptx', 'docx', 'pptx']) {
    const b = finale.getByTestId(id);
    if (await b.count()) { const bb = await b.first().boundingBox(); if (bb) await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 20 }); await b.first().click().catch(() => {}); await sleep(1500); }
  }
  await sleep(2500);

  // 4. The real deliverables ------------------------------------------------------------------
  mark('docs'); await card(page, cards.docs(), 8000);
  mark('deck'); await card(page, cards.deck(), 7500);

  // 5. Second project: memory ------------------------------------------------------------------
  mark('copilot');
  await page.goto(`${BASE}/?case=copilot&engine=replay&speed=${SPEED_CP}&autostart=1`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('war-room').waitFor({ timeout: 20000 });
  await page.evaluate(() => {
    window.__captionNow("Deuxième projet de la même banque : <b>Copilote Conseiller</b>. L'équipe <b>se souvient</b> de CreditSense.", 5000);
    window.__watch([
      { id: 'rec', sel: '[data-testid="memory-recalled"]', html: "Hébergement déjà validé, fournisseur LLM déjà au registre DORA : <b>on ne refait pas le travail</b>.", hold: 5000 },
    ]);
  });
  await page.getByTestId('memory-recalled').first().waitFor({ state: 'attached', timeout: 60000 }).catch(() => {});
  await sleep(2500);
  await page.getByTestId('tab-memory').click().catch(() => {});
  await sleep(4000);
  await page.evaluate(() => window.__caption("Leçons du <b>cabinet</b>, anonymisées, réutilisées d'un client à l'autre : la mémoire de Devoteam.", 5000));
  await page.getByTestId('finale').waitFor({ state: 'visible', timeout: 300000 });
  mark('copilot finale');
  await page.evaluate(() => window.__captionNow("Verdict <b>GO</b>, deux fois plus vite : l'équipe est partie de ce qu'elle savait déjà.", 5500));
  await sleep(6500);

  // 6. Outro -----------------------------------------------------------------------------------
  mark('outro'); await card(page, cards.outro(), 9000);
  mark('done');
  const video = page.video();
  await ctx.close(); await browser.close();
  console.log('VIDEO', await video.path());
})();
