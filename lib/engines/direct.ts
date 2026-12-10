/**
 * Direct engine: orchestrates the swarm in code with the Claude Messages API.
 *
 * Works with any Anthropic API key (no Managed Agents setup). The run follows the stage story:
 *   plan -> 4 specialists in parallel -> auditor challenge -> revisions -> dossier -> memory.
 * Every step emits RunEvents (lib/protocol.ts) so the War Room UI cannot tell it from the replay.
 *
 * Server-only module.
 */

import Anthropic from "@anthropic-ai/sdk";
import { AGENTS, ROSTER, SPECIALISTS, type AgentId } from "../agents";
import { CUSTOM_CASE_ID, findCase } from "../cases";
import {
  DOSSIER_JSON_SCHEMA,
  isDossier,
  type Dossier,
  type RiskClass,
  type Verdict,
} from "../dossier";
import type { Challenge, EngineContext, MemoryItem, RunEvent, Severity } from "../protocol";
import { loadSkill } from "../skills";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type BetaTextBlockParam = Anthropic.Beta.Messages.BetaTextBlockParam;
type Effort = "low" | "medium" | "high";
type JsonSchema = { [key: string]: unknown };

// ---------------------------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------------------------

const DEFAULT_MODEL = "claude-opus-5-5";
const BETAS = ["server-side-fallback-2026-07-01"];
const DELTA_FLUSH_MS = 80;
const VERDICT_MARKER = "VERDICT_PROVISOIRE";
const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
const MAX_CHALLENGES = 4;
const MAX_MEMORY_ITEMS = 6;

const MAX_TOKENS = {
  plan: 8_000,
  specialist: 24_000,
  auditor: 24_000,
  revision: 24_000,
  // Thinking counts toward max_tokens: the full dossier JSON plus high-effort thinking needs headroom.
  synthesis: 64_000,
  memory: 6_000,
} as const;

function modelFor(agent: AgentId): string {
  const env =
    AGENTS[agent].tier === "lead"
      ? process.env.CLEARANCE_MODEL_LEAD
      : process.env.CLEARANCE_MODEL_SPECIALIST;
  return env?.trim() || DEFAULT_MODEL;
}

/** USD per million tokens (input, output). Display only. */
const PRICES: { match: string; input: number; output: number }[] = [
  { match: "opus", input: 4, output: 20 },
  { match: "sonnet", input: 2, output: 10 },
  { match: "haiku", input: 0.1, output: 0.5 },
];

function priceFor(model: string): { input: number; output: number } {
  const id = model.toLowerCase();
  return PRICES.find((p) => id.includes(p.match)) ?? PRICES[0];
}

/** Cache reads are billed at 0.05x input on the 5.5 generation, 0.1x before. */
function cacheReadMultiplier(model: string): number {
  return /(opus|sonnet)-5-5/.test(model.toLowerCase()) ? 0.05 : 0.1;
}

const TODAY = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(
  new Date(),
);

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

