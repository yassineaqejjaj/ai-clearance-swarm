/**
 * REPLAY engine: the zero-dependency, never-fails stage demo.
 *
 * Plays a pre-written recording (lib/replay/*) through the exact same RunEvent contract as the live
 * engines: parallel fan-out with concurrent streaming, tool lines, registry (MCP) calls, challenges,
 * the verdict flip, escalation, vote, dossier, deep dives, memory (both scopes) and the Messager's
 * channel lines. No network, no API key. Honours the abort signal, a speed multiplier and the presenter
 * toggles (RunRequest.options).
 *
 * The replay is NOT wrapped by lib/notify.ts: recordings script their own notify events.
 */

import { isAgentId, ROSTER } from "../agents";
import { findCase } from "../cases";
import { CABINET_FILE, organisationFile } from "../memory-tool";
import type { EngineContext, MemoryItem, RunEvent, RunOptions } from "../protocol";
import { COPILOT_RECORDING } from "../replay/copilot";
import { CREDITSENSE_RECORDING } from "../replay/creditsense";
import { NOTIFY_CHANNEL, type Recording, type ReplayContext, type ReplayStep } from "../replay/types";

const RECORDINGS: Record<string, Recording> = {
  [CREDITSENSE_RECORDING.caseId]: CREDITSENSE_RECORDING,
  [COPILOT_RECORDING.caseId]: COPILOT_RECORDING,
};

/** USD per million tokens, display only (same list prices as the direct engine's lead model). */
const PRICE_INPUT = 4;
const PRICE_OUTPUT = 20;
/** Share of output tokens attributed to streamed text; the rest comes from `usage` steps. */
const STREAM_OUTPUT_SHARE = 0.6;
const METRICS_EVERY_MS = 1_500;

const MIN_SPEED = 0.25;
const MAX_SPEED = 20;

/** Same bounds as the API (app/api/run/route.ts). */
const MAX_MEMORY_ITEMS = 40;
const MAX_KEY_CHARS = 100;
const MAX_FACT_CHARS = 400;
const MAX_SOURCE_CHARS = 200;
/** Time the Messager "writes" a line before it is posted (speed 1). */
const NOTIFY_WRITE_MS = 700;
/** Pause between the two memory "view" commands at the start of a run (speed 1). */
const MEMORY_VIEW_MS = 650;

class ReplayAborted extends Error {
  constructor() {
    super("Replay interrompu.");
    this.name = "ReplayAborted";
  }
}

function clampSpeed(speed: unknown): number {
  const n = typeof speed === "number" && Number.isFinite(speed) ? speed : 1;
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, n));
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ReplayAborted());
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ReplayAborted());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Small deterministic PRNG so a recording plays identically on every rehearsal. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Splits a text into chunks of 3-6 words, whitespace preserved, with the delay before each. */
function chunk(text: string, seed: string): { text: string; delayMs: number }[] {
  const rand = mulberry32(hash(seed));
  const words = text.match(/\s*\S+/g) ?? [];
  const trailing = text.slice(words.join("").length);
  const out: { text: string; delayMs: number }[] = [];
  let i = 0;
  let prev = "";
  while (i < words.length) {
    const size = 3 + Math.floor(rand() * 4);
    const piece = words.slice(i, i + size).join("");
    i += size;
    // A real stream breathes: longer pauses before a new line, short ones after a sentence.
    const pause = /^[^\S\n]*\n/.test(piece) ? 120 + rand() * 180 : /[.:;]$/.test(prev) ? 40 + rand() * 60 : 0;
    out.push({ text: piece, delayMs: 25 + rand() * 15 + pause });
    prev = piece;
  }
  if (trailing) out.push({ text: trailing, delayMs: 25 });
  return out;
}

