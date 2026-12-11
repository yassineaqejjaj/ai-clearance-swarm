/**
 * Synthetic "registre-ia" system (stretch goal S5) — data + handlers behind the contract in ./contract.ts.
 * Used by app/api/mcp/route.ts (real MCP server) and by the direct engine (client tools).
 *
 * Everything here is FICTITIOUS: Banque Hexagone, its suppliers and the cabinet's other clients do not exist.
 * Deterministic: same input, same output. Matching is keyword-based, accent- and case-insensitive,
 * with a small synonym table and a one-typo tolerance on long words.
 */

import { REGISTRY_TOOLS, type RegistryToolName, type RegistryToolResult } from "./contract.ts";

const MAX_INPUT_CHARS = 300;
const MAX_OUTPUT_CHARS = 4000;

// ---------------------------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------------------------

interface InventoryEntry {
  id: string;
  name: string;
  purpose: string;
  qualification: string;
  status: string;
  owner: string;
  note?: string;
  keywords: string;
}

interface CommitteeDecision {
  id: string;
  date: string;
  project: string;
  verdict: string;
  qualification: string;
  conditions: string;
  lesson?: string;
  keywords: string;
}

interface SupplierEntry {
  ref: string;
  supplier: string;
  service: string;
  hosting: string;
  art30: string;
  exit: string;
  criticality: string;
  note?: string;
  keywords: string;
}

interface CabinetPrecedent {
  id: string;
  client: string;
  year: string;
  project: string;
  qualification: string;
  outcome: string;
  lesson: string;
  keywords: string;
}

interface OrganisationData {
  displayName: string;
  /** Normalised tokens; one of them must appear in the requested organisation name. */
  aliases: string[];
  inventory: InventoryEntry[];
  decisions: CommitteeDecision[];
  suppliers: SupplierEntry[];
}

