/**
 * The swarm roster. Single source of truth for names, roles, colours and skills,
 * shared by the UI, the direct engine, the managed engine setup script and the replay.
 */

export type AgentId = "coordinator" | "aiact" | "privacy" | "security" | "cloud" | "auditor";

export interface AgentProfile {
  id: AgentId;
  /** Short display name (French). */
  name: string;
  /** Role line under the name. */
  role: string;
  /** Two-letter monogram for the avatar. */
  monogram: string;
  /** Accent colour (Devoteam accent palette). */
  color: string;
  /** Skill folder under /skills (the agent's authoritative playbook). */
  skill: string;
  /** "lead" agents use CLEARANCE_MODEL_LEAD, "specialist" agents CLEARANCE_MODEL_SPECIALIST. */
  tier: "lead" | "specialist";
  /** Description the coordinator reads to decide whom to brief (also used in Managed Agents). */
  description: string;
}

export const AGENTS: Record<AgentId, AgentProfile> = {
  coordinator: {
    id: "coordinator",
    name: "Associé·e IA de confiance",
    role: "Coordination & synthèse",
    monogram: "AC",
    color: "#F8485E",
    skill: "clearance-method",
    tier: "lead",
    description:
      "Lit la fiche projet, briefe chaque spécialiste, arbitre et rédige le dossier de décision go / no-go.",
  },
  aiact: {
    id: "aiact",
    name: "Juriste AI Act",
    role: "Qualification & obligations",
    monogram: "JA",
    color: "#63238C",
    skill: "ai-act-classification",
    tier: "specialist",
    description:
      "Qualifie le système au regard du Règlement (UE) 2024/1689 : rôle (fournisseur / déployeur), niveau de risque, obligations et calendrier.",
  },
  privacy: {
    id: "privacy",
    name: "Expert·e RGPD",
    role: "Données personnelles",
    monogram: "DP",
    color: "#4A8CCA",
    skill: "gdpr-ai-checklist",
    tier: "specialist",
    description:
      "Analyse les traitements de données personnelles : base légale, article 22, AIPD, minimisation, droits des personnes.",
  },
  security: {
    id: "security",
    name: "Expert·e Cyber",
    role: "Sécurité IA · DORA · NIS2",
    monogram: "CY",
    color: "#5AB891",
    skill: "ai-security-dora",
    tier: "specialist",
    description:
      "Évalue la surface d'attaque propre à l'IA (injection, empoisonnement, fuite) et les exigences DORA / NIS2 applicables.",
  },
  cloud: {
    id: "cloud",
    name: "Architecte Cloud",
    role: "Hébergement & souveraineté",
    monogram: "AR",
    color: "#FCC354",
    skill: "cloud-sovereignty",
    tier: "specialist",
    description:
      "Propose l'architecture cible, la localisation des données, la réversibilité et une estimation de coût.",
  },
  auditor: {
    id: "auditor",
    name: "Auditeur·rice",
    role: "Contre-expertise",
    monogram: "AU",
    color: "#3C3C3A",
    skill: "audit-challenge",
    tier: "lead",
    description:
      "Relit les conclusions de chaque spécialiste, cherche les erreurs de qualification et les angles morts, et les conteste.",
  },
};

/** Specialists briefed in parallel by the coordinator, in display order. */
export const SPECIALISTS: AgentId[] = ["aiact", "privacy", "security", "cloud"];

/** Full roster in display order. */
export const ROSTER: AgentId[] = ["coordinator", ...SPECIALISTS, "auditor"];

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && value in AGENTS;
}
