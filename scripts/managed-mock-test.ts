/**
 * Offline test of the Managed Agents engine's event mapping (no network, no API key).
 *
 *   node --experimental-strip-types scripts/managed-mock-test.ts
 *
 * Feeds synthetic Managed Agents event streams (primary + per-thread) through ManagedRunMapper and
 * asserts the RunEvents it produces: S4 single-message fan-out, S5 registry MCP calls, S8 escalation
 * to the senior partner, S2 mandatory audit and revisions, S9 three-stance vote, S3 memory-store tool
 * use and memory.learned (both scopes), S1 firm voice, S10 deep dives, tool-permission policy, idle
 * handling and option switches. Exits 1 on the first failed assertion.
 */

import assert from "node:assert/strict";
import { AGENTS, type AgentId } from "../lib/agents.ts";
import type { Dossier } from "../lib/dossier.ts";
import {
  MARKERS,
  ManagedRunMapper,
  RunFailure,
  budgetCents,
  effectiveOptions,
  memoryMountPath,
  parseBallots,
  parseCoordinatorMarkers,
  parseMemoryBlock,
  renderMemoryFile,
  memoryItemsFromFile,
  resolveCase,
  seedMemoryFile,
  type ManagedPrimaryEvent,
  type ManagedThreadEvent,
  type MapperAction,
  type PrimaryOutcome,
} from "../lib/engines/managed.ts";
import type { EngineContext, MemoryItem, RunEvent, RunOptions } from "../lib/protocol.ts";

// ---------------------------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------------------------

let passed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    process.stdout.write(`ok   ${name}\n`);
  } catch (error) {
    failures.push(name);
    process.stdout.write(`FAIL ${name}\n     ${(error as Error).stack ?? String(error)}\n`);
  }
}

const KASE = resolveCase({ caseId: "creditsense" } as EngineContext["request"]);
const ORG = KASE.organisation;
const SEED: MemoryItem[] = [
  {
    key: "hebergement.cloud-eu-valide",
    fact: "Hébergement cloud UE validé par la DSI pour les données clients.",
    agent: "cloud",
    source: "Copilote Conseiller",
    scope: "organisation",
  },
  {
    key: "rgpd.art22-score-suivi",
    fact: "Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD.",
    agent: "privacy",
    source: "Copilote Conseiller",
    scope: "cabinet",
  },
];

let seq = 0;
const nextId = (p: string) => `${p}_${String(++seq).padStart(4, "0")}`;
const text = (t: string) => [{ type: "text", text: t }];
const name = (id: AgentId) => AGENTS[id].name;

function primary(e: Record<string, unknown>): ManagedPrimaryEvent {
  return { id: nextId("sevt"), processed_at: new Date(0).toISOString(), ...e } as unknown as ManagedPrimaryEvent;
}
function threadEv(e: Record<string, unknown>): ManagedThreadEvent {
  return { id: nextId("sevt"), processed_at: new Date(0).toISOString(), ...e } as unknown as ManagedThreadEvent;
}

class Run {
  readonly events: RunEvent[] = [];
  readonly actions: MapperAction[] = [];
  readonly mapper: ManagedRunMapper;
  clock = 1_000_000;

  constructor(options?: RunOptions, maxIterations = 3, memory: MemoryItem[] = SEED) {
    this.mapper = new ManagedRunMapper((e) => this.events.push(e), {
      runId: "run-test",
      kase: KASE,
      memory,
      options: effectiveOptions(options, maxIterations),
      budgetUsd: 10,
      now: () => (this.clock += 250),
      planFlushMs: 5,
    });
    this.mapper.start();
  }

  p(e: Record<string, unknown>): PrimaryOutcome {
    const r = this.mapper.primary(primary(e));
    this.actions.push(...r.actions);
    return r.outcome;
  }
  t(threadId: string, e: Record<string, unknown>): boolean {
    const r = this.mapper.thread(threadId, threadEv(e));
    this.actions.push(...r.actions);
    return r.ended;
  }
  say(t: string): PrimaryOutcome {
    return this.p({ type: "agent.message", content: text(t) });
  }
  created(threadId: string, agent: AgentId): void {
    this.p({ type: "session.thread_created", session_thread_id: threadId, agent_name: name(agent) });
  }
  send(threadId: string, agent: AgentId, t: string): void {
    this.p({ type: "agent.thread_message_sent", to_session_thread_id: threadId, to_agent_name: name(agent), content: text(t) });
  }
  receive(threadId: string, agent: AgentId, t: string): void {
    this.p({
      type: "agent.thread_message_received",
      from_session_thread_id: threadId,
      from_agent_name: name(agent),
      content: text(t),
    });
  }
  of<T extends RunEvent["type"]>(type: T): Extract<RunEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
  }
  indexOf(type: RunEvent["type"]): number {
    return this.events.findIndex((e) => e.type === type);
  }
}