function headlineOf(text: string): string {
  const matches = [...text.matchAll(/^\s*\*\*Conclusion\s*:\*\*\s*(.+)$/gm)];
  const line = matches.at(-1)?.[1] ?? text.split("\n").find((l) => l.trim()) ?? "";
  const flat = line.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return flat.length <= 220 ? flat : `${flat.slice(0, 219).trimEnd()}…`;
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Defensive copy of the browser's memory: well-formed items only, bounded, scope always set. */
function validMemory(items: unknown): MemoryItem[] {
  if (!Array.isArray(items)) return [];
  const out: MemoryItem[] = [];
  for (const raw of items) {
    if (out.length >= MAX_MEMORY_ITEMS) break;
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    const key = clip(m.key, MAX_KEY_CHARS);
    const fact = clip(m.fact, MAX_FACT_CHARS);
    const source = clip(m.source, MAX_SOURCE_CHARS);
    if (!key || !fact || !source || !isAgentId(m.agent)) continue;
    out.push({ key, fact, source, agent: m.agent, scope: m.scope === "cabinet" ? "cabinet" : "organisation" });
  }
  return out;
}

function resolveOptions(options: RunOptions | undefined): Required<RunOptions> {
  const o: RunOptions = options && typeof options === "object" ? options : {};
  return {
    firmVoice: o.firmVoice !== false,
    vote: o.vote !== false,
    deepDive: o.deepDive !== false,
    escalation: o.escalation !== false,
  };
}

const ALL_ON: Required<RunOptions> = { firmVoice: true, vote: true, deepDive: true, escalation: true };

function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}

/** Sums the weights the run will actually play (branches resolved), to normalise usage. */
function measure(steps: ReplayStep[], ctx: ReplayContext, acc = { input: 0, output: 0, chars: 0 }) {
  for (const step of steps) {
    if (step.kind === "usage") {
      acc.input += step.input;
      acc.output += step.output ?? 0;
    } else if (step.kind === "stream") acc.chars += step.text.length;
    else if (step.kind === "parallel") for (const t of step.tracks) measure(t, ctx, acc);
    else if (step.kind === "branch") measure(hasOrganisationMemory(ctx) ? step.withMemory : step.withoutMemory, ctx, acc);
    else if (step.kind === "dynamic") measure(step.build(ctx), ctx, acc);
  }
  return acc;
}

function hasOrganisationMemory(ctx: ReplayContext): boolean {
  return ctx.memory.some((m) => m.scope !== "cabinet");
}