class AgentError extends Error {
  constructor(
    readonly agent: AgentId,
    message: string,
    /** A refusal must not be retried with a reworded prompt. */
    readonly refusal = false,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

function describeError(error: unknown): string {
  if (error instanceof Anthropic.APIError) {
    // Status + server message only: never headers (they could carry credentials).
    return `API ${error.status ?? "?"} : ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("Analyse interrompue.");
}

// ---------------------------------------------------------------------------------------------
// Usage accumulator
// ---------------------------------------------------------------------------------------------

class UsageMeter {
  private input = 0;
  private output = 0;
  private cost = 0;

  add(message: BetaMessage): void {
    const u = message.usage;
    // With server-side fallbacks, top-level usage covers only the attempt that produced the message;
    // usage.iterations (when present) is the per-attempt source of truth.
    const parts =
      u.iterations && u.iterations.length > 0
        ? u.iterations.map((it) => ({ ...it, model: ("model" in it && it.model) || message.model }))
        : [{ ...u, model: message.model }];
    for (const part of parts) {
      const cacheWrite = part.cache_creation_input_tokens ?? 0;
      const cacheRead = part.cache_read_input_tokens ?? 0;
      this.input += part.input_tokens + cacheWrite + cacheRead;
      this.output += part.output_tokens;
      const price = priceFor(part.model);
      // Cache writes (5 min) cost 1.25x the input price.
      this.cost +=
        ((part.input_tokens + cacheWrite * 1.25 + cacheRead * cacheReadMultiplier(part.model)) * price.input +
          part.output_tokens * price.output) /
        1_000_000;
    }
  }

  event(startedAt: number): RunEvent {
    return {
      type: "metrics",
      elapsedMs: Date.now() - startedAt,
      inputTokens: this.input,
      outputTokens: this.output,
      costUsd: Math.round(this.cost * 10_000) / 10_000,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Throttled delta emitter
// ---------------------------------------------------------------------------------------------

/**
 * Batches streamed text into agent.delta events every ~80 ms. Optionally hides a trailing marker
 * line (VERDICT_PROVISOIRE) so the machine-readable line never flashes on stage.
 */
class DeltaEmitter {
  private full = "";
  private sent = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly emit: EngineContext["emit"],
    private readonly agent: AgentId,
    private readonly hideMarker: string | null,
  ) {}

  push(text: string): void {
    this.full += text;
    if (!this.timer) this.timer = setTimeout(() => this.flush(), DELTA_FLUSH_MS);
  }

  /** Emit what is safe to show. `final` releases any held-back tail that turned out not to be the marker. */
  flush(final = false): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const end = this.safeEnd(final);
    if (end > this.sent) {
      this.emit({ type: "agent.delta", agent: this.agent, text: this.full.slice(this.sent, end) });
      this.sent = end;
    }
  }

  close(): void {
    this.flush(true);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private safeEnd(final: boolean): number {
    if (!this.hideMarker) return this.full.length;
    // Hide only a marker that starts a line (the machine-readable line), the last one: an inline
    // mention such as « mon VERDICT_PROVISOIRE … était erroné » keeps streaming.
    const at = this.lastLineMarker();
    if (at >= 0) return at;
    if (final) return this.full.length;
    // Hold back the current line while it could still become the marker.
    const lineStart = this.full.lastIndexOf("\n") + 1;
    const tail = this.full.slice(lineStart).trimStart();
    if (tail.length > 0 && this.hideMarker.startsWith(tail)) return lineStart;
    return this.full.length;
  }

  private lastLineMarker(): number {
    if (!this.hideMarker) return -1;
    let found = -1;
    let from = 0;
    for (;;) {
      const at = this.full.indexOf(this.hideMarker, from);
      if (at < 0) return found;
      const lineStart = this.full.lastIndexOf("\n", at - 1) + 1;
      if (this.full.slice(lineStart, at).trim() === "") found = lineStart;
      from = at + this.hideMarker.length;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------------------------

interface CallOptions {
  agent: AgentId;
  system: BetaTextBlockParam[];
  messages: BetaMessageParam[];
  effort: Effort;
  maxTokens: number;
  model?: string;
}

class Caller {
  constructor(
    private readonly client: Anthropic,
    private readonly signal: AbortSignal,
    private readonly meter: UsageMeter,
  ) {}

  /** Streams one request; onText receives text deltas. Returns the final message after checks. */
  async stream(
    opts: CallOptions & { format?: JsonSchema; onText?: (text: string) => void },
  ): Promise<{ message: BetaMessage; text: string }> {
    const stream = this.client.beta.messages.stream(
      {
        model: opts.model ?? modelFor(opts.agent),
        max_tokens: opts.maxTokens,
        system: opts.system,
        messages: opts.messages,
        output_config: {
          effort: opts.effort,
          ...(opts.format ? { format: { type: "json_schema" as const, schema: opts.format } } : {}),
        },
        betas: BETAS,
        fallbacks: "default",
      },
      { signal: this.signal },
    );
    if (opts.onText) stream.on("text", opts.onText);
    const message = await stream.finalMessage();
    this.meter.add(message);

    if (message.stop_reason === "refusal") {
      throw new AgentError(opts.agent, `${AGENTS[opts.agent].name} : le modèle a refusé de répondre.`, true);
    }
    if (message.stop_reason === "max_tokens") {
      throw new AgentError(opts.agent, `${AGENTS[opts.agent].name} : réponse tronquée (limite de tokens atteinte).`);
    }
    const text = message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
    if (!text) throw new AgentError(opts.agent, `${AGENTS[opts.agent].name} : réponse vide.`);
    return { message, text };
  }

  /** Structured output (output_config.format json_schema), parsed and checked by `guard`. */
  async structured<T>(opts: CallOptions & { schema: JsonSchema; guard: (v: unknown) => v is T }): Promise<T> {
    const { text } = await this.stream({ ...opts, format: opts.schema });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AgentError(opts.agent, `${AGENTS[opts.agent].name} : JSON structuré illisible.`);
    }
    if (!opts.guard(parsed)) {
      throw new AgentError(opts.agent, `${AGENTS[opts.agent].name} : JSON structuré non conforme au schéma.`);
    }
    return parsed;
  }
}

// ---------------------------------------------------------------------------------------------
// Prompt building
// ---------------------------------------------------------------------------------------------

const COMMON_RULES = `Règles communes à toute l'équipe AI Clearance :
- Nous sommes le ${TODAY}. Tu travailles pour le comité de gouvernance IA de l'organisation, en français.
- Les données sont fictives ; aucune donnée client réelle n'est utilisée.
- Chaque constat cite sa référence précise (article, annexe, arrêt, référentiel).
- Calendrier AI Act : interdictions applicables depuis le 2 février 2025, obligations GPAI depuis le 2 août 2025 ;
  les obligations haut risque (annexe III) étaient prévues au 2 août 2026 mais la proposition « Digital Omnibus »
  (novembre 2025) proposait un report (au plus tard le 2 décembre 2027 pour l'annexe III) : indique de vérifier si ce
  report a été adopté et publié (à défaut, les obligations sont déjà applicables) plutôt que d'affirmer une date. RGPD et DORA (depuis le 17 janvier 2025) s'appliquent déjà.
- Tu ne décides pas à la place des humains : tu prépares une décision que le comité valide.
- Ne fabrique pas de faits absents de la fiche : signale-les comme points à vérifier.`;

function persona(agent: AgentId): string {
  const a = AGENTS[agent];
  return `Tu es « ${a.name} » (${a.role}) dans l'essaim AI Clearance de Devoteam.\nMission : ${a.description}`;
}

function memoryFor(agent: AgentId, memory: MemoryItem[]): MemoryItem[] {
  if (agent === "coordinator" || agent === "auditor") return memory;
  return memory.filter((m) => m.agent === agent || m.agent === "coordinator");
}

function memoryBlock(items: MemoryItem[]): string {
  if (items.length === 0) return "";
  const lines = items.map((m) => `- ${m.fact} (appris sur « ${m.source} »)`).join("\n");
  return `Mémoire de l'organisation (faits établis lors de projets précédents — réutilise-les, ne les ré-instruis pas, mais vérifie qu'ils restent vrais pour ce projet) :\n${lines}`;
}

/** System prompt: stable persona + skill block (cached), then the per-run memory block. */
async function systemFor(agent: AgentId, memory: MemoryItem[], extra = ""): Promise<BetaTextBlockParam[]> {
  let skill = "";
  try {
    skill = await loadSkill(agent);
  } catch {
    skill = "";
  }
  const stable = [persona(agent), COMMON_RULES, skill ? `# Ta skill (playbook de référence)\n\n${skill}` : "", extra]
    .filter(Boolean)
    .join("\n\n");
  const blocks: BetaTextBlockParam[] = [{ type: "text", text: stable, cache_control: { type: "ephemeral" } }];
  const mem = memoryBlock(memoryFor(agent, memory));
  if (mem) blocks.push({ type: "text", text: mem });
  return blocks;
}

function sheetBlock(c: ResolvedCase): BetaTextBlockParam {
  return {
    type: "text",
    text: `Organisation : ${c.organisation}\nProjet : ${c.title}\n\n<fiche_projet>\n${c.sheet}\n</fiche_projet>`,
    cache_control: { type: "ephemeral" },
  };
}

// ---------------------------------------------------------------------------------------------
// Text parsing
// ---------------------------------------------------------------------------------------------

const RISKS: RiskClass[] = ["INTERDIT", "HAUT_RISQUE", "RISQUE_LIMITE", "RISQUE_MINIMAL", "A_QUALIFIER"];

function stripVerdictLine(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trim().startsWith(VERDICT_MARKER))
    .join("\n")
    .trim();
}

function parseVerdictLine(text: string): { risk: RiskClass; role: string } | null {
  // The LAST occurrence wins: a revision may quote its previous verdict line before concluding.
  const match = [...text.matchAll(/VERDICT_PROVISOIRE\s*:\s*([A-Z_]+)\s*\|\s*([A-Z_]+)/g)].at(-1);
  if (!match) return null;
  const risk = match[1] as RiskClass;
  return RISKS.includes(risk) ? { risk, role: match[2] } : null;
}

function verdictFromRisk(risk: RiskClass): Verdict {
  if (risk === "INTERDIT") return "NO_GO";
  if (risk === "HAUT_RISQUE" || risk === "A_QUALIFIER") return "GO_SOUS_CONDITIONS";
  return "GO";
}

function headlineOf(text: string): string {
  const match = /^\s*\*\*Conclusion\s*:\*\*\s*(.+)$/m.exec(text);
  const line = match?.[1] ?? text.split("\n").find((l) => l.trim()) ?? "";
  return truncate(line.replace(/\*\*/g, "").trim(), 220);
}

function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// ---------------------------------------------------------------------------------------------
// Structured shapes and guards
// ---------------------------------------------------------------------------------------------

const str = { type: "string" } as const;
const specialistEnum = [...SPECIALISTS];

interface Plan {
  summary: string;
  briefs: { agent: AgentId; brief: string }[];
}

const PLAN_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "briefs"],
  properties: {
    summary: str,
    briefs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["agent", "brief"],
        properties: { agent: { type: "string", enum: specialistEnum }, brief: str },
      },
    },
  },
};