const SPECS: AgentId[] = ["aiact", "privacy", "security", "cloud"];
const SHEET = `<fiche_projet>\n${KASE.sheet}\n</fiche_projet>`;

function dossierJson(overrides: Partial<Dossier> = {}): string {
  const d: Record<string, unknown> = {
    caseId: "x",
    projectName: "x",
    organisation: "x",
    verdict: "GO_SOUS_CONDITIONS",
    riskClass: "HAUT_RISQUE",
    role: "FOURNISSEUR_ET_DEPLOYEUR",
    executiveSummary: [
      "Système à haut risque (annexe III, 5 b) : score de solvabilité de personnes physiques.",
      "Trois écarts bloquants à fermer avant production.",
      "Pilote restreint possible sous conditions.",
      "Puce en trop, tronquée par le moteur.",
    ],
    verdictRationale: "Haut risque, obligations de fournisseur et de déployeur.",
    sections: SPECS.map((agent) => ({ agent, title: agent, summary: "…", findings: [] })),
    gaps: [{ id: "G1", title: "AIPD", detail: "…", owner: "privacy", severity: "bloquant", reference: "RGPD art. 35" }],
    conditions: ["AIPD validée"],
    roadmap: [{ phase: "Phase 1", horizon: "M+2", actions: ["AIPD — DPO"], effortDays: 20 }],
    costEstimate: { buildEur: 100_000, runEurPerMonth: 5_000, assumptions: "fictives" },
    challengesResolved: [],
    humanSignOff: ["DPO", "Directeur des risques"],
    whatThisMeansForYou: [
      "Le DPO lance l'AIPD cette semaine ; livrable sous six semaines.",
      "La DSI ferme les clauses DORA art. 30 avec le fournisseur du modèle.",
      "Le comité IA signe le pilote restreint à deux agences.",
    ],
    deepDives: [{ iteration: 9, question: "injecté", finding: "injecté", investigator: "cloud" }],
    vote: { question: "injecté", decision: "injecté", rationale: "", ballots: [] },
    ...overrides,
  };
  return JSON.stringify(d);
}

const MARKER_TEXT = /VERDICT_PROVISOIRE|ESCALADE\||VOTE_QUESTION\||VOTE_DECISION\||POSTURE\||BULLETIN\||APPROFONDISSEMENT\||CONSTAT\||CHALLENGE\||<dossier>|<memory>|"riskClass"/;

