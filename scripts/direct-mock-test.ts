/**
 * Offline test of the direct engine + Messager (no network, no API key):
 *   node --experimental-strip-types scripts/direct-mock-test.ts
 *
 * Injects a mock Claude client (setClientFactory) that answers every step of the run with canned
 * streaming responses, then checks the event sequence: every stretch-goal event type is present, in
 * a coherent order, and the run ends with exactly one run.completed. Also covers: all options off,
 * an aborted run (no unhandled rejection), and the Memory tool's virtual filesystem.
 */

import assert from "node:assert/strict";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

// --- resolve extensionless relative imports and the "@/" alias (Next.js style) under plain Node ------
const ROOT = pathToFileURL(path.resolve(import.meta.dirname, "..") + "/").href;
const HOOK = `
const ROOT = ${JSON.stringify(ROOT)};
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), ROOT).href;
  // The managed engine uses TypeScript-only syntax (parameter properties) that strip-only mode rejects,
  // and is not exercised here: serve a stub.
  if ((specifier === "./managed" || specifier === "./managed.ts") && context.parentURL?.endsWith("/lib/engines/index.ts")) {
    return { url: "data:text/javascript,export async function runManaged(){throw new Error('stub')}", shortCircuit: true };
  }
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    const local = specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("file:");
    if (!local || /\\.[cm]?[jt]sx?$/.test(specifier)) throw error;
    for (const suffix of [".ts", ".tsx", "/index.ts"]) {
      try { return await nextResolve(specifier + suffix, context); } catch {}
    }
    throw error;
  }
}
export async function load(url, context, nextLoad) {
  // Our .ts files are ES modules: say so, instead of letting Node guess (and warn).
  if (url.startsWith("file:") && url.endsWith(".ts") && !url.includes("/node_modules/")) {
    return nextLoad(url, { ...context, format: "module-typescript" });
  }
  return nextLoad(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(HOOK)}`);

// Every model call is mocked; the key only enables the Messager's model path.
process.env.ANTHROPIC_API_KEY = "mock-key-not-used";
process.env.CLEARANCE_DEEPDIVE_MAX = "2";
process.env.CLEARANCE_MAX_COST_USD = "10";
delete process.env.SLACK_WEBHOOK_URL;
delete process.env.CLEARANCE_MODEL_LEAD;
delete process.env.CLEARANCE_MODEL_SPECIALIST;
delete process.env.CLEARANCE_MODEL_FAST;

const unhandled: unknown[] = [];
process.on("unhandledRejection", (reason) => unhandled.push(reason));

type Json = Record<string, any>;
type RunEvent = Json & { type: string };

const { setClientFactory } = await import("../lib/engines/direct.ts");
const { runEngine } = await import("../lib/engines/index.ts");
const memoryToolModule = await import("../lib/memory-tool.ts");
const { MemoryFs, memoryItemsFromFs, changedMemoryItems, organisationFile, CABINET_FILE } = memoryToolModule;

const ORG = "Banque Hexagone (fictive)";
const ORG_FILE = organisationFile(ORG);

// ---------------------------------------------------------------------------------------------
// Mock client
// ---------------------------------------------------------------------------------------------

const requests: Json[] = [];
let toolSeq = 0;

function systemText(params: Json): string {
  return (params.system ?? []).map((b: Json) => b.text ?? "").join("\n");
}

function lastUser(params: Json): Json {
  return params.messages[params.messages.length - 1];
}

function userText(params: Json): string {
  return params.messages
    .filter((m: Json) => m.role === "user")
    .map((m: Json) => (typeof m.content === "string" ? m.content : m.content.map((b: Json) => b.text ?? "").join("\n")))
    .join("\n");
}

/** Number of tool rounds already done in this conversation. */
function rounds(params: Json): number {
  return params.messages.filter((m: Json) => m.role === "assistant" && Array.isArray(m.content)).length;
}

function toolUse(name: string, input: Json): Json {
  toolSeq += 1;
  return { type: "tool_use", id: `toolu_mock_${toolSeq}`, name, input };
}

function message(params: Json, content: Json[], stop: string): Json {
  return {
    id: `msg_mock_${requests.length}`,
    type: "message",
    role: "assistant",
    model: params.model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 100, cache_read_input_tokens: 500 },
  };
}

