/**
 * Prompt building and text parsing for the direct engine.
 * Server-only (reads skills from disk). No TypeScript-only runtime syntax.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { AGENTS, type AgentId } from "../../agents.ts";
import { CUSTOM_CASE_ID, findCase } from "../../cases.ts";
import type { RiskClass, Verdict } from "../../dossier.ts";
import type { EngineContext, MemoryItem } from "../../protocol.ts";
import type { BetaTextBlockParam } from "./caller.ts";

export const VERDICT_MARKER = "VERDICT_PROVISOIRE";

export const TODAY = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date());

export const COMMON_RULES = `Règles communes à toute l'équipe AI Clearance :
- Nous sommes le ${TODAY}. Tu travailles pour le comité de gouvernance IA de l'organisation, en français (typographie française).
- Les données sont fictives ; aucune donnée client réelle n'est utilisée.
- Chaque constat cite sa référence précise (article, annexe, arrêt, référentiel). N'invente jamais un numéro d'article,
  une jurisprudence ou une date : en cas de doute, écris « à vérifier ».
- Repères AI Act (Règlement (UE) 2024/1689) : l'annexe III, point 5(b) (évaluation de la solvabilité / score de crédit des
  personnes physiques, hors détection de fraude) est à haut risque ; la dérogation de l'article 6(3) ne s'applique jamais
  lorsque le système effectue un profilage (art. 6(3), dernier alinéa) ; un développement interne fait de l'organisation
  un fournisseur (art. 16, 17, 43, 47-49) ; déployeur : art. 26, FRIA art. 27 (requise pour les déployeurs de systèmes
  annexe III 5 b) et c)), explication art. 86 ; maîtrise de l'IA (art. 4) applicable depuis le 2 février 2025 ; les
  obligations GPAI pèsent sur le fournisseur du modèle.
- Calendrier AI Act : interdictions applicables depuis le 2 février 2025, obligations GPAI depuis le 2 août 2025 ;
  les obligations haut risque (annexe III) étaient prévues au 2 août 2026 mais la proposition « Digital Omnibus »
  proposait un report : indique de vérifier si ce report a été adopté et publié plutôt que d'affirmer une date.
- RGPD : art. 22 et arrêt CJUE C-634/21 SCHUFA (7 décembre 2023) appliqué « par analogie » (le score y venait d'un tiers),
  AIPD art. 35, risque d'inférence de données sensibles art. 9, transferts chapitre V. DORA (Règlement (UE) 2022/2554,
  applicable depuis le 17 janvier 2025) : risque lié aux prestataires TIC tiers art. 28-30, registre d'informations,
  stratégie de sortie.
- Tu ne décides pas à la place des humains : tu prépares une décision que le comité valide.
- Ne fabrique pas de faits absents de la fiche ou des registres consultés : signale-les comme points à vérifier.`;

/** Used when skills/devoteam-voice/SKILL.md is not available. */
const FALLBACK_VOICE = `Voix Devoteam — « Forward-Deployed Tech Partner for AI Transformation », « Building Agents of Change ».
- Ancrée dans la livraison : « nous allons le rendre réel » ; chaque recommandation dit qui fait quoi, pour quand, comment.
- Précision d'implémentation : outils, étapes, responsables, échéances ; pas de jargon ni de mots creux.
- Ton assuré et sobre, rigueur d'inspiration britannique transposée à la typographie française.
- Une rubrique « Ce que cela signifie pour vous » : 3 à 5 puces concrètes, orientées décision et action.`;

const skillCache = new Map<string, string>();

/** Reads skills/<name>/SKILL.md (frontmatter stripped). Returns "" when missing. */
export async function loadSkillByName(name: string): Promise<string> {
  if (!/^[a-z0-9-]{1,60}$/.test(name)) return "";
  const hit = skillCache.get(name);
  if (hit !== undefined) return hit;
  try {
    const raw = await readFile(path.join(process.cwd(), "skills", name, "SKILL.md"), "utf8");
    const body = raw.replace(/^---[\s\S]*?---\s*/, "").trim();
    skillCache.set(name, body);
    return body;
  } catch {
    return "";
  }
}

export async function loadVoiceSkill(): Promise<{ text: string; fromFile: boolean }> {
  const text = await loadSkillByName("devoteam-voice");
  return text ? { text, fromFile: true } : { text: FALLBACK_VOICE, fromFile: false };
}

export function persona(agent: AgentId): string {
  const a = AGENTS[agent];
  return `Tu es « ${a.name} » (${a.role}) dans l'essaim AI Clearance de Devoteam.\nMission : ${a.description}`;
}