export const BANQUE_HEXAGONE: OrganisationData = {
  displayName: "Banque Hexagone (fictive)",
  /** Every word of the alias must be present (exact, no typo tolerance): no cross-client leak. */
  aliases: ["banque hexagone"],
  inventory: [
    {
      id: "SIA-01",
      name: "Détection de fraude carte (temps réel)",
      purpose: "Blocage ou mise en attente des paiements carte suspects.",
      qualification: "Hors haut risque : exception « détection de fraude » de l'annexe III 5(b) — risque minimal.",
      status: "En production depuis 2022 (v2 validée en comité CIA-2024-07).",
      owner: "Direction de la sécurité financière",
      keywords: "fraude carte paiement temps reel transaction blocage detection",
    },
    {
      id: "SIA-02",
      name: "Chatbot FAQ client « Hexa »",
      purpose: "Réponses aux questions fréquentes sur le site et l'application (aucun conseil personnalisé).",
      qualification: "Risque limité : information des personnes qu'elles interagissent avec une IA (AI Act art. 50(1)).",
      status: "En production depuis 2025 (CIA-2025-01).",
      owner: "Direction de la relation client",
      keywords: "chatbot faq client conversationnel assistant site application transparence llm genai",
    },
    {
      id: "SIA-03",
      name: "Priorisation des alertes LCB-FT",
      purpose: "Classement des alertes de blanchiment pour les analystes conformité ; chaque alerte est revue par un humain.",
      qualification: "Hors annexe III tel que décrit (aucune évaluation de solvabilité) — à confirmer à chaque évolution.",
      status: "En production depuis 2026 (CIA-2026-02).",
      owner: "Direction de la conformité",
      keywords: "aml lcb ft blanchiment alertes conformite priorisation transactions",
    },
    {
      id: "SIA-04",
      name: "Score d'appétence produits",
      purpose: "Ciblage marketing des offres d'épargne et d'assurance.",
      qualification: "Risque minimal (AI Act) ; profilage au sens du RGPD art. 4(4), droit d'opposition art. 21.",
      status: "En production depuis 2025 (CIA-2025-06).",
      owner: "Direction marketing",
      note: "Catégories de transactions sensibles exclues des variables sur demande du DPO.",
      keywords: "appetence marketing ciblage score profilage epargne assurance transactions",
    },
    {
      id: "SIA-05",
      name: "Présélection des CV",
      purpose: "Tri automatique des candidatures (logiciel d'un éditeur RH).",
      qualification: "Haut risque : annexe III point 4(a) (recrutement). Banque déployeur.",
      status: "Suspendu (NO-GO, CIA-2025-03).",
      owner: "Direction des ressources humaines",
      keywords: "cv recrutement rh candidat embauche emploi presélection tri",
    },
    {
      id: "SIA-06",
      name: "Assistant de code GenAI (DSI)",
      purpose: "Complétion et revue de code pour les développeurs internes, sans données clients.",
      qualification: "Risque minimal ; maîtrise de l'IA (art. 4).",
      status: "En production depuis 2025 (CIA-2025-09).",
      owner: "DSI",
      keywords: "code developpeur dsi genai llm assistant generative",
    },
    {
      id: "SIA-07",
      name: "Prévision de trésorerie des agences",
      purpose: "Prévision des besoins en espèces des agences et automates.",
      qualification: "Risque minimal (aucune personne physique évaluée).",
      status: "En production depuis 2021.",
      owner: "Direction des opérations",
      keywords: "tresorerie prevision especes agences automates",
    },
    {
      id: "SIA-08",
      name: "CreditSense",
      purpose: "Score de solvabilité 0-1 000 + explication rédigée par un LLM pour le crédit à la consommation.",
      qualification: "Présumé haut risque : annexe III 5(b) — qualification en cours d'instruction.",
      status: "Prototype ; demande de passage en production soumise au comité IA.",
      owner: "Direction crédit aux particuliers / Direction Data & IA",
      keywords: "creditsense credit score scoring solvabilite pret consommation octroi llm explication",
    },
    {
      id: "SIA-09",
      name: "Copilote Conseiller",
      purpose: "Recherche documentaire (RAG), résumés et brouillons d'e-mails pour les conseillers.",
      qualification: "Non qualifié à ce stade (cadrage terminé).",
      status: "Pilote visé au T1 2027 (40 agences).",
      owner: "Direction de la relation client",
      keywords: "copilote conseiller rag resume brouillon email genai llm assistant generative",
    },
  ],
  decisions: [
    {
      id: "CIA-2024-07",
      date: "novembre 2024",
      project: "Détection de fraude carte v2",
      verdict: "GO",
      qualification: "Hors haut risque (exception fraude, annexe III 5(b)).",
      conditions: "AIPD mise à jour ; suivi mensuel du taux de faux positifs ; recours client en moins de 48 h.",
      keywords: "fraude carte paiement detection",
    },
    {
      id: "CIA-2025-01",
      date: "février 2025",
      project: "Chatbot FAQ client « Hexa »",
      verdict: "GO sous conditions",
      qualification: "Risque limité (art. 50(1)).",
      conditions: "Mention « vous échangez avec une IA » ; escalade vers un conseiller ; aucun conseil personnalisé.",
      keywords: "chatbot faq client conversationnel transparence llm genai",
    },
    {
      id: "CIA-2025-03",
      date: "avril 2025",
      project: "Présélection des CV",
      verdict: "NO-GO (suspendu)",
      qualification: "Haut risque, annexe III 4(a) ; banque déployeur.",
      conditions: "Reprise conditionnée à la documentation de l'éditeur, à des tests de biais et à une AIPD.",
      lesson: "Un éditeur incapable de documenter son système bloque le déployeur.",
      keywords: "cv recrutement rh candidat emploi editeur biais",
    },
    {
      id: "CIA-2025-06",
      date: "juillet 2025",
      project: "Score d'appétence produits",
      verdict: "GO sous conditions",
      qualification: "Risque minimal (AI Act) ; profilage RGPD.",
      conditions: "Exclusion des catégories de transactions santé, dons et jeux d'argent (risque d'inférence art. 9) ; opposition art. 21 effective.",
      lesson: "Le DPO a fait retirer les catégories de transactions sensibles : précédent direct pour tout modèle alimenté par la DSP2.",
      keywords: "appetence marketing profilage transactions dsp2 sensibles sante dons jeux inference",
    },
    {
      id: "CIA-2025-09",
      date: "octobre 2025",
      project: "Assistant de code GenAI (DSI)",
      verdict: "GO",
      qualification: "Risque minimal.",
      conditions: "Charte d'usage ; aucune donnée client ; formation art. 4 ; fournisseur LLM inscrit au registre DORA avant toute extension.",
      lesson: "Le comité a posé la règle : pas de fournisseur LLM en production sans entrée complète au registre d'informations DORA.",
      keywords: "code dsi genai llm fournisseur dora registre charte formation",
    },
    {
      id: "CIA-2026-02",
      date: "mars 2026",
      project: "Priorisation des alertes LCB-FT",
      verdict: "GO sous conditions",
      qualification: "Hors annexe III tel que décrit.",
      conditions: "Revue humaine de chaque alerte ; validation par la Direction des risques ; prestataire inscrit au registre DORA.",
      keywords: "aml lcb ft blanchiment alertes conformite validation modele",
    },
  ],
  suppliers: [
    {
      ref: "RI-0042",
      supplier: "Fournisseur de modèles de fondation (société américaine)",
      service: "API de modèles de langage : explications CreditSense (prototype) ; Copilote Conseiller (prévu) ; assistant de code DSI.",
      hosting: "Région US par défaut ; avenant région UE en cours de négociation.",
      art30: "Clauses DORA art. 30 en attente (audit, localisation des données, assistance en cas d'incident, résiliation).",
      exit: "Stratégie de sortie absente (art. 28(8)).",
      criticality: "Soutien d'une fonction critique ou importante : à confirmer (octroi de crédit).",
      note: "Certification Data Privacy Framework : à vérifier. Liste des sous-traitants ultérieurs non communiquée.",
      keywords: "llm modele fondation langage api americain us genai fournisseur explication openai anthropic ia generative",
    },
    {
      ref: "RI-0019",
      supplier: "Prestataire d'agrégation de comptes (DSP2)",
      service: "Collecte et catégorisation des transactions (12 mois) pour le crédit et le marketing.",
      hosting: "France.",
      art30: "Clauses art. 30 signées (2024).",
      exit: "Stratégie de sortie documentée ; non testée.",
      criticality: "Fonction importante.",
      keywords: "dsp2 agregation agregateur comptes transactions categorisation open banking",
    },
    {
      ref: "RI-0007",
      supplier: "Opérateur de cloud privé (français)",
      service: "Index documentaire, environnements hors production.",
      hosting: "France ; qualification SecNumCloud déclarée — à vérifier.",
      art30: "Clauses art. 30 signées.",
      exit: "Stratégie de sortie testée en 2025.",
      criticality: "Fonction importante.",
      keywords: "cloud prive hebergement hebergeur secnumcloud souverain index iaas",
    },
    {
      ref: "RI-0003",
      supplier: "Colocation datacenter (Paris)",
      service: "Hébergement du cluster Kubernetes interne (dont le modèle de score CreditSense).",
      hosting: "Paris.",
      art30: "Clauses art. 30 signées.",
      exit: "Plan de bascule sur second site, testé annuellement.",
      criticality: "Fonction critique.",
      keywords: "datacenter colocation kubernetes hebergement paris infrastructure",
    },
    {
      ref: "RI-0051",
      supplier: "Éditeur intégrateur (Copilote Conseiller)",
      service: "Intégration RAG et maintenance applicative du copilote.",
      hosting: "S'appuie sur RI-0042 (région UE) et RI-0007.",
      art30: "Contrat-cadre signé ; clauses art. 30 à compléter.",
      exit: "À rédiger.",
      criticality: "À évaluer.",
      keywords: "editeur integrateur copilote rag maintenance",
    },
    {
      ref: "RI-0033",
      supplier: "Éditeur logiciel RH",
      service: "Présélection des CV (suspendue).",
      hosting: "UE.",
      art30: "Sans objet tant que le service est suspendu.",
      exit: "Sans objet.",
      criticality: "Non critique.",
      keywords: "rh cv recrutement editeur logiciel",
    },
  ],
};

