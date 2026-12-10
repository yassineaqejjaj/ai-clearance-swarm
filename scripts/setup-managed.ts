/**
 * Provisions the AI Clearance swarm on Claude Managed Agents. Idempotent: safe to re-run.
 *
 *   node --experimental-strip-types scripts/setup-managed.ts [--refresh-skills]
 *
 * What it does (state kept in .managed.json at the repo root, git-ignored):
 *   1. one cloud environment (limited networking, no extra hosts, no package managers);
 *   2. the six skills of skills/<name>/ uploaded as custom skills via the Skills API
 *      (reused by display name; --refresh-skills pushes the local files as a new version);
 *   3. five roster agents (aiact, privacy, security, cloud, auditor), each with its skill attached;
 *   4. the coordinator, with the five agents as its roster (multiagent_20261001, dynamic workflows
 *      reserved to portfolio reviews). Falls back to the older `coordinator` block when the
 *      organisation does not have the newer type yet.
 * Existing resources are updated in place (an update that changes nothing keeps the version).
 * Nothing is ever archived or deleted.
 *
 * Prints MANAGED_ENVIRONMENT_ID=… and MANAGED_COORDINATOR_ID=… for .env.local / Vercel.
 */

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { AGENTS, SPECIALISTS, type AgentId } from "../lib/agents.ts";
import { DOSSIER_JSON_SCHEMA } from "../lib/dossier.ts";

type AgentCreateParams = Anthropic.Beta.Agents.AgentCreateParams;
type ManagedAgent = Anthropic.Beta.Agents.BetaManagedAgentsAgent;
type MultiagentParams = NonNullable<AgentCreateParams["multiagent"]>;

const ROOT = path.resolve(import.meta.dirname, "..");
const STATE_FILE = path.join(ROOT, ".managed.json");
const SKILLS_DIR = path.join(ROOT, "skills");
const DEFAULT_MODEL = "claude-opus-5-5";
const APP_TAG = "ai-clearance";
const ENVIRONMENT_NAME = "ai-clearance-swarm";
const ROSTER_AGENTS: AgentId[] = [...SPECIALISTS, "auditor"];
const REFRESH_SKILLS = process.argv.includes("--refresh-skills");