function isPlan(v: unknown): v is Plan {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.summary === "string" &&
    Array.isArray(p.briefs) &&
    p.briefs.every(
      (b: unknown) =>
        !!b &&
        typeof b === "object" &&
        SPECIALISTS.includes((b as { agent: AgentId }).agent) &&
        typeof (b as { brief: unknown }).brief === "string",
    )
  );
}

interface Audit {
  verdict: "VALIDE" | "A_REVOIR";
  summary: string;
  challenges: { target: AgentId; claim: string; issue: string; severity: Severity }[];
}

const SEVERITIES: Severity[] = ["bloquant", "majeur", "mineur"];

const AUDIT_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "challenges"],
  properties: {
    verdict: { type: "string", enum: ["VALIDE", "A_REVOIR"] },
    summary: str,
    challenges: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["target", "claim", "issue", "severity"],
        properties: {
          target: { type: "string", enum: specialistEnum },
          claim: str,
          issue: str,
          severity: { type: "string", enum: SEVERITIES },
        },
      },
    },
  },
};

function isAudit(v: unknown): v is Audit {
  if (!v || typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  return (
    (a.verdict === "VALIDE" || a.verdict === "A_REVOIR") &&
    typeof a.summary === "string" &&
    Array.isArray(a.challenges) &&
    a.challenges.every((c: unknown) => {
      if (!c || typeof c !== "object") return false;
      const x = c as Record<string, unknown>;
      return (
        SPECIALISTS.includes(x.target as AgentId) &&
        typeof x.claim === "string" &&
        typeof x.issue === "string" &&
        SEVERITIES.includes(x.severity as Severity)
      );
    })
  );
}

interface LearnedMemory {
  items: { key: string; fact: string; agent: AgentId }[];
}

const MEMORY_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "fact", "agent"],
        properties: { key: str, fact: str, agent: { type: "string", enum: [...ROSTER] } },
      },
    },
  },
};