const text = (params: Json, t: string) => message(params, [{ type: "text", text: t }], "end_turn");
const json = (params: Json, value: unknown) => text(params, JSON.stringify(value));
const tools = (params: Json, ...uses: Json[]) => message(params, [{ type: "text", text: "Je consulte le registre." }, ...uses], "tool_use");

const DOSSIER = {
  caseId: "x",
  projectName: "x",
  organisation: "x",
  verdict: "GO_SOUS_CONDITIONS",
  riskClass: "HAUT_RISQUE",
  role: "FOURNISSEUR_ET_DEPLOYEUR",
  executiveSummary: ["Haut risque (annexe III, point 5 b)).", "Fournisseur et déployeur.", "Go sous conditions."],
  verdictRationale: "Écarts bloquants à lever avant la production.",
  sections: [{ agent: "aiact", title: "AI Act", summary: "Haut risque.", findings: [{ label: "Annexe III 5 b)", detail: "Score de crédit.", reference: "AI Act annexe III", status: "ecart" }] }],
  gaps: [{ id: "G1", title: "FRIA", detail: "À réaliser.", owner: "aiact", severity: "bloquant", reference: "AI Act art. 27" }],
  conditions: ["Réaliser l'AIPD (RGPD art. 35)."],
  roadmap: [{ phase: "Conformité", horizon: "T1", actions: ["AIPD — DPO, fin mars"], effortDays: 20 }],
  costEstimate: { buildEur: 300000, runEurPerMonth: 12000, assumptions: "Région UE." },
  challengesResolved: [{ challenge: "c1", resolution: "Accepté." }],
  humanSignOff: ["Comité IA", "DPO"],
  whatThisMeansForYou: ["Vous lancez l'AIPD cette semaine.", "Votre DPO signe avant fin mars.", "Le pilote reste fermé.", "Nous livrons la FRIA en 6 semaines."],
};