const ORGANISATIONS: OrganisationData[] = [BANQUE_HEXAGONE];

export const CABINET_PRECEDENTS: CabinetPrecedent[] = [
  {
    id: "PREC-C-01",
    client: "Assureur mutualiste (fictif)",
    year: "2025",
    project: "Modèle de tarification de l'assurance santé individuelle",
    qualification: "Haut risque, annexe III 5(c) ; assureur fournisseur et déployeur.",
    outcome: "GO sous conditions : FRIA (art. 27), tests de biais par tranche d'âge, revue humaine des refus.",
    lesson: "Le point 5(c) vise la tarification et l'évaluation des risques en assurance vie et santé : FRIA requise.",
    keywords: "assurance assureur tarification sante vie prime mutuelle pricing",
  },
  {
    id: "PREC-C-02",
    client: "Établissement de crédit en ligne (fictif)",
    year: "2025",
    project: "Seuil de refus automatique appliqué au score d'un bureau de crédit externe",
    qualification: "Haut risque, annexe III 5(b) ; établissement déployeur (fournisseur = bureau externe).",
    outcome: "NO-GO initial, puis GO sous conditions après revue humaine de tous les refus.",
    lesson: "Le refus automatique par seuil est une décision fondée exclusivement sur un traitement automatisé (RGPD art. 22(1)) ; selon CJUE C-634/21 SCHUFA (7 déc. 2023), l'établissement du score par le bureau peut lui-même en constituer une lorsque le prêteur s'y fonde de manière déterminante.",
    keywords: "credit score scoring bureau externe refus automatique seuil schufa article 22 solvabilite pret particuliers",
  },
  {
    id: "PREC-C-03",
    client: "Banque régionale (fictive)",
    year: "2026",
    project: "Score de crédit interne « indicatif », suivi par les conseillers à 92 %",
    qualification: "Haut risque, annexe III 5(b) ; dérogation art. 6(3) écartée (profilage) ; banque fournisseur et déployeur.",
    outcome: "GO sous conditions ; pilote en mode fantôme dans une agence après AIPD (avis du DPO) et FRIA ; tout pilote avec effet sur les clients attend l'évaluation de conformité ou un plan d'essai en conditions réelles (AI Act art. 60, à vérifier).",
    lesson: "Quand les conseillers suivent un score à plus de 90 %, instruire l'art. 22 RGPD et l'art. 14 AI Act.",
    keywords: "credit score scoring interne indicatif conseiller suivi pilote solvabilite pret consommation particuliers article 22 profilage automatisation",
  },
  {
    id: "PREC-C-04",
    client: "Société de financement automobile (fictive)",
    year: "2026",
    project: "Explications de décisions générées par un LLM américain via API",
    qualification: "LLM intégré au système à haut risque ; transferts hors UE (RGPD chapitre V) ; prestataire TIC tiers (DORA art. 28-30).",
    outcome: "GO sous conditions : avenant région UE, clauses art. 30 et stratégie de sortie avant production.",
    lesson: "Un LLM d'explication n'est pas un accessoire : il entre dans le périmètre du système et du registre DORA.",
    keywords: "llm explication americain api region ue transfert dora fournisseur genai sortie",
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------------------------------------------

const STOPWORDS = new Set([
  "les", "des", "une", "pour", "par", "sur", "avec", "dans", "aux", "est", "sans", "son", "ses", "leur", "the",
  "and", "for", "qui", "que", "quoi", "dont", "tout", "tous", "toute", "toutes", "cas", "projet", "projets",
  "systeme", "systemes", "banque", "hexagone", "organisation", "fictive", "fictif",
]);

/** Short tokens that are still meaningful. */
const SHORT_KEEP = new Set(["rh", "cv", "ia", "ue", "us", "ft"]);

const SYNONYMS: string[][] = [
  ["credit", "pret", "solvabilite", "score", "scoring", "octroi", "creditsense", "emprunteur"],
  ["llm", "genai", "generative", "langage", "fondation", "gpt", "chatgpt", "openai", "anthropic", "claude"],
  ["fraude", "fraud", "frauduleux"],
  ["rh", "cv", "recrutement", "candidat", "embauche", "emploi"],
  ["assurance", "assureur", "tarification", "prime", "mutuelle", "pricing"],
  ["chatbot", "faq", "conversationnel", "bot"],
  ["aml", "lcb", "blanchiment", "lcbft"],
  ["dsp2", "agregation", "agregateur", "psd2"],
  ["cloud", "hebergement", "hebergeur", "secnumcloud", "datacenter", "iaas"],
  ["dora", "registre", "tic", "prestataire"],
  ["sensible", "sensibles", "sante", "inference", "article9"],
  ["americain", "us", "etats", "usa"],
];

const SYNONYM_INDEX = new Map<string, string[]>();
for (const group of SYNONYMS) for (const w of group) SYNONYM_INDEX.set(w, group);

export function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  const out: string[] = [];
  for (const raw of normalise(s).split(" ")) {
    if (!raw) continue;
    if (raw.length < 3 && !SHORT_KEEP.has(raw)) continue;
    if (STOPWORDS.has(raw)) continue;
    // Light French plural stemming.
    const t = raw.length > 4 && /[sx]$/.test(raw) ? raw.slice(0, -1) : raw;
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, 24);
}

/** Levenshtein distance ≤ 1 (one insertion, deletion or substitution). */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function wordMatches(queryToken: string, word: string): boolean {
  if (word === queryToken) return true;
  if (queryToken.length >= 4 && word.startsWith(queryToken)) return true;
  if (word.length >= 5 && queryToken.startsWith(word)) return true;
  if (queryToken.length >= 6 && word.length >= 6 && withinOneEdit(queryToken, word)) return true;
  return false;
}

/** Scores a haystack against a query: 1 per direct token hit, 0.5 per synonym-only hit. */
function score(query: string, haystack: string): number {
  const words = normalise(haystack).split(" ").filter(Boolean);
  let total = 0;
  for (const q of tokens(query)) {
    if (words.some((w) => wordMatches(q, w))) {
      total += 1;
      continue;
    }
    const group = SYNONYM_INDEX.get(q) ?? [...SYNONYM_INDEX.entries()].find(([k]) => k.length >= 6 && withinOneEdit(k, q))?.[1];
    if (group && group.some((syn) => words.some((w) => wordMatches(syn, w)))) total += 0.5;
  }
  return total;
}

function rank<T>(items: T[], query: string, text: (item: T) => string, limit: number): T[] {
  return items
    .map((item, index) => ({ item, index, s: score(query, text(item)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.item);
}

function findOrganisation(name: string): OrganisationData | null {
  const n = normalise(name);
  if (!n) return null;
  const words = new Set(n.split(" "));
  return ORGANISATIONS.find((o) => o.aliases.some((a) => a.split(" ").every((w) => words.has(w)))) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------------------------

function fmtInventory(e: InventoryEntry): string {
  const lines = [
    `■ ${e.id} — ${e.name}`,
    `  Finalité : ${e.purpose}`,
    `  Qualification : ${e.qualification}`,
    `  Statut : ${e.status} Responsable : ${e.owner}.`,
  ];
  if (e.note) lines.push(`  Note : ${e.note}`);
  return lines.join("\n");
}

function fmtDecision(d: CommitteeDecision): string {
  const lines = [
    `■ ${d.id} (${d.date}) — ${d.project} : ${d.verdict}`,
    `  Qualification : ${d.qualification}`,
    `  Conditions : ${d.conditions}`,
  ];
  if (d.lesson) lines.push(`  Enseignement : ${d.lesson}`);
  return lines.join("\n");
}

function fmtPrecedent(p: CabinetPrecedent): string {
  return [
    `■ ${p.id} (précédent cabinet anonymisé — ${p.client}, ${p.year}) — ${p.project}`,
    `  Qualification : ${p.qualification}`,
    `  Issue : ${p.outcome}`,
    `  Enseignement : ${p.lesson}`,
  ].join("\n");
}

function fmtSupplier(s: SupplierEntry): string {
  const lines = [
    `■ ${s.ref} — ${s.supplier}`,
    `  Service : ${s.service}`,
    `  Hébergement : ${s.hosting}`,
    `  DORA : ${s.art30} ${s.exit}`,
    `  Criticité : ${s.criticality}`,
  ];
  if (s.note) lines.push(`  Note : ${s.note}`);
  return lines.join("\n");
}

function clip(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const cut = text.lastIndexOf("\n", MAX_OUTPUT_CHARS - 40);
  return `${text.slice(0, cut > 0 ? cut : MAX_OUTPUT_CHARS - 40)}\n[… résultat tronqué]`;
}

const FOOTER = "Données fictives (démonstration).";

function ok(text: string, summary: string): RegistryToolResult {
  return { text: clip(`${text}\n${FOOTER}`), summary, isError: false };
}

function fail(text: string, summary: string): RegistryToolResult {
  return { text, summary, isError: true };
}

function unknownOrganisation(org: string): string {
  return `Organisation « ${org} » absente du registre : aucune donnée interne disponible.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------------------------------------------

function rechercherPrecedents(organisation: string, requete: string): RegistryToolResult {
  const org = findOrganisation(organisation);
  const decisions = org ? rank(org.decisions, requete, (d) => `${d.project} ${d.qualification} ${d.conditions} ${d.keywords}`, 3) : [];
  const precedents = rank(CABINET_PRECEDENTS, requete, (p) => `${p.project} ${p.qualification} ${p.keywords}`, 2);

  const blocks: string[] = [];
  if (!org) blocks.push(unknownOrganisation(organisation));
  if (decisions.length === 0 && precedents.length === 0) {
    const available = [
      ...(org ? org.decisions.map((d) => `${d.id} ${d.project}`) : []),
      ...CABINET_PRECEDENTS.map((p) => `${p.id} ${p.project}`),
    ];
    blocks.push(`Aucun précédent ne correspond à « ${requete} ». Dossiers disponibles : ${available.join(" ; ")}.`);
    return ok(blocks.join("\n"), `0 précédent pour « ${requete} »`);
  }
  if (org && decisions.length > 0) {
    blocks.push(`Décisions du comité IA — ${org.displayName} :`);
    blocks.push(...decisions.map(fmtDecision));
  } else if (org) {
    blocks.push(`Aucune décision comparable du comité IA de ${org.displayName}.`);
  }
  if (precedents.length > 0) {
    blocks.push("Précédents du cabinet (autres clients, anonymisés) :");
    blocks.push(...precedents.map(fmtPrecedent));
  }
  const first = decisions[0]?.id ?? precedents[0]?.id ?? "";
  const summary = `${decisions.length} décision(s) comité + ${precedents.length} précédent(s) cabinet pour « ${requete} »${first ? ` — dont ${first}` : ""}`;
  return ok(blocks.join("\n"), summary);
}

function registreFournisseurs(organisation: string, fournisseur: string): RegistryToolResult {
  const org = findOrganisation(organisation);
  if (!org) return ok(unknownOrganisation(organisation), `Organisation inconnue : ${organisation}`);
  const hits = rank(org.suppliers, fournisseur, (s) => `${s.supplier} ${s.service} ${s.keywords}`, 2);
  if (hits.length === 0) {
    const list = org.suppliers.map((s) => `${s.ref} ${s.supplier}`).join(" ; ");
    return ok(
      `Aucun prestataire ne correspond à « ${fournisseur} » dans le registre d'informations DORA de ${org.displayName}.\nEntrées existantes : ${list}.\nUn prestataire TIC absent du registre est un écart (DORA art. 28(3)).`,
      `« ${fournisseur} » absent du registre DORA`,
    );
  }
  const head = `Registre d'informations DORA — ${org.displayName} :`;
  const top = hits[0];
  const summary = `${top.ref} ${top.supplier} : ${top.exit.replace(/\.$/, "")} ; ${top.art30.split(" (")[0].replace(/\.$/, "")}`;
  return ok([head, ...hits.map(fmtSupplier)].join("\n"), summary.slice(0, 160));
}

/** "haut risque", "risque limité"… are classes, not keywords: filter on the qualification itself. */
function qualificationFilter(filtre: string): RegExp | null {
  const n = normalise(filtre);
  if (/\bhaut risque\b|\bhigh risk\b/.test(n)) return /^(présumé )?haut risque/i;
  if (/\brisque limite\b|\blimited\b/.test(n)) return /^risque limité/i;
  if (/\brisque minimal\b|\bminimal\b/.test(n)) return /^risque minimal|risque minimal\.?$/i;
  if (/\bnon qualifie\b/.test(n)) return /^non qualifié/i;
  return null;
}

function shortQualification(q: string): string {
  return q.split(/ :| \(| ;/)[0].replace(/\.$/, "");
}

function inventaireIa(organisation: string, filtre: string): RegistryToolResult {
  const org = findOrganisation(organisation);
  if (!org) return ok(unknownOrganisation(organisation), `Organisation inconnue : ${organisation}`);
  const q = filtre.trim();
  if (!q || tokens(q).length === 0) {
    const lines = org.inventory.map((e) => `■ ${e.id} — ${e.name} : ${shortQualification(e.qualification)} — ${e.status.split(" (")[0].replace(/\.$/, "")}`);
    const high = org.inventory.filter((e) => /^(présumé )?haut risque/i.test(e.qualification)).length;
    return ok(
      [`Inventaire AI Act — ${org.displayName} (${org.inventory.length} systèmes) :`, ...lines].join("\n"),
      `${org.inventory.length} systèmes recensés, dont ${high} haut risque (ou présumé)`,
    );
  }
  const byClass = qualificationFilter(q);
  const hits = byClass ? org.inventory.filter((e) => byClass.test(e.qualification)) : rank(org.inventory, q, (e) => `${e.name} ${e.purpose} ${e.qualification} ${e.keywords}`, 4);
  if (hits.length === 0) {
    return ok(
      `Aucun système de l'inventaire de ${org.displayName} ne correspond à « ${q} ». Systèmes recensés : ${org.inventory.map((e) => `${e.id} ${e.name}`).join(" ; ")}.`,
      `0 système pour « ${q} »`,
    );
  }
  return ok(
    [`Inventaire AI Act — ${org.displayName}, filtre « ${q} » :`, ...hits.map(fmtInventory)].join("\n"),
    `${hits.length} système(s) pour « ${q} » : ${hits.map((h) => h.id).join(", ")}`,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------------------------

export function isRegistryToolName(name: unknown): name is RegistryToolName {
  return typeof name === "string" && REGISTRY_TOOLS.some((t) => t.name === name);
}

/**
 * Validates `input` against the tool's JSON schema (string properties, required keys, no extras, bounded length).
 * Returns an error message (French) or null.
 */
export function validateRegistryInput(name: RegistryToolName, input: unknown): string | null {
  const def = REGISTRY_TOOLS.find((t) => t.name === name);
  if (!def) return `Outil inconnu : ${name}.`;
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Les arguments doivent être un objet JSON.";
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!Object.hasOwn(def.input_schema.properties, key)) return `Argument non prévu : « ${key.slice(0, 40)} ».`;
  }
  for (const key of def.input_schema.required) {
    if (!(key in record)) return `Argument obligatoire manquant : « ${key} ».`;
  }
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "string") return `L'argument « ${key} » doit être une chaîne de caractères.`;
    if (value.length > MAX_INPUT_CHARS) return `L'argument « ${key} » dépasse ${MAX_INPUT_CHARS} caractères.`;
  }
  for (const key of def.input_schema.required) {
    if (key !== "filtre" && !(record[key] as string).trim()) return `L'argument « ${key} » ne peut pas être vide.`;
  }
  return null;
}

export async function callRegistryTool(name: RegistryToolName, input: Record<string, string>): Promise<RegistryToolResult> {
  if (!isRegistryToolName(name)) return fail(`Outil inconnu : ${String(name).slice(0, 60)}.`, "Outil inconnu");
  const invalid = validateRegistryInput(name, input);
  if (invalid) return fail(invalid, `Arguments invalides (${name})`);
  try {
    switch (name) {
      case "rechercher_precedents":
        return rechercherPrecedents(input.organisation.trim(), input.requete.trim());
      case "registre_fournisseurs":
        return registreFournisseurs(input.organisation.trim(), input.fournisseur.trim());
      case "inventaire_ia":
        return inventaireIa(input.organisation.trim(), input.filtre);
    }
  } catch {
    return fail("Erreur interne du registre.", `Erreur interne (${name})`);
  }
}