function isLearnedMemory(v: unknown): v is LearnedMemory {
  if (!v || typeof v !== "object") return false;
  const items = (v as Record<string, unknown>).items;
  return (
    Array.isArray(items) &&
    items.every((i: unknown) => {
      if (!i || typeof i !== "object") return false;
      const x = i as Record<string, unknown>;
      return typeof x.key === "string" && typeof x.fact === "string" && ROSTER.includes(x.agent as AgentId);
    })
  );
}

// ---------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------

interface ResolvedCase {
  id: string;
  title: string;
  organisation: string;
  sheet: string;
}

function resolveCase(request: EngineContext["request"]): ResolvedCase {
  if (request.caseId === CUSTOM_CASE_ID) {
    const sheet = (request.customSheet ?? "").trim();
    if (!sheet) throw new Error("Fiche projet personnalisée manquante.");
    const heading = /^#\s+(.+)$/m.exec(sheet)?.[1] ?? "";
    const title = truncate(heading.replace(/^Fiche projet IA\s*[—–-]\s*/i, ""), 80) || "Projet personnalisé";
    const organisation = request.customOrganisation?.trim() || "Organisation non précisée";
    return { id: CUSTOM_CASE_ID, title, organisation, sheet };
  }
  const found = findCase(request.caseId);
  if (!found) throw new Error(`Cas inconnu : ${request.caseId}`);
  return { id: found.id, title: found.title, organisation: found.organisation, sheet: found.sheet };
}

interface Report {
  agent: AgentId;
  /** Raw first answer (with the VERDICT line), replayed as the assistant turn for the revision. */
  raw: string;
  /** Text shown on stage (original + revision, without VERDICT lines). */
  display: string;
  headline: string;
  revised: boolean;
}

