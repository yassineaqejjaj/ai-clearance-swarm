/**
 * Direct engine: orchestrates the swarm in code with the Claude Messages API.
 *
 * Works with any Anthropic API key (no Managed Agents setup). Run order (every step emits RunEvents,
 * lib/protocol.ts, so the War Room UI cannot tell it from the replay):
 *   run.started (roster + Messager)
 *   -> coordinator recalls memory with the Memory tool (memory.tool view) -> memory.recalled          [S3]
 *   -> plan + single-shot fan-out: the four briefs leave in one message                              [S4]
 *   -> 4 specialists in parallel on the specialist model, with registry tools (mcp.call)             [S5]
 *   -> escalation of a high-risk qualification to the senior partner (lead model)                    [S8]
 *   -> auditor challenges (mandatory critic)                                                         [S2]
 *   -> revisions (re-check escalation)
 *   -> contentious call + 3-way vote of the Juriste                                                  [S9]
 *   -> synthesis in the Devoteam voice (skill.applied, whatThisMeansForYou) -> dossier.ready         [S1]
 *   -> deep-dive loop on the riskiest assumption, cost-capped -> dossier.appendix                    [S10]
 *   -> memory curator writes the organisation + cabinet files with the Memory tool -> memory.learned [S3]
 *   -> metrics -> run.completed
 * The Messager (S6) is applied around this engine by lib/engines/index.ts (lib/notify.ts).
 *
 * Server-only module. No TypeScript-only runtime syntax: scripts/direct-mock-test.ts runs it with
 * `node --experimental-strip-types` and an injected client (setClientFactory).
 */

import { AGENTS, ROSTER, SPECIALISTS, isAgentId, type AgentId } from "../agents.ts";
import { DOSSIER_JSON_SCHEMA, RISK_LABEL, isDossier, type DeepDive, type Dossier, type VoteRecord } from "../dossier.ts";
import { MCP_SERVER_NAME } from "../mcp/contract.ts";
import { messengerCostUsd } from "../notify.ts";
import { CABINET_FILE, MemoryFs, changedMemoryItems, memoryItemsFromFs, organisationFile } from "../memory-tool.ts";
import type { Challenge, EngineContext, MemoryItem, VotePosition, VoteStance } from "../protocol.ts";
import {
  AgentError,
  Caller,
  DeltaEmitter,
  throwIfAborted,
  type BetaTextBlockParam,
  type Effort,
  type JsonSchema,
} from "./direct/caller.ts";
import { UsageMeter, createClient, describeError, type BetaMessageParam } from "./direct/client.ts";
import {
  ESCALATION_RISKS,
  TODAY,
  VERDICT_MARKER,
  headlineOf,
  loadVoiceSkill,
  memoryBlock,
  parseVerdictLine,
  resolveCase,
  sheetBlock,
  stripVerdictLine,
  systemFor,
  truncate,
  truncateBlock,
  verdictFromRisk,
  type ResolvedCase,
} from "./direct/prompts.ts";
import {
  AUDIT_SCHEMA,
  BALLOT_SCHEMA,
  CONTENTIOUS_SCHEMA,
  DEEPDIVE_SCHEMA,
  PLAN_SCHEMA,
  VOTE_POSITIONS,
  VOTE_SYNTHESIS_SCHEMA,
  isAudit,
  isBallot,
  isContentiousCall,
  isDeepDiveDecision,
  isPlan,
  isVoteSynthesis,
  type Audit,
  type Ballot,
  type DeepDiveDecision,
} from "./direct/schemas.ts";
import { memoryTool, registryToolsFor } from "./direct/tools.ts";

export { setClientFactory, type ClaudeClient, type ClaudeStream } from "./direct/client.ts";

// ---------------------------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------------------------

const REVISION_SEPARATOR = "\n\n---\n**Révision après contre-expertise**\n";
const MAX_CHALLENGES = 4;
const MAX_LEARNED_ITEMS = 10;
const MAX_WHAT_IT_MEANS = 5;
const VOTE_CONDITION_PREFIX = "Arbitrage du vote :";

const MAX_TOKENS = {
  plan: 12_000,
  specialist: 24_000,
  senior: 24_000,
  auditor: 24_000,
  revision: 24_000,
  contentious: 6_000,
  ballot: 8_000,
  voteSynthesis: 6_000,
  // Thinking counts toward max_tokens: the full dossier JSON plus high-effort thinking needs headroom.
  synthesis: 64_000,
  deepDiveDecision: 8_000,
  investigation: 16_000,
  memory: 12_000,
} as const;

const STANCES: { stance: VoteStance; label: string; instruction: string }[] = [
  {
    stance: "prudent",
    label: "Juriste AI Act · prudent",
    instruction:
      "Posture de vote : PRUDENTE. Tu privilégies la sécurité juridique et la protection des personnes : aucune exposition de clients réels tant qu'une obligation impérative n'est pas satisfaite.",
  },
  {
    stance: "equilibre",
    label: "Juriste AI Act · équilibré",
    instruction:
      "Posture de vote : ÉQUILIBRÉE. Tu mets en balance la valeur métier et le risque, et tu acceptes des garde-fous proportionnés et vérifiables.",
  },
  {
    stance: "offensif",
    label: "Juriste AI Act · offensif",
    instruction:
      "Posture de vote : OFFENSIVE. Tu privilégies la valeur et la vitesse d'apprentissage : tu acceptes un risque maîtrisé par des garde-fous compensatoires, sans jamais enfreindre une obligation impérative.",
  },
];