function respond(params: Json): Json {
  const system = systemText(params);
  const schema = params.output_config?.format?.schema;
  const props = Object.keys(schema?.properties ?? {});
  const r = rounds(params);
  const users = userText(params);

  // Messager (fast model)
  if (system.includes("Messager")) {
    const facts = /Faits : (.*)/.exec(users)?.[1] ?? "";
    return text(params, `« Ligne Haiku : ${facts.slice(0, 80)} »`);
  }
  // Memory curator
  if (system.includes("curateur de mémoire")) {
    if (r === 0) return tools(params, toolUse("memory", { command: "view", path: "/memories" }));
    if (r === 1) {
      return tools(
        params,
        toolUse("memory", {
          command: "str_replace",
          path: ORG_FILE,
          old_str: "- [hosting.eu] Hébergement UE validé pour les données clients. (cloud)",
          new_str: "- [hosting.eu] Hébergement UE validé et contractualisé (avenant 2026). (cloud)",
        }),
        toolUse("memory", {
          command: "insert",
          path: ORG_FILE,
          insert_line: 4,
          insert_text: "- [dora.registre-llm] Le fournisseur LLM américain figure au registre DORA, clauses art. 30 en cours. (security)",
        }),
        toolUse("memory", {
          command: "create",
          path: CABINET_FILE,
          file_text:
            "# Mémoire du cabinet\n\n- [rgpd.art22-suivi-score] Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD. (privacy)\n- [aiact.annexe3-5b] Un score de crédit de particuliers relève de l'annexe III 5 b) : pas de dérogation 6(3) en cas de profilage. (aiact)\n",
        }),
        toolUse("memory", { command: "view", path: "/memories/../etc/passwd" }),
      );
    }
    return text(params, "Mémoire mise à jour.");
  }
  // Plan (with memory recall)
  if (props.includes("briefs")) {
    const names = (params.tools ?? []).map((t: Json) => t.name);
    if (names.includes("memory") && r === 0) {
      return tools(
        params,
        toolUse("memory", { command: "view", path: "/memories" }),
        toolUse("rechercher_precedents", { organisation: ORG, requete: "scoring crédit" }),
      );
    }
    if (names.includes("memory") && r === 1) {
      return tools(
        params,
        toolUse("memory", { command: "view", path: ORG_FILE }),
        toolUse("memory", { command: "view", path: CABINET_FILE, view_range: [1, -1] }),
      );
    }
    return json(params, {
      summary: "CreditSense : score de crédit interne suivi à 94 % par les conseillers.",
      briefs: ["aiact", "privacy", "security", "cloud"].map((agent) => ({ agent, brief: `Brief ${agent}.` })),
    });
  }
  if (props.includes("challenges")) {
    return json(params, {
      verdict: "A_REVOIR",
      summary: "La qualification ignore l'annexe III 5 b) ; l'art. 22 RGPD est sous-estimé.",
      challenges: [
        { target: "aiact", claim: "Risque limité", issue: "Annexe III 5 b) : score de crédit, profilage, pas de 6(3).", severity: "bloquant" },
        { target: "privacy", claim: "Art. 22 non applicable", issue: "SCHUFA par analogie : suivi à 94 %.", severity: "majeur" },
      ],
    });
  }
  if (props.includes("contentious")) {
    return json(params, {
      contentious: true,
      question: "Faut-il autoriser un pilote restreint (2 agences, score masqué au conseiller) avant la levée des écarts bloquants ?",
      stakes: "Valeur d'apprentissage contre exposition de clients réels.",
    });
  }
  if (props.includes("position")) {
    const position = system.includes("PRUDENTE") ? "NON" : system.includes("OFFENSIVE") ? "OUI" : "NUANCE";
    return json(params, { position, rationale: `Position ${position} (AI Act art. 26).` });
  }
  if (props.includes("condition")) {
    return json(params, {
      decision: "Pilote autorisé sous conditions : 2 agences, score masqué, FRIA lancée.",
      rationale: "Majorité nuancée ; l'avis prudent est repris dans les garde-fous.",
      condition: "Pilote limité à 2 agences, score masqué, après lancement de la FRIA.",
    });
  }
  if (props.includes("whatThisMeansForYou")) return json(params, DOSSIER);
  if (props.includes("investigator")) {
    const second = users.includes("Approfondissements déjà menés");
    return json(params, {
      stop: false,
      question: second ? "La base légale couvre-t-elle les catégories de dépenses ?" : "La région UE du fournisseur LLM est-elle contractualisée ?",
      investigator: second ? "privacy" : "cloud",
      rationale: "Hypothèse porteuse du verdict.",
    });
  }
  // Free-text agents
  if (system.includes("Associé·e juridique senior")) {
    return text(params, "**Conclusion :** confirmé — haut risque, annexe III 5 b).\nObligations art. 16 et 26.\nVERDICT_PROVISOIRE: HAUT_RISQUE|FOURNISSEUR_ET_DEPLOYEUR");
  }
  const agent = /Tu es « ([^»]+) »/.exec(system)?.[1] ?? "?";
  const isRevision = users.includes("L'auditeur (contre-expertise) conteste");
  const isDeepDive = users.includes("te confie un approfondissement");
  const names = (params.tools ?? []).map((t: Json) => t.name);
  if (!isRevision && !isDeepDive && r === 0 && names.length > 0) {
    if (agent === "Juriste AI Act") {
      return tools(
        params,
        toolUse("inventaire_ia", { organisation: ORG, filtre: "crédit" }),
        toolUse("rechercher_precedents", { organisation: ORG, requete: "score" }),
      );
    }
    if (agent === "Expert·e Cyber") return tools(params, toolUse("registre_fournisseurs", { organisation: ORG }));
    return tools(params, toolUse("registre_fournisseurs", { organisation: ORG, fournisseur: "fournisseur LLM" }));
  }
  if (isDeepDive && r === 0 && names.length > 0) {
    return tools(params, toolUse("registre_fournisseurs", { organisation: ORG, fournisseur: "LLM US" }));
  }
  if (agent === "Juriste AI Act") {
    return isRevision
      ? text(params, "**Conclusion :** haut risque (annexe III 5 b)), profilage : pas de 6(3).\nVERDICT_PROVISOIRE: HAUT_RISQUE|FOURNISSEUR_ET_DEPLOYEUR")
      : text(params, "**Conclusion :** risque limité.\nAnalyse…\nVERDICT_PROVISOIRE: RISQUE_LIMITE|DEPLOYEUR");
  }
  return text(params, `**Conclusion :** analyse de ${agent}${isRevision ? " révisée" : ""}${isDeepDive ? " (approfondissement)" : ""}.\nDétails.`);
}

