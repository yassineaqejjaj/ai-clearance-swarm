// Directs the WOW demo: motion scenes + the replay War Room driven shot by shot (camera, cursor, spotlight, captions).
// Logs a cue sheet (cues.json) used to synthesise the soundtrack in sync.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const scenes = require('./scenes.cjs');

const BASE = 'http://localhost:3300';
const OUT = path.join(__dirname, 'raw');
const W = 1920, H = 1080;
const SPEED_CS = 1.1, SPEED_CP = 1.8;
const FX = fs.readFileSync(path.join(__dirname, 'fx.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } }, acceptDownloads: true });
  await ctx.addInitScript(FX);
  const page = await ctx.newPage();
  const T0 = Date.now();
  const cues = [];
  const t = () => (Date.now() - T0) / 1000;
  const cue = (kind, extra = {}) => { cues.push({ t: +t().toFixed(2), kind, ...extra }); console.log(t().toFixed(1).padStart(6), kind, extra.note || ''); };

  const fx = (fn, ...args) => page.evaluate(([fn, args]) => window.__fx[fn](...args), [fn, args]).catch(() => null);
  const exists = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().width > 0), sel).catch(() => false);
  const attached = (sel) => page.evaluate((s) => !!document.querySelector(s), sel).catch(() => false);
  const tag = (js, name) => page.evaluate(([js, name]) => { const el = Function('return (' + js + ')')(); if (el) el.setAttribute('data-fx', name); return !!el; }, [js, name]).catch(() => false);

  async function focus(sel, opts = {}) { cue('whoosh'); await fx('focus', sel, opts); }
  async function wide() { cue('whoosh', { soft: true }); await fx('wide'); await fx('spot', null); }
  async function pointAt(sel, ax = 0.5, ay = 0.5, wait = 1000) {
    const p = await fx('point', sel, ax, ay); if (!p) return null;
    await fx('cursor', p.x, p.y, true); await sleep(wait); return p;
  }
  async function click(sel, ax = 0.5, ay = 0.5) {
    const p = await pointAt(sel, ax, ay, 1050); if (!p) return;
    cue('click'); await fx('ripple', p.x, p.y);
    await page.locator(sel).first().click({ force: true, timeout: 3000 }).catch(() => {});
  }
  async function scene(html, ms, music) {
    await fx('hideCaption'); await fx('hideCursor'); await fx('badge', '');
    cue('whoosh', { note: 'scene' }); if (music) cue('music', { section: music });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await sleep(ms);
  }
  const cap = (n, k, html) => fx('caption', n, k, html);
  let cur = '01';

  // ===== 1. Intro =====
  cue('music', { section: 'intro' }); cue('rise');
  await page.setContent(scenes.intro(), { waitUntil: 'networkidle' });
  setTimeout(() => cue('impact', { note: '40', soft: true }), 600);
  setTimeout(() => cue('tick'), 5200); setTimeout(() => cue('tick'), 5800); setTimeout(() => cue('tick'), 6400);
  setTimeout(() => cue('whoosh'), 10000);
  setTimeout(() => cue('impact', { note: 'logo' }), 14600);
  await sleep(scenes.INTRO_MS);

  // ===== 2. Lobby =====
  await scene(scenes.act(1, 'Premier dossier', 'CreditSense : un score de crédit expliqué par un LLM.'), scenes.ACT_MS, 'build');
  await page.goto(`${BASE}/?case=creditsense&engine=replay&speed=${SPEED_CS}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('lobby').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await fx('cursor', 960, 620, true);
  await sleep(500);
  await tag(`[...document.querySelectorAll('h1,h2,h3')].find(e=>/Fiche projet IA/.test(e.textContent))?.closest('section,article,aside,div[class*="rounded"]')`, 'sheet');
  await tag(`[...document.querySelectorAll('li,p')].find(e=>/94\\s?%/.test(e.textContent))`, 'p94');
  await cap('', 'Le cas', 'La banque soumet la fiche projet de <b>CreditSense</b> au comité IA. La mémoire de l\'équipe est vide.');
  await focus('[data-fx="sheet"]', { fill: 0.82, max: 1.7 });
  await sleep(1300);
  await fx('spot', '[data-fx="p94"]');
  await pointAt('[data-fx="p94"]', 0.15, 0.5, 900);
  await cap('', 'Le piège', 'Le score est « indicatif »… mais les conseillers l\'ont suivi dans <b>94 % des cas</b>.');
  await sleep(4200);
  await fx('spot', null); await wide(); await sleep(900);
  await cap('', 'Go', 'On lance l\'analyse : sept agents Claude prennent le dossier.');
  await click('[data-testid="launch"]');
  cue('music', { section: 'war' });

  // ===== 3. War Room CreditSense =====
  await page.getByTestId('war-room').waitFor({ timeout: 20000 });
  await sleep(600);
  await fx('badge', `War Room · rejeu ×${String(SPEED_CS).replace('.', ',')}`);

  const done = new Set();
  let k = 0;
  const shots = [
    {
      id: 'fanout', when: async () => true, run: async () => {
        await cap(cur, 'Fan-out', 'Le coordinateur (Opus) envoie <b>les 4 briefs dans un seul message</b> : les spécialistes travaillent en parallèle.');
        await focus('[data-agent="coordinator"],[data-agent="aiact"],[data-agent="privacy"],[data-agent="security"],[data-agent="cloud"]', { all: true, fill: 0.9, max: 1.45 });
        await sleep(1300);
        await fx('spot', '[data-agent="coordinator"]');
        await pointAt('[data-agent="coordinator"]', 0.5, 0.35, 1300);
        await fx('spot', '[data-agent="aiact"],[data-agent="privacy"],[data-agent="security"],[data-agent="cloud"]', { all: true });
        for (const a of ['aiact', 'privacy', 'security', 'cloud']) await pointAt(`[data-agent="${a}"]`, 0.5, 0.3, 750);
        await cap(cur, 'Skills', 'Chaque spécialiste suit son <b>playbook métier</b> (skill) : AI Act, RGPD, DORA / cyber, cloud souverain.');
        await sleep(3800);
        await wide(); await sleep(800);
      },
    },
    {
      id: 'vote', when: () => exists('[data-testid="vote-card"]'), run: async () => {
        await sleep(700);
        cue('music', { section: 'peak' });
        await cap(cur, 'Vote', 'Question litigieuse : <b>trois juristes votent en parallèle</b>, prudent, équilibré, offensif.');
        await focus('[data-testid="vote-card"]', { fill: 0.9, max: 1.45 });
        await sleep(1400);
        await pointAt('[data-testid="vote-card"]', 0.2, 0.42, 1200);
        await pointAt('[data-testid="vote-card"]', 0.5, 0.42, 900);
        await pointAt('[data-testid="vote-card"]', 0.8, 0.42, 900);
        const deadline = Date.now() + 25000;
        while (Date.now() < deadline && !(await exists('[data-testid="vote-result"]'))) await sleep(250);
        if (await exists('[data-testid="vote-result"]')) {
          cue('impact', { soft: true });
          await fx('spot', '[data-testid="vote-result"]');
          await pointAt('[data-testid="vote-result"]', 0.3, 0.5, 600);
          await cap(cur, 'Arbitrage', 'Le coordinateur tranche : <b>pilote en mode fantôme uniquement</b>, repris dans les conditions du dossier.');
          await sleep(4600);
        }
        await wide(); await sleep(600);
      },
    },
    {
      id: 'flip', when: () => page.evaluate(() => Number(document.querySelector('[data-testid="verdict-banner"]')?.getAttribute('data-flips') || 0) >= 1).catch(() => false), run: async () => {
        cue('impact', { note: 'flip' }); cue('music', { section: 'peak' });
        await fx('flash');
        await focus('[data-testid="verdict-banner"]', { fill: 0.75, max: 2.3 });
        await sleep(1300);
        await fx('spot', '[data-testid="verdict-banner"]');
        await pointAt('[data-testid="verdict-banner"]', 0.35, 0.42, 900);
        await cap('!', 'Le verdict bascule', 'Scoring de crédit = <b>Annexe III, point 5(b)</b> de l\'AI Act → <b>HAUT RISQUE</b>.');
        await sleep(5200);
        if (!done.has('esc') && (await exists('[data-testid="escalation"]'))) {
          done.add('esc'); cur = String(++k).padStart(2, '0');
          await focus('[data-testid="verdict-banner"],[data-testid="escalation"]', { all: true, fill: 0.85, max: 1.9 });
          await sleep(900);
          await fx('spot', '[data-testid="escalation"]');
          await pointAt('[data-testid="escalation"]', 0.3, 0.35, 700);
          await cap(cur, 'Escalade', 'Avant de conclure, le Juriste (Sonnet) a <b>escaladé vers l\'associé·e senior (Opus)</b>, qui confirme la qualification.');
          await sleep(4600);
        }
        await wide(); await sleep(600);
      },
    },
    {
      id: 'esc', when: async () => (await exists('[data-agent="senior"]')) && !(await exists('[data-testid="vote-card"]')), run: async () => {
        await sleep(1400); // let the card finish its pop-in before measuring it
        await cap(cur, 'Escalade', 'Haut risque en vue : le Juriste (Sonnet) <b>escalade vers l\'associé·e senior (Opus)</b>.');
        await focus('[data-agent="aiact"],[data-agent="senior"]', { all: true, fill: 0.75, max: 1.8 });
        await sleep(1300);
        await fx('spot', '[data-agent="senior"]');
        await pointAt('[data-agent="aiact"]', 0.5, 0.4, 900);
        await pointAt('[data-agent="senior"]', 0.5, 0.4, 900);
        await sleep(3300);
        await wide(); await sleep(600);
      },
    },
    {
      id: 'audit', when: () => exists('[data-testid="challenge"]'), run: async () => {
        await cap(cur, 'Contre-expertise', 'L\'<b>auditeur</b> relit les 4 analyses et <b>conteste</b> : la revue d\'associé, entre agents.');
        await page.evaluate(() => document.querySelector('[data-testid="challenge"]')?.scrollIntoView({ block: 'center' })).catch(() => {});
        await focus('[data-agent="auditor"]', { fill: 0.6, max: 1.8 });
        await sleep(1300);
        await fx('spot', '[data-agent="auditor"]');
        await pointAt('[data-agent="auditor"]', 0.5, 0.45, 1500);
        await fx('spot', null);
        await focus('[data-testid="challenge"]', { all: true, fill: 0.7, max: 2.0 });
        await sleep(1300);
        await fx('spot', '[data-testid="challenge"]', { all: true });
        await pointAt('[data-testid="challenge"]', 0.2, 0.5, 700);
        await cap(cur, 'Contre-expertise', 'Chaque contestation est tracée, puis <b>levée par une révision</b> du spécialiste concerné.');
        await sleep(3600);
        await wide(); await sleep(600);
      },
    },
    {
      id: 'mcp', when: () => attached('[data-testid="mcp-call"]'), run: async () => {
        await cap(cur, 'Serveur MCP', 'Les agents interrogent le <b>registre IA de la banque</b> : inventaire, décisions du comité, fournisseurs DORA.');
        await focus('[data-testid="tab-registry"]', { fill: 0.5, max: 1.7 });
        await sleep(1200);
        await click('[data-testid="tab-registry"]');
        await sleep(400);
        await focus('[data-testid="mcp-call"]', { all: true, fill: 0.85, max: 1.75 });
        await sleep(1300);
        await fx('spot', '[data-testid="mcp-call"]');
        await pointAt('[data-testid="mcp-call"]', 0.4, 0.3, 800);
        await sleep(3200);
        await fx('spot', null);
        await click('[data-testid="tab-channel"]');
        await cap(cur, 'Fil Slack', 'Le <b>Messager (Haiku)</b> poste l\'avancement dans <b>#comite-ia</b>.');
        await sleep(400);
        await focus('[data-testid="notify"]', { all: true, fill: 0.85, max: 1.75 });
        await sleep(3400);
        await wide(); await sleep(600);
      },
    },
    {
      id: 'voice', when: () => exists('[data-testid="skill-applied"]'), run: async () => {
        await focus('[data-testid="skill-applied"]', { fill: 0.25, max: 2.4 });
        await sleep(1200);
        await fx('spot', '[data-testid="skill-applied"]', { pad: 8 });
        await pointAt('[data-testid="skill-applied"]', 0.5, 0.6, 700);
        await cap(cur, 'Voix du cabinet', 'Le dossier est rédigé avec la skill <b>« voix Devoteam »</b> : clair, chiffré, orienté décision.');
        await sleep(3800);
        await wide(); await sleep(500);
      },
    },
    {
      id: 'deep', when: () => exists('[data-testid="deep-dive"]'), run: async () => {
        await page.evaluate(() => document.querySelector('[data-testid="deep-dive"]')?.scrollIntoView({ block: 'center' })).catch(() => {});
        await cap(cur, 'Boucle autonome', 'Le coordinateur se demande : <b>« quelle est l\'hypothèse la plus risquée ? »</b>, relance une enquête, puis décide de s\'arrêter.');
        await focus('[data-testid="deep-dive"]', { all: true, fill: 0.78, max: 1.9 });
        await sleep(1300);
        await fx('spot', '[data-testid="deep-dive"]', { all: true });
        await pointAt('[data-testid="deep-dive"]', 0.25, 0.3, 800);
        await sleep(4200);
        await wide(); await sleep(500);
      },
    },
    {
      id: 'mem', when: () => page.evaluate(() => Number(document.querySelector('[data-testid="memory-panel"]')?.getAttribute('data-learned') || 0) > 0).catch(() => false), run: async () => {
        await click('[data-testid="tab-memory"]');
        await cap(cur, 'Mémoire', 'L\'équipe <b>mémorise</b> les faits sur la banque et les <b>leçons anonymisées</b> du cabinet.');
        await sleep(400);
        await focus('[data-testid="memory-panel"]', { fill: 0.85, max: 1.6 });
        await sleep(1300);
        await fx('spot', '[data-testid="memory-op"]', { all: true });
        await sleep(3400);
        await wide(); await sleep(400);
      },
    },
  ];

  while (!(await exists('[data-testid="finale"]'))) {
    let ran = false;
    for (const s of shots) {
      if (done.has(s.id)) continue;
      if (await s.when()) { done.add(s.id); if (s.id !== 'flip') cur = String(++k).padStart(2, '0'); cue('shot', { note: s.id }); await s.run(); ran = true; break; }
    }
    if (!ran) await sleep(250);
  }
  console.log('skipped shots:', shots.filter((s) => !done.has(s.id)).map((s) => s.id).join(',') || 'none');

  // ===== Finale =====
  await fx('spot', null); await fx('wide');
  cue('chime'); cue('music', { section: 'resolve' });
  await sleep(900);
  await cap('✓', 'Dossier prêt', '<b>GO sous conditions</b>, haut risque : écarts, feuille de route chiffrée, et des <b>signatures humaines</b>.');
  await focus('[data-testid="finale"]', { fill: 0.92, max: 1.25 });
  await sleep(2600);
  await click('[data-testid="download-docx"]');
  await sleep(900);
  await click('[data-testid="download-pptx"]');
  await sleep(2200);
  await fx('wide');

  // ===== 4. Deliverables =====
  await scene(scenes.deliverables(), scenes.DELIV_MS, 'calm');

  // ===== 5. Copilote: memory =====
  await scene(scenes.act(2, 'L\'équipe se souvient', 'Deuxième projet de la banque : le Copilote Conseiller.'), scenes.ACT_MS, 'build');
  await page.goto(`${BASE}/?case=copilot&engine=replay&speed=${SPEED_CP}&autostart=1`, { waitUntil: 'domcontentloaded' });
  cue('music', { section: 'war' });
  await page.getByTestId('war-room').waitFor({ timeout: 20000 });
  await fx('badge', `War Room · rejeu ×${String(SPEED_CP).replace('.', ',')}`);
  await page.getByTestId('memory-recalled').first().waitFor({ state: 'attached', timeout: 60000 }).catch(() => {});
  await sleep(600);
  cur = String(++k).padStart(2, '0');
  await click('[data-testid="tab-memory"]');
  await cap(cur, 'Mémoire', 'Hébergement validé, fournisseur LLM au registre DORA : <b>l\'équipe ne refait pas le travail</b>.');
  await sleep(400);
  await focus('[data-testid="memory-panel"]', { fill: 0.85, max: 1.6 });
  await sleep(1300);
  await fx('spot', '[data-testid="memory-recalled"]', { all: true });
  await pointAt('[data-testid="memory-recalled"]', 0.3, 0.3, 900);
  await sleep(3800);
  await cap(cur, 'Mémoire du cabinet', 'Les leçons tirées chez d\'autres clients, <b>anonymisées</b>, profitent à chaque nouveau dossier.');
  await sleep(3600);
  await wide();
  await page.getByTestId('finale').waitFor({ state: 'visible', timeout: 300000 });
  cue('chime');
  await sleep(700);
  await cap('✓', 'Deux fois plus vite', 'Verdict <b>GO</b> : l\'équipe est partie de ce qu\'elle savait déjà.');
  await focus('[data-testid="finale"]', { fill: 0.92, max: 1.25 });
  await sleep(1300);
  if (await exists('[data-testid="finale-recalled"]')) { await fx('spot', '[data-testid="finale-recalled"]'); await pointAt('[data-testid="finale-recalled"]', 0.3, 0.5, 600); }
  await sleep(4200);

  // ===== 6. Outro =====
  await scene('<html></html>', 10, null);
  cue('music', { section: 'outro' });
  setTimeout(() => cue('impact', { note: 'number' }), 1900);
  setTimeout(() => cue('impact', { note: 'logo', soft: true }), 9900);
  await page.setContent(scenes.outro(), { waitUntil: 'networkidle' });
  await sleep(scenes.OUTRO_MS);
  cue('end');

  const video = page.video();
  await ctx.close(); await browser.close();
  fs.writeFileSync(path.join(__dirname, 'cues.json'), JSON.stringify(cues, null, 1));
  console.log('VIDEO', await video.path());
})();