export async function runReplay(ctx: EngineContext): Promise<void> {
  const { request, signal, runId } = ctx;
  const startedAt = Date.now();
  let finished = false;
  // Never emit after the run is over (a straggling timer or a late abort must stay silent).
  const emit = (event: RunEvent) => {
    if (!finished) ctx.emit(event);
  };

  const recording = RECORDINGS[request.caseId];
  const kase = findCase(request.caseId);
  if (!recording || !kase) {
    emit({
      type: "run.error",
      message:
        "Aucun enregistrement de démonstration pour ce cas. Une fiche personnalisée nécessite un moteur live (clé API Anthropic).",
      recoverable: false,
    });
    return;
  }

  const speed = clampSpeed(request.speed);
  const memory = validMemory(request.memory);
  const runCtx: ReplayContext = { memory, options: resolveOptions(request.options) };
  const orgFile = organisationFile(kase.organisation);

  // Usage simulation ---------------------------------------------------------------------------
  // The recording's totals describe a full run (every option on); a run with stages switched off
  // ends proportionally lower.
  const plan = measure(recording.steps, runCtx);
  const full = measure(recording.steps, { ...runCtx, options: ALL_ON });
  const ratio = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : 1);
  const share = plan.output > 0 ? STREAM_OUTPUT_SHARE : 1;
  const totalIn = recording.totals.inputTokens * ratio(plan.input, full.input);
  const totalOut =
    recording.totals.outputTokens * (share * ratio(plan.chars, full.chars) + (1 - share) * ratio(plan.output, full.output));

  const used = { input: 0, output: 0, chars: 0 };
  const metrics = (final = false): RunEvent => {
    const inFrac = final ? 1 : plan.input > 0 ? used.input / plan.input : 1;
    const streamFrac = final ? 1 : plan.chars > 0 ? used.chars / plan.chars : 1;
    const outFrac = final ? 1 : plan.output > 0 ? used.output / plan.output : 1;
    const inputTokens = Math.round(totalIn * inFrac);
    const outputTokens = Math.round(totalOut * (share * streamFrac + (1 - share) * outFrac));
    const costUsd = Math.round(((inputTokens * PRICE_INPUT + outputTokens * PRICE_OUTPUT) / 1e6) * 10_000) / 10_000;
    return { type: "metrics", elapsedMs: Date.now() - startedAt, inputTokens, outputTokens, costUsd };
  };

  // Player -------------------------------------------------------------------------------------
  const streamed = new Map<string, string>();
  let streamCounter = 0;
  const pause = (ms: number) => sleep(ms / speed, signal);

  // The Messager's lines are delivered in order, beside the run (never blocking a track).
  let notifyQueue: Promise<void> = Promise.resolve();
  const postLine = (text: string) => {
    notifyQueue = notifyQueue.then(async () => {
      emit({ type: "agent.status", agent: "messenger", status: "working", note: "Rédige la ligne d'avancement" });
      await pause(NOTIFY_WRITE_MS);
      emit({ type: "notify", channel: NOTIFY_CHANNEL, text, delivered: false });
      emit({ type: "agent.status", agent: "messenger", status: "waiting" });
    });
    // Marks every link as handled: an abort must never surface as an unhandled rejection.
    notifyQueue.catch(() => undefined);
  };

  const recallMemory = async (extraLog?: string) => {
    emit({ type: "memory.tool", agent: "coordinator", command: "view", path: orgFile });
    await pause(MEMORY_VIEW_MS);
    emit({ type: "memory.tool", agent: "coordinator", command: "view", path: CABINET_FILE });
    await pause(MEMORY_VIEW_MS);
    if (!memory.length) {
      emit({
        type: "log",
        level: "info",
        message: `Mémoire vide : premier dossier instruit pour ${kase.organisation}, aucune leçon du cabinet.`,
        agent: "coordinator",
      });
      return;
    }
    const cabinet = memory.filter((m) => m.scope === "cabinet").length;
    const org = memory.length - cabinet;
    emit({ type: "memory.recalled", items: memory });
    emit({
      type: "log",
      level: "info",
      message: `L'équipe se souvient : ${plural(org, "fait")} sur ${kase.organisation}, ${plural(
        cabinet,
        "leçon",
      )} du cabinet.`,
      agent: "coordinator",
    });
    if (extraLog && org > 0) emit({ type: "log", level: "info", message: extraLog });
  };

  const play = async (steps: ReplayStep[]): Promise<void> => {
    for (const step of steps) {
      if (signal.aborted) throw new ReplayAborted();
      switch (step.kind) {
        case "emit":
          emit(step.event);
          break;
        case "wait":
          await pause(step.ms);
          break;
        case "usage":
          used.input += step.input;
          used.output += step.output ?? 0;
          break;
        case "stream": {
          const seed = `${recording.caseId}:${step.agent}:${streamCounter++}`;
          for (const piece of chunk(step.text, seed)) {
            await pause(piece.delayMs);
            emit({ type: "agent.delta", agent: step.agent, text: piece.text });
            streamed.set(step.agent, (streamed.get(step.agent) ?? "") + piece.text);
            used.chars += piece.text.length;
          }
          break;
        }
        case "output": {
          const text = (streamed.get(step.agent) ?? "").trim();
          emit({ type: "agent.output", agent: step.agent, text, headline: step.headline ?? headlineOf(text) });
          break;
        }
        case "parallel":
          await Promise.all(step.tracks.map((track) => play(track)));
          break;
        case "recall":
          await recallMemory(step.extraLog);
          break;
        case "branch":
          await play(hasOrganisationMemory(runCtx) ? step.withMemory : step.withoutMemory);
          break;
        case "dynamic":
          await play(step.build(runCtx));
          break;
        case "notify":
          postLine(step.text);
          break;
      }
    }
  };

  emit({
    type: "run.started",
    runId,
    engine: "replay",
    caseId: kase.id,
    caseTitle: kase.title,
    organisation: kase.organisation,
    // Same roster as the live engines: the Messager follows every run, the senior joins on escalation.
    roster: [...ROSTER, "messenger"],
    startedAt,
  });

  const ticker = setInterval(() => emit(metrics()), METRICS_EVERY_MS / speed);
  try {
    await play(recording.steps);
    await notifyQueue;
    emit({ type: "agent.status", agent: "messenger", status: "done" });
    emit(metrics(true));
    emit({ type: "run.completed", elapsedMs: Date.now() - startedAt });
  } catch (error) {
    // Aborted by the client (stop button, closed tab): end silently, nobody is listening.
    if (error instanceof ReplayAborted || signal.aborted) return;
    emit({
      type: "run.error",
      message: `Le replay s'est interrompu : ${error instanceof Error ? error.message : String(error)}`,
      recoverable: true,
    });
  } finally {
    clearInterval(ticker);
    finished = true;
  }
}
