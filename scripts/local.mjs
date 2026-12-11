#!/usr/bin/env node
/**
 * Runs AI Clearance on this machine, with every piece wired:
 *
 *   npm run local             app on http://localhost:3000, replay + direct + managed engines,
 *                             registre-ia MCP served at /api/mcp (the direct engine queries it in-process)
 *   npm run local -- --public same, plus a Cloudflare quick tunnel (https://<random>.trycloudflare.com)
 *                             so Claude Managed Agents can reach the MCP registry; re-runs setup:managed
 *                             to attach it (bearer token stored in a vault), then serves the app
 *
 * Options: --port <n> (default 3000), --dev (next dev instead of a production build), --rebuild.
 *
 * State lives in .env.local (git-ignored): ANTHROPIC_API_KEY is the only line you write yourself;
 * the script adds CLEARANCE_ACCESS_CODE, CLEARANCE_MCP_TOKEN and the MANAGED_* ids it gets from setup.
 * Nothing is ever printed of ANTHROPIC_API_KEY or CLEARANCE_MCP_TOKEN.
 */

import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = path.join(ROOT, ".env.local");
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(option("port", process.env.PORT || 3000));
const PUBLIC = flag("public");
const DEV = flag("dev");

const say = (msg) => console.log(`\x1b[38;2;248;72;94m▍\x1b[0m ${msg}`);
const fail = (msg) => {
  console.error(`\x1b[31m✗\x1b[0m ${msg}`);
  process.exit(1);
};

// --- .env.local --------------------------------------------------------------------------------

function readEnvFile() {
  const out = new Map();
  if (!existsSync(ENV_FILE)) return out;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out.set(m[1], v);
  }
  return out;
}

function writeEnvFile(env) {
  const header = "# AI Clearance, local configuration (git-ignored). Written by scripts/local.mjs.\n";
  const body = [...env].map(([k, v]) => `${k}=${/[\s#"'{}]/.test(v) ? `'${v}'` : v}`).join("\n");
  writeFileSync(ENV_FILE, `${header}${body}\n`, { mode: 0o600 });
}

const env = readEnvFile();
for (const [k, v] of env) if (process.env[k] === undefined) process.env[k] = v;
const set = (k, v) => {
  env.set(k, v);
  process.env[k] = v;
};

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
if (!hasKey) {
  say("Pas de ANTHROPIC_API_KEY dans .env.local : seul le moteur « replay » sera disponible.");
  say("Ajoute la ligne ANTHROPIC_API_KEY=sk-ant-... dans .env.local puis relance pour les moteurs live.");
}

if (!env.get("CLEARANCE_ACCESS_CODE")) {
  const words = ["comite", "annexe", "verdict", "swarm", "audit", "agents"];
  set("CLEARANCE_ACCESS_CODE", `local-${words[randomInt(words.length)]}-${randomInt(1000, 9999)}`);
}
if (!env.get("CLEARANCE_MCP_TOKEN")) set("CLEARANCE_MCP_TOKEN", randomBytes(32).toString("base64url"));
writeEnvFile(env);

// --- Helpers -----------------------------------------------------------------------------------

function run(cmd, cmdArgs, extraEnv = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...extraEnv }, encoding: "utf8" });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function setupManaged() {
  say(PUBLIC ? "Provisionnement Managed Agents avec le registre MCP public…" : "Provisionnement Managed Agents…");
  const r = run(process.execPath, ["--no-warnings", "--experimental-strip-types", "scripts/setup-managed.ts"]);
  const lines = r.out.split("\n");
  for (const line of lines) {
    if (/^(Agent|Environnement|Coffre|Skill|Magasin|Registre|Jeton)/.test(line)) console.log(`  ${line}`);
  }
  if (r.code !== 0) fail(`setup:managed a échoué :\n${r.out.split("\n").slice(-8).join("\n")}`);
  for (const line of lines) {
    const m = /^(MANAGED_[A-Z_]+)=(.+)$/.exec(line.trim());
    if (m) set(m[1], m[2]);
  }
  writeEnvFile(env);
}

