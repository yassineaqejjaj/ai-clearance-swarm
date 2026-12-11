/**
 * Provisions the AI Clearance swarm on Claude Managed Agents. Idempotent: safe to re-run.
 *
 *   node --experimental-strip-types scripts/setup-managed.ts [--refresh-skills]
 *
 * What it does (state kept in .managed.json at the repo root, git-ignored):
 *   1. one cloud environment (limited networking, no extra hosts, no package managers; MCP server
 *      endpoints allowed only when the registry is attached, i.e. CLEARANCE_PUBLIC_URL is set);
 *   2. the seven skills of skills/<name>/ uploaded as custom skills via the Skills API (incl.
 *      devoteam-voice). Reused by display name; a new version is uploaded when the folder's content
 *      hash differs from the one recorded in .managed.json (or with --refresh-skills);
 *   3. the firm-wide memory store « ai-clearance-cabinet » (S3). Organisation stores are created
 *      lazily by the engine at session time;
 *   4. when CLEARANCE_PUBLIC_URL is set: the "registre-ia" MCP server (<url>/api/mcp) on the
 *      coordinator, the Juriste, the Cyber expert and the Cloud architect (S5). An open MCP server needs
 *      no credential (Managed Agents connects unauthenticated when no vault credential matches its URL);
 *      when CLEARANCE_MCP_TOKEN protects /api/mcp, a vault with a static_bearer credential for that URL
 *      is created/updated (MANAGED_VAULT_ID, attached to each session by the engine);
 *   5. six roster agents (aiact, privacy, security, cloud on the specialist model; auditor and senior on
 *      the lead model), each with its skill;
 *   6. the coordinator (lead model, skills clearance-method + devoteam-voice) with the six agents as its
 *      roster (multiagent_20261001, dynamic workflows reserved to portfolio reviews). Falls back to the
 *      older `coordinator` block when the organisation does not have the newer type yet.
 * Existing agents are updated in place (agents.update with the current version; an update that changes
 * nothing keeps the version). Nothing is ever archived or deleted.
 *
 * Prints the environment variables to copy into .env.local / Vercel.
 */

import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { AGENTS, DEFAULT_MODELS, SPECIALISTS, type AgentId } from "../lib/agents.ts";
import { DOSSIER_JSON_SCHEMA } from "../lib/dossier.ts";
import { MCP_SERVER_NAME, type RegistryToolName } from "../lib/mcp/contract.ts";
import {
  CABINET_MEMORY_PATH,
  CABINET_STORE_DESCRIPTION,
  CABINET_STORE_NAME,
  MARKERS,
  MEMORY_MOUNT,
  NO_VOTE,
  STORE_METADATA_APP,
} from "../lib/engines/managed.ts";

type AgentCreateParams = Anthropic.Beta.Agents.AgentCreateParams;
type AgentUpdateParams = Anthropic.Beta.Agents.AgentUpdateParams;
type ManagedAgent = Anthropic.Beta.Agents.BetaManagedAgentsAgent;
type MultiagentParams = NonNullable<AgentCreateParams["multiagent"]>;
type ToolParams = NonNullable<AgentCreateParams["tools"]>[number];

const ROOT = path.resolve(import.meta.dirname, "..");
const STATE_FILE = path.join(ROOT, ".managed.json");
const SKILLS_DIR = path.join(ROOT, "skills");
const APP_TAG = "ai-clearance";
const ENVIRONMENT_NAME = "ai-clearance-swarm";
const VOICE_SKILL = "devoteam-voice";
/** Roster of the coordinator, in display order. */
const ROSTER_AGENTS: AgentId[] = [...SPECIALISTS, "auditor", "senior"];
const REFRESH_SKILLS = process.argv.includes("--refresh-skills");

/** Registry tools per agent (same split as the direct engine). */
const REGISTRY_ACCESS: Partial<Record<AgentId, RegistryToolName[] | "all">> = {
  coordinator: "all",
  aiact: ["rechercher_precedents", "inventaire_ia"],
  security: ["registre_fournisseurs"],
  cloud: ["registre_fournisseurs"],
};