export async function runDirect(ctx: EngineContext): Promise<void> {
  const { emit, signal, request, runId } = ctx;
  const startedAt = Date.now();
  const meter = new UsageMeter();
  const client = new Anthropic({ maxRetries: 3 });
  const caller = new Caller(client, signal, meter);
  const log = (message: string, agent?: AgentId, level: "info" | "warn" = "info") =>
    emit({ type: "log", level, message, ...(agent ? { agent } : {}) });
  const metrics = () => emit(meter.event(startedAt));

  // (1) Start ------------------------------------------------------------------------------
  const kase = resolveCase(request);
  const memory: MemoryItem[] = (request.memory ?? []).filter(
    (m) => m && typeof m.fact === "string" && ROSTER.includes(m.agent),
  );
  emit({
    type: "run.started",
    runId,
    engine: "direct",
    caseId: kase.id,
    caseTitle: kase.title,
    organisation: kase.organisation,
    roster: ROSTER,
    startedAt,
  });
  if (memory.length > 0) {
    emit({ type: "memory.recalled", items: memory });
    log(`L'équipe se souvient : ${memory.length} fait(s) déjà établi(s) pour ${kase.organisation}.`);
  }

  // (2) Coordinator plan ---------------------------------------------------------------------
  throwIfAborted(signal);
  const coordinatorSystem = await systemFor("coordinator", memory);
  emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Lit la fiche projet" });
  emit({ type: "agent.tool", agent: "coordinator", label: "Consulte sa skill méthode de clearance" });
  log("Le coordinateur lit la fiche projet.", "coordinator");

  const roster = SPECIALISTS.map((id) => `- ${id} : ${AGENTS[id].name} — ${AGENTS[id].description}`).join("\n");
  const plan = await caller.structured({
    agent: "coordinator",
    system: coordinatorSystem,
    effort: "low",
    maxTokens: MAX_TOKENS.plan,
    schema: PLAN_SCHEMA,
    guard: isPlan,
    messages: [
      {
        role: "user",
        content: [
          sheetBlock(kase),
          {
            type: "text",
            text: `Prépare le plan de revue.\n- summary : ta lecture du dossier en 2-3 phrases (faits pivots, enjeux pour le comité).\n- briefs : un brief par spécialiste (exactement ces quatre identifiants), 2-4 phrases chacun, qui pointe les faits de la fiche à examiner en priorité et les questions précises à trancher. Tiens compte de la mémoire de l'organisation si elle existe.\n\nSpécialistes :\n${roster}`,
          },
        ],
      },
    ],
  });
  const briefs = new Map<AgentId, string>();
  for (const b of plan.briefs) if (!briefs.has(b.agent)) briefs.set(b.agent, b.brief.trim());
  for (const id of SPECIALISTS) {
    if (!briefs.has(id)) briefs.set(id, `Analyse la fiche projet selon ta skill : ${AGENTS[id].description}`);
  }
  emit({
    type: "coordinator.plan",
    summary: plan.summary,
    briefs: SPECIALISTS.map((agent) => ({ agent, brief: briefs.get(agent) ?? "" })),
  });
  log(`Le coordinateur briefe ${SPECIALISTS.length} spécialistes.`, "coordinator");
  for (const agent of SPECIALISTS) {
    emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label: truncate(briefs.get(agent) ?? "", 110) });
    emit({ type: "agent.status", agent, status: "briefed" });
  }
  emit({ type: "agent.status", agent: "coordinator", status: "waiting", note: "Attend les rapports" });
  metrics();

  // (3) Specialists in parallel --------------------------------------------------------------
  throwIfAborted(signal);
  const systems = new Map<AgentId, BetaTextBlockParam[]>();
  const firstTurn = (agent: AgentId): BetaMessageParam => ({
    role: "user",
    content: [
      sheetBlock(kase),
      {
        type: "text",
        text: `Brief du coordinateur :\n${briefs.get(agent)}\n\nProduis ton analyse en respectant strictement le « Format de sortie » de ta skill.`,
      },
    ],
  });

  const runSpecialist = async (agent: AgentId): Promise<Report> => {
    const system = await systemFor(agent, memory);
    systems.set(agent, system);
    emit({ type: "agent.tool", agent, label: `Consulte sa skill ${AGENTS[agent].skill}` });
    emit({ type: "agent.status", agent, status: "working" });
    const deltas = new DeltaEmitter(emit, agent, agent === "aiact" ? VERDICT_MARKER : null);
    try {
      const { text } = await caller.stream({
        agent,
        system,
        effort: "medium",
        maxTokens: MAX_TOKENS.specialist,
        messages: [firstTurn(agent)],
        onText: (t) => deltas.push(t),
      });
      deltas.close();
      const display = stripVerdictLine(text);
      const headline = headlineOf(display);
      emit({ type: "agent.output", agent, text: display, headline });
      emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: truncate(headline, 110) });
      emit({ type: "agent.status", agent, status: "waiting" });
      if (agent === "aiact") emitProvisionalVerdict(text, headline, 0.55);
      return { agent, raw: text, display, headline, revised: false };
    } finally {
      deltas.dispose();
    }
  };

  const emitProvisionalVerdict = (text: string, headline: string, confidence: number) => {
    const parsed = parseVerdictLine(text);
    if (!parsed) {
      log("Le juriste AI Act n'a pas donné de verdict provisoire lisible.", "aiact", "warn");
      return;
    }
    emit({
      type: "verdict.update",
      verdict: verdictFromRisk(parsed.risk),
      riskClass: parsed.risk,
      confidence,
      reason: headline,
    });
  };

  log("Les 4 spécialistes analysent en parallèle.");
  const settled = await Promise.allSettled(SPECIALISTS.map((agent) => runSpecialist(agent)));
  throwIfAborted(signal);
  const reports = new Map<AgentId, Report>();
  settled.forEach((result, i) => {
    const agent = SPECIALISTS[i];
    if (result.status === "fulfilled") {
      reports.set(agent, result.value);
      return;
    }
    const message = describeError(result.reason);
    emit({ type: "agent.status", agent, status: "error", note: truncate(message, 140) });
    log(`${AGENTS[agent].name} n'a pas pu rendre son analyse : ${message}`, agent, "warn");
  });
  metrics();
  if (!reports.has("aiact")) {
    throw new Error("La qualification AI Act a échoué : le dossier ne peut pas être produit sans elle.");
  }

  // (4) Auditor --------------------------------------------------------------------------------
  throwIfAborted(signal);
  const challenges: Challenge[] = [];
  let auditSummary = "";
  emit({ type: "agent.status", agent: "auditor", status: "working", note: "Contre-expertise" });
  emit({ type: "agent.tool", agent: "auditor", label: "Consulte sa skill de contre-expertise" });
  log("L'auditeur relit les quatre analyses.", "auditor");
  try {
    const reportsText = [...reports.values()]
      .map((r) => `<rapport agent="${r.agent}" auteur="${AGENTS[r.agent].name}">\n${r.raw}\n</rapport>`)
      .join("\n\n");
    const missing = SPECIALISTS.filter((a) => !reports.has(a));
    const audit = await caller.structured({
      agent: "auditor",
      system: await systemFor("auditor", memory),
      effort: "high",
      maxTokens: MAX_TOKENS.auditor,
      schema: AUDIT_SCHEMA,
      guard: isAudit,
      messages: [
        {
          role: "user",
          content: [
            sheetBlock(kase),
            {
              type: "text",
              text: `Rapports des spécialistes :\n\n${reportsText}${
                missing.length ? `\n\n(Rapports manquants : ${missing.join(", ")}.)` : ""
              }\n\nApplique ta méthode de contre-expertise. Rends :\n- verdict : VALIDE ou A_REVOIR ;\n- summary : 2-3 phrases pour le comité ;\n- challenges : au plus ${MAX_CHALLENGES} contestations, les plus graves d'abord, chacune ciblant un spécialiste présent (target parmi ${[
                ...reports.keys(),
              ].join(", ")}), avec claim (affirmation contestée, citée fidèlement), issue (problème + fait de la fiche + référence précise + attendu) et severity. Aucune contestation si tout est solide.`,
            },
          ],
        },
      ],
    });
    auditSummary = audit.summary.trim();
    emit({ type: "agent.delta", agent: "auditor", text: auditSummary });
    const kept = audit.challenges.filter((c) => reports.has(c.target)).slice(0, MAX_CHALLENGES);
    kept.forEach((c, i) => {
      const challenge: Challenge = {
        id: `c${i + 1}`,
        target: c.target,
        claim: c.claim.trim(),
        issue: c.issue.trim(),
        severity: c.severity,
      };
      challenges.push(challenge);
      emit({ type: "critic.challenge", challenge });
      emit({
        type: "handoff",
        from: "auditor",
        to: c.target,
        kind: "challenge",
        label: truncate(`${c.severity} : ${c.issue}`, 110),
      });
      emit({ type: "agent.status", agent: c.target, status: "challenged" });
    });
    const verdict = challenges.length > 0 ? audit.verdict : "VALIDE";
    emit({ type: "critic.verdict", verdict, summary: auditSummary });
    emit({ type: "agent.output", agent: "auditor", text: auditSummary, headline: truncate(auditSummary, 220) });
    emit({ type: "agent.status", agent: "auditor", status: "done" });
    log(
      challenges.length > 0
        ? `L'auditeur conteste ${challenges.length} conclusion${challenges.length > 1 ? "s" : ""}.`
        : "L'auditeur valide les analyses sans contestation.",
      "auditor",
    );
  } catch (error) {
    if (signal.aborted) throw error;
    const message = describeError(error);
    emit({ type: "agent.status", agent: "auditor", status: "error", note: truncate(message, 140) });
    log(`La contre-expertise a échoué (${message}) ; synthèse sur les analyses initiales.`, "auditor", "warn");
  }
  metrics();

  // (5) Revisions --------------------------------------------------------------------------------
  throwIfAborted(signal);
  const byTarget = new Map<AgentId, Challenge[]>();
  for (const c of challenges) byTarget.set(c.target, [...(byTarget.get(c.target) ?? []), c]);
  const revisionNotes: { challenge: Challenge; revision: string }[] = [];

  const runRevision = async (agent: AgentId, list: Challenge[]): Promise<void> => {
    const report = reports.get(agent);
    if (!report) return;
    emit({ type: "agent.status", agent, status: "revising" });
    const points = list
      .map((c) => `- [${c.id} · ${c.severity}] Affirmation contestée : « ${c.claim} »\n  Problème : ${c.issue}`)
      .join("\n");
    const deltas = new DeltaEmitter(emit, agent, agent === "aiact" ? VERDICT_MARKER : null);
    deltas.push(REVISION_SEPARATOR);
    try {
      const { text } = await caller.stream({
        agent,
        system: systems.get(agent) ?? (await systemFor(agent, memory)),
        effort: "medium",
        maxTokens: MAX_TOKENS.revision,
        messages: [
          firstTurn(agent),
          { role: "assistant", content: report.raw },
          {
            role: "user",
            content: `L'auditeur (contre-expertise) conteste ton analyse :\n${points}\n\nAccepte ou réfute chaque point avec la référence, puis donne ta conclusion révisée au même format (première ligne « **Conclusion :** … »${
              agent === "aiact" ? ", dernière ligne VERDICT_PROVISOIRE: <RISK>|<ROLE>" : ""
            }).`,
          },
        ],
        onText: (t) => deltas.push(t),
      });
      deltas.close();
      const revisedDisplay = stripVerdictLine(text);
      const headline = headlineOf(revisedDisplay);
      const display = `${report.display}${REVISION_SEPARATOR}${revisedDisplay}`;
      reports.set(agent, { ...report, display, headline, revised: true });
      for (const c of list) revisionNotes.push({ challenge: c, revision: headline });
      emit({ type: "agent.output", agent, text: display, headline });
      emit({ type: "handoff", from: agent, to: "coordinator", kind: "revision", label: truncate(headline, 110) });
      emit({ type: "agent.status", agent, status: "done" });
      if (agent === "aiact") emitProvisionalVerdict(text, headline, 0.75);
    } catch (error) {
      if (signal.aborted) throw error;
      const message = describeError(error);
      // Keep the original report; the dossier notes the challenge as unresolved.
      emit({ type: "agent.output", agent, text: report.display, headline: report.headline });
      emit({ type: "agent.status", agent, status: "done", note: "Révision impossible, rapport initial conservé" });
      log(`${AGENTS[agent].name} n'a pas pu réviser (${message}).`, agent, "warn");
    } finally {
      deltas.dispose();
    }
  };

  if (byTarget.size > 0) {
    log(`${byTarget.size} spécialiste${byTarget.size > 1 ? "s" : ""} révise${byTarget.size > 1 ? "nt" : ""} leur analyse.`);
    await Promise.all([...byTarget.entries()].map(([agent, list]) => runRevision(agent, list)));
  }
  for (const agent of reports.keys()) {
    if (!byTarget.has(agent)) emit({ type: "agent.status", agent, status: "done" });
  }
  metrics();

  // (6) Synthesis ----------------------------------------------------------------------------------
  throwIfAborted(signal);
  emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Rédige le dossier de décision" });
  log("Le coordinateur rédige le dossier de décision.", "coordinator");
  const finalReports = [...reports.values()]
    .map(
      (r) =>
        `<rapport agent="${r.agent}" auteur="${AGENTS[r.agent].name}"${r.revised ? ' revise="oui"' : ""}>\n${r.display}\n</rapport>`,
    )
    .join("\n\n");
  const challengeText = challenges.length
    ? challenges
        .map((c) => {
          const rev = revisionNotes.find((n) => n.challenge.id === c.id);
          return `- ${c.id} [${c.severity}] cible ${c.target} : « ${c.claim} » — ${c.issue}\n  Réponse après révision : ${
            rev ? rev.revision : "non révisé (à traiter comme non résolu)"
          }`;
        })
        .join("\n")
    : "Aucune contestation.";
  const missing = SPECIALISTS.filter((a) => !reports.has(a));
  emit({ type: "agent.tool", agent: "coordinator", label: "Structure le dossier de décision (schéma JSON)" });
  /** One synthesis attempt; a truncated, unparsable or off-schema dossier throws a retryable AgentError. */
  const synthesise = async (effort: Effort, retryNote: string): Promise<Dossier> => {
    const { text } = await caller.stream({
      agent: "coordinator",
      system: coordinatorSystem,
      effort,
      maxTokens: MAX_TOKENS.synthesis,
      format: DOSSIER_JSON_SCHEMA as unknown as JsonSchema,
      messages: [
        {
          role: "user",
          content: [
            sheetBlock(kase),
            {
              type: "text",
              text: `Rapports finaux des spécialistes :\n\n${finalReports}${
                missing.length ? `\n\n(Analyses manquantes, à signaler comme points à vérifier : ${missing.join(", ")}.)` : ""
              }\n\nContre-expertise de l'auditeur : ${auditSummary || "non disponible"}\nContestations et résolutions :\n${challengeText}\n\nRédige le dossier de décision go / no-go pour le comité IA, en JSON conforme au schéma :\n- caseId « ${kase.id} », projectName « ${kase.title} », organisation « ${kase.organisation} » ;\n- verdict, riskClass et role cohérents avec les rapports révisés ; GO_SOUS_CONDITIONS si des écarts bloquants doivent être fermés avant production ;\n- executiveSummary : exactement 3 puces courtes ;\n- sections : une par spécialiste (agent = son identifiant), constats avec référence précise et statut ;\n- gaps : identifiants G1, G2…, owner = l'agent compétent, sévérité, référence ;\n- conditions : préalables à la mise en production (liste vide pour un GO sans réserve) ;\n- roadmap : 3 à 4 phases avec horizon, actions et effort en jours ;\n- costEstimate : chiffrage de l'architecte cloud en euros avec hypothèses explicites ;\n- challengesResolved : chaque contestation de l'auditeur et sa résolution ;\n- humanSignOff : les fonctions qui doivent signer (l'humain reste responsable).\nPour le calendrier AI Act, renvoie à la vérification du calendrier en vigueur (proposition Digital Omnibus).${retryNote}`,
            },
          ],
        },
      ],
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AgentError("coordinator", "Le dossier produit par le coordinateur n'est pas un JSON valide.");
    }
    if (parsed && typeof parsed === "object") {
      Object.assign(parsed, { caseId: kase.id, organisation: kase.organisation, projectName: kase.title });
    }
    if (!isDossier(parsed)) {
      throw new AgentError("coordinator", "Le dossier produit par le coordinateur ne respecte pas le format attendu.");
    }
    return parsed;
  };
  let dossier: Dossier;
  try {
    dossier = await synthesise("high", "");
  } catch (error) {
    if (signal.aborted || !(error instanceof AgentError) || error.refusal) throw error;
    // The dossier is the last step: one cheaper, more concise retry beats losing the whole run.
    log(`Dossier à reprendre (${error.message}) : nouvelle tentative plus concise.`, "coordinator", "warn");
    dossier = await synthesise(
      "medium",
      "\n\nIMPORTANT : sois concis (constats d'une ou deux phrases, au plus 8 écarts) et rends un JSON strictement conforme au schéma.",
    );
  }
  dossier.executiveSummary = dossier.executiveSummary.slice(0, 3);
  emit({
    type: "verdict.update",
    verdict: dossier.verdict,
    riskClass: dossier.riskClass,
    confidence: 0.9,
    reason: truncate(dossier.verdictRationale, 280),
  });
  emit({ type: "dossier.ready", dossier });
  emit({ type: "agent.output", agent: "coordinator", text: dossier.verdictRationale, headline: truncate(dossier.executiveSummary[0] ?? dossier.verdictRationale, 220) });
  emit({ type: "agent.status", agent: "coordinator", status: "done" });
  log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator");
  metrics();

  // (7) Memory curator ----------------------------------------------------------------------------
  throwIfAborted(signal);
  try {
    const known = memory.map((m) => `- [${m.key}] ${m.fact}`).join("\n") || "(aucun)";
    const learned = await caller.structured({
      agent: "coordinator",
      model: modelFor("coordinator"),
      system: [
        {
          type: "text",
          text: `Tu es le curateur de mémoire de l'essaim AI Clearance. Tu extrais des faits DURABLES sur l'organisation (contrats, hébergement validé, registres tenus, gouvernance, fournisseurs, politiques internes, consultations déjà faites) qui feront gagner du temps sur le PROCHAIN projet de la même organisation. Jamais de conclusions propres au projet (classe de risque, verdict, écarts du projet). En français, une phrase par fait. Nous sommes le ${TODAY}.`,
        },
      ],
      effort: "low",
      maxTokens: MAX_TOKENS.memory,
      schema: MEMORY_SCHEMA,
      guard: isLearnedMemory,
      messages: [
        {
          role: "user",
          content: `Organisation : ${kase.organisation}\nProjet analysé : ${kase.title}\n\n<fiche_projet>\n${kase.sheet}\n</fiche_projet>\n\nDossier produit (JSON) :\n${JSON.stringify(
            dossier,
          )}\n\nFaits déjà en mémoire (ne pas dupliquer, réutiliser la même clé pour mettre à jour) :\n${known}\n\nRends au plus ${MAX_MEMORY_ITEMS} faits : key (stable, en minuscules avec points, ex. « dora.registre-fournisseur-llm »), fact, agent (l'agent que le fait aide le plus).`,
        },
      ],
    });
    const items: MemoryItem[] = learned.items.slice(0, MAX_MEMORY_ITEMS).map((i) => ({
      key: i.key.trim(),
      fact: i.fact.trim(),
      agent: i.agent,
      source: kase.title,
    }));
    if (items.length > 0) {
      emit({ type: "memory.learned", items });
      log(`L'équipe retient ${items.length} fait(s) pour les prochains projets de ${kase.organisation}.`);
    }
  } catch (error) {
    if (signal.aborted) throw error;
    log(`La mise à jour de la mémoire a échoué (${describeError(error)}).`, undefined, "warn");
  }

  // (8) Done --------------------------------------------------------------------------------------
  metrics();
  emit({ type: "run.completed", elapsedMs: Date.now() - startedAt });
}
