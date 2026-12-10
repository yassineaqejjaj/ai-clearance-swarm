#!/usr/bin/env node
/**
 * End-to-end check of the stage demo, on the production build, with the replay engine (no API key).
 *
 *   npm run build && npm run test:e2e
 *
 * 1. Starts `next start` on E2E_PORT (default 3123) and waits until /api/run answers.
 * 2. Lobby screenshot, then CreditSense at speed 8: screenshots mid-run, right after the verdict flip
 *    and at the finale; asserts "GO sous conditions" / "Haut risque" and at least 4 challenges.
 * 3. Downloads the Word dossier and checks it is a zip holding word/document.xml with "CreditSense".
 * 4. Runs Copilote in the same browser (same localStorage): asserts the memory recall and a GO verdict.
 *
 * Exits non-zero on any failure; the server is always killed. Screenshots go to E2E_SHOTS_DIR.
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
const SHOTS = process.env.E2E_SHOTS_DIR || "/tmp/claude-0/s/638402053366/scratchpad/shots";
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

async function shot(page, name) {
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file });
  log(`shot ${file}`);
  return file;
}

async function waitForFinale(page) {
  const finale = page.getByTestId("finale");
  await finale.waitFor({ state: "visible", timeout: RUN_TIMEOUT });
  return finale;
}

async function runCreditSense(page, downloadsDir) {
  // Lobby first, without autostart.
  await page.goto(`${BASE}/?case=creditsense&engine=replay`, { waitUntil: "networkidle" });
  await page.getByTestId("lobby").waitFor({ state: "visible" });
  await page.getByTestId("launch").waitFor({ state: "visible" });
  await shot(page, "01-lobby");

  const started = Date.now();
  await page.goto(`${BASE}/?case=creditsense&autostart=1&speed=${SPEED}&engine=replay`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("war-room").waitFor({ state: "visible", timeout: 15_000 });

  // ~40 % of a ~128 s recording at the chosen speed.
  const midAt = started + (128_000 / SPEED) * 0.4;
  await page.waitForTimeout(Math.max(0, midAt - Date.now()));
  await shot(page, "02-mid-run");

  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid="verdict-banner"]')?.getAttribute("data-flips") ?? 0) >= 1,
    undefined,
    { timeout: RUN_TIMEOUT },
  );
  await page.waitForTimeout(400); // let the flash animation start
  await shot(page, "03-after-flip");

  const finale = await waitForFinale(page);
  await page.waitForTimeout(600); // pop-in animation
  await shot(page, "04-finale");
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
  const learned = Number((await page.getByTestId("memory-panel").getAttribute("data-learned")) ?? 0);
  assert(learned >= 1, `memory curator learned facts (got ${learned})`);

  // Word export.
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    finale.getByTestId("download-docx").click(),
  ]);
  const suggested = download.suggestedFilename();
  const target = path.join(downloadsDir, suggested || "dossier.docx");
  await download.saveAs(target);
  log(`downloaded ${target}`);
  assert(/\.docx$/.test(suggested), `download is a .docx (${suggested})`);
  const buffer = readFileSync(target);
  assert(buffer.readUInt32LE(0) === 0x04034b50, "download is a zip archive");
  const { names, content } = readZipEntry(buffer, "word/document.xml");
  assert(content !== null, `zip contains word/document.xml (found after ${names.length} entr${names.length > 1 ? "ies" : "y"})`);
  assert(content.includes("CreditSense"), 'word/document.xml mentions "CreditSense"');
}

async function runCopilot(page) {
  const started = Date.now();
  await page.goto(`${BASE}/?case=copilot&autostart=1&speed=${SPEED}&engine=replay`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("war-room").waitFor({ state: "visible", timeout: 15_000 });
  await page.getByTestId("memory-recalled").first().waitFor({ state: "visible", timeout: 20_000 });
  const recalled = await page.getByTestId("memory-recalled").count();
  assert(recalled >= 1, `memory recalled from CreditSense (${recalled} item(s) shown as réutilisé)`);
  await shot(page, "05-copilot-memory");

  const finale = await waitForFinale(page);
  await page.waitForTimeout(600);
  await shot(page, "06-copilot-finale");
  log(`Copilote finished in ${((Date.now() - started) / 1000).toFixed(1)} s at speed ${SPEED}`);
  assert((await finale.getAttribute("data-verdict")) === "GO", "Copilote verdict is GO");
  assert((await page.getByTestId("verdict-banner").getAttribute("data-verdict")) === "GO", "live verdict banner is GO");
  const sources = await page.getByTestId("memory-recalled").allTextContents();
  assert(sources.some((t) => /CreditSense/i.test(t)), "recalled facts come from the CreditSense run");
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