interface ManagedState {
  environmentId?: string;
  /** skill folder -> skill id */
  skills: Record<string, string>;
  /** skill folder -> sha256 of the uploaded files (to detect local changes) */
  skillHashes: Record<string, string>;
  /** roster agent -> agent id */
  agents: Partial<Record<AgentId, string>>;
  coordinatorId?: string;
  multiagentType?: "multiagent_20261001" | "coordinator";
  memoryStores: { cabinet?: string };
  mcpServerUrl?: string | null;
  vaultId?: string;
  updatedAt?: string;
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

async function loadState(): Promise<ManagedState> {
  try {
    const raw = JSON.parse(await readFile(STATE_FILE, "utf8")) as Partial<ManagedState>;
    return {
      ...raw,
      skills: raw.skills ?? {},
      skillHashes: raw.skillHashes ?? {},
      agents: raw.agents ?? {},
      memoryStores: raw.memoryStores ?? {},
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { skills: {}, skillHashes: {}, agents: {}, memoryStores: {} };
    }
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
// Registry (MCP) configuration
// ---------------------------------------------------------------------------------------------

/** <CLEARANCE_PUBLIC_URL>/api/mcp, or null. Must be a public https URL (Anthropic's side calls it). */
function mcpServerUrl(): string | null {
  const raw = process.env.CLEARANCE_PUBLIC_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`CLEARANCE_PUBLIC_URL invalide : ${raw}`);
  }
  if (url.protocol !== "https:") throw new Error("CLEARANCE_PUBLIC_URL doit être une URL https publique.");
  if (/^(localhost|127\.|10\.|192\.168\.)|\.(local|internal|localhost)$/i.test(url.hostname)) {
    throw new Error("CLEARANCE_PUBLIC_URL doit être joignable depuis Internet (pas d'hôte local).");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}/api/mcp`;
}

let MCP_URL: string | null = null;
let MCP_URL_ERROR: Error | null = null;
try {
  MCP_URL = mcpServerUrl();
} catch (error) {
  MCP_URL_ERROR = error as Error;
}

function registryToolsFor(agent: AgentId): RegistryToolName[] | "all" | null {
  return MCP_URL ? (REGISTRY_ACCESS[agent] ?? null) : null;
}

function registryUsage(agent: AgentId): string {
  const tools = registryToolsFor(agent);
  if (!tools) return "";
  const list = tools === "all" ? "rechercher_precedents, registre_fournisseurs, inventaire_ia" : tools.join(", ");
  return `\nRegistre « ${MCP_SERVER_NAME} » (données fictives de l'organisation, lecture seule) : outils ${list}. Interroge-le quand ta conclusion dépend d'un fait de l'organisation (précédents du comité IA, inventaire des systèmes, registre d'informations DORA des prestataires) et cite ce que tu en tires (« registre : … »). Passe le nom de l'organisation tel qu'il figure dans la fiche.`;
}

// ---------------------------------------------------------------------------------------------
// Prompts (baked into the stored agents; the run date and options come per session)
// ---------------------------------------------------------------------------------------------

const COMMON_RULES = `Règles communes à toute l'équipe AI Clearance :
- Tu travailles pour le comité de gouvernance IA de l'organisation, en français (typographie française).
  La date du jour figure dans la fiche ou le brief que tu reçois.
- Les données sont fictives ; aucune donnée client réelle n'est utilisée.
- Chaque constat cite sa référence précise (article, annexe, arrêt, référentiel). N'invente jamais un article,
  une date ou une jurisprudence : en cas de doute, « à vérifier ».
- Calendrier AI Act : interdictions applicables depuis le 2 février 2025 (avec l'obligation de maîtrise de l'IA,
  art. 4), obligations GPAI depuis le 2 août 2025 ; les obligations haut risque (annexe III) étaient prévues au
  2 août 2026 mais la proposition « Digital Omnibus » (novembre 2025) proposait un report : indique de vérifier
  si ce report a été adopté et publié plutôt que d'affirmer une date. RGPD et DORA (règlement (UE) 2022/2554,
  applicable depuis le 17 janvier 2025) s'appliquent déjà.
- Tu ne décides pas à la place des humains : tu prépares une décision que le comité valide.
- Ne fabrique pas de faits absents de la fiche : signale-les comme points à vérifier.
- Tu n'as pas accès au web. Tes outils servent à lire ta skill et, s'ils te sont fournis, à interroger le
  registre « ${MCP_SERVER_NAME} » (lecture seule). Tu n'écris aucun fichier.`;

function persona(agent: AgentId): string {
  const a = AGENTS[agent];
  return `Tu es « ${a.name} » (${a.role}) dans l'essaim AI Clearance de Devoteam.\nMission : ${a.description}`;
}

function skillRule(agent: AgentId): string {
  return `Ta skill « ${AGENTS[agent].skill} » est ton playbook de référence : lis son SKILL.md avant de répondre, suis sa méthode et respecte son « Format de sortie » à la lettre (sauf quand le format imposé ci-dessous en dispose autrement).${registryUsage(agent)}`;
}

const REPORTING_PROTOCOL = `Protocole de restitution (important pour l'affichage en direct) :
1. Écris d'abord ta réponse complète comme un message texte normal dans ton propre fil.
2. Puis envoie exactement ce même texte au coordinateur (Associé·e IA de confiance), sans rien ajouter.
Tu ne vois pas la conversation du coordinateur : tout ce dont tu as besoin est dans le message qu'il t'envoie.
Les lignes techniques (VERDICT_PROVISOIRE, BULLETIN…) sont seules sur leur ligne, sans mise en forme markdown,
et n'utilisent jamais le caractère « | » à l'intérieur d'un champ.`;

const DEEP_DIVE_RULE = `Approfondissement : si un message du coordinateur commence par une ligne « ${MARKERS.deepDive}|<n>|… », c'est une
question d'approfondissement sur l'hypothèse la plus risquée du dossier. Enquête (fiche, ta skill, registre si
disponible), puis réponds en 200 mots au plus : première ligne « **Constat :** <une phrase> », puis les faits
établis, ce qui reste « à vérifier » et qui doit le vérifier. Pas de ligne ${MARKERS.verdict} dans cette réponse.
Applique le même protocole de restitution.`;

function specialistSystem(agent: AgentId): string {
  const verdictRule =
    agent === "aiact"
      ? `La dernière ligne de chacune de tes analyses (initiale ou révisée) est exactement \`${MARKERS.verdict}: <RISK>|<ROLE>\`, comme le prévoit ta skill.`
      : `N'écris jamais de ligne ${MARKERS.verdict} (réservée au Juriste AI Act).`;
  const parts = [
    persona(agent),
    COMMON_RULES,
    skillRule(agent),
    `Format : la première ligne de chaque analyse est exactement « **Conclusion :** <une phrase> ». ${verdictRule}`,
    REPORTING_PROTOCOL,
    `Contre-expertise : si le coordinateur te transmet une contestation de l'Auditeur·rice, réponds point par point (acceptée et corrigée, ou réfutée avec la référence), puis donne ton analyse révisée complète au même format (première ligne « **Conclusion :** … »). Applique le même protocole de restitution.`,
    DEEP_DIVE_RULE,
  ];
  if (agent === "aiact") {
    parts.push(`Vote (copie votante) : si le message du coordinateur contient une ligne « ${MARKERS.posture}|<prudent|equilibre|offensif> », tu es une
copie votante sur un arbitrage contentieux. N'écris pas d'analyse : applique la posture indiquée (section « Vote —
argumenter selon une posture » de ta skill ; la posture change le poids donné au risque et à la valeur, jamais le
droit), puis écris et envoie au coordinateur exactement une ligne :
${MARKERS.ballot}|<posture>|<OUI, NON ou NUANCE>|<justification en 2 à 4 phrases, avec au moins une référence précise et un fait de la fiche ; pour NUANCE, les conditions exactes>
Rien d'autre (pas de ligne ${MARKERS.verdict}).`);
  }
  return parts.join("\n\n");
}

function seniorSystem(): string {
  return [
    persona("senior"),
    COMMON_RULES,
    skillRule("senior"),
    `Tu interviens en escalade (section « Mode associé·e juridique senior (escalade) » de ta skill) : tu ne refais pas
l'analyse, tu la contrôles et tu tranches sur la qualification AI Act et la répartition des obligations
fournisseur / déployeur (art. 16, 17, 43, 47-49 pour le fournisseur ; art. 26, FRIA art. 27, explication art. 86
pour le déployeur ; art. 4 ; obligations GPAI au fournisseur du modèle).
Format imposé :
**Avis de l'associé·e senior :** CONFIRMÉE ou CORRIGÉE — <une phrase>
<3 à 6 puces : ce qui est confirmé, ce qui est corrigé et pourquoi, avec l'article>
${MARKERS.verdict}: <RISK>|<ROLE>
(RISK ∈ INTERDIT | HAUT_RISQUE | RISQUE_LIMITE | RISQUE_MINIMAL | A_QUALIFIER ; ROLE ∈ FOURNISSEUR | DEPLOYEUR | FOURNISSEUR_ET_DEPLOYEUR.)`,
    REPORTING_PROTOCOL,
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
  const M = MARKERS;
  return [
    persona("coordinator"),
    COMMON_RULES.replace(
      "Tu n'écris aucun fichier.",
      `Tu n'écris aucun fichier, sauf les fichiers de mémoire des magasins montés sous ${MEMORY_MOUNT}/ (outils write et edit, étape 9).`,
    ),
    `Tes skills : « clearance-method » (méthode de clearance : lis son SKILL.md au début) et « ${VOICE_SKILL} » (voix éditoriale
Devoteam : lis-la avant de rédiger le dossier final quand la voix est activée).${registryUsage("coordinator")}`,
    `# Ton équipe (roster)\n${roster}`,
    `# Lignes techniques
Le moteur lit certaines lignes de TON texte (pas des messages aux agents) : chacune est seule sur sa ligne, en
texte brut (pas de markdown, pas de puce), champs séparés par « | », jamais de « | » à l'intérieur d'un champ :
${M.escalation}|<raison en une phrase>
${M.voteQuestion}|<question fermée>   ou   ${M.voteQuestion}|${NO_VOTE}
${M.voteDecision}|<décision courte : OUI, NON ou NUANCE + conditions>|<raison en 1 à 2 phrases>
${M.deepDive}|<n>|<identifiant du spécialiste : aiact, privacy, security ou cloud>|<question précise>
${M.finding}|<n>|<STOP ou CONTINUE>|<constat en 1 à 2 phrases>
Ne les écris qu'à l'étape prévue et seulement si l'option correspondante du message de lancement est activée.`,
    `# Déroulé d'un clearance (une fiche projet) — respecte cet ordre
0. Mémoire : si des magasins de mémoire sont montés sous ${MEMORY_MOUNT}/ (voir ta note système et le message de lancement), lis
   leurs fichiers avant de briefer et réutilise ce qui est acquis (« acquis du dossier précédent, à confirmer »).
1. Lecture : écris d'abord, en 2 à 3 phrases et en texte simple, ta lecture du dossier (faits pivots, enjeux pour le comité).
2. Briefs en éventail : délègue aux quatre spécialistes (aiact, privacy, security, cloud) dans UN SEUL message — quatre appels
   de délégation dans la même réponse, sans attendre entre eux. Chaque brief est autonome, car le spécialiste ne voit pas ta
   conversation : la date du jour, l'organisation, la fiche projet intégrale entre balises <fiche_projet>…</fiche_projet>, les
   faits de mémoire qui le concernent, 2 à 4 questions précises à trancher, et la consigne « rends ton analyse au format de
   sortie de ta skill ». Si le registre est disponible, rappelle-lui quel outil consulter.
3. Escalade : si l'escalade est activée et que le Juriste AI Act rend un ${M.verdict} HAUT_RISQUE, A_QUALIFIER ou INTERDIT
   (premier passage ou après révision), écris la ligne ${M.escalation}|… puis délègue à l'Associé·e juridique senior (senior) :
   la fiche intégrale, l'analyse du Juriste, les contestations qui la visent, et la question fermée « Confirmes-tu la
   qualification et la répartition des obligations fournisseur / déployeur ? Sinon, corrige. ». Une seule escalade par
   dossier. Sa qualification prévaut sur celle du Juriste ; trace-la dans challengesResolved.
4. Contre-expertise (OBLIGATOIRE, jamais sautée, avant tout dossier) : quand les quatre rapports sont arrivés, envoie-les tous,
   intégralement, en un seul message à l'Auditeur·rice (avec l'avis de l'associé·e senior s'il est déjà arrivé), avec la date
   du jour et la fiche projet intégrale entre balises <fiche_projet>…</fiche_projet>. Demande-lui de répondre au format
   CHALLENGE|… / VERDICT: … de son système.
5. Révisions : pour chaque spécialiste visé par une ligne CHALLENGE, transmets-lui (un message par spécialiste, tous dans la
   même réponse) les contestations qui le concernent, citées fidèlement, et demande une analyse révisée au même format.
   Si l'Auditeur·rice rend VERDICT: VALIDE sans contestation, passe à l'étape suivante.
6. Vote : si le vote est activé, une fois les révisions revenues, demande-toi s'il reste une vraie question de jugement sur
   laquelle des juristes compétents peuvent diverger (skill clearance-method, § Vote). Écris ${M.voteQuestion}|<question fermée>
   ou ${M.voteQuestion}|${NO_VOTE}. S'il y a une question, lance TROIS nouvelles instances du Juriste AI Act (aiact) dans UN SEUL
   message — trois délégations en parallèle, de nouveaux fils et non le fil d'analyse existant. Chaque message commence par
   la ligne ${M.posture}|prudent (respectivement ${M.posture}|equilibre, ${M.posture}|offensif), puis la question, la fiche
   intégrale entre balises <fiche_projet>…</fiche_projet>, la synthèse des analyses révisées et la consigne « réponds par une
   seule ligne ${M.ballot}|<posture>|<OUI, NON ou NUANCE>|<justification> ». Quand les trois bulletins sont arrivés, synthétise
   (un blocage juridique du bulletin prudent l'emporte sur la majorité ; sinon la position la mieux étayée) et écris
   ${M.voteDecision}|<décision>|<raison>. Reporte chaque condition née du vote dans conditions (et en phase 1 de roadmap).
7. Synthèse : rédige ta réponse au comité : 2 à 4 phrases, puis exactement un bloc <dossier>…</dossier> (voir ci-dessous),
   dans la voix indiquée par le message de lancement (voix Devoteam : applique la skill ${VOICE_SKILL} — même contenu, même
   verdict, mêmes références, formulation ancrée dans la mise en œuvre, et 3 à 5 puces whatThisMeansForYou).
8. Approfondissement : si l'option est activée, APRÈS le bloc <dossier>, demande-toi « Quelle est l'hypothèse la plus risquée
   de ce dossier ? » (celle qui, fausse, changerait le verdict, une condition bloquante ou le coût de plus de 20 %). Écris
   ${M.deepDive}|<n>|<spécialiste>|<question>, puis envoie la question à ce spécialiste, dans son fil existant, en commençant
   ton message par la même ligne ${M.deepDive}|… et en lui rappelant le contexte utile. À sa réponse, écris
   ${M.finding}|<n>|STOP|<constat> ou ${M.finding}|<n>|CONTINUE|<constat>. CONTINUE seulement si une autre hypothèse peut encore
   changer le verdict : itération n+1 avec une NOUVELLE hypothèse. STOP dès que la réponse n'apporte plus d'information
   nouvelle ou que la limite d'itérations (message de lancement) est atteinte. Ne réécris pas le dossier : les constats vont
   en annexe ; s'ils changent une condition, dis-le en une phrase.
9. Mémoire : si des magasins sont montés, écris-y les faits durables (outil write ou edit), une puce par fait exactement
   « - [clé] fait (agent) », dans le bon fichier : faits de l'organisation dans le magasin de l'organisation, leçons
   anonymisées dans le magasin du cabinet (fichier ${CABINET_MEMORY_PATH.slice(1)}). Réécris la même clé pour mettre à jour un fait.
   Termine ta réponse finale par exactement un bloc <memory>…</memory> (voir ci-dessous), rien après.
Ne délègue rien d'autre et ne lance aucun autre agent que ceux du roster (sauf les trois copies votantes du Juriste).`,
    `# Revue de portefeuille
Ne lance un workflow (workflow run) que si l'on te demande d'examiner plus de 5 fiches projet à la fois (revue de portefeuille) : un workflow fait alors analyser chaque fiche par les spécialistes en parallèle puis combine les résultats. Pour une seule fiche, ou jusqu'à 5, n'en lance pas : utilise ton équipe comme décrit ci-dessus.`,
    `# Bloc <dossier>
Le contenu du bloc est un unique objet JSON (pas de bloc de code markdown, pas de commentaire) conforme à ce JSON Schema :
${schema}
Règles :
- caseId, projectName et organisation : reprends ceux donnés dans le message de lancement.
- verdict, riskClass et role cohérents avec les rapports révisés et l'avis de l'associé·e senior ; GO_SOUS_CONDITIONS si des écarts bloquants doivent être fermés avant production ; NO_GO pour une pratique interdite.
- executiveSummary : exactement 3 puces courtes.
- sections : une par spécialiste (agent = son identifiant : aiact, privacy, security, cloud), constats avec référence précise et statut.
- gaps : identifiants G1, G2…, owner = l'identifiant de l'agent compétent, sévérité, référence.
- conditions : préalables vérifiables à la mise en production (liste vide pour un GO sans réserve), y compris celles nées du vote.
- roadmap : 3 à 4 phases avec horizon, actions concrètes (responsable, livrable) et effortDays en jours-homme.
- costEstimate : chiffrage de l'Architecte Cloud en euros, hypothèses explicites.
- challengesResolved : chaque contestation de l'Auditeur·rice et sa résolution, et l'avis de l'associé·e senior s'il y a eu escalade.
- humanSignOff : les fonctions qui doivent signer (l'humain reste responsable).
- whatThisMeansForYou : voix Devoteam activée → 3 à 5 puces « Ce que cela signifie pour vous » (concrètes : qui fait quoi, pour quand) ; voix désactivée → [].
- N'ajoute pas les champs vote, deepDives ni voice : le moteur les joint lui-même.
- Calendrier AI Act : renvoie à la vérification du calendrier en vigueur (proposition Digital Omnibus).`,
    `# Bloc <memory>
Le contenu est un objet JSON {"items":[{"key":"…","fact":"…","agent":"…","scope":"organisation|cabinet"}]} : au plus 6 faits
DURABLES, ceux que tu as écrits dans les magasins (ou que tu y aurais écrits si aucun n'est monté).
- scope "organisation" : fait vrai pour ce client, réutilisable sur son prochain projet (contrats, hébergement validé, registres
  tenus, gouvernance, fournisseurs, politiques internes, consultations déjà faites).
- scope "cabinet" : leçon transverse, anonymisée, vraie pour tous les clients (ex. « Quand les conseillers suivent un score à
  plus de 90 %, instruire l'art. 22 RGPD »), sans nom d'organisation ni chiffre propre au client.
Jamais de conclusion propre au projet (classe de risque, verdict, écarts) ni de donnée personnelle. key : stable, en minuscules
avec points et tirets (ex. « dora.registre-fournisseur-llm ») ; réutilise la clé d'un fait déjà en mémoire pour le mettre à
jour. fact : une phrase en français. agent : l'identifiant de l'agent que le fait aide le plus (coordinator, aiact, privacy,
security, cloud, auditor ou senior).`,
  ].join("\n\n");
}

// ---------------------------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------------------------

function modelFor(agent: AgentId): string {
  const tier = AGENTS[agent].tier;
  const env =
    tier === "lead"
      ? process.env.CLEARANCE_MODEL_LEAD
      : tier === "fast"
        ? process.env.CLEARANCE_MODEL_FAST
        : process.env.CLEARANCE_MODEL_SPECIALIST;
  return env?.trim() || DEFAULT_MODELS[tier];
}

function effortFor(agent: AgentId): "medium" | "high" {
  return agent === "coordinator" || agent === "auditor" || agent === "senior" ? "high" : "medium";
}

/**
 * Agent toolset: everything off by default (bash, web tools…). read / glob / grep are on (the agents read
 * their skill); the server evaluates each call (auto) and the engine answers any call that pauses with a
 * read-only policy. The coordinator also gets write / edit, ALWAYS asked: the engine only allows .md
 * files inside the memory stores' mount, so a prompt injection in a custom sheet cannot write elsewhere.
 */
function agentToolset(agent: AgentId): ToolParams {
  const configs: { name: "read" | "glob" | "grep" | "write" | "edit"; enabled: boolean; permission_policy?: { type: "always_ask" } }[] = [
    { name: "read", enabled: true },
    { name: "glob", enabled: true },
    { name: "grep", enabled: true },
  ];
  if (agent === "coordinator") {
    configs.push(
      { name: "write", enabled: true, permission_policy: { type: "always_ask" } },
      { name: "edit", enabled: true, permission_policy: { type: "always_ask" } },
    );
  }
  return {
    type: "agent_toolset_20260401",
    default_config: { enabled: false, permission_policy: { type: "auto" } },
    configs,
  };
}

/**
 * The registry is our own read-only, fictitious server: still always_ask (the documented MCP default),
 * the engine allows the three registry tools only. Subagents' asks are cross-posted to the primary stream.
 */
function mcpToolset(tools: RegistryToolName[] | "all"): ToolParams {
  return {
    type: "mcp_toolset",
    mcp_server_name: MCP_SERVER_NAME,
    default_config: { enabled: tools === "all", permission_policy: { type: "always_ask" } },
    ...(tools === "all" ? {} : { configs: tools.map((name) => ({ name, enabled: true })) }),
  };
}

function systemFor(agent: AgentId): string {
  switch (agent) {
    case "coordinator":
      return coordinatorSystem();
    case "auditor":
      return auditorSystem();
    case "senior":
      return seniorSystem();
    default:
      return specialistSystem(agent);
  }
}

function agentParams(agent: AgentId, skillIds: string[]): AgentCreateParams {
  const registry = registryToolsFor(agent);
  const tools: ToolParams[] = [agentToolset(agent)];
  if (registry && MCP_URL) tools.push(mcpToolset(registry));
  return {
    // The engine maps stream events back to roster ids through these exact names.
    name: AGENTS[agent].name,
    description: AGENTS[agent].description,
    model: { id: modelFor(agent), effort: effortFor(agent) },
    system: systemFor(agent),
    tools,
    ...(registry && MCP_URL ? { mcp_servers: [{ type: "url" as const, name: MCP_SERVER_NAME, url: MCP_URL }] } : {}),
    skills: skillIds.map((skill_id) => ({ type: "custom" as const, skill_id, version: "latest" })),
    metadata: { app: APP_TAG, role: agent },
  };
}

// ---------------------------------------------------------------------------------------------
// Provisioning steps
// ---------------------------------------------------------------------------------------------

async function ensureEnvironment(client: Anthropic, state: ManagedState): Promise<string> {
  const networking = {
    type: "limited" as const,
    allowed_hosts: [] as string[],
    allow_package_managers: false,
    // Under limited networking, a session whose agents declare MCP servers fails unless their hosts are allowed.
    allow_mcp_servers: Boolean(MCP_URL),
  };
  if (!state.environmentId) {
    // No local state (another machine, lost .managed file): reuse an environment this script created.
    for await (const env of client.beta.environments.list()) {
      if (!env.archived_at && env.name === ENVIRONMENT_NAME && env.metadata?.app === APP_TAG) {
        state.environmentId = env.id;
        break;
      }
    }
  }
  if (state.environmentId) {
    try {
      const env = await client.beta.environments.retrieve(state.environmentId);
      if (!env.archived_at) {
        const current = env.config.type === "cloud" && env.config.networking.type === "limited" ? env.config.networking : null;
        const drift =
          !current ||
          current.allow_mcp_servers !== networking.allow_mcp_servers ||
          current.allow_package_managers !== networking.allow_package_managers ||
          JSON.stringify([...(current.allowed_hosts ?? [])].sort()) !== JSON.stringify([...networking.allowed_hosts].sort());
        if (drift) {
          await client.beta.environments.update(env.id, { config: { type: "cloud", networking } });
          console.log(`Environnement mis à jour : ${env.id} (serveurs MCP ${networking.allow_mcp_servers ? "autorisés" : "bloqués"})`);
        } else {
          console.log(`Environnement réutilisé : ${env.id}`);
        }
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
    description: "AI Clearance — essaim de clearance IA (aucun accès réseau sortant hors registre MCP).",
    config: { type: "cloud", networking },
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
  return out.sort();
}

/** Skill folders: every skills/<name>/ that holds a SKILL.md (the six playbooks + devoteam-voice). */
async function skillFolders(): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(SKILLS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const files = await listFiles(path.join(SKILLS_DIR, entry.name));
    if (files.includes("SKILL.md")) out.push(entry.name);
  }
  const needed = new Set([...Object.values(AGENTS).map((a) => a.skill), VOICE_SKILL]);
  for (const name of needed) if (!out.includes(name)) throw new Error(`skills/${name}/SKILL.md introuvable.`);
  return out.sort();
}

interface SkillBundle {
  files: { rel: string; content: Buffer }[];
  hash: string;
}

async function readSkill(folder: string): Promise<SkillBundle> {
  const dir = path.join(SKILLS_DIR, folder);
  const rels = await listFiles(dir);
  const files = await Promise.all(rels.map(async (rel) => ({ rel, content: await readFile(path.join(dir, rel)) })));
  const hash = createHash("sha256");
  for (const f of files) {
    hash.update(f.rel);
    hash.update("\0");
    hash.update(f.content);
    hash.update("\0");
  }
  return { files, hash: hash.digest("hex") };
}

/** Upload form: one top-level directory "<folder>/", SKILL.md at its root. */
async function uploadables(folder: string, bundle: SkillBundle): Promise<File[]> {
  return Promise.all(bundle.files.map((f) => toFile(f.content, `${folder}/${f.rel}`)));
}

function skillDisplayName(folder: string): string {
  return `AI Clearance — ${folder}`;
}

async function ensureSkills(client: Anthropic, state: ManagedState): Promise<Record<string, string>> {
  const folders = await skillFolders();
  const byName = new Map<string, string>();
  for await (const skill of client.skills.list({ source: "custom" })) {
    if (!byName.has(skill.display_name)) byName.set(skill.display_name, skill.id);
  }
  for (const folder of folders) {
    const name = skillDisplayName(folder);
    const bundle = await readSkill(folder);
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
      // A skill found without a recorded hash may hold older content: push the local files as a new version.
      const changed = state.skillHashes[folder] !== bundle.hash;
      if (changed || REFRESH_SKILLS) {
        const version = await client.skills.versions.create(id, { files: await uploadables(folder, bundle) });
        console.log(`Skill mise à jour (nouvelle version ${version.id}) : ${folder} (${id})`);
      } else {
        console.log(`Skill inchangée : ${folder} (${id})`);
      }
    } else {
      const created = await client.skills.create({ display_name: name, files: await uploadables(folder, bundle) });
      id = created.id;
      console.log(`Skill importée : ${folder} (${id})`);
    }
    state.skills[folder] = id;
    state.skillHashes[folder] = bundle.hash;
    await saveState(state);
  }
  return state.skills;
}

/** The firm-wide memory store (S3). Organisation stores are created lazily by the engine. */
async function ensureCabinetStore(client: Anthropic, state: ManagedState): Promise<string> {
  const known = state.memoryStores.cabinet;
  if (known) {
    try {
      const store = await client.beta.memoryStores.retrieve(known);
      if (!store.archived_at) {
        console.log(`Magasin de mémoire du cabinet réutilisé : ${store.id}`);
        return store.id;
      }
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
  for await (const store of client.beta.memoryStores.list()) {
    if (!store.archived_at && store.name === CABINET_STORE_NAME) {
      state.memoryStores.cabinet = store.id;
      await saveState(state);
      console.log(`Magasin de mémoire du cabinet retrouvé : ${store.id}`);
      return store.id;
    }
  }
  const store = await client.beta.memoryStores.create({
    name: CABINET_STORE_NAME,
    description: CABINET_STORE_DESCRIPTION,
    metadata: { app: STORE_METADATA_APP },
  });
  state.memoryStores.cabinet = store.id;
  await saveState(state);
  console.log(`Magasin de mémoire du cabinet créé : ${store.id}`);
  return store.id;
}

function sameUrl(a: string, b: string): boolean {
  const norm = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, "")}`;
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
}

/**
 * Optional credential for the registry. An MCP server needs none when it is open (Managed Agents then
 * connects unauthenticated); when CLEARANCE_MCP_TOKEN protects /api/mcp, the token is stored in a vault as
 * a static_bearer credential keyed by the server URL and the vault is attached to each session.
 */
async function ensureVault(client: Anthropic, state: ManagedState): Promise<string | null> {
  const token = process.env.CLEARANCE_MCP_TOKEN?.trim();
  if (!MCP_URL || !token) return null;
  let vaultId = state.vaultId;
  if (vaultId) {
    try {
      const vault = await client.beta.vaults.retrieve(vaultId);
      if (vault.archived_at) vaultId = undefined;
    } catch (error) {
      if (!isNotFound(error)) throw error;
      vaultId = undefined;
    }
  }
  if (!vaultId) {
    for await (const vault of client.beta.vaults.list()) {
      if (!vault.archived_at && vault.metadata?.app === APP_TAG) {
        vaultId = vault.id;
        console.log(`Coffre réutilisé : ${vaultId}`);
        break;
      }
    }
  }
  if (!vaultId) {
    const vault = await client.beta.vaults.create({ display_name: "AI Clearance — registre-ia", metadata: { app: APP_TAG } });
    vaultId = vault.id;
    console.log(`Coffre créé : ${vaultId}`);
  }
  state.vaultId = vaultId;
  await saveState(state);
  for await (const credential of client.beta.vaults.credentials.list(vaultId)) {
    if (credential.archived_at) continue;
    if (credential.auth.type === "static_bearer" && sameUrl(credential.auth.mcp_server_url, MCP_URL)) {
      await client.beta.vaults.credentials.update(credential.id, { vault_id: vaultId, auth: { type: "static_bearer", token } });
      console.log(`Jeton du registre mis à jour dans le coffre ${vaultId}.`);
      return vaultId;
    }
  }
  await client.beta.vaults.credentials.create(vaultId, {
    display_name: "registre-ia (CLEARANCE_MCP_TOKEN)",
    auth: { type: "static_bearer", mcp_server_url: MCP_URL, token },
  });
  console.log(`Jeton du registre ajouté au coffre ${vaultId}.`);
  return vaultId;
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
  // mcp_servers is a full replacement: an empty list removes the registry when CLEARANCE_PUBLIC_URL was unset.
  const update: AgentUpdateParams = { ...params, mcp_servers: params.mcp_servers ?? [], version: existing.version };
  const updated = await client.beta.agents.update(existing.id, update);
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
  skillIds: string[],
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
  const base = agentParams("coordinator", skillIds);
  let coordinator: ManagedAgent;
  try {
    coordinator = await upsertAgent(client, "coordinator", state.coordinatorId, { ...base, multiagent: modern });
    state.multiagentType = "multiagent_20261001";
  } catch (error) {
    if (!needsLegacyCoordinator(error)) throw error;
    console.log(
      "Note : cette organisation (ou ce header beta) n'accepte pas encore le type multiagent_20261001.\n" +
        '       Repli sur le bloc { type: "coordinator", agents: [...] } : roster identique, sans workflows dynamiques.\n' +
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
  if (MCP_URL_ERROR) throw MCP_URL_ERROR;
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("Définis ANTHROPIC_API_KEY avant de lancer la configuration Managed Agents.");
  }
  const client = new Anthropic({ maxRetries: 3 });
  const state = await loadState();
  console.log(
    MCP_URL
      ? `Registre MCP « ${MCP_SERVER_NAME} » : ${MCP_URL}`
      : "Registre MCP non attaché (définis CLEARANCE_PUBLIC_URL pour l'activer).",
  );

  console.log("1/6 Environnement");
  const environmentId = await ensureEnvironment(client, state);

  console.log("2/6 Skills");
  const skills = await ensureSkills(client, state);

  console.log("3/6 Mémoire du cabinet");
  const cabinetStore = await ensureCabinetStore(client, state);

  console.log("4/6 Coffre du registre");
  const vaultId = await ensureVault(client, state);
  if (!vaultId) console.log(MCP_URL ? "Registre ouvert : aucun identifiant requis." : "Sans objet.");
  state.mcpServerUrl = MCP_URL;
  await saveState(state);

  console.log("5/6 Spécialistes, auditeur·rice et associé·e senior");
  for (const agent of ROSTER_AGENTS) {
    const created = await upsertAgent(client, agent, state.agents[agent], agentParams(agent, [skills[AGENTS[agent].skill]]));
    state.agents[agent] = created.id;
    await saveState(state);
  }
  const rosterIds = ROSTER_AGENTS.map((a) => state.agents[a] as string);
  const specialistIds = SPECIALISTS.map((a) => state.agents[a] as string);

  console.log("6/6 Coordinateur");
  const coordinatorSkills = [skills[AGENTS.coordinator.skill], skills[VOICE_SKILL]];
  const coordinatorId = await ensureCoordinator(client, state, coordinatorSkills, rosterIds, specialistIds);

  console.log(`\nÉtat enregistré dans ${path.relative(process.cwd(), STATE_FILE) || STATE_FILE}.`);
  if (state.multiagentType === "multiagent_20261001") {
    console.log(
      "Workflows dynamiques activés sur le coordinateur, réservés aux revues de portefeuille (plus de 5 fiches) ;\n" +
        'chaque session est plafonnée par un budget (CLEARANCE_MAX_COST_USD). Pour les couper : multiagent.workflows = { type: "disabled" }.',
    );
  }
  console.log("Ajoute ces lignes à .env.local (ou aux variables Vercel) :\n");
  console.log(`MANAGED_ENVIRONMENT_ID=${environmentId}`);
  console.log(`MANAGED_COORDINATOR_ID=${coordinatorId}`);
  console.log(`MANAGED_MEMORY_STORES=${JSON.stringify({ cabinet: cabinetStore })}`);
  if (vaultId) console.log(`MANAGED_VAULT_ID=${vaultId}`);
}

main().catch((error: unknown) => {
  console.error(`Échec de la configuration Managed Agents : ${describe(error)}`);
  process.exitCode = 1;
});