/** Starts `cloudflared tunnel --url`, resolves the public https URL it prints. */
function startTunnel() {
  const probe = spawnSync("cloudflared", ["--version"], { encoding: "utf8" });
  if (probe.error) {
    fail(
      "cloudflared est introuvable. Installe-le (macOS : brew install cloudflared ; Windows : winget install Cloudflare.cloudflared ;\n" +
        "  Linux : https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) puis relance.",
    );
  }
  say("Ouverture du tunnel Cloudflare…");
  const child = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://localhost:${PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("le tunnel n'a pas donné d'URL en 45 s")), 45_000);
    const onData = (chunk) => {
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(chunk));
      if (m) {
        clearTimeout(timer);
        resolve({ url: m[0], child });
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => reject(new Error(`cloudflared s'est arrêté (code ${code})`)));
  });
}

// --- Main --------------------------------------------------------------------------------------

const children = [];
const stopAll = () => {
  for (const c of children) if (!c.killed) c.kill("SIGTERM");
};
process.on("SIGINT", () => {
  stopAll();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopAll();
  process.exit(0);
});

let publicUrl = null;
if (PUBLIC) {
  try {
    const tunnel = await startTunnel();
    children.push(tunnel.child);
    publicUrl = tunnel.url;
    set("CLEARANCE_PUBLIC_URL", publicUrl);
    say(`Tunnel ouvert : ${publicUrl}`);
  } catch (error) {
    fail(`Tunnel impossible : ${error.message}`);
  }
} else if (env.get("CLEARANCE_PUBLIC_URL")) {
  // A tunnel URL from an earlier --public run is dead now: detach the registry from the agents.
  env.delete("CLEARANCE_PUBLIC_URL");
  delete process.env.CLEARANCE_PUBLIC_URL;
  writeEnvFile(env);
  if (hasKey && env.get("MANAGED_COORDINATOR_ID")) setupManaged();
}

// Managed Agents: provision on first run, and on every --public run (the tunnel URL changes each time).
if (hasKey && (PUBLIC || !env.get("MANAGED_COORDINATOR_ID"))) setupManaged();

if (!DEV && (flag("rebuild") || !existsSync(path.join(ROOT, ".next", "BUILD_ID")))) {
  say("Build de production…");
  const b = spawnSync("npx", ["next", "build"], { cwd: ROOT, stdio: "inherit", env: process.env });
  if (b.status !== 0) fail("next build a échoué.");
}

const nextArgs = DEV ? ["next", "dev", "-p", String(PORT)] : ["next", "start", "-p", String(PORT)];
// Without a tunnel the app stays on this machine only.
if (!PUBLIC) nextArgs.push("-H", "127.0.0.1");
const app = spawn("npx", nextArgs, { cwd: ROOT, stdio: "inherit", env: process.env });
children.push(app);
app.on("exit", (code) => {
  stopAll();
  process.exit(code ?? 0);
});

const engines = ["replay", hasKey && "direct", hasKey && env.get("MANAGED_COORDINATOR_ID") && "managed"].filter(Boolean).join(", ");
setTimeout(() => {
  console.log("");
  say(`AI Clearance : http://localhost:${PORT}`);
  if (publicUrl) say(`Adresse publique : ${publicUrl}  (registre MCP : ${publicUrl}/api/mcp)`);
  say(`Moteurs : ${engines}`);
  say(`Registre MCP « registre-ia » : ${publicUrl ? "branché sur le moteur direct et sur Managed Agents" : "branché sur le moteur direct (Managed Agents : relance avec --public)"}`);
  if (hasKey) say(`Code d'accès des moteurs live : ${process.env.CLEARANCE_ACCESS_CODE}  (réglages ⚙ de l'app)`);
  console.log("");
}, DEV ? 4000 : 2500);