interface ManagedState {
  environmentId?: string;
  /** skill folder -> skill id */
  skills: Record<string, string>;
  /** roster agent -> agent id */
  agents: Partial<Record<AgentId, string>>;
  coordinatorId?: string;
  multiagentType?: "multiagent_20261001" | "coordinator";
  updatedAt?: string;
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

async function loadState(): Promise<ManagedState> {
  try {
    const raw = JSON.parse(await readFile(STATE_FILE, "utf8")) as Partial<ManagedState>;
    return { ...raw, skills: raw.skills ?? {}, agents: raw.agents ?? {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { skills: {}, agents: {} };
    throw new Error(`.managed.json illisible : ${(error as Error).message}`);
  }
}

async function saveState(state: ManagedState): Promise<void> {
  state.updatedAt = new Date().toISOString();
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function isNotFound(error: unknown): boolean {
  return error instanceof Anthropic.NotFoundError;
}

function describe(error: unknown): string {
  if (error instanceof Anthropic.APIError) return `API ${error.status ?? "?"} : ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

// ---------------------------------------------------------------------------------------------
// Prompts (baked into the stored agents; the run date is given per session in the user message)
// ---------------------------------------------------------------------------------------------

const COMMON_RULES = `Règles communes à toute l'équipe AI Clearance :
- Tu travailles pour le comité de gouvernance IA de l'organisation, en français. La date du jour figure dans
  la fiche ou le brief que tu reçois.
- Les données sont fictives ; aucune donnée client réelle n'est utilisée.
- Chaque constat cite sa référence précise (article, annexe, arrêt, référentiel). N'invente jamais un article,
  une date ou une jurisprudence : en cas de doute, « à vérifier ».
- Calendrier AI Act : interdictions applicables depuis le 2 février 2025, obligations GPAI depuis le 2 août 2025 ;
  les obligations haut risque (annexe III) étaient prévues au 2 août 2026 mais la proposition « Digital Omnibus »
  (novembre 2025) proposait un report (au plus tard le 2 décembre 2027 pour l'annexe III) : indique de vérifier si ce
  report a été adopté et publié (à défaut, les obligations sont déjà applicables) plutôt que d'affirmer une date. RGPD et DORA (depuis le 17 janvier 2025) s'appliquent déjà.
- Tu ne décides pas à la place des humains : tu prépares une décision que le comité valide.
- Ne fabrique pas de faits absents de la fiche : signale-les comme points à vérifier.
- Tu n'as pas accès au web et tu n'écris aucun fichier : tes outils servent uniquement à lire ta skill.`;

function persona(agent: AgentId): string {
  const a = AGENTS[agent];
  return `Tu es « ${a.name} » (${a.role}) dans l'essaim AI Clearance de Devoteam.\nMission : ${a.description}`;
}

function skillRule(agent: AgentId): string {
  return `Ta skill « ${AGENTS[agent].skill} » est ton playbook de référence : lis son SKILL.md avant de répondre, suis sa méthode et respecte son « Format de sortie » à la lettre.`;
}

const REPORTING_PROTOCOL = `Protocole de restitution (important pour l'affichage en direct) :
1. Écris d'abord ton analyse complète comme un message texte normal dans ton propre fil.
2. Puis envoie exactement ce même texte au coordinateur (Associé·e IA de confiance), sans rien ajouter.
Tu ne vois pas la conversation du coordinateur : tout ce dont tu as besoin est dans le message qu'il t'envoie.`;

function specialistSystem(agent: AgentId): string {
  const verdictRule =
    agent === "aiact"
      ? `La dernière ligne de chacune de tes analyses (initiale ou révisée) est exactement \`VERDICT_PROVISOIRE: <RISK>|<ROLE>\`, comme le prévoit ta skill.`
      : `N'écris jamais de ligne VERDICT_PROVISOIRE (réservée au Juriste AI Act).`;
  return [
    persona(agent),
    COMMON_RULES,
    skillRule(agent),
    `Format : la première ligne de chaque analyse est exactement « **Conclusion :** <une phrase> ». ${verdictRule}`,
    REPORTING_PROTOCOL,
    `Contre-expertise : si le coordinateur te transmet une contestation de l'Auditeur·rice, réponds point par point (acceptée et corrigée, ou réfutée avec la référence), puis donne ton analyse révisée complète au même format (première ligne « **Conclusion :** … »). Applique le même protocole de restitution.`,
  ].join("\n\n");
}

function auditorSystem(): string {
  return [
    persona("auditor"),
    COMMON_RULES,
    skillRule("auditor"),
    `Format de sortie imposé par le moteur (il prime sur toute autre forme de restitution) :
**Conclusion :** <une phrase pour le comité : ce que la contre-expertise change>
CHALLENGE|<cible>|<sévérité>|<affirmation contestée, citée fidèlement>|<problème + fait de la fiche + référence précise + attendu>
VERDICT: <VALIDE ou A_REVOIR>
<2 à 3 phrases de synthèse pour le comité>

Règles du format :
- 0 à 4 lignes CHALLENGE, les plus graves d'abord, une contestation par ligne, sans retour à la ligne.
- <cible> ∈ aiact | privacy | security | cloud (l'identifiant du spécialiste qui doit réviser).
- <sévérité> ∈ bloquant | majeur | mineur.
- N'utilise jamais le caractère « | » à l'intérieur d'un champ.
- VERDICT: A_REVOIR dès qu'une contestation est bloquante ou majeure ; VALIDE sinon (et sans ligne CHALLENGE si tout est solide).
- Si le coordinateur te soumet des révisions, vérifie que chaque correction est réelle et réponds au même format.`,
    REPORTING_PROTOCOL,
  ].join("\n\n");
}

function coordinatorSystem(): string {
  const roster = ROSTER_AGENTS.map((id) => `- « ${AGENTS[id].name} » (${id}) : ${AGENTS[id].description}`).join("\n");
  const schema = JSON.stringify(DOSSIER_JSON_SCHEMA);
  return [
    persona("coordinator"),
    COMMON_RULES,
    skillRule("coordinator"),
    `# Ton équipe (roster)\n${roster}`,
    `# Déroulé d'un clearance (une fiche projet)
1. Lecture : écris d'abord, en 2 à 3 phrases et en texte simple, ta lecture du dossier (faits pivots, enjeux pour le comité).
2. Briefs : dans le même tour, envoie en parallèle un brief à chacun des quatre spécialistes (Juriste AI Act, Expert·e RGPD, Expert·e Cyber, Architecte Cloud). Chaque brief est autonome, car le spécialiste ne voit pas ta conversation : il contient la date du jour, l'organisation, la fiche projet intégrale entre balises <fiche_projet>…</fiche_projet>, les faits de la mémoire de l'organisation qui le concernent, 2 à 4 questions précises à trancher, et la consigne « rends ton analyse au format de sortie de ta skill ».
3. Contre-expertise : quand les quatre rapports sont arrivés, envoie-les tous, intégralement, en un seul message à l'Auditeur·rice, avec la date du jour et la fiche projet intégrale entre balises <fiche_projet>…</fiche_projet>. Demande-lui de répondre au format CHALLENGE|… / VERDICT: … de son système.
4. Révisions : pour chaque spécialiste visé par une ligne CHALLENGE, transmets-lui (un message par spécialiste) les contestations qui le concernent, citées fidèlement, et demande une analyse révisée au même format. Si l'Auditeur·rice rend VERDICT: VALIDE sans contestation, passe directement à la synthèse.
5. Synthèse : quand les révisions sont revenues, rédige ta réponse finale : 2 à 4 phrases pour le comité, puis exactement un bloc <dossier>…</dossier> et exactement un bloc <memory>…</memory>, rien après.
Ne délègue rien d'autre et ne lance aucun autre agent que ceux du roster.`,
    `# Revue de portefeuille
Ne lance un workflow (workflow run) que si l'on te demande d'examiner plus de 5 fiches projet à la fois (revue de portefeuille) : un workflow fait alors analyser chaque fiche par les spécialistes en parallèle puis combine les résultats. Pour une seule fiche, ou jusqu'à 5, n'en lance pas : utilise ton équipe comme décrit ci-dessus.`,
    `# Bloc <dossier>
Le contenu du bloc est un unique objet JSON (pas de bloc de code markdown, pas de commentaire) conforme à ce JSON Schema :
${schema}
Règles :
- caseId, projectName et organisation : reprends ceux donnés dans le message de lancement.
- verdict, riskClass et role cohérents avec les rapports révisés ; GO_SOUS_CONDITIONS si des écarts bloquants doivent être fermés avant production ; NO_GO pour une pratique interdite.
- executiveSummary : exactement 3 puces courtes.
- sections : une par spécialiste (agent = son identifiant : aiact, privacy, security, cloud), constats avec référence précise et statut.
- gaps : identifiants G1, G2…, owner = l'identifiant de l'agent compétent, sévérité, référence.
- conditions : préalables vérifiables à la mise en production (liste vide pour un GO sans réserve).
- roadmap : 3 à 4 phases avec horizon, actions concrètes et effortDays en jours-homme.
- costEstimate : chiffrage de l'Architecte Cloud en euros, hypothèses explicites.
- challengesResolved : chaque contestation de l'Auditeur·rice et sa résolution.
- humanSignOff : les fonctions qui doivent signer (l'humain reste responsable).
- Calendrier AI Act : renvoie à la vérification du calendrier en vigueur (proposition Digital Omnibus).`,
    `# Bloc <memory>
Le contenu est un objet JSON {"items":[{"key":"…","fact":"…","agent":"…"}]} : au plus 6 faits DURABLES sur l'organisation (contrats, hébergement validé, registres tenus, gouvernance, fournisseurs, politiques internes, consultations déjà faites) qui feront gagner du temps sur le PROCHAIN projet de la même organisation. Jamais de conclusion propre au projet (classe de risque, verdict, écarts). key : stable, en minuscules avec points (ex. « dora.registre-fournisseur-llm ») ; réutilise la clé d'un fait déjà en mémoire pour le mettre à jour. fact : une phrase en français. agent : l'identifiant de l'agent que le fait aide le plus (coordinator, aiact, privacy, security, cloud ou auditor).`,
  ].join("\n\n");
}

// ---------------------------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------------------------

function modelFor(agent: AgentId): string {
  const env = AGENTS[agent].tier === "lead" ? process.env.CLEARANCE_MODEL_LEAD : process.env.CLEARANCE_MODEL_SPECIALIST;
  return env?.trim() || DEFAULT_MODEL;
}

function effortFor(agent: AgentId): "medium" | "high" {
  return agent === "coordinator" || agent === "auditor" ? "high" : "medium";
}

/**
 * Read-only toolset: the agents only read their skill. Everything is off by default (bash, write,
 * edit, web tools) and only read / glob / grep are enabled, so a prompt injection in a custom sheet
 * cannot run commands or write files in the sandbox.
 */
const TOOLS: NonNullable<AgentCreateParams["tools"]> = [
  {
    type: "agent_toolset_20260401",
    default_config: { enabled: false, permission_policy: { type: "auto" } },
    configs: [
      { name: "read", enabled: true },
      { name: "glob", enabled: true },
      { name: "grep", enabled: true },
    ],
  },
];

function agentParams(agent: AgentId, skillId: string): AgentCreateParams {
  const system = agent === "coordinator" ? coordinatorSystem() : agent === "auditor" ? auditorSystem() : specialistSystem(agent);
  return {
    // The engine maps stream events back to roster ids through these exact names.
    name: AGENTS[agent].name,
    description: AGENTS[agent].description,
    model: { id: modelFor(agent), effort: effortFor(agent) },
    system,
    tools: TOOLS,
    skills: [{ type: "custom", skill_id: skillId, version: "latest" }],
    metadata: { app: APP_TAG, role: agent },
  };
}

// ---------------------------------------------------------------------------------------------
// Provisioning steps
// ---------------------------------------------------------------------------------------------

async function ensureEnvironment(client: Anthropic, state: ManagedState): Promise<string> {
  if (state.environmentId) {
    try {
      const env = await client.beta.environments.retrieve(state.environmentId);
      if (!env.archived_at) {
        console.log(`Environnement réutilisé : ${env.id}`);
        return env.id;
      }
      console.log(`L'environnement ${env.id} est archivé : création d'un nouveau.`);
    } catch (error) {
      if (!isNotFound(error)) throw error;
      console.log(`Environnement ${state.environmentId} introuvable : création d'un nouveau.`);
    }
  }
  const env = await client.beta.environments.create({
    name: ENVIRONMENT_NAME,
    description: "AI Clearance — essaim de clearance IA (aucun accès réseau sortant).",
    config: {
      type: "cloud",
      networking: { type: "limited", allowed_hosts: [], allow_package_managers: false, allow_mcp_servers: false },
    },
    metadata: { app: APP_TAG },
  });
  console.log(`Environnement créé : ${env.id}`);
  state.environmentId = env.id;
  await saveState(state);
  return env.id;
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await listFiles(path.join(dir, entry.name), rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/** Every file of skills/<folder>/, named "<folder>/<relative path>" (one top-level dir, SKILL.md at its root). */
async function skillFiles(folder: string): Promise<File[]> {
  const dir = path.join(SKILLS_DIR, folder);
  const files = await listFiles(dir);
  if (!files.includes("SKILL.md")) throw new Error(`skills/${folder}/SKILL.md introuvable.`);
  return Promise.all(files.map(async (rel) => toFile(await readFile(path.join(dir, rel)), `${folder}/${rel}`)));
}

function skillDisplayName(folder: string): string {
  return `AI Clearance — ${folder}`;
}

async function ensureSkills(client: Anthropic, state: ManagedState): Promise<Record<string, string>> {
  const folders = [...new Set(Object.values(AGENTS).map((a) => a.skill))];
  const byName = new Map<string, string>();
  for await (const skill of client.skills.list({ source: "custom" })) {
    if (!byName.has(skill.display_name)) byName.set(skill.display_name, skill.id);
  }
  for (const folder of folders) {
    const name = skillDisplayName(folder);
    let id: string | undefined = state.skills[folder];
    if (id) {
      try {
        await client.skills.retrieve(id);
      } catch (error) {
        if (!isNotFound(error)) throw error;
        id = undefined;
      }
    }
    id ??= byName.get(name);
    if (id) {
      if (REFRESH_SKILLS) {
        await client.skills.versions.create(id, { files: await skillFiles(folder) });
        console.log(`Skill mise à jour (nouvelle version) : ${folder} (${id})`);
      } else {
        console.log(`Skill réutilisée : ${folder} (${id})`);
      }
    } else {
      const created = await client.skills.create({ display_name: name, files: await skillFiles(folder) });
      id = created.id;
      console.log(`Skill importée : ${folder} (${id})`);
    }
    state.skills[folder] = id;
    await saveState(state);
  }
  return state.skills;
}

/** Finds a live agent created by this script (by stored id, else by name + metadata tag). */
async function findAgent(client: Anthropic, knownId: string | undefined, agent: AgentId): Promise<ManagedAgent | null> {
  if (knownId) {
    try {
      const found = await client.beta.agents.retrieve(knownId);
      if (!found.archived_at) return found;
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
  for await (const candidate of client.beta.agents.list()) {
    if (candidate.archived_at) continue;
    if (candidate.name === AGENTS[agent].name && candidate.metadata?.app === APP_TAG) return candidate;
  }
  return null;
}

/** Creates the agent, or updates the existing one in place (no-op updates keep the version). */
async function upsertAgent(
  client: Anthropic,
  agent: AgentId,
  knownId: string | undefined,
  params: AgentCreateParams,
): Promise<ManagedAgent> {
  const existing = await findAgent(client, knownId, agent);
  if (!existing) {
    const created = await client.beta.agents.create(params);
    console.log(`Agent créé : ${AGENTS[agent].name} (${created.id}, v${created.version})`);
    return created;
  }
  const updated = await client.beta.agents.update(existing.id, { ...params, version: existing.version });
  const note = updated.version === existing.version ? "inchangé" : `v${existing.version} → v${updated.version}`;
  console.log(`Agent à jour : ${AGENTS[agent].name} (${updated.id}, ${note})`);
  return updated;
}

/** Errors documented for organisations or beta headers that do not accept multiagent_20261001 yet. */
function needsLegacyCoordinator(error: unknown): boolean {
  if (!(error instanceof Anthropic.BadRequestError)) return false;
  const text = `${error.message} ${JSON.stringify(error.error ?? {})}`;
  return /must be "coordinator"|must be 'coordinator'|Extra inputs are not permitted/i.test(text) && /multiagent/i.test(text);
}

async function ensureCoordinator(
  client: Anthropic,
  state: ManagedState,
  skillId: string,
  rosterIds: string[],
  specialistIds: string[],
): Promise<string> {
  const modern: MultiagentParams = {
    type: "multiagent_20261001",
    subagents: { type: "enabled", predefined_agents: rosterIds, inline_agents: { type: "disabled" } },
    workflows: { type: "enabled", predefined_agents: specialistIds, inline_agents: { type: "disabled" } },
  };
  const legacy: MultiagentParams = {
    type: "coordinator",
    agents: rosterIds.map((id) => ({ type: "agent" as const, id })),
  };
  const base = agentParams("coordinator", skillId);
  let coordinator: ManagedAgent;
  try {
    coordinator = await upsertAgent(client, "coordinator", state.coordinatorId, { ...base, multiagent: modern });
    state.multiagentType = "multiagent_20261001";
  } catch (error) {
    if (!needsLegacyCoordinator(error)) throw error;
    console.log(
      "Note : cette organisation (ou ce header beta) n'accepte pas encore le type multiagent_20261001.\n" +
        "       Repli sur le bloc { type: \"coordinator\", agents: [...] } : roster identique, sans workflows dynamiques.\n" +
        "       Le type récent nécessite le header standard managed-agents-2026-04-01 et l'accès de l'organisation.",
    );
    coordinator = await upsertAgent(client, "coordinator", state.coordinatorId, { ...base, multiagent: legacy });
    state.multiagentType = "coordinator";
  }
  state.coordinatorId = coordinator.id;
  await saveState(state);
  return coordinator.id;
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("Définis ANTHROPIC_API_KEY avant de lancer la configuration Managed Agents.");
  }
  const client = new Anthropic({ maxRetries: 3 });
  const state = await loadState();

  console.log("1/4 Environnement");
  const environmentId = await ensureEnvironment(client, state);

  console.log("2/4 Skills");
  const skills = await ensureSkills(client, state);

  console.log("3/4 Spécialistes et auditeur·rice");
  for (const agent of ROSTER_AGENTS) {
    const created = await upsertAgent(client, agent, state.agents[agent], agentParams(agent, skills[AGENTS[agent].skill]));
    state.agents[agent] = created.id;
    await saveState(state);
  }
  const rosterIds = ROSTER_AGENTS.map((a) => state.agents[a] as string);
  const specialistIds = SPECIALISTS.map((a) => state.agents[a] as string);

  console.log("4/4 Coordinateur");
  const coordinatorId = await ensureCoordinator(client, state, skills[AGENTS.coordinator.skill], rosterIds, specialistIds);

  console.log(`\nÉtat enregistré dans ${path.relative(process.cwd(), STATE_FILE) || STATE_FILE}.`);
  if (state.multiagentType === "multiagent_20261001") {
    console.log(
      "Workflows dynamiques activés sur le coordinateur, réservés aux revues de portefeuille (plus de 5 fiches) ;\n" +
        "chaque session est plafonnée par un budget. Pour les couper : multiagent.workflows = { type: \"disabled\" }.",
    );
  }
  console.log("Ajoute ces lignes à .env.local (ou aux variables Vercel) :\n");
  console.log(`MANAGED_ENVIRONMENT_ID=${environmentId}`);
  console.log(`MANAGED_COORDINATOR_ID=${coordinatorId}`);
}

main().catch((error: unknown) => {
  console.error(`Échec de la configuration Managed Agents : ${describe(error)}`);
  process.exitCode = 1;
});