function mockClient() {
  return {
    beta: {
      messages: {
        stream(params: Json, options?: { signal?: AbortSignal }) {
          requests.push(params);
          const listeners: ((t: string) => void)[] = [];
          return {
            on(event: string, listener: (t: string) => void) {
              if (event === "text") listeners.push(listener);
              return this;
            },
            async finalMessage() {
              await new Promise((resolve) => setTimeout(resolve, 3));
              if (options?.signal?.aborted) throw new Error("Request was aborted.");
              const msg = respond(params);
              for (const block of msg.content) {
                if (block.type !== "text") continue;
                for (let i = 0; i < block.text.length; i += 17) for (const l of listeners) l(block.text.slice(i, i + 17));
              }
              return msg;
            },
          };
        },
      },
    },
  };
}

setClientFactory(mockClient as never);

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const MEMORY = [
  { key: "hosting.eu", fact: "Hébergement UE validé pour les données clients.", agent: "cloud", source: "Copilote", scope: "organisation" },
  { key: "dpo.process", fact: "Le DPO valide les AIPD en comité mensuel.", agent: "privacy", source: "Copilote", scope: "organisation" },
  { key: "rgpd.minimisation", fact: "Toujours vérifier la minimisation des catégories de transactions.", agent: "privacy", source: "Assureur", scope: "cabinet" },
];

async function run(options: Json, memory: Json[] = MEMORY, signal?: AbortSignal): Promise<{ events: RunEvent[]; error: unknown }> {
  const events: RunEvent[] = [];
  let error: unknown = null;
  try {
    await runEngine("direct", {
      request: { caseId: "creditsense", engine: "direct", memory, options },
      emit: (e: RunEvent) => events.push(e),
      signal: signal ?? new AbortController().signal,
      runId: "run_mock",
    } as never);
  } catch (e) {
    error = e;
  }
  return { events, error };
}

const indexOf = (events: RunEvent[], type: string, from = 0) => events.findIndex((e, i) => i >= from && e.type === type);
const lastIndexOf = (events: RunEvent[], type: string) => events.map((e) => e.type).lastIndexOf(type);
const of = (events: RunEvent[], type: string) => events.filter((e) => e.type === type);

// ---------------------------------------------------------------------------------------------
// 1. Full run
// ---------------------------------------------------------------------------------------------

