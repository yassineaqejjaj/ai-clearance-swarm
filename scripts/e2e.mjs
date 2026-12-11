#!/usr/bin/env node
/**
 * End-to-end check of the stage demo, on the production build, with the replay engine (no API key).
 *
 *   npm run build && npm run test:e2e
 *
 * 1. Starts `next start` on E2E_PORT (default 3123) and waits until /api/run answers.
 * 2. Lobby screenshot (memory reset), then CreditSense at E2E_SPEED (default 8) with every stretch goal on:
 *    asserts the MCP registry calls, the #comite-ia notifications, the escalation to the senior partner,
 *    the vote card with 3 ballots, the Devoteam voice, the deep dives, the flip to "Haut risque", the finale.
 * 3. Downloads the Word dossier (zip, word/document.xml with "CreditSense" and "Ce que cela signifie pour
 *    vous") and the executive deck (zip with ppt/slides/slide5.xml).
 * 4. Runs Copilote in the same browser (same localStorage): asserts organisation + cabinet memory recall, GO.
 * 5. Runs CreditSense with &voice=0&vote=0: asserts no vote card and no Devoteam voice.
 *
 * Exits non-zero on any failure; the server is always killed. Screenshots go to E2E_SHOTS_DIR as e2e-*.png.
 * Playwright is resolved from the project first, then from the global npm root (no dependency added).
 */

import { spawn, execSync } from "node:child_process";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_PORT || 3123);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS_DIR || "/tmp/claude-0/s/638402053366/scratchpad/shots2";
const SPEED = Number(process.env.E2E_SPEED || 8);
const RUN_TIMEOUT = 120_000;

function log(message) {
  process.stdout.write(`[e2e] ${message}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
  log(`ok  ${message}`);
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright");
  } catch {
    const globalRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    return require(path.join(globalRoot, "playwright"));
  }
}

// --- Server ------------------------------------------------------------------------------------

function startServer() {
  if (!existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
    throw new Error("No production build found: run `npm run build` first.");
  }
  const child = spawn("npx", ["next", "start", "-p", String(PORT)], {
    cwd: ROOT,
    detached: true, // own process group, so the whole tree can be killed
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "production" },
  });
  let output = "";
  const keep = (chunk) => {
    output = (output + chunk.toString()).slice(-4000);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  return { child, output: () => output };
}

function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  try {
    process.kill(-server.child.pid, "SIGTERM");
  } catch {
    try {
      server.child.kill("SIGTERM");
    } catch {
      // already gone
    }
  }
}

async function waitForServer(server, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) throw new Error(`next start exited early:\n${server.output()}`);
    try {
      const res = await fetch(`${BASE}/api/run`, { cache: "no-store" });
      if (res.ok) return (await res.json()) ?? {};
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server not ready after ${timeoutMs} ms:\n${server.output()}`);
}

// --- Zip (minimal reader: central directory + deflate/store) ---------------------------------