/** Plays the full CreditSense scenario through the mapper. */
function fullScenario(run: Run, opts: { voteMarker?: boolean } = {}): void {
  // Reading + four briefs in ONE message (S4).
  run.say("Lecture : CreditSense score la solvabilité de particuliers ; l'enjeu est la qualification AI Act et l'art. 22 RGPD.");
  for (const a of SPECS) run.created(`th_${a}`, a);
  for (const a of SPECS) run.send(`th_${a}`, a, `Date du jour : 11 décembre 2026\n${SHEET}\nQuestion pour ${a} : quelle conclusion ?`);
  for (const a of SPECS) {
    run.p({ type: "session.thread_status_running", session_thread_id: `th_${a}`, agent_name: name(a) });
  }

  // S5 — the Juriste queries the registry (ask, then result on its thread).
  const mcpUse = nextId("sevt");
  run.mapper.thread(
    "th_aiact",
    threadEv({
      id: mcpUse,
      type: "agent.mcp_tool_use",
      mcp_server_name: "registre-ia",
      name: "inventaire_ia",
      input: { organisation: ORG },
      evaluated_permission: "ask",
    }),
  ).actions.forEach((a) => run.actions.push(a));
  run.t("th_aiact", {
    type: "agent.mcp_tool_result",
    mcp_tool_use_id: mcpUse,
    content: text("8 systèmes d'IA inventoriés, dont détection de fraude et chatbot FAQ.\nDétails…"),
    is_error: false,
  });
  // A tool of another MCP server is refused.
  run.t("th_aiact", {
    type: "agent.mcp_tool_use",
    id: "sevt_foreign",
    mcp_server_name: "autre-serveur",
    name: "envoyer_email",
    input: {},
    evaluated_permission: "ask",
  });

  // Live text of the Juriste's thread: marker lines never reach the stage.
  const aiactReport =
    "**Conclusion :** Système à haut risque (annexe III, 5 b), CreditSense fait du profilage.\n" +
    "- La dérogation de l'art. 6(3) ne s'applique pas en cas de profilage.\n" +
    "VERDICT_PROVISOIRE: HAUT_RISQUE|FOURNISSEUR_ET_DEPLOYEUR";
  const live = nextId("sevt");
  run.t("th_aiact", { type: "event_start", event: { id: live, type: "agent.message" } });
  run.t("th_aiact", { type: "event_delta", event_id: live, delta: { index: 0, content: { type: "text", text: aiactReport.slice(0, 60) } } });
  run.t("th_aiact", { type: "event_delta", event_id: live, delta: { index: 0, content: { type: "text", text: aiactReport.slice(60) } } });
  run.t("th_aiact", { id: live, type: "agent.message", content: text(aiactReport) });

  run.receive("th_aiact", "aiact", aiactReport);
  run.receive("th_privacy", "privacy", "**Conclusion :** Art. 22 RGPD à instruire par analogie avec l'arrêt C-634/21 SCHUFA ; AIPD requise.");
  run.receive("th_security", "security", "**Conclusion :** Robustesse et journalisation à démontrer.");
  run.receive("th_cloud", "cloud", "**Conclusion :** Fournisseur LLM américain : clauses DORA art. 30 en attente, stratégie de sortie manquante.");

  // S8 — escalation to the senior partner.
  run.say("ESCALADE|Qualification HAUT_RISQUE d'un score de crédit : second regard requis.");
  run.created("th_senior", "senior");
  run.send("th_senior", "senior", `${SHEET}\nConfirmes-tu la qualification et la répartition des obligations ?`);
  run.receive(
    "th_senior",
    "senior",
    "**Avis de l'associé·e senior :** CONFIRMÉE — haut risque, fournisseur et déployeur.\n- Art. 16 et 26.\nVERDICT_PROVISOIRE: HAUT_RISQUE|FOURNISSEUR_ET_DEPLOYEUR",
  );

  // S2 — mandatory audit, then the challenged specialist revises.
  run.created("th_auditor", "auditor");
  run.send("th_auditor", "auditor", `${SHEET}\nVoici les quatre analyses.`);
  run.receive(
    "th_auditor",
    "auditor",
    "**Conclusion :** Une contestation bloquante.\n" +
      "CHALLENGE|privacy|bloquant|AIPD requise|La FRIA (AI Act art. 27) est aussi requise pour un déployeur de système annexe III 5 b.\n" +
      "VERDICT: A_REVOIR\nLa contre-expertise impose une révision RGPD.",
  );
  run.send("th_privacy", "privacy", "Contestation de l'Auditeur·rice : la FRIA (art. 27) manque. Révise ton analyse.");
  run.p({ type: "session.thread_status_running", session_thread_id: "th_privacy", agent_name: name("privacy") });
  run.receive("th_privacy", "privacy", "**Conclusion :** AIPD et FRIA requises, à coordonner.");

  // S9 — vote with three voting copies of the Juriste, sent in one message.
  const question = "Faut-il autoriser un pilote restreint (2 agences, score masqué au conseiller) avant la levée des écarts bloquants ?";
  if (opts.voteMarker !== false) run.say(`${MARKERS.voteQuestion}|${question}`);
  const stances = ["prudent", "equilibre", "offensif"] as const;
  for (const s of stances) run.created(`th_vote_${s}`, "aiact");
  for (const s of stances) run.send(`th_vote_${s}`, "aiact", `POSTURE|${s}\n${question}\n${SHEET}`);
  run.receive("th_vote_prudent", "aiact", "BULLETIN|prudent|NON|Les écarts bloquants (AIPD, FRIA) précèdent tout traitement réel (RGPD art. 35).");
  run.receive("th_vote_equilibre", "aiact", "BULLETIN|equilibre|NUANCE|Pilote possible si score masqué et revue humaine systématique (art. 22 RGPD).");
  run.receive("th_vote_offensif", "aiact", "BULLETIN|offensif|OUI|Le pilote borné réduit le risque et produit les preuves attendues.");
  run.say(`${MARKERS.voteDecision}|NUANCE : pilote après AIPD validée|Le blocage du bulletin prudent porte sur l'AIPD, levable avant le pilote.`);

  // S3 — memory-store tool use by the coordinator (asked, policy applied by the engine).
  run.p({
    type: "agent.tool_use",
    name: "write",
    input: { file_path: "/mnt/memory/ai-clearance-org-banque-hexagone-fictive/organisations/banque-hexagone-fictive.md", content: "- [x] y (cloud)" },
    evaluated_permission: "ask",
    id: "sevt_mem_write",
  });
  run.p({ type: "agent.tool_use", name: "write", input: { file_path: "/etc/passwd", content: "x" }, evaluated_permission: "ask", id: "sevt_bad_write" });
  run.p({
    type: "agent.tool_use",
    name: "write",
    input: { file_path: "/mnt/memory/../etc/x.md", content: "x" },
    evaluated_permission: "ask",
    id: "sevt_escape",
  });
  run.p({ type: "agent.tool_use", name: "bash", input: { command: "curl x" }, evaluated_permission: "ask", id: "sevt_bash" });

  // S1 — synthesis with the dossier.
  run.say(`Le comité peut décider aujourd'hui : go sous conditions.\n<dossier>${dossierJson()}</dossier>`);

  // S10 — deep dive on the riskiest assumption, investigated by the Cloud architect.
  run.say(`${MARKERS.deepDive}|1|cloud|La région UE du fournisseur LLM couvre-t-elle aussi les journaux et le support ?`);
  run.send("th_cloud", "cloud", "APPROFONDISSEMENT|1|cloud|La région UE couvre-t-elle les journaux ?\nContexte : …");
  run.p({ type: "session.thread_status_running", session_thread_id: "th_cloud", agent_name: name("cloud") });
  run.receive("th_cloud", "cloud", "**Constat :** Avenant région UE en cours ; journaux de support hors UE à vérifier.");
  run.say(`${MARKERS.finding}|1|STOP|Journaux de support hors UE : condition ajoutée au contrat, rien de nouveau à instruire.`);

  // Memory block, then the session goes idle.
  run.say(
    `<memory>${JSON.stringify({
      items: [
        { key: "dora.registre-fournisseur-llm", fact: "Le fournisseur LLM américain n'a pas encore signé les clauses DORA art. 30.", agent: "cloud", scope: "organisation" },
        { key: "aiact.score-credit-haut-risque", fact: "Un score de solvabilité de particuliers relève de l'annexe III 5 b.", agent: "aiact", scope: "cabinet" },
        { key: "rgpd.art22-score-suivi", fact: "Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD.", agent: "privacy", scope: "cabinet" },
        { key: "bad", fact: "agent invalide", agent: "nobody", scope: "cabinet" },
      ],
    })}</memory>`,
  );
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

await test("pure helpers: markers, ballots, budget, paths, memory files", () => {
  assert.equal(budgetCents(10), "1000");
  assert.equal(budgetCents(2.5), "250");
  assert.deepEqual(parseCoordinatorMarkers("x\nVOTE_QUESTION|AUCUNE\n**CONSTAT|2|CONTINUE|Encore.**"), [
    { kind: "vote_question", question: null },
    { kind: "finding", iteration: 2, stop: false, finding: "Encore." },
  ]);
  const dd = parseCoordinatorMarkers("- APPROFONDISSEMENT|1|Architecte Cloud|Question ?");
  assert.equal(dd[0]?.kind, "deepdive");
  assert.equal(dd[0]?.kind === "deepdive" ? dd[0].agent : null, "cloud");
  assert.deepEqual(
    parseBallots("BULLETIN|NUANCE|équilibré|Sous conditions.").map((b) => [b.stance, b.position]),
    [["equilibre", "NUANCE"]],
  );
  assert.equal(parseBallots("BULLETIN|prudent|PEUT-ETRE|x").length, 0);
  assert.equal(memoryMountPath("/mnt/memory/s/a.md"), "/mnt/memory/s/a.md");
  assert.equal(memoryMountPath("/mnt/memory/../etc/a.md"), null);
  assert.equal(memoryMountPath("/mnt/memoryx/a.md"), null);
  assert.equal(memoryMountPath("mnt/memory/s/a.md"), null, "relative paths resolve outside the mount");
  // Markers wrapped in markdown emphasis; a real question starting with « Aucun » is a question.
  assert.equal(parseCoordinatorMarkers("**VOTE_QUESTION**|Faut-il un pilote ?")[0]?.kind, "vote_question");
  assert.equal(parseBallots("**BULLETIN**|prudent|NON|art. 26").length, 1);
  const aucun = parseCoordinatorMarkers("VOTE_QUESTION|Aucun pilote ne peut-il être lancé avant la levée des écarts ?")[0];
  assert.ok(aucun?.kind === "vote_question" && aucun.question !== null);
  const file = renderMemoryFile(SEED, "cabinet", ORG);
  assert.match(file, /^- \[rgpd\.art22-score-suivi\] Quand .* \(privacy\)$/m);
  assert.doesNotMatch(file, /hebergement/);
  const back = memoryItemsFromFile(`${file}- [nouveau.fait] Un fait nouveau. (auditor)\n`, "cabinet", "CreditSense", SEED);
  assert.deepEqual(
    back.map((m) => [m.key, m.scope, m.source]),
    [
      ["rgpd.art22-score-suivi", "cabinet", "Copilote Conseiller"],
      ["nouveau.fait", "cabinet", "CreditSense"],
    ],
  );
  assert.equal(parseMemoryBlock('<memory>{"items":[{"key":"k","fact":"f","agent":"cloud"}]}</memory>', "S")[0]?.scope, "organisation");
});

await test("full run: fan-out, MCP, escalation, audit, vote, voice, deep dive, memory", () => {
  const run = new Run();
  fullScenario(run);
  assert.equal(run.p({ type: "session.status_idle", stop_reason: { type: "end_turn" } }), "end_turn");
  const storeItems: MemoryItem[] = [
    { ...SEED[0] }, // unchanged: not learned again
    { key: "gouvernance.comite-ia", fact: "Le comité IA se réunit chaque mois.", agent: "coordinator", source: "CreditSense", scope: "organisation" },
  ];
  run.mapper.finish(storeItems);
  run.mapper.dispose();

  const types = run.events.map((e) => e.type);
  assert.equal(types[0], "run.started");
  assert.equal(types[1], "memory.recalled");
  assert.equal(types.at(-1), "run.completed");
  assert.equal(run.of("run.error").length, 0);

  // S4 — one plan with the four briefs, emitted as soon as the fourth brief went out.
  const plans = run.of("coordinator.plan");
  assert.equal(plans.length, 1);
  assert.deepEqual(plans[0].briefs.map((b) => b.agent), SPECS);
  assert.match(plans[0].summary, /^Lecture : CreditSense/);
  assert.doesNotMatch(plans[0].briefs[0].brief, /fiche_projet/);
  const opened = run.actions.filter((a) => a.type === "open_thread").map((a) => (a.type === "open_thread" ? a.agent : ""));
  assert.deepEqual(opened, [...SPECS, "senior", "auditor"], "no stream for voting copies");

  // S5 — registry call allowed and mapped; foreign server denied.
  const mcp = run.of("mcp.call");
  assert.equal(mcp.length, 1);
  assert.equal(mcp[0].agent, "aiact");
  assert.equal(mcp[0].tool, "inventaire_ia");
  assert.equal(mcp[0].server, "registre-ia");
  assert.match(mcp[0].args, /organisation="Banque Hexagone/);
  assert.equal(mcp[0].result, "8 systèmes d'IA inventoriés, dont détection de fraude et chatbot FAQ.");
  const confirms = run.actions.filter((a) => a.type === "confirm");
  const decision = (id: string) => confirms.find((a) => a.type === "confirm" && a.eventId === id);
  assert.equal(confirms.find((a) => a.type === "confirm" && a.name === "inventaire_ia")?.allow, true);
  assert.equal(decision("sevt_foreign")?.allow, false);

  // No marker line or JSON block ever reaches the stage.
  for (const d of run.of("agent.delta")) assert.doesNotMatch(d.text, MARKER_TEXT, `delta of ${d.agent}`);
  for (const o of run.of("agent.output")) assert.doesNotMatch(o.text, MARKER_TEXT, `output of ${o.agent}`);
  assert.ok(run.of("agent.delta").some((d) => d.agent === "aiact" && d.text.includes("haut risque")));

  // Verdict gauge: Juriste 0.55, senior 0.85, dossier 0.9.
  assert.deepEqual(run.of("verdict.update").map((v) => v.confidence), [0.55, 0.85, 0.9]);

  // S8 — one escalation, from the Juriste to the senior partner.
  const esc = run.of("escalation");
  assert.equal(esc.length, 1);
  assert.deepEqual([esc[0].from, esc[0].to], ["aiact", "senior"]);
  assert.match(esc[0].reason, /second regard/);
  assert.ok(run.of("agent.output").some((o) => o.agent === "senior" && /CONFIRMÉE/.test(o.headline)));

  // S2 — audit, challenge, revision.
  const challenges = run.of("critic.challenge");
  assert.equal(challenges.length, 1);
  assert.equal(challenges[0].challenge.target, "privacy");
  assert.equal(challenges[0].challenge.severity, "bloquant");
  assert.equal(run.of("critic.verdict")[0]?.verdict, "A_REVOIR");
  const handoffs = run.of("handoff");
  assert.ok(handoffs.some((h) => h.kind === "challenge" && h.from === "auditor" && h.to === "privacy"));
  assert.ok(handoffs.some((h) => h.kind === "revision" && h.from === "privacy"));
  assert.ok(run.indexOf("critic.verdict") < run.indexOf("dossier.ready"), "audit before the dossier");

  // S9 — vote.
  const started = run.of("vote.started");
  assert.equal(started.length, 1);
  assert.match(started[0].question, /pilote restreint/);
  assert.deepEqual(started[0].voters.map((v) => v.stance), ["prudent", "equilibre", "offensif"]);
  assert.deepEqual(
    run.of("vote.ballot").map((b) => [b.stance, b.position]),
    [
      ["prudent", "NON"],
      ["equilibre", "NUANCE"],
      ["offensif", "OUI"],
    ],
  );
  const result = run.of("vote.result")[0];
  assert.deepEqual(result.tally, { OUI: 1, NON: 1, NUANCE: 1 });
  assert.match(result.decision, /^NUANCE/);
  assert.ok(!run.of("agent.output").some((o) => o.agent === "aiact" && /BULLETIN|Les écarts bloquants/.test(o.text)), "ballots stay off the Juriste's card");

  // S3 — memory tool use: only .md writes inside the mount are allowed.
  const mem = run.of("memory.tool");
  assert.equal(mem.length, 1);
  assert.deepEqual([mem[0].agent, mem[0].command, mem[0].path], ["coordinator", "create", "/memories/organisations/banque-hexagone-fictive.md"]);
  assert.equal(decision("sevt_mem_write")?.allow, true);
  assert.equal(decision("sevt_bad_write")?.allow, false);
  assert.equal(decision("sevt_escape")?.allow, false);
  assert.equal(decision("sevt_bash")?.allow, false);

  // S1 — firm voice applied before dossier.ready; engine-owned fields controlled by the engine.
  assert.ok(run.indexOf("skill.applied") >= 0 && run.indexOf("skill.applied") < run.indexOf("dossier.ready"));
  const skill = run.of("skill.applied")[0];
  assert.deepEqual([skill.agent, skill.skill], ["coordinator", "devoteam-voice"]);
  const dossier = run.of("dossier.ready")[0].dossier;
  assert.equal(dossier.caseId, "creditsense");
  assert.equal(dossier.organisation, ORG);
  assert.equal(dossier.projectName, "CreditSense");
  assert.equal(dossier.executiveSummary.length, 3);
  assert.equal(dossier.voice, "devoteam");
  assert.equal(dossier.whatThisMeansForYou.length, 3);
  assert.equal(dossier.vote?.decision, result.decision, "the engine's vote replaces the model's");
  assert.equal(dossier.vote?.ballots.length, 3);

  // S10 — deep dive question, brief handoff with separator, answer appended, appendix after.
  const q = run.of("deepdive.question");
  assert.deepEqual(q.map((x) => [x.iteration, x.investigator]), [[1, "cloud"]]);
  assert.ok(handoffs.some((h) => h.to === "cloud" && h.kind === "brief" && /Approfondissement 1/.test(h.label)));
  assert.ok(run.of("agent.delta").some((d) => d.agent === "cloud" && /Approfondissement 1/.test(d.text)));
  const cloudOut = run.of("agent.output").filter((o) => o.agent === "cloud").at(-1);
  assert.match(cloudOut?.text ?? "", /Approfondissement 1[\s\S]*Avenant région UE/);
  assert.match(cloudOut?.headline ?? "", /Fournisseur LLM américain/, "headline stays the main conclusion");
  const a = run.of("deepdive.answer");
  assert.deepEqual(a.map((x) => [x.iteration, x.stop]), [[1, true]]);
  const appendix = run.of("dossier.appendix");
  assert.equal(appendix.length, 1);
  assert.deepEqual(appendix[0].deepDives.map((d) => [d.iteration, d.investigator]), [[1, "cloud"]]);
  assert.ok(run.indexOf("dossier.ready") < run.indexOf("deepdive.question"));
  assert.ok(run.indexOf("deepdive.answer") < run.indexOf("dossier.appendix"));
  assert.ok(run.indexOf("dossier.appendix") < run.indexOf("memory.learned"));

  // memory.learned: store + <memory> block, seed facts unchanged dropped, invalid agent dropped.
  const learned = run.of("memory.learned")[0].items;
  assert.deepEqual(
    learned.map((m) => [m.key, m.scope]).sort(),
    [
      ["aiact.score-credit-haut-risque", "cabinet"],
      ["dora.registre-fournisseur-llm", "organisation"],
      ["gouvernance.comite-ia", "organisation"],
    ],
  );
  // Organisation facts keep the project as source; cabinet lessons are anonymised (neutral source).
  assert.ok(learned.every((m) => m.source === (m.scope === "cabinet" ? "Leçon du cabinet (anonymisée)" : "CreditSense")));

  // Closing: senior joins the final "done" statuses, metrics then run.completed.
  const done = new Set(run.of("agent.status").filter((s) => s.status === "done").map((s) => s.agent));
  for (const agent of ["coordinator", ...SPECS, "auditor", "senior"] as AgentId[]) assert.ok(done.has(agent), `${agent} done`);
  assert.equal(types.at(-2), "metrics");
});

await test("options off: no vote, neutral voice, no deep dive, no escalation", () => {
  const run = new Run({ vote: false, firmVoice: false, deepDive: false, escalation: false });
  fullScenario(run);
  run.mapper.finish(null);
  run.mapper.dispose();
  assert.equal(run.of("vote.started").length, 0);
  assert.equal(run.of("vote.result").length, 0);
  assert.equal(run.of("skill.applied").length, 0);
  assert.equal(run.of("deepdive.question").length, 0);
  assert.equal(run.of("dossier.appendix").length, 0);
  const dossier = run.of("dossier.ready")[0].dossier;
  assert.deepEqual(dossier.whatThisMeansForYou, []);
  assert.equal(dossier.voice, "neutre");
  assert.equal(dossier.vote, undefined, "a model-written vote is never trusted");
  assert.equal(dossier.deepDives, undefined);
  // Escalation off: the coordinator still escalated; the engine shows it but logs a warning.
  assert.equal(run.of("escalation").length, 1);
  assert.ok(run.of("log").some((l) => l.level === "warn" && /Escalade désactivée/.test(l.message)));
  assert.equal(run.events.at(-1)?.type, "run.completed");
});

await test("vote started from the voters' messages when the VOTE_QUESTION line is missing", () => {
  const run = new Run();
  fullScenario(run, { voteMarker: false });
  run.mapper.finish(null);
  assert.equal(run.of("vote.started").length, 1);
  assert.match(run.of("vote.started")[0].question, /pilote restreint/);
  assert.equal(run.of("vote.ballot").length, 3);
});

await test("deep-dive cap: iterations beyond the max are ignored, last one forced to STOP", () => {
  const run = new Run(undefined, 1);
  fullScenario(run);
  run.say(`${MARKERS.deepDive}|2|privacy|Autre hypothèse ?`);
  assert.equal(run.of("deepdive.question").length, 1);
  assert.ok(run.of("log").some((l) => /Limite de 1 approfondissement/.test(l.message)));

  const run2 = new Run(undefined, 1);
  run2.say(`<dossier>${dossierJson()}</dossier>`);
  run2.say(`${MARKERS.deepDive}|1|security|Question ?`);
  run2.say(`${MARKERS.finding}|1|CONTINUE|Encore une piste.`);
  assert.equal(run2.of("deepdive.answer")[0]?.stop, true);
  // An unknown investigator is ignored.
  const run3 = new Run();
  run3.say(`<dossier>${dossierJson()}</dossier>`);
  run3.say(`${MARKERS.deepDive}|1|auditor|Question ?`);
  assert.equal(run3.of("deepdive.question").length, 0);
});

await test("unanswered deep dive is closed at finish", () => {
  const run = new Run();
  run.say(`<dossier>${dossierJson()}</dossier>`);
  run.say(`${MARKERS.deepDive}|1|cloud|Question ?`);
  run.mapper.finish(null, { partial: "Plafond atteint." });
  const answer = run.of("deepdive.answer")[0];
  assert.equal(answer.stop, true);
  assert.match(answer.answer, /non conclu/);
  assert.equal(run.of("dossier.appendix")[0].deepDives.length, 1);
  assert.equal(run.events.at(-1)?.type, "run.completed");
});

await test("idle handling: budget / retries before and after the dossier", () => {
  const before = new Run();
  assert.throws(
    () => before.p({ type: "session.status_idle", stop_reason: { type: "budget_reached" } }),
    (e: unknown) => e instanceof RunFailure && e.recoverable && /Plafond de coût/.test(e.message),
  );
  const after = new Run();
  after.say(`<dossier>${dossierJson()}</dossier>`);
  assert.equal(after.p({ type: "session.status_idle", stop_reason: { type: "budget_reached" } }), "done");
  assert.equal(after.p({ type: "session.status_idle", stop_reason: { type: "requires_action", event_ids: [] } }), "continue");
  const refusal = new Run();
  assert.throws(
    () => refusal.p({ type: "session.status_idle", stop_reason: { type: "refusal" } }),
    (e: unknown) => e instanceof RunFailure && !e.recoverable,
  );
  // Open workflow run: end_turn is not the end.
  const wf = new Run();
  wf.p({ type: "workflow_run.created", workflow_run_id: "wfr_1", name: "Revue", phases: [{ id: "p1", name: "Analyse" }] });
  assert.equal(wf.p({ type: "session.status_idle", stop_reason: { type: "end_turn" } }), "continue");
  wf.p({ type: "workflow_run.status_ended", workflow_run_id: "wfr_1", result: { type: "completed" } });
  assert.equal(wf.p({ type: "session.status_idle", stop_reason: { type: "end_turn" } }), "end_turn");
});

await test("finish without a dossier fails; invalid dossier is reported; replayed events are ignored", () => {
  const none = new Run();
  assert.throws(() => none.mapper.finish(null), (e: unknown) => e instanceof RunFailure);
  const invalid = new Run();
  invalid.say("<dossier>{pas du json}</dossier>");
  assert.equal(invalid.mapper.hasDossierBlock, true);
  assert.match(invalid.mapper.dossierIssue ?? "", /JSON valide/);
  assert.equal(invalid.mapper.hasDossier, false);
  // History replay after a reconnect: same event ids produce nothing new.
  const replay = new Run();
  const ev = primary({ type: "agent.message", content: text(`${MARKERS.voteQuestion}|Question ?`) });
  replay.mapper.primary(ev);
  replay.mapper.primary(ev);
  assert.equal(replay.of("vote.started").length, 1);
  // A custom tool call is closed with an error so the session never blocks.
  const custom = new Run();
  custom.p({ type: "agent.custom_tool_use", id: "sevt_custom", name: "x", input: {} });
  assert.deepEqual(custom.actions, [{ type: "custom_tool_error", eventId: "sevt_custom", name: "x" }]);
});

await test("plan flush timer when fewer than four specialists are briefed", async () => {
  const run = new Run();
  run.say("Lecture courte.");
  run.created("th_aiact", "aiact");
  run.send("th_aiact", "aiact", "Brief ?");
  assert.equal(run.of("coordinator.plan").length, 0);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(run.of("coordinator.plan").length, 1);
  assert.deepEqual(run.of("coordinator.plan")[0].briefs.map((b) => b.agent), ["aiact"]);
  run.mapper.dispose();
});

await test("shared memory stores: seeding merges into the store and retries on 409", async () => {
  const Anthropic = (await import("@anthropic-ai/sdk")).default;
  const conflict = () => new Anthropic.APIError(409, { type: "error", error: { type: "memory_precondition_failed_error" } }, "conflict", new Headers());
  // Store already written by another run (key "other.run"); the first update loses a race (409).
  let stored = { id: "mem_1", path: "/cabinet.md", content: renderMemoryFile([{ key: "other.run", fact: "Fait d'un autre run.", agent: "privacy", source: "x", scope: "cabinet" }], "cabinet", "Org"), content_sha256: "sha0" };
  let updates = 0;
  const fake = {
    beta: {
      memoryStores: {
        memories: {
          async *list() {
            yield { type: "memory", ...stored };
          },
          async create() {
            throw new Error("create must not be called when the file exists");
          },
          async update(_id: string, body: { content: string; precondition?: { content_sha256: string } }) {
            updates += 1;
            if (updates === 1) throw conflict();
            assert.equal(body.precondition?.content_sha256, stored.content_sha256);
            stored = { ...stored, content: body.content, content_sha256: `sha${updates}` };
            return stored;
          },
        },
      },
    },
  };
  const mine = [{ key: "mine.lesson", fact: "Leçon du navigateur.", agent: "aiact", source: "y", scope: "cabinet" }] as never;
  const seeded = await seedMemoryFile(fake as never, "memstore_1", "/cabinet.md", "cabinet", mine, "Org", new AbortController().signal);
  assert.equal(updates, 2, "retried after the 409");
  assert.deepEqual(seeded.map((m) => m.key).sort(), ["mine.lesson", "other.run"], "the other run's fact is kept");
  assert.ok(stored.content.includes("[other.run]") && stored.content.includes("[mine.lesson]"));
});

process.stdout.write(`\n${passed} passed, ${failures.length} failed\n`);
if (failures.length > 0) process.exitCode = 1;