{
  const { events, error } = await run({});
  assert.equal(error, null, `run failed: ${error instanceof Error ? error.stack : String(error)}`);
  const types = new Set(events.map((e) => e.type));
  const required = [
    "run.started", "memory.tool", "memory.recalled", "coordinator.plan", "handoff", "agent.status", "agent.delta",
    "agent.output", "agent.tool", "mcp.call", "verdict.update", "escalation", "critic.challenge", "critic.verdict",
    "vote.started", "vote.ballot", "vote.result", "skill.applied", "dossier.ready", "deepdive.question",
    "deepdive.answer", "dossier.appendix", "memory.learned", "notify", "metrics", "log", "run.completed",
  ];
  for (const type of required) assert.ok(types.has(type), `missing event type: ${type}`);
  assert.ok(!types.has("run.error"), "unexpected run.error");

  // Terminal event: exactly one, last.
  assert.equal(of(events, "run.completed").length, 1);
  assert.equal(events[events.length - 1].type, "run.completed");

  // Roster includes the Messager; the senior joins through escalation.
  const started = events[0];
  assert.equal(started.type, "run.started");
  assert.ok(started.roster.includes("messenger") && !started.roster.includes("senior"));

  // S3 recall: memory tool views happen before memory.recalled, which precedes the plan.
  const firstMemTool = indexOf(events, "memory.tool");
  assert.ok(firstMemTool < indexOf(events, "memory.recalled"));
  assert.ok(indexOf(events, "memory.recalled") < indexOf(events, "coordinator.plan"));
  assert.ok(of(events, "memory.tool").slice(0, 3).every((e) => e.command === "view" && e.agent === "coordinator"));

  // S4 fan-out: the 4 briefs are emitted together, right after the plan.
  const planAt = indexOf(events, "coordinator.plan");
  const briefWindow = events.slice(planAt + 1, planAt + 9);
  assert.equal(briefWindow.filter((e) => e.type === "handoff" && e.kind === "brief").length, 4);
  assert.ok(briefWindow.every((e) => e.type === "handoff" || (e.type === "agent.status" && e.status === "briefed")));

  // S5: registry calls on stage, invalid input refused (security forgot "fournisseur").
  const mcp = of(events, "mcp.call");
  assert.ok(mcp.some((e) => e.agent === "aiact" && e.tool === "inventaire_ia" && e.server === "registre-ia"));
  assert.ok(mcp.some((e) => e.agent === "cloud" && e.tool === "registre_fournisseurs"));
  assert.ok(mcp.some((e) => e.agent === "security" && e.result.startsWith("Entrée refusée")));
  assert.ok(mcp.some((e) => e.agent === "coordinator" && e.tool === "rechercher_precedents"));

  // S8: flip RISQUE_LIMITE -> HAUT_RISQUE after revision, then escalation to the senior, once.
  const verdicts = of(events, "verdict.update").map((e) => e.riskClass);
  assert.deepEqual(verdicts.slice(0, 2), ["RISQUE_LIMITE", "HAUT_RISQUE"]);
  assert.equal(of(events, "escalation").length, 1);
  assert.ok(indexOf(events, "escalation") > indexOf(events, "critic.verdict"), "escalation re-checked after revision");
  assert.ok(events.some((e) => e.type === "agent.output" && e.agent === "senior"));

  // S2 critic before the vote; S9 vote before the dossier, three ballots.
  assert.ok(indexOf(events, "critic.verdict") < indexOf(events, "vote.started"));
  assert.equal(of(events, "vote.ballot").length, 3);
  const result = of(events, "vote.result")[0];
  assert.deepEqual(result.tally, { OUI: 1, NON: 1, NUANCE: 1 });
  assert.ok(indexOf(events, "vote.result") < indexOf(events, "dossier.ready"));

  // S1: voice applied before the dossier; dossier carries vote, voice and 3-5 bullets.
  assert.ok(indexOf(events, "skill.applied") < indexOf(events, "dossier.ready"));
  const dossier = of(events, "dossier.ready")[0].dossier;
  assert.equal(dossier.voice, "devoteam");
  assert.ok(dossier.whatThisMeansForYou.length >= 3 && dossier.whatThisMeansForYou.length <= 5);
  assert.equal(dossier.vote.ballots.length, 3);
  assert.ok(dossier.conditions.some((c: string) => c.startsWith("Arbitrage du vote :")));
  assert.equal(dossier.organisation, ORG);

  // S10: two iterations (max 2), appendix after the dossier, last answer stops.
  const questions = of(events, "deepdive.question");
  const answers = of(events, "deepdive.answer");
  assert.equal(questions.length, 2);
  assert.equal(answers.length, 2);
  assert.equal(answers[0].stop, false);
  assert.equal(answers[1].stop, true);
  assert.ok(indexOf(events, "dossier.appendix") > indexOf(events, "dossier.ready"));
  assert.equal(of(events, "dossier.appendix")[0].deepDives.length, 2);

  // S3 learning: both scopes, after the appendix; traversal refused by the memory tool.
  const learnedAt = indexOf(events, "memory.learned");
  assert.ok(learnedAt > indexOf(events, "dossier.appendix"));
  const learned = events[learnedAt].items;
  assert.ok(learned.some((m: Json) => m.scope === "organisation" && m.key === "hosting.eu" && m.source === "CreditSense"));
  assert.ok(learned.some((m: Json) => m.scope === "organisation" && m.key === "dora.registre-llm" && m.agent === "security"));
  assert.ok(learned.some((m: Json) => m.scope === "cabinet" && m.key === "rgpd.art22-suivi-score"));
  assert.ok(!learned.some((m: Json) => m.key === "dpo.process"), "unchanged facts are not re-learned");
  assert.ok(of(events, "memory.tool").some((e) => e.command === "view" && e.path === "/memories/../etc/passwd"), "traversal reported");

  // S6: notify lines written by the (mock) fast model, before run.completed; messenger usage in metrics.
  const notifies = of(events, "notify");
  assert.ok(notifies.length >= 8, `expected milestone lines, got ${notifies.length}`);
  assert.ok(notifies.every((n) => n.channel === "#comite-ia" && n.delivered === false && n.text.startsWith("Ligne Haiku")));
  assert.ok(notifies.some((n) => n.text.includes("bascule")), "verdict flip announced");
  assert.ok(notifies.some((n) => n.text.includes("Escalade")), "escalation announced");
  assert.ok(notifies.some((n) => n.text.includes("Vote du Juriste")), "vote announced");
  assert.ok(notifies.some((n) => n.text.includes("Dossier prêt")), "dossier announced");
  assert.ok(lastIndexOf(events, "notify") < events.length - 1);

  // API shapes: models per tier, adaptive thinking, effort, fallbacks, no tool_choice, eager streaming,
  // all tool results of one turn in ONE user message.
  for (const p of requests) {
    assert.deepEqual(p.thinking, { type: "adaptive" });
    assert.ok(["low", "medium", "high"].includes(p.output_config.effort));
    assert.equal(p.fallbacks, "default");
    assert.ok(!("tool_choice" in p));
    assert.ok(!("temperature" in p));
    assert.equal(p.messages[p.messages.length - 1].role, "user", "no prefill");
    for (const t of p.tools ?? []) {
      if (t.type === "memory_20250818") assert.equal(t.name, "memory");
      else assert.equal(t.eager_input_streaming, true);
    }
  }
  const modelOf = (pred: (p: Json) => boolean) => requests.find(pred)?.model;
  assert.equal(modelOf((p) => systemText(p).includes("Messager")), "claude-haiku-5-5");
  assert.equal(modelOf((p) => systemText(p).includes("Tu es « Expert·e RGPD »")), "claude-sonnet-5-5");
  assert.equal(modelOf((p) => systemText(p).includes("Tu es « Associé·e juridique senior »")), "claude-opus-5-5");
  assert.equal(modelOf((p) => "briefs" in (p.output_config?.format?.schema?.properties ?? {})), "claude-opus-5-5");
  const batched = requests.find((p) => {
    const last = lastUser(p);
    return Array.isArray(last.content) && last.content.filter((b: Json) => b.type === "tool_result").length === 4;
  });
  assert.ok(batched, "the curator's 4 tool results went back in one user message");

  if (process.argv.includes("--verbose")) {
    for (const e of events) {
      if (e.type === "agent.delta" || e.type === "metrics") continue;
      const detail = e.type === "notify" ? e.text : e.type === "log" ? e.message : e.type === "memory.tool" ? `${e.command} ${e.path}` : e.agent ?? "";
      console.log(`${e.type.padEnd(18)} ${String(detail).slice(0, 140)}`);
    }
  }
  const metrics = of(events, "metrics").at(-1)!;
  assert.ok(metrics.costUsd > 0 && metrics.inputTokens > 0);
  console.log(`full run ok: ${events.length} events, ${requests.length} requests, ${notifies.length} notify, cost ${metrics.costUsd} $`);
}