function readZipEntry(buffer, name) {
  const EOCD = 0x06054b50;
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i--) {
    if (buffer.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file (no end-of-central-directory record).");
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Corrupt zip central directory.");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const entryName = buffer.toString("utf8", offset + 46, offset + 46 + nameLen);
    names.push(entryName);
    if (entryName === name) {
      const localNameLen = buffer.readUInt16LE(localOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLen + localExtraLen;
      const data = buffer.subarray(start, start + compressedSize);
      if (method === 0) return { names, content: data.toString("utf8") };
      if (method === 8) return { names, content: inflateRawSync(data).toString("utf8") };
      throw new Error(`Unsupported zip compression method ${method}.`);
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return { names, content: null };
}

// --- Scenario ----------------------------------------------------------------------------------

/** Approximate length of the CreditSense recording at speed 1 with every option on. */
const CREDITSENSE_MS = 146_000;

async function shot(page, name) {
  const file = path.join(SHOTS, `e2e-${name}.png`);
  await page.screenshot({ path: file });
  log(`shot ${file}`);
  return file;
}

async function waitForFinale(page) {
  const finale = page.getByTestId("finale");
  await finale.waitFor({ state: "visible", timeout: RUN_TIMEOUT });
  return finale;
}

/** Waits until at least `min` elements with this test id exist in the DOM (hidden tab panels included). */
async function waitForCount(page, testId, min = 1, timeout = RUN_TIMEOUT) {
  await page.waitForFunction(
    ([id, n]) => document.querySelectorAll(`[data-testid="${id}"]`).length >= n,
    [testId, min],
    { timeout },
  );
  return page.getByTestId(testId).count();
}

/** Records, in the page, whether an element with one of these test ids ever appeared (survives unmounts). */
async function watchTestIds(page, ids) {
  await page.addInitScript((watched) => {
    const seen = {};
    window.__e2eSeen = seen;
    const scan = () => {
      for (const id of watched) if (!seen[id] && document.querySelector(`[data-testid="${id}"]`)) seen[id] = true;
    };
    const start = () => {
      scan();
      new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  }, ids);
}

async function seenTestIds(page) {
  return page.evaluate(() => ({ ...(window.__e2eSeen ?? {}) }));
}

async function download(page, finale, testId, downloadsDir, fallbackName) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    finale.getByTestId(testId).click(),
  ]);
  const suggested = file.suggestedFilename();
  const target = path.join(downloadsDir, suggested || fallbackName);
  await file.saveAs(target);
  log(`downloaded ${target}`);
  const buffer = readFileSync(target);
  assert(buffer.readUInt32LE(0) === 0x04034b50, `${suggested} is a zip archive`);
  return { suggested, buffer };
}

async function runCreditSense(page, downloadsDir) {
  // Lobby first, without autostart, from a clean memory (both scopes).
  await page.goto(`${BASE}/?case=creditsense&engine=replay`, { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("lobby").waitFor({ state: "visible" });
  await page.getByTestId("launch").waitFor({ state: "visible" });
  await shot(page, "lobby");

  const started = Date.now();
  await page.goto(`${BASE}/?case=creditsense&autostart=1&speed=${SPEED}&engine=replay`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("war-room").waitFor({ state: "visible", timeout: 15_000 });

  // Key moments, watched concurrently (their order depends on the recording): each one screenshots once.
  const escalationShot = page
    .getByTestId("escalation")
    .first()
    .waitFor({ state: "visible", timeout: RUN_TIMEOUT })
    .then(() => page.waitForTimeout(300))
    .then(() => shot(page, "escalation"));
  const voteShot = (async () => {
    await page.getByTestId("vote-card").waitFor({ state: "visible", timeout: RUN_TIMEOUT });
    // Ballots are revealed one by one (at least 0.7 s apart), then the result.
    const ballots = await waitForCount(page, "vote-ballot", 3, 30_000);
    await page.getByTestId("vote-result").first().waitFor({ state: "visible", timeout: 30_000 });
    await shot(page, "vote");
    return ballots;
  })();
  const flipShot = page
    .waitForFunction(
      () => Number(document.querySelector('[data-testid="verdict-banner"]')?.getAttribute("data-flips") ?? 0) >= 1,
      undefined,
      { timeout: RUN_TIMEOUT },
    )
    .then(() => page.waitForTimeout(400)) // let the flash animation start
    .then(() => shot(page, "flip"));
  // Keep the watchers from turning into unhandled rejections if an earlier step throws.
  for (const p of [escalationShot, voteShot, flipShot]) p.catch(() => {});

  // ~40 % of the recording at the chosen speed.
  const midAt = started + (CREDITSENSE_MS / SPEED) * 0.4;
  await page.waitForTimeout(Math.max(0, midAt - Date.now()));
  await shot(page, "mid-run");

  const mcpCalls = await waitForCount(page, "mcp-call");
  assert(mcpCalls >= 1, `MCP registry calls shown (${mcpCalls})`);
  const notifications = await waitForCount(page, "notify");
  assert(notifications >= 1, `#comite-ia notifications shown (${notifications})`);

  await escalationShot;
  assert(true, "escalation to the senior partner shown");
  await flipShot;
  assert(true, "verdict flip shown");
  const ballots = await voteShot;
  assert(ballots === 3, `vote card shows 3 ballots (got ${ballots})`);

  const finale = await waitForFinale(page);
  await page.waitForTimeout(600); // pop-in animation
  await shot(page, "finale");
  log(`CreditSense finished in ${((Date.now() - started) / 1000).toFixed(1)} s at speed ${SPEED}`);

  const banner = page.getByTestId("verdict-banner");
  assert((await banner.getAttribute("data-verdict")) === "GO_SOUS_CONDITIONS", "live verdict is GO_SOUS_CONDITIONS");
  assert((await banner.getAttribute("data-risk")) === "HAUT_RISQUE", "live risk class is HAUT_RISQUE");
  const bannerText = (await banner.textContent()) ?? "";
  assert(/sous conditions/i.test(bannerText), 'verdict banner shows "sous conditions"');
  assert(bannerText.includes("Haut risque"), 'verdict banner shows "Haut risque"');
  const finaleText = (await finale.textContent()) ?? "";
  assert(/GO sous conditions/.test(finaleText) && finaleText.includes("Haut risque"), "finale shows GO sous conditions · Haut risque");
  const challenges = await page.getByTestId("challenge").count();
  assert(challenges >= 4, `at least 4 challenges visible (got ${challenges})`);
  const skill = await page.getByTestId("skill-applied").count();
  assert(skill >= 1, `Devoteam voice applied (skill-applied × ${skill})`);
  const deepDives = await waitForCount(page, "deep-dive", 1, 30_000);
  assert(deepDives >= 1, `deep dives shown (${deepDives})`);
  const learned = Number((await page.getByTestId("memory-panel").getAttribute("data-learned")) ?? 0);
  assert(learned >= 1, `memory curator learned facts (got ${learned})`);

  // Word export.
  const docx = await download(page, finale, "download-docx", downloadsDir, "dossier.docx");
  assert(/\.docx$/.test(docx.suggested), `download is a .docx (${docx.suggested})`);
  const { names, content } = readZipEntry(docx.buffer, "word/document.xml");
  assert(content !== null, `zip contains word/document.xml (found after ${names.length} entr${names.length > 1 ? "ies" : "y"})`);
  assert(content.includes("CreditSense"), 'word/document.xml mentions "CreditSense"');
  assert(content.includes("Ce que cela signifie pour vous"), 'word/document.xml has "Ce que cela signifie pour vous"');

  // Executive deck.
  const pptx = await download(page, finale, "download-pptx", downloadsDir, "deck.pptx");
  assert(/\.pptx$/.test(pptx.suggested), `download is a .pptx (${pptx.suggested})`);
  const slide5 = readZipEntry(pptx.buffer, "ppt/slides/slide5.xml");
  assert(slide5.content !== null, "deck zip contains ppt/slides/slide5.xml");
}

async function runCopilot(page) {
  const started = Date.now();
  await page.goto(`${BASE}/?case=copilot&autostart=1&speed=${SPEED}&engine=replay`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("war-room").waitFor({ state: "visible", timeout: 15_000 });
  await waitForCount(page, "memory-recalled", 1, 20_000);
  // Bring the memory panel forward (a manual click also pauses the auto-switching tabs).
  await page.getByTestId("tab-memory").click();
  const cabinet = page.getByTestId("memory-scope-cabinet");
  await cabinet.waitFor({ state: "visible", timeout: 10_000 });
  const cabinetRecalled = await cabinet.getByTestId("memory-recalled").count();
  assert(cabinetRecalled >= 1, `cabinet lessons recalled and visible (${cabinetRecalled})`);
  const recalled = await page.getByTestId("memory-recalled").count();
  assert(recalled > cabinetRecalled, `organisation facts recalled from CreditSense (${recalled - cabinetRecalled})`);
  await shot(page, "copilot");

  const finale = await waitForFinale(page);
  await page.waitForTimeout(600);
  await shot(page, "copilot-finale");
  log(`Copilote finished in ${((Date.now() - started) / 1000).toFixed(1)} s at speed ${SPEED}`);
  assert((await finale.getAttribute("data-verdict")) === "GO", "Copilote verdict is GO");
  assert((await page.getByTestId("verdict-banner").getAttribute("data-verdict")) === "GO", "live verdict banner is GO");
  const sources = await page.getByTestId("memory-recalled").allTextContents();
  assert(sources.some((t) => /CreditSense/i.test(t)), "recalled facts come from the CreditSense run");
}

async function runOptionsOff(context) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await watchTestIds(page, ["vote-card", "vote-ballot", "vote-summary", "skill-applied"]);
  const started = Date.now();
  await page.goto(`${BASE}/?case=creditsense&autostart=1&speed=${SPEED}&engine=replay&voice=0&vote=0`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByTestId("war-room").waitFor({ state: "visible", timeout: 15_000 });
  await waitForFinale(page);
  await page.waitForTimeout(600);
  await shot(page, "options-off-finale");
  log(`CreditSense (voice=0, vote=0) finished in ${((Date.now() - started) / 1000).toFixed(1)} s at speed ${SPEED}`);
  const seen = await seenTestIds(page);
  assert(!seen["vote-card"] && !seen["vote-ballot"] && !seen["vote-summary"], "no vote card with vote=0");
  assert(!seen["skill-applied"], "no Devoteam voice with voice=0");
  await page.close();
  return errors;
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const downloadsDir = path.join(SHOTS, "downloads");
  mkdirSync(downloadsDir, { recursive: true });

  const { chromium } = loadPlaywright();
  let server;
  let browser;
  try {
    log(`starting next on port ${PORT}`);
    server = startServer();
    activeServer = server;
    const info = await waitForServer(server);
    log(`server ready, engines: ${JSON.stringify(info.engines ?? [])}`);

    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, locale: "fr-FR" });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await runCreditSense(page, downloadsDir);
    await runCopilot(page);
    pageErrors.push(...(await runOptionsOff(context)));

    assert(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`);
    log("PASS");
  } finally {
    if (browser) await browser.close().catch(() => {});
    stopServer(server);
  }
}

let activeServer;
const onSignal = () => {
  stopServer(activeServer);
  process.exit(130);
};
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`[e2e] FAIL ${error instanceof Error ? error.stack || error.message : String(error)}\n`);
    process.exit(1);
  },
);