function envInt(name: string, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function envPositive(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Keeps well-formed items; normalises the scope (default "organisation"). */
function normaliseMemory(raw: readonly MemoryItem[] | undefined): MemoryItem[] {
  const out: MemoryItem[] = [];
  for (const m of raw ?? []) {
    if (!m || typeof m.key !== "string" || typeof m.fact !== "string" || !isAgentId(m.agent)) continue;
    if (!m.key.trim() || !m.fact.trim()) continue;
    out.push({
      key: m.key.trim(),
      fact: m.fact.trim(),
      agent: m.agent,
      source: typeof m.source === "string" ? m.source : "",
      scope: m.scope === "cabinet" ? "cabinet" : "organisation",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------

interface Report {
  agent: AgentId;
  /** Raw first answer (with the VERDICT line), replayed as the assistant turn for the revision. */
  raw: string;
  /** Text shown on stage (original + revision + deep dives, without VERDICT lines). */
  display: string;
  headline: string;
  revised: boolean;
}

interface SeniorOpinion {
  display: string;
  headline: string;
  stage: string;
}

type Log = (message: string, agent?: AgentId, level?: "info" | "warn") => void;

export async function runDirect(ctx: EngineContext): Promise<void> {
  const { emit, signal, request, runId } = ctx;
  const startedAt = Date.now();
  const meter = new UsageMeter();
  const caller = new Caller(createClient(), signal, meter);
  const log: Log = (message, agent, level = "info") =>
    emit({ type: "log", level, message, ...(agent ? { agent } : {}) });
  const metrics = () => emit(meter.event(startedAt));

  const options = request.options ?? {};
  const firmVoice = options.firmVoice !== false;
  const voteEnabled = options.vote !== false;
  const deepDiveEnabled = options.deepDive !== false;
  const escalationEnabled = options.escalation !== false;
  const deepDiveMax = envInt("CLEARANCE_DEEPDIVE_MAX", 3, 0, 5);
  const maxCostUsd = envPositive("CLEARANCE_MAX_COST_USD", 10);
  // The Messager's Haiku lines (lib/notify.ts) count toward the same cap.
  const overBudget = () => meter.cost + messengerCostUsd(ctx) >= maxCostUsd;

  // (1) Start ------------------------------------------------------------------------------
  const kase = resolveCase(request);
  const memory = normaliseMemory(request.memory);
  const memFs = MemoryFs.fromItems(memory, kase.organisation);
  const orgFile = organisationFile(kase.organisation);
  emit({
    type: "run.started",
    runId,
    engine: "direct",
    caseId: kase.id,
    caseTitle: kase.title,
    organisation: kase.organisation,
    // The senior partner joins through the escalation event.
    roster: [...ROSTER, "messenger"],
    startedAt,
  });

  // (2) Memory recall (Memory tool) + plan ------------------------------------------------------
  throwIfAborted(signal);
  const coordinatorSystem = await systemFor("coordinator", []);
  emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Lit la fiche projet" });
  emit({ type: "agent.tool", agent: "coordinator", label: "Consulte sa skill méthode de clearance" });
  log("Le coordinateur lit la fiche projet.", "coordinator");

  const roster = SPECIALISTS.map((id) => `- ${id} : ${AGENTS[id].name} — ${AGENTS[id].description}`).join("\n");
  const planTools = [
    ...(memory.length > 0 ? [memoryTool("coordinator", memFs, emit, { readOnly: true })] : []),
    ...registryToolsFor("coordinator", emit, signal).filter((t) => t.name === "rechercher_precedents"),
  ];
  const recallStep =
    memory.length > 0
      ? `1. Consulte d'abord ta mémoire avec l'outil memory (lecture seule) : « view » sur /memories, puis sur ${orgFile} et ${CABINET_FILE} s'ils existent. Réutilise ces faits : ne fais pas ré-instruire ce qui est déjà établi.\n`
      : "1. Aucune mémoire n'existe encore pour cette organisation.\n";
  const plan = await caller.structured({
    agent: "coordinator",
    system: coordinatorSystem,
    effort: "low",
    maxTokens: MAX_TOKENS.plan,
    schema: PLAN_SCHEMA,
    guard: isPlan,
    tools: planTools,
    maxIterations: 4,
    messages: [
      {
        role: "user",
        content: [
          sheetBlock(kase),
          {
            type: "text",
            text: `Prépare le plan de revue.\n${recallStep}2. Facultatif : un seul appel rechercher_precedents (organisation « ${kase.organisation} ») pour situer le dossier.\n3. Rends le plan en JSON :\n- summary : ta lecture du dossier en 2-3 phrases (faits pivots, enjeux pour le comité, ce que la mémoire apporte) ;\n- briefs : un brief par spécialiste (exactement ces quatre identifiants), 2-4 phrases chacun, qui pointe les faits de la fiche à examiner en priorité et les questions précises à trancher.\nLes quatre briefs partent ensemble, dans un seul message, et sont traités en parallèle : chacun doit être autonome, sans dépendre des autres.\n\nSpécialistes :\n${roster}`,
          },
        ],
      },
    ],
  });
  if (memory.length > 0) {
    emit({ type: "memory.recalled", items: memory });
    const cabinet = memory.filter((m) => m.scope === "cabinet").length;
    log(
      `L'équipe se souvient : ${memory.length - cabinet} fait(s) sur ${kase.organisation}, ${cabinet} leçon(s) du cabinet.`,
      "coordinator",
    );
  }
  const briefs = new Map<AgentId, string>();
  for (const b of plan.briefs) if (!briefs.has(b.agent) && b.brief.trim()) briefs.set(b.agent, b.brief.trim());
  for (const id of SPECIALISTS) {
    if (!briefs.has(id)) briefs.set(id, `Analyse la fiche projet selon ta skill : ${AGENTS[id].description}`);
  }
  emit({
    type: "coordinator.plan",
    summary: plan.summary,
    briefs: SPECIALISTS.map((agent) => ({ agent, brief: briefs.get(agent) ?? "" })),
  });
  // S4 — explicit fan-out: the four briefs leave together, in one message.
  const fanOutStart = Date.now();
  for (const agent of SPECIALISTS) {
    emit({ type: "handoff", from: "coordinator", to: agent, kind: "brief", label: truncate(briefs.get(agent) ?? "", 110) });
    emit({ type: "agent.status", agent, status: "briefed" });
  }
  log(
    `${SPECIALISTS.length} briefs envoyés en un seul message (${((Date.now() - fanOutStart) / 1000).toFixed(1)} s).`,
    "coordinator",
  );
  emit({ type: "agent.status", agent: "coordinator", status: "waiting", note: "Attend les rapports" });
  metrics();

  // (3) Specialists in parallel --------------------------------------------------------------
  throwIfAborted(signal);
  const systems = new Map<AgentId, BetaTextBlockParam[]>();
  const firstTurn = (agent: AgentId): BetaMessageParam => {
    const toolNames = registryToolsFor(agent, emit, signal).map((t) => t.name);
    return {
      role: "user",
      content: [
        sheetBlock(kase),
        {
          type: "text",
          text: `Brief du coordinateur :\n${briefs.get(agent)}\n\n${
            toolNames.length > 0
              ? `Tu peux interroger le registre de l'organisation (serveur ${MCP_SERVER_NAME}, outils : ${toolNames.join(", ")} ; organisation « ${kase.organisation} ») pour vérifier les faits avant de conclure ; cite ce que tu y trouves. Deux appels au plus, en parallèle si possible.\n\n`
              : ""
          }Produis ton analyse en respectant strictement le « Format de sortie » de ta skill.`,
        },
      ],
    };
  };

  const reports = new Map<AgentId, Report>();
  let senior: SeniorOpinion | null = null;
  let escalated = false;

  const emitProvisionalVerdict = (agent: AgentId, text: string, headline: string, confidence: number) => {
    const parsed = parseVerdictLine(text);
    if (!parsed) {
      log(`${AGENTS[agent].name} n'a pas donné de verdict provisoire lisible.`, agent, "warn");
      return;
    }
    emit({ type: "verdict.update", verdict: verdictFromRisk(parsed.risk), riskClass: parsed.risk, confidence, reason: headline });
  };

  /** S8 — escalation of a hard qualification to the senior partner, once per run. Never throws (except abort). */
  const runEscalation = async (aiactText: string, stage: string): Promise<void> => {
    if (!escalationEnabled || escalated) return;
    const parsed = parseVerdictLine(aiactText);
    if (!parsed || !ESCALATION_RISKS.includes(parsed.risk)) return;
    if (overBudget()) {
      log("Escalade non lancée : plafond de coût du run atteint.", "aiact", "warn");
      return;
    }
    escalated = true;
    const reason = `Qualification « ${RISK_LABEL[parsed.risk]} » (${stage}) : confirmation par l'associé·e senior requise avant d'engager le comité.`;
    emit({ type: "escalation", from: "aiact", to: "senior", reason });
    emit({ type: "agent.status", agent: "senior", status: "working", note: "Relit la qualification" });
    emit({ type: "agent.tool", agent: "senior", label: "Consulte la skill AI Act (escalade)" });
    log(`Le Juriste AI Act escalade sa qualification à l'associé·e juridique senior (${stage}).`, "aiact");
    const deltas = new DeltaEmitter(emit, "senior", VERDICT_MARKER);
    try {
      const system = await systemFor(
        "senior",
        memory,
        "Tu interviens en escalade : tu relis la qualification du Juriste AI Act, tu la confirmes ou la corriges, avec le rôle (fournisseur / déployeur) et les obligations qui en découlent. Tu es bref, tranchant et sourcé.",
      );
      const { text } = await caller.run({
        agent: "senior",
        system,
        effort: "high",
        maxTokens: MAX_TOKENS.senior,
        tools: registryToolsFor("senior", emit, signal),
        maxIterations: 3,
        onText: (t) => deltas.push(t),
        messages: [
          {
            role: "user",
            content: [
              sheetBlock(kase),
              {
                type: "text",
                text: `Qualification du Juriste AI Act (${stage}) :\n<rapport agent="aiact">\n${stripVerdictLine(aiactText)}\n</rapport>\n\nConfirme ou corrige, en 200 mots au plus :\n1. la classe de risque (article, annexe et point exacts ; dérogation art. 6(3) applicable ou non) ;\n2. le rôle de l'organisation (fournisseur, déployeur ou les deux) ;\n3. les obligations qui en découlent (fournisseur et déployeur), avec leurs articles.\nPremière ligne « **Conclusion :** confirmé / corrigé — … ». Dernière ligne exactement : VERDICT_PROVISOIRE: <INTERDIT|HAUT_RISQUE|RISQUE_LIMITE|RISQUE_MINIMAL|A_QUALIFIER>|<FOURNISSEUR|DEPLOYEUR|FOURNISSEUR_ET_DEPLOYEUR>`,
              },
            ],
          },
        ],
      });
      deltas.close();
      const display = stripVerdictLine(text);
      const headline = headlineOf(display);
      senior = { display, headline, stage };
      emit({ type: "agent.output", agent: "senior", text: display, headline });
      emit({ type: "handoff", from: "senior", to: "coordinator", kind: "report", label: truncate(headline, 110) });
      emitProvisionalVerdict("senior", text, `Associé·e senior : ${headline}`, 0.7);
      emit({ type: "agent.status", agent: "senior", status: "done" });
    } catch (error) {
      if (signal.aborted) throw error;
      const message = describeError(error);
      emit({ type: "agent.status", agent: "senior", status: "error", note: truncate(message, 140) });
      log(`L'escalade n'a pas abouti (${message}) ; la qualification du Juriste est conservée.`, "senior", "warn");
    } finally {
      deltas.dispose();
    }
  };

  let escalation: Promise<void> = Promise.resolve();
  let escalationError: unknown = null;

  const runSpecialist = async (agent: AgentId): Promise<Report> => {
    const system = await systemFor(agent, memory);
    systems.set(agent, system);
    emit({ type: "agent.tool", agent, label: `Consulte sa skill ${AGENTS[agent].skill}` });
    emit({ type: "agent.status", agent, status: "working" });
    const deltas = new DeltaEmitter(emit, agent, agent === "aiact" ? VERDICT_MARKER : null);
    try {
      const { text } = await caller.run({
        agent,
        system,
        effort: "medium",
        maxTokens: MAX_TOKENS.specialist,
        tools: registryToolsFor(agent, emit, signal),
        messages: [firstTurn(agent)],
        onText: (t) => deltas.push(t),
      });
      deltas.close();
      const display = stripVerdictLine(text);
      const headline = headlineOf(display);
      emit({ type: "agent.output", agent, text: display, headline });
      emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: truncate(headline, 110) });
      emit({ type: "agent.status", agent, status: "waiting" });
      if (agent === "aiact") {
        emitProvisionalVerdict(agent, text, headline, 0.55);
        // Starts while the other specialists are still working; awaited before the audit.
        // A handler is attached immediately: an abort must never surface as an unhandled rejection.
        escalation = runEscalation(text, "premier passage").catch((error: unknown) => {
          escalationError = error;
        });
      }
      return { agent, raw: text, display, headline, revised: false };
    } finally {
      deltas.dispose();
    }
  };

  log(`Les ${SPECIALISTS.length} spécialistes analysent en parallèle.`);
  const settled = await Promise.allSettled(SPECIALISTS.map((agent) => runSpecialist(agent)));
  await escalation;
  throwIfAborted(signal);
  if (escalationError) throw escalationError;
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

  const seniorBlock = (): string => {
    const s = senior as SeniorOpinion | null;
    return s ? `\n\n<rapport agent="senior" auteur="${AGENTS.senior.name}" escalade="${s.stage}">\n${s.display}\n</rapport>` : "";
  };

  // (4) Auditor (mandatory critic, S2) -------------------------------------------------------------
  throwIfAborted(signal);
  const challenges: Challenge[] = [];
  emit({ type: "agent.status", agent: "auditor", status: "working", note: "Contre-expertise" });
  emit({ type: "agent.tool", agent: "auditor", label: "Consulte sa skill de contre-expertise" });
  log("L'auditeur relit les analyses.", "auditor");
  const reportsText = [...reports.values()]
    .map((r) => `<rapport agent="${r.agent}" auteur="${AGENTS[r.agent].name}">\n${r.raw}\n</rapport>`)
    .join("\n\n");
  const missingFirst = SPECIALISTS.filter((a) => !reports.has(a));
  const auditorSystem = await systemFor("auditor", memory);
  const audit = (effort: Effort): Promise<Audit> =>
    caller.structured({
      agent: "auditor",
      system: auditorSystem,
      effort,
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
              text: `Rapports des spécialistes :\n\n${reportsText}${seniorBlock()}${
                missingFirst.length ? `\n\n(Rapports manquants : ${missingFirst.join(", ")}.)` : ""
              }\n\nApplique ta méthode de contre-expertise. Rends :\n- verdict : VALIDE ou A_REVOIR ;\n- summary : 2-3 phrases pour le comité ;\n- challenges : au plus ${MAX_CHALLENGES} contestations, les plus graves d'abord, chacune ciblant un spécialiste présent (target parmi ${[
                ...reports.keys(),
              ].join(", ")}), avec claim (affirmation contestée, citée fidèlement), issue (problème + fait de la fiche + référence précise + attendu) et severity. Aucune contestation si tout est solide.`,
            },
          ],
        },
      ],
    });
  let auditResult: Audit;
  try {
    auditResult = await audit("high");
  } catch (error) {
    if (signal.aborted || (error instanceof AgentError && error.refusal)) throw error;
    log(`Contre-expertise à reprendre (${describeError(error)}).`, "auditor", "warn");
    try {
      auditResult = await audit("medium");
    } catch (retryError) {
      if (signal.aborted) throw retryError;
      emit({ type: "agent.status", agent: "auditor", status: "error", note: truncate(describeError(retryError), 140) });
      throw new Error(`La contre-expertise est obligatoire avant le dossier et a échoué : ${describeError(retryError)}`);
    }
  }
  const auditSummary = auditResult.summary.trim();
  emit({ type: "agent.delta", agent: "auditor", text: auditSummary });
  auditResult.challenges
    .filter((c) => reports.has(c.target))
    .slice(0, MAX_CHALLENGES)
    .forEach((c, i) => {
      const challenge: Challenge = {
        id: `c${i + 1}`,
        target: c.target,
        claim: c.claim.trim(),
        issue: c.issue.trim(),
        severity: c.severity,
      };
      challenges.push(challenge);
      emit({ type: "critic.challenge", challenge });
      emit({ type: "handoff", from: "auditor", to: c.target, kind: "challenge", label: truncate(`${c.severity} : ${c.issue}`, 110) });
      emit({ type: "agent.status", agent: c.target, status: "challenged" });
    });
  emit({ type: "critic.verdict", verdict: challenges.length > 0 ? auditResult.verdict : "VALIDE", summary: auditSummary });
  emit({ type: "agent.output", agent: "auditor", text: auditSummary, headline: truncate(auditSummary, 220) });
  emit({ type: "agent.status", agent: "auditor", status: "done" });
  log(
    challenges.length > 0
      ? `L'auditeur conteste ${challenges.length} conclusion${challenges.length > 1 ? "s" : ""}.`
      : "L'auditeur valide les analyses sans contestation.",
    "auditor",
  );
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
    let revisedText: string | null = null;
    try {
      const { text } = await caller.run({
        agent,
        system: systems.get(agent) ?? (await systemFor(agent, memory)),
        effort: "medium",
        maxTokens: MAX_TOKENS.revision,
        tools: registryToolsFor(agent, emit, signal),
        maxIterations: 3,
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
      if (agent === "aiact") {
        emitProvisionalVerdict(agent, text, headline, 0.75);
        revisedText = text;
      }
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
    // S8 — a revised qualification that becomes high-risk escalates (once per run).
    if (revisedText) await runEscalation(revisedText, "après révision");
  };

  if (byTarget.size > 0) {
    log(`${byTarget.size} spécialiste${byTarget.size > 1 ? "s" : ""} révise${byTarget.size > 1 ? "nt" : ""} leur analyse.`);
    const outcomes = await Promise.allSettled([...byTarget.entries()].map(([agent, list]) => runRevision(agent, list)));
    throwIfAborted(signal);
    for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
  }
  for (const agent of reports.keys()) {
    if (!byTarget.has(agent)) emit({ type: "agent.status", agent, status: "done" });
  }
  metrics();

  const finalReports = (): string =>
    [...reports.values()]
      .map(
        (r) =>
          `<rapport agent="${r.agent}" auteur="${AGENTS[r.agent].name}"${r.revised ? ' revise="oui"' : ""}>\n${r.display}\n</rapport>`,
      )
      .join("\n\n") + seniorBlock();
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

  // (6) Contentious call + vote (S9) ----------------------------------------------------------------
  let voteRecord: VoteRecord | undefined;
  let voteCondition = "";
  if (voteEnabled && overBudget()) {
    log("Vote non lancé : plafond de coût du run atteint.", "coordinator", "warn");
  } else if (voteEnabled) {
    throwIfAborted(signal);
    try {
      const outcome = await runVote({
        caller,
        emit,
        signal,
        log,
        kase,
        memory,
        runId,
        coordinatorSystem,
        reportsText: finalReports(),
        challengeText,
        aiactDisplay: reports.get("aiact")?.display ?? "",
        seniorText: seniorBlock(),
        overBudget,
      });
      if (outcome) {
        voteRecord = outcome.record;
        voteCondition = outcome.condition;
      }
    } catch (error) {
      if (signal.aborted) throw error;
      log(`Le vote n'a pas pu se tenir (${describeError(error)}).`, "coordinator", "warn");
    }
    metrics();
  }

  // (7) Synthesis (+ firm voice, S1) ----------------------------------------------------------------
  throwIfAborted(signal);
  emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Rédige le dossier de décision" });
  log("Le coordinateur rédige le dossier de décision.", "coordinator");
  let synthesisSystem = coordinatorSystem;
  if (firmVoice) {
    const voice = await loadVoiceSkill();
    if (!voice.fromFile) log("Skill devoteam-voice introuvable : charte de voix intégrée utilisée.", "coordinator", "warn");
    emit({ type: "agent.tool", agent: "coordinator", label: "Applique la skill devoteam-voice" });
    synthesisSystem = [
      ...coordinatorSystem,
      {
        type: "text",
        text: `# Voix du cabinet (skill devoteam-voice) — à appliquer au dossier final\n\n${voice.text}`,
        cache_control: { type: "ephemeral" },
      },
    ];
  }
  const missing = SPECIALISTS.filter((a) => !reports.has(a));
  const memoryContext = memoryBlock(memory);
  emit({ type: "agent.tool", agent: "coordinator", label: "Structure le dossier de décision (schéma JSON)" });
  const synthesisText = `Rapports finaux des spécialistes :\n\n${finalReports()}${
    missing.length ? `\n\n(Analyses manquantes, à signaler comme points à vérifier : ${missing.join(", ")}.)` : ""
  }\n\nContre-expertise de l'auditeur : ${auditSummary || "non disponible"}\nContestations et résolutions :\n${challengeText}${
    voteRecord
      ? `\n\nArbitrage soumis au vote (3 copies du Juriste) : ${voteRecord.question}\nDécision : ${voteRecord.decision}\nJustification : ${voteRecord.rationale}\nCondition à reprendre : ${voteCondition}`
      : ""
  }${memoryContext ? `\n\n${memoryContext}` : ""}\n\nRédige le dossier de décision go / no-go pour le comité IA, en JSON conforme au schéma :\n- caseId « ${kase.id} », projectName « ${kase.title} », organisation « ${kase.organisation} » ;\n- verdict, riskClass et role cohérents avec les rapports révisés${
    senior ? " et l'avis de l'associé·e senior (qui prévaut sur la qualification)" : ""
  } ; GO_SOUS_CONDITIONS si des écarts bloquants doivent être fermés avant production ;\n- executiveSummary : exactement 3 puces courtes ;\n- sections : une par spécialiste (agent = son identifiant), constats avec référence précise et statut ;\n- gaps : identifiants G1, G2…, owner = l'agent compétent, sévérité, référence ;\n- conditions : préalables à la mise en production (liste vide pour un GO sans réserve)${
    voteRecord ? ` ; inclure une condition commençant par « ${VOTE_CONDITION_PREFIX} »` : ""
  } ;\n- roadmap : 3 à 4 phases avec horizon, actions et effort en jours${
    firmVoice ? " ; chaque action nomme un responsable et une échéance" : ""
  } ;\n- costEstimate : chiffrage de l'architecte cloud en euros avec hypothèses explicites ;\n- challengesResolved : chaque contestation de l'auditeur et sa résolution ;\n- humanSignOff : les fonctions qui doivent signer (l'humain reste responsable) ;\n- whatThisMeansForYou : ${
    firmVoice
      ? "3 à 5 puces « Ce que cela signifie pour vous », dans la voix Devoteam (concrètes, orientées décision et action, avec responsables et échéances)"
      : "liste vide (voix neutre)"
  }.\nPour le calendrier AI Act, renvoie à la vérification du calendrier en vigueur (proposition Digital Omnibus).`;

  /** One synthesis attempt; a truncated, unparsable or off-schema dossier throws a retryable AgentError. */
  const synthesise = async (effort: Effort, retryNote: string): Promise<Dossier> => {
    const { text } = await caller.run({
      agent: "coordinator",
      system: synthesisSystem,
      effort,
      maxTokens: MAX_TOKENS.synthesis,
      format: DOSSIER_JSON_SCHEMA as unknown as JsonSchema,
      messages: [{ role: "user", content: [sheetBlock(kase), { type: "text", text: `${synthesisText}${retryNote}` }] }],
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
  const meaning = Array.isArray(dossier.whatThisMeansForYou)
    ? dossier.whatThisMeansForYou.filter((s): s is string => typeof s === "string" && s.trim() !== "")
    : [];
  dossier.whatThisMeansForYou = firmVoice ? meaning.slice(0, MAX_WHAT_IT_MEANS) : [];
  dossier.voice = firmVoice ? "devoteam" : "neutre";
  if (!Array.isArray(dossier.conditions)) dossier.conditions = [];
  if (voteRecord) {
    dossier.vote = voteRecord;
    if (!dossier.conditions.some((c) => typeof c === "string" && c.startsWith(VOTE_CONDITION_PREFIX))) {
      dossier.conditions.push(`${VOTE_CONDITION_PREFIX} ${voteCondition || voteRecord.decision}`);
    }
  }
  if (firmVoice) {
    emit({ type: "skill.applied", agent: "coordinator", skill: "devoteam-voice", label: "Voix Devoteam appliquée" });
  }
  emit({
    type: "verdict.update",
    verdict: dossier.verdict,
    riskClass: dossier.riskClass,
    confidence: 0.9,
    reason: truncate(dossier.verdictRationale, 280),
  });
  emit({ type: "dossier.ready", dossier });
  emit({
    type: "agent.output",
    agent: "coordinator",
    text: dossier.verdictRationale,
    headline: truncate(dossier.executiveSummary[0] ?? dossier.verdictRationale, 220),
  });
  log("Dossier de décision prêt : l'humain valide au lieu de rédiger.", "coordinator");
  metrics();

  // (8) Deep-dive loop (S10) -------------------------------------------------------------------------
  if (deepDiveEnabled && deepDiveMax > 0) {
    throwIfAborted(signal);
    const deepDives = await runDeepDives({
      caller,
      emit,
      signal,
      log,
      kase,
      dossier,
      memory,
      reports,
      coordinatorSystem,
      max: deepDiveMax,
      overBudget,
      maxCostUsd,
    });
    if (deepDives.length > 0) {
      dossier.deepDives = deepDives;
      emit({ type: "dossier.appendix", deepDives });
      log(`${deepDives.length} approfondissement(s) ajouté(s) en annexe du dossier.`, "coordinator");
    }
    metrics();
  }
  emit({ type: "agent.status", agent: "coordinator", status: "done" });

  // (9) Memory curator with the Memory tool (S3) ------------------------------------------------------
  throwIfAborted(signal);
  if (overBudget()) {
    log("Mémoire non mise à jour : plafond de coût du run atteint.", "coordinator", "warn");
  } else {
    await curateMemory({ caller, emit, signal, log, kase, dossier, memory, memFs, orgFile });
  }

  // (10) Done -------------------------------------------------------------------------------------
  metrics();
  emit({ type: "run.completed", elapsedMs: Date.now() - startedAt });
}

// ---------------------------------------------------------------------------------------------
// S9 — contentious call and 3-way vote
// ---------------------------------------------------------------------------------------------

interface VoteContext {
  caller: Caller;
  emit: EngineContext["emit"];
  signal: AbortSignal;
  log: Log;
  kase: ResolvedCase;
  memory: MemoryItem[];
  runId: string;
  coordinatorSystem: BetaTextBlockParam[];
  reportsText: string;
  challengeText: string;
  aiactDisplay: string;
  seniorText: string;
  overBudget: () => boolean;
}

async function runVote(v: VoteContext): Promise<{ record: VoteRecord; condition: string } | null> {
  const { caller, emit, signal, log, kase } = v;
  emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Cherche l'arbitrage contesté" });
  const call = await caller.structured({
    agent: "coordinator",
    system: v.coordinatorSystem,
    effort: "low",
    maxTokens: MAX_TOKENS.contentious,
    schema: CONTENTIOUS_SCHEMA,
    guard: isContentiousCall,
    messages: [
      {
        role: "user",
        content: [
          sheetBlock(kase),
          {
            type: "text",
            text: `Rapports révisés :\n\n${v.reportsText}\n\nContestations :\n${v.challengeText}\n\nAvant de rédiger le dossier : y a-t-il un arbitrage contesté, c'est-à-dire une question fermée sur laquelle des experts raisonnables divergeraient et dont la réponse change les conditions du go (par exemple : autoriser un pilote restreint avant la levée des écarts bloquants) ?\n- Si oui : contentious = true, question en une phrase terminée par « ? » (précise le périmètre et les garde-fous), stakes = pourquoi les avis divergent (1-2 phrases).\n- Sinon : contentious = false, question et stakes vides.`,
          },
        ],
      },
    ],
  });
  const question = truncate(call.question, 300);
  if (!call.contentious || !question) {
    log("Pas d'arbitrage contesté : pas de vote.", "coordinator");
    return null;
  }
  if (v.overBudget()) {
    log("Vote non lancé : plafond de coût du run atteint.", "coordinator", "warn");
    return null;
  }
  const voteId = `${v.runId}-vote`;
  emit({
    type: "vote.started",
    voteId,
    question,
    voters: STANCES.map((s) => ({ voterId: `aiact-${s.stance}`, stance: s.stance, label: s.label })),
  });
  emit({ type: "agent.tool", agent: "aiact", label: "Vote : trois copies du Juriste (prudent, équilibré, offensif)" });
  log(`Arbitrage soumis au vote : ${question}`, "coordinator");
  const ballots = await Promise.allSettled(
    STANCES.map(async (s): Promise<{ stance: VoteStance; ballot: Ballot }> => {
      const ballot = await caller.structured({
        agent: "aiact",
        system: await systemFor("aiact", v.memory, s.instruction),
        effort: "medium",
        maxTokens: MAX_TOKENS.ballot,
        schema: BALLOT_SCHEMA,
        guard: isBallot,
        messages: [
          {
            role: "user",
            content: [
              sheetBlock(kase),
              {
                type: "text",
                text: `Ta qualification révisée :\n${v.aiactDisplay || "(indisponible)"}${v.seniorText}\n\nContexte : ${truncate(call.stakes, 400)}\n\nQuestion soumise au vote : ${question}\nVote OUI, NON ou NUANCE (oui sous conditions précises) selon ta posture, et justifie en 2-3 phrases sourcées (articles).`,
              },
            ],
          },
        ],
      });
      emit({
        type: "vote.ballot",
        voteId,
        voterId: `aiact-${s.stance}`,
        stance: s.stance,
        position: ballot.position,
        rationale: truncate(ballot.rationale, 600),
      });
      return { stance: s.stance, ballot };
    }),
  );
  throwIfAborted(signal);
  const cast = ballots.flatMap((b) => (b.status === "fulfilled" ? [b.value] : []));
  if (cast.length < 2) {
    log("Vote annulé : moins de deux bulletins exploitables.", "coordinator", "warn");
    return null;
  }
  const tally = Object.fromEntries(VOTE_POSITIONS.map((p) => [p, 0])) as Record<VotePosition, number>;
  for (const c of cast) tally[c.ballot.position] += 1;
  if (v.overBudget()) {
    // The vote is already on stage: close it with the tally instead of a coordinator synthesis.
    const majority = VOTE_POSITIONS.reduce((a, b) => (tally[b] > tally[a] ? b : a));
    const record: VoteRecord = {
      question,
      decision: `Majorité ${majority} (${tally[majority]}/${cast.length}) — synthèse non rédigée : plafond de coût atteint`,
      rationale: "Le plafond de coût du run est atteint : l'arbitrage reste à instruire par le comité à partir des bulletins.",
      ballots: cast.map((c) => ({ stance: c.stance, position: c.ballot.position, rationale: truncate(c.ballot.rationale, 600) })),
    };
    emit({ type: "vote.result", voteId, decision: record.decision, rationale: record.rationale, tally });
    log("Synthèse du vote non rédigée : plafond de coût du run atteint.", "coordinator", "warn");
    return { record, condition: "" };
  }
  const synthesis = await caller.structured({
    agent: "coordinator",
    system: v.coordinatorSystem,
    effort: "medium",
    maxTokens: MAX_TOKENS.voteSynthesis,
    schema: VOTE_SYNTHESIS_SCHEMA,
    guard: isVoteSynthesis,
    messages: [
      {
        role: "user",
        content: `Question : ${question}\n\nBulletins :\n${cast
          .map((c) => `- ${c.stance} : ${c.ballot.position} — ${c.ballot.rationale}`)
          .join("\n")}\n\nSynthétise le vote pour le comité :\n- decision : la décision recommandée en une phrase (ex. « Pilote autorisé sous conditions : … » ou « Pas de pilote avant … ») ;\n- rationale : 2-3 phrases qui expliquent l'arbitrage, y compris l'avis minoritaire ;\n- condition : la condition à inscrire au dossier, en une phrase actionnable.`,
      },
    ],
  });
  const record: VoteRecord = {
    question,
    decision: truncate(synthesis.decision, 400),
    rationale: truncate(synthesis.rationale, 800),
    ballots: cast.map((c) => ({ stance: c.stance, position: c.ballot.position, rationale: truncate(c.ballot.rationale, 600) })),
  };
  emit({ type: "vote.result", voteId, decision: record.decision, rationale: record.rationale, tally });
  log(`Vote : ${tally.OUI} oui, ${tally.NON} non, ${tally.NUANCE} nuancé — ${record.decision}`, "coordinator");
  return { record, condition: truncate(synthesis.condition, 400) };
}

// ---------------------------------------------------------------------------------------------
// S10 — deep-dive loop
// ---------------------------------------------------------------------------------------------

interface DeepDiveContext {
  caller: Caller;
  emit: EngineContext["emit"];
  signal: AbortSignal;
  log: Log;
  kase: ResolvedCase;
  dossier: Dossier;
  memory: MemoryItem[];
  reports: Map<AgentId, Report>;
  coordinatorSystem: BetaTextBlockParam[];
  max: number;
  overBudget: () => boolean;
  maxCostUsd: number;
}

async function runDeepDives(c: DeepDiveContext): Promise<DeepDive[]> {
  const { caller, emit, signal, log, kase, dossier } = c;
  const deepDives: DeepDive[] = [];
  const digest = JSON.stringify({
    verdict: dossier.verdict,
    riskClass: dossier.riskClass,
    role: dossier.role,
    executiveSummary: dossier.executiveSummary,
    verdictRationale: dossier.verdictRationale,
    conditions: dossier.conditions,
    gaps: dossier.gaps.map((g) => ({ id: g.id, title: g.title, severity: g.severity, owner: g.owner })),
    costEstimate: dossier.costEstimate,
  });
  const roster = SPECIALISTS.map((id) => `- ${id} : ${AGENTS[id].name}`).join("\n");

  const decide = async (iteration: number): Promise<DeepDiveDecision | null> => {
    if (c.overBudget()) {
      log(`Approfondissement arrêté : plafond de coût atteint (${c.maxCostUsd} $).`, "coordinator", "warn");
      return null;
    }
    const history = deepDives
      .map((d) => `Q${d.iteration} (${d.investigator}) : ${d.question}\nR${d.iteration} : ${d.finding}`)
      .join("\n\n");
    const decision = await caller.structured({
      agent: "coordinator",
      system: c.coordinatorSystem,
      effort: "low",
      maxTokens: MAX_TOKENS.deepDiveDecision,
      schema: DEEPDIVE_SCHEMA,
      guard: isDeepDiveDecision,
      messages: [
        {
          role: "user",
          content: [
            sheetBlock(kase),
            {
              type: "text",
              text: `Dossier remis au comité (résumé JSON) :\n${digest}\n\n${
                iteration === 1
                  ? "Quelle est l'hypothèse la plus risquée de ce dossier ? Formule une question d'investigation précise et vérifiable, et choisis le spécialiste qui enquêtera (il peut interroger le registre de l'organisation). stop = false, sauf si le dossier ne repose sur aucune hypothèse fragile."
                  : `Approfondissements déjà menés :\n${history}\n\nLa réponse change-t-elle le dossier ou ouvre-t-elle une hypothèse encore plus risquée ? stop = true si le dossier est suffisamment étayé ; sinon la question suivante (différente des précédentes) et son enquêteur. ${c.max - deepDives.length} itération(s) restante(s) au plus.`
              }\n\nSpécialistes :\n${roster}\nrationale : une phrase.`,
            },
          ],
        },
      ],
    });
    if (!decision.stop && !decision.question.trim()) return null;
    return decision;
  };

  const investigate = async (iteration: number, d: DeepDiveDecision): Promise<string> => {
    const agent = d.investigator;
    const separator = `\n\n---\n**Approfondissement n° ${iteration}**\n`;
    emit({ type: "agent.status", agent, status: "working", note: `Approfondissement n° ${iteration}` });
    const deltas = new DeltaEmitter(emit, agent, null);
    deltas.push(separator);
    try {
      const { text } = await caller.run({
        agent,
        system: await systemFor(agent, c.memory),
        effort: "medium",
        maxTokens: MAX_TOKENS.investigation,
        tools: registryToolsFor(agent, emit, signal),
        maxIterations: 3,
        onText: (t) => deltas.push(t),
        messages: [
          {
            role: "user",
            content: [
              sheetBlock(kase),
              {
                type: "text",
                text: `Dossier remis au comité (résumé JSON) :\n${digest}\n\nLe coordinateur te confie un approfondissement : ${d.question}\n(Pourquoi : ${d.rationale})\n\nEnquête (registre de l'organisation si utile), puis réponds en 150 mots au plus : première ligne « **Conclusion :** … », puis ce qui confirme ou infirme l'hypothèse, et l'impact sur le dossier (condition à ajouter ou à modifier). Signale « à vérifier » ce que tu ne peux pas établir.`,
              },
            ],
          },
        ],
      });
      deltas.close();
      const headline = headlineOf(text);
      const report = c.reports.get(agent);
      const display = `${report?.display ?? ""}${separator}${text}`.trim();
      if (report) c.reports.set(agent, { ...report, display });
      emit({ type: "agent.output", agent, text: display, headline });
      emit({ type: "handoff", from: agent, to: "coordinator", kind: "report", label: truncate(headline, 110) });
      emit({ type: "agent.status", agent, status: "done" });
      return text.trim();
    } finally {
      deltas.dispose();
    }
  };

  try {
    emit({ type: "agent.status", agent: "coordinator", status: "working", note: "Cherche l'hypothèse la plus risquée" });
    let decision = await decide(1);
    if (decision?.stop) log("Le coordinateur ne voit pas d'hypothèse à approfondir.", "coordinator");
    for (let iteration = 1; decision && !decision.stop && iteration <= c.max; iteration++) {
      throwIfAborted(signal);
      const question = truncate(decision.question, 300);
      emit({ type: "deepdive.question", iteration, question, investigator: decision.investigator });
      emit({ type: "handoff", from: "coordinator", to: decision.investigator, kind: "brief", label: truncate(question, 110) });
      const answer = await investigate(iteration, { ...decision, question });
      deepDives.push({ iteration, question, finding: truncateBlock(answer, 1800), investigator: decision.investigator });
      const last = iteration >= c.max || c.overBudget();
      let next: DeepDiveDecision | null = null;
      if (!last) {
        try {
          next = await decide(iteration + 1);
        } catch (error) {
          if (signal.aborted) throw error;
          log(`Décision d'approfondissement impossible (${describeError(error)}).`, "coordinator", "warn");
        }
      }
      const stop = last || !next || next.stop;
      emit({ type: "deepdive.answer", iteration, answer: truncateBlock(answer, 900), stop });
      decision = stop ? null : next;
    }
  } catch (error) {
    if (signal.aborted) throw error;
    log(`Approfondissement interrompu (${describeError(error)}).`, "coordinator", "warn");
  }
  return deepDives;
}

// ---------------------------------------------------------------------------------------------
// S3 — memory curator (Memory tool)
// ---------------------------------------------------------------------------------------------

interface CuratorContext {
  caller: Caller;
  emit: EngineContext["emit"];
  signal: AbortSignal;
  log: Log;
  kase: ResolvedCase;
  dossier: Dossier;
  memory: MemoryItem[];
  memFs: MemoryFs;
  orgFile: string;
}

async function curateMemory(c: CuratorContext): Promise<void> {
  const { caller, emit, signal, log, kase, dossier } = c;
  try {
    emit({ type: "agent.tool", agent: "coordinator", label: "Met à jour la mémoire (organisation + cabinet)" });
    const agentIds = (Object.keys(AGENTS) as AgentId[]).filter((a) => a !== "messenger").join(", ");
    await caller.run({
      agent: "coordinator",
      system: [
        {
          type: "text",
          text: `Tu es le curateur de mémoire de l'essaim AI Clearance (Devoteam). Nous sommes le ${TODAY}. Tu tiens deux fichiers avec l'outil memory :\n- ${c.orgFile} : faits DURABLES sur l'organisation « ${kase.organisation} » (contrats, hébergement validé, registres tenus, gouvernance, fournisseurs, politiques internes, consultations faites) qui feront gagner du temps sur son PROCHAIN projet. Jamais les conclusions propres au projet (classe de risque, verdict, écarts du projet).\n- ${CABINET_FILE} : leçons TRANSVERSES du cabinet, réutilisables pour TOUS les clients (ex. « Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD »). Anonymisées : jamais le nom d'un client ni d'un projet.\nFormat strict, une puce par fait : « - [cle.stable] fait en une phrase (agent) », agent parmi ${agentIds}. En-tête « # … » en première ligne. Français. Aucun secret ni donnée personnelle.`,
        },
      ],
      effort: "low",
      maxTokens: MAX_TOKENS.memory,
      maxIterations: 8,
      tools: [memoryTool("coordinator", c.memFs, emit)],
      messages: [
        {
          role: "user",
          content: `Projet analysé : ${kase.title} (${kase.organisation}).\n\nDossier produit (JSON) :\n${JSON.stringify({
            ...dossier,
            sections: dossier.sections.map((s) => ({ agent: s.agent, title: s.title, summary: s.summary })),
          })}\n\n1. Regarde l'état actuel : « view » sur /memories (et sur les fichiers existants).\n2. Mets à jour ${c.orgFile} (create s'il n'existe pas) : au plus 6 faits nouveaux ou mis à jour (réutilise la même clé pour mettre à jour, ne duplique pas).\n3. Mets à jour ${CABINET_FILE} (create s'il n'existe pas) : au plus 3 leçons transverses nouvelles.\n4. Termine par une phrase de compte rendu.`,
        },
      ],
    });
    const after = memoryItemsFromFs(c.memFs, { organisation: kase.organisation, source: kase.title, previous: c.memory });
    const learned = changedMemoryItems(after, c.memory).slice(0, MAX_LEARNED_ITEMS);
    if (learned.length > 0) {
      emit({ type: "memory.learned", items: learned });
      const cabinet = learned.filter((m) => m.scope === "cabinet").length;
      log(
        `L'équipe retient ${learned.length - cabinet} fait(s) pour ${kase.organisation} et ${cabinet} leçon(s) pour le cabinet.`,
        "coordinator",
      );
    } else {
      log("Aucun fait nouveau à mémoriser.", "coordinator");
    }
  } catch (error) {
    if (signal.aborted) throw error;
    log(`La mise à jour de la mémoire a échoué (${describeError(error)}).`, undefined, "warn");
  }
}