// ---------------------------------------------------------------------------------------------
// 2. All options off, no memory
// ---------------------------------------------------------------------------------------------

{
  requests.length = 0;
  const { events, error } = await run({ firmVoice: false, vote: false, deepDive: false, escalation: false }, []);
  assert.equal(error, null, String(error));
  for (const type of ["escalation", "vote.started", "skill.applied", "deepdive.question", "dossier.appendix", "memory.recalled"]) {
    assert.ok(!events.some((e) => e.type === type), `${type} must not fire when disabled`);
  }
  const dossier = of(events, "dossier.ready")[0].dossier;
  assert.deepEqual(dossier.whatThisMeansForYou, []);
  assert.equal(dossier.voice, "neutre");
  assert.equal(events[events.length - 1].type, "run.completed");
  assert.ok(!requests.some((p) => (p.tools ?? []).some((t: Json) => t.name === "memory") && "briefs" in (p.output_config?.format?.schema?.properties ?? {})));
  console.log(`options-off run ok: ${events.length} events`);
}

// ---------------------------------------------------------------------------------------------
// 3. Aborted run: rejects, no run.completed, no unhandled rejection
// ---------------------------------------------------------------------------------------------

{
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 40);
  const { events, error } = await run({}, MEMORY, controller.signal);
  assert.ok(error, "aborted run must reject");
  assert.ok(!events.some((e) => e.type === "run.completed"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  console.log(`aborted run ok: stopped after ${events.length} events`);
}

// ---------------------------------------------------------------------------------------------
// 4. Memory tool filesystem
// ---------------------------------------------------------------------------------------------

{
  const fs = MemoryFs.fromItems(MEMORY as never, ORG);
  assert.equal(fs.handle({ command: "view", path: "/memories/../../etc" }).isError, true);
  assert.equal(fs.handle({ command: "create", path: "/tmp/x.md", file_text: "x" }).isError, true);
  assert.equal(fs.handle({ command: "create", path: "/memories\\x", file_text: "x" }).isError, true);
  const listing = fs.handle({ command: "view", path: "/memories" });
  assert.ok(listing.text.includes(ORG_FILE) && listing.text.includes(CABINET_FILE));
  const ranged = fs.handle({ command: "view", path: ORG_FILE, view_range: [4, 4] });
  assert.ok(/^\s+4\t- \[hosting\.eu\]/m.test(ranged.text), ranged.text);
  assert.equal(fs.handle({ command: "view", path: ORG_FILE, view_range: [9, 2] }).isError, true);
  assert.equal(fs.handle({ command: "str_replace", path: ORG_FILE, old_str: "- [", new_str: "x" }).isError, true, "non-unique");
  assert.equal(fs.handle({ command: "create", path: "/memories/big.md", file_text: "x".repeat(20_000) }).isError, true);
  assert.equal(fs.handle({ command: "rename", old_path: CABINET_FILE, new_path: "/memories/archive/cabinet.md" }).isError, true, "protected");
  assert.equal(fs.handle({ command: "delete", path: CABINET_FILE }).isError, true, "protected");
  assert.equal(fs.handle({ command: "create", path: `${CABINET_FILE}/child.md`, file_text: "x" }).isError, true, "file under file");
  assert.equal(fs.handle({ command: "create", path: "/memories/archive/notes.md", file_text: "x" }).isError, false);
  assert.equal(fs.handle({ command: "delete", path: "/memories/archive" }).isError, false);
  // Cabinet lessons: a leaking lesson is dropped, a clean one gets the neutral source.
  const cabinet = fs.read(CABINET_FILE) ?? "";
  fs.handle({
    command: "create",
    path: CABINET_FILE,
    file_text: `${cabinet}\n- [leak.org] Chez Hexagone, le registre RI-0042 est en retard. (cloud)\n- [clean.lesson] Toujours tester la stratégie de sortie. (security)\n`,
  });
  assert.equal(fs.handle({ command: "delete", path: "/memories" }).isError, true);
  assert.equal(fs.handle({ command: "nope" }).isError, true);
  assert.equal(fs.handle(null).isError, true);
  fs.handle({ command: "insert", path: ORG_FILE, insert_line: 3, insert_text: "- [new.fact] Un fait neuf. (aiact)\n- pas une puce valide" });
  const items = memoryItemsFromFs(fs, { organisation: ORG, source: "Projet B", previous: MEMORY as never });
  assert.ok(items.some((m: Json) => m.key === "new.fact" && m.agent === "aiact" && m.source === "Projet B"));
  assert.ok(items.some((m: Json) => m.key === "hosting.eu" && m.source === "Copilote"));
  assert.ok(!items.some((m: Json) => m.key === "leak.org"), "leaking cabinet lesson dropped");
  assert.ok(items.some((m: Json) => m.key === "clean.lesson" && m.source === "Leçon du cabinet (anonymisée)"));
  const changed = changedMemoryItems(items, MEMORY as never);
  assert.deepEqual(changed.map((m: Json) => m.key).sort(), ["clean.lesson", "new.fact"]);
  console.log("memory tool ok");
}

assert.deepEqual(unhandled, [], `unhandled rejections: ${unhandled.map(String).join(", ")}`);
setClientFactory(null);
console.log("direct-mock-test: all checks passed");