/** Memory relevant to an agent: its own facts + the coordinator's, both scopes (lead agents see everything). */
export function memoryFor(agent: AgentId, memory: readonly MemoryItem[]): MemoryItem[] {
  if (agent === "coordinator" || agent === "auditor" || agent === "senior") return [...memory];
  return memory.filter((m) => m.agent === agent || m.agent === "coordinator");
}

export function memoryBlock(items: readonly MemoryItem[]): string {
  if (items.length === 0) return "";
  const org = items.filter((m) => (m.scope ?? "organisation") === "organisation");
  const cabinet = items.filter((m) => m.scope === "cabinet");
  const parts: string[] = [];
  if (org.length > 0) {
    parts.push(
      `Mémoire de l'organisation (faits établis lors de projets précédents — réutilise-les, ne les ré-instruis pas, mais vérifie qu'ils restent vrais pour ce projet) :\n${org
        .map((m) => `- ${m.fact} (appris sur « ${m.source} »)`)
        .join("\n")}`,
    );
  }
  if (cabinet.length > 0) {
    parts.push(
      `Leçons du cabinet (transverses à tous les clients — applique-les si elles sont pertinentes ici) :\n${cabinet
        .map((m) => `- ${m.fact}`)
        .join("\n")}`,
    );
  }
  return parts.join("\n\n");
}

/** System prompt: stable persona + skill block (cached), then the per-run memory block. */
export async function systemFor(
  agent: AgentId,
  memory: readonly MemoryItem[],
  extra = "",
): Promise<BetaTextBlockParam[]> {
  const skill = await loadSkillByName(AGENTS[agent].skill);
  const stable = [persona(agent), COMMON_RULES, skill ? `# Ta skill (playbook de référence)\n\n${skill}` : "", extra]
    .filter(Boolean)
    .join("\n\n");
  const blocks: BetaTextBlockParam[] = [{ type: "text", text: stable, cache_control: { type: "ephemeral" } }];
  const mem = memoryBlock(memoryFor(agent, memory));
  if (mem) blocks.push({ type: "text", text: mem });
  return blocks;
}

export interface ResolvedCase {
  id: string;
  title: string;
  organisation: string;
  sheet: string;
}

export function resolveCase(request: EngineContext["request"]): ResolvedCase {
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

export function sheetBlock(c: ResolvedCase): BetaTextBlockParam {
  return {
    type: "text",
    text: `Organisation : ${c.organisation}\nProjet : ${c.title}\n\n<fiche_projet>\n${c.sheet}\n</fiche_projet>`,
    cache_control: { type: "ephemeral" },
  };
}

// --- text parsing ------------------------------------------------------------------------------------

const RISKS: RiskClass[] = ["INTERDIT", "HAUT_RISQUE", "RISQUE_LIMITE", "RISQUE_MINIMAL", "A_QUALIFIER"];

/** Risk classes that send the Juriste's qualification to the senior partner (S8). */
export const ESCALATION_RISKS: RiskClass[] = ["HAUT_RISQUE", "A_QUALIFIER", "INTERDIT"];

export function stripVerdictLine(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trim().startsWith(VERDICT_MARKER))
    .join("\n")
    .trim();
}

export function parseVerdictLine(text: string): { risk: RiskClass; role: string } | null {
  // The LAST occurrence wins: a revision may quote its previous verdict line before concluding.
  const match = [...text.matchAll(/VERDICT_PROVISOIRE\s*:\s*([A-Z_]+)\s*\|\s*([A-Z_]+)/g)].at(-1);
  if (!match) return null;
  const risk = match[1] as RiskClass;
  return RISKS.includes(risk) ? { risk, role: match[2] } : null;
}

export function verdictFromRisk(risk: RiskClass): Verdict {
  if (risk === "INTERDIT") return "NO_GO";
  if (risk === "HAUT_RISQUE" || risk === "A_QUALIFIER") return "GO_SOUS_CONDITIONS";
  return "GO";
}

export function headlineOf(text: string): string {
  const match = /^\s*\*\*Conclusion\s*:\*\*\s*(.+)$/m.exec(text);
  const line = match?.[1] ?? text.split("\n").find((l) => l.trim()) ?? "";
  return truncate(line.replace(/\*\*/g, "").trim(), 220);
}

/** Like truncate, but keeps line breaks (markdown bullets, paragraphs) for long-form findings. */
export function truncateBlock(text: string, max: number): string {
  const t = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}
