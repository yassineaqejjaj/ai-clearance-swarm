/**
 * Self-test for the Word deliverable.
 *   node --experimental-strip-types scripts/docx-selftest.ts [output.docx] [--pdf]
 * Builds a realistic CreditSense dossier (fictitious data, including the stretch-goal fields:
 * firm voice, vote, deep dives) plus edge-case dossiers, writes the first one to disk and checks
 * the package structure. With --pdf, converts it with LibreOffice when `soffice` is available.
 * The fixture is exported for scripts/pptx-selftest.ts.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";
import { buildDossierDocx, dossierFileName } from "../lib/docx.ts";
import type { Dossier } from "../lib/dossier.ts";

export const fixture: Dossier = {
  caseId: "creditsense",
  projectName: "CreditSense",
  organisation: "Banque Hexagone (fictive)",
  verdict: "GO_SOUS_CONDITIONS",
  riskClass: "HAUT_RISQUE",
  role: "FOURNISSEUR_ET_DEPLOYEUR",
  executiveSummary: [
    "CreditSense est un système d'IA à haut risque (AI Act, annexe III, point 5(b)) : l'évaluation de la solvabilité des personnes physiques relève de l'annexe III et la dérogation de l'article 6(3) est exclue car le système effectue un profilage.",
    "La banque, qui a développé le modèle en interne, est à la fois fournisseur (art. 16, 43, 49) et déployeur (art. 26, AIPD et FRIA art. 27) ; l'arrêt SCHUFA (CJUE C-634/21) rend l'article 22 du RGPD applicable puisque les conseillers suivent le score dans 94 % des cas.",
    "Mise en production possible sous conditions : 5 écarts bloquants à lever (AIPD/FRIA, neutralisation des catégories sensibles DSP2, région UE contractualisée, registre DORA, documentation technique), pour environ 140 j-h et 310 000 € de build.",
  ],
  verdictRationale:
    "Le projet répond à un besoin métier légitime et le modèle de scoring est techniquement maîtrisé. Toutefois, en l'état, plusieurs obligations impératives ne sont pas remplies : absence d'AIPD (RGPD art. 35) et d'analyse d'impact sur les droits fondamentaux (AI Act art. 27), risque d'inférence de données sensibles (RGPD art. 9) via les transactions catégorisées, transfert hors UE non encadré vers le fournisseur du LLM d'explication, et cadre DORA des prestataires TIC incomplet.\nAucune mise en production avant la levée des écarts bloquants ; les écarts majeurs peuvent être traités dans les 90 jours suivant le lancement.",
  sections: [
    {
      agent: "aiact",
      title: "Qualification au regard du Règlement (UE) 2024/1689",
      summary:
        "La fiche présente le score comme « indicatif », mais l'usage réel (94 % de suivi) en fait un élément déterminant de la décision d'octroi. Le système relève de l'annexe III, point 5(b). Le calendrier des obligations haut risque doit être vérifié au regard du texte en vigueur (proposition Digital Omnibus de novembre 2025).",
      findings: [
        { label: "Classe de risque", detail: "Évaluation de la solvabilité de personnes physiques : haut risque.", reference: "AI Act annexe III, 5 b", status: "ecart" },
        { label: "Dérogation art. 6(3)", detail: "Non applicable : le système réalise un profilage de personnes physiques.", reference: "AI Act art. 6(3), dernier alinéa", status: "ecart" },
        { label: "Rôle", detail: "Développement interne : la banque est fournisseur et déployeur.", reference: "AI Act art. 3, 16, 26", status: "a_verifier" },
        { label: "Maîtrise de l'IA", detail: "Plan de formation des conseillers en place depuis mars 2025.", reference: "AI Act art. 4", status: "conforme" },
      ],
    },
    {
      agent: "privacy",
      title: "Données personnelles et décision automatisée",
      summary:
        "Le score joue un rôle déterminant : il constitue une décision automatisée au sens de l'arrêt SCHUFA. Les catégories de transactions DSP2 (santé, dons, jeux) permettent d'inférer des données sensibles.",
      findings: [
        { label: "Article 22", detail: "Décision fondée exclusivement sur un traitement automatisé (CJUE, 7 déc. 2023).", reference: "RGPD art. 22 ; CJUE C-634/21", status: "ecart" },
        { label: "AIPD", detail: "Non réalisée ; DPO non consulté.", reference: "RGPD art. 35", status: "ecart" },
        { label: "Données sensibles", detail: "Exclure ou neutraliser les catégories santé/pharmacie, dons, jeux d'argent.", reference: "RGPD art. 9", status: "ecart" },
      ],
    },
    {
      agent: "security",
      title: "Sécurité de l'IA et résilience opérationnelle",
      summary: "Surface d'attaque propre à l'IA non couverte ; prestataire du LLM absent du registre d'informations DORA.",
      findings: [
        { label: "Injection de prompt", detail: "Le LLM d'explication reçoit des libellés de transactions saisis par des tiers.", reference: "AI Act art. 15", status: "ecart" },
        { label: "Empoisonnement", detail: "Réentraînement trimestriel sans contrôle d'intégrité des données.", reference: "AI Act art. 15", status: "a_verifier" },
        { label: "Prestataire TIC", detail: "Registre d'information, clauses contractuelles et stratégie de sortie à compléter.", reference: "DORA art. 28 et 30", status: "ecart" },
      ],
    },
    {
      agent: "cloud",
      title: "Hébergement, souveraineté et coûts",
      summary: "La région UE du fournisseur existe mais n'est pas contractualisée : les appels transitent aujourd'hui par les États-Unis.",
      findings: [
        { label: "Localisation", detail: "Contractualiser la région UE ou encadrer le transfert (DPF ou CCT).", reference: "RGPD chapitre V", status: "ecart" },
        { label: "Réversibilité", detail: "Pas de plan de sortie documenté.", reference: "DORA art. 28(8)", status: "ecart" },
      ],
    },
  ],
  gaps: [
    { id: "E3", title: "Transferts hors UE non encadrés", detail: "Région UE non contractualisée.", owner: "cloud", severity: "bloquant", reference: "RGPD chapitre V" },
    { id: "E7", title: "Tests d'injection de prompt", detail: "", owner: "security", severity: "majeur", reference: "AI Act art. 15" },
    { id: "E1", title: "AIPD et FRIA absentes", detail: "Mener l'AIPD avec le DPO et la FRIA du déployeur.", owner: "privacy", severity: "bloquant", reference: "RGPD art. 35 ; AI Act art. 27" },
    { id: "E9", title: "Journalisation des explications", detail: "Durée de conservation à fixer.", owner: "aiact", severity: "mineur", reference: "AI Act art. 12" },
    { id: "E2", title: "Inférence de données sensibles", detail: "Neutraliser les catégories DSP2 sensibles.", owner: "privacy", severity: "bloquant", reference: "RGPD art. 9" },
  ],
  conditions: [
    "Réaliser l'AIPD (avec avis du DPO) et l'analyse d'impact sur les droits fondamentaux.",
    "Exclure les catégories de transactions sensibles du modèle et des prompts d'explication.",
    "Contractualiser la région UE du fournisseur du LLM ou encadrer le transfert.",
    "Inscrire le fournisseur au registre d'informations DORA avec clauses art. 30 et stratégie de sortie.",
  ],
  roadmap: [
    { phase: "Cadrage conformité", horizon: "0-1 mois", actions: ["AIPD et FRIA", "Qualification fournisseur/déployeur validée par le juridique"], effortDays: 35 },
    { phase: "Remédiation", horizon: "1-3 mois", actions: ["Neutralisation des catégories sensibles", "Avenant région UE", "Tests adverses du LLM"], effortDays: 70.5 },
    { phase: "Évaluation de conformité", horizon: "3-6 mois", actions: ["Documentation technique annexe IV", "Système de gestion de la qualité", "Enregistrement base UE (art. 49)"], effortDays: 34 },
  ],
  costEstimate: {
    buildEur: 310000,
    runEurPerMonth: 12500,
    assumptions: "TJM moyen 850 € ; 400 000 explications générées par mois ; région UE au tarif public du fournisseur.",
  },
  challengesResolved: [
    {
      challenge: "Le juriste AI Act a d'abord qualifié le système en « risque limité » sur la foi de la fiche (score indicatif).",
      resolution: "Requalifié en haut risque : 94 % de suivi du score et profilage excluent la dérogation de l'art. 6(3).",
    },
  ],
  humanSignOff: ["Directrice des risques", "DPO", "RSSI", "Responsable conformité"],
  whatThisMeansForYou: [
    "Vous pouvez lancer CreditSense, mais pas avant le 31 mars 2027 : nous levons avec vos équipes les cinq écarts bloquants en douze semaines, avec un point d'avancement chaque quinzaine.",
    "Votre DPO et votre direction des risques co-signent l'AIPD et la FRIA d'ici le 15 février 2027 ; nous fournissons les trames et animons les ateliers.",
    "Vos conseillers gardent la main : le score devient une aide à la décision, avec un motif de dérogation tracé et une explication remise au client sur demande (art. 86).",
    "Le budget de 310 000 € est engagé par lot : vous arbitrez la phase suivante à chaque jalon, sans effet tunnel.",
  ],
  vote: {
    question: "Faut-il autoriser un pilote restreint (2 agences, score masqué au conseiller) avant la levée des écarts bloquants ?",
    decision: "Pilote autorisé en mode « shadow » uniquement : 2 agences, score masqué, aucune décision d'octroi fondée sur le score.",
    rationale:
      "Deux juristes sur trois acceptent un pilote dont le score n'influence aucune décision, ce qui écarte l'art. 22 RGPD ; l'AIPD doit toutefois être lancée avant le traitement des données réelles. La condition est ajoutée à la liste des conditions.",
    ballots: [
      {
        stance: "prudent",
        position: "NON",
        rationale: "Même masqué, le traitement des données réelles sans AIPD contrevient à l'art. 35 RGPD ; attendre la levée des écarts bloquants.",
      },
      {
        stance: "equilibre",
        position: "NUANCE",
        rationale: "Acceptable en mode « shadow » si l'AIPD est engagée et que les catégories sensibles sont exclues dès le pilote.",
      },
      {
        stance: "offensif",
        position: "OUI",
        rationale: "Sans effet sur les décisions d'octroi, le pilote ne déclenche ni l'art. 22 RGPD ni la mise sur le marché au sens de l'AI Act ; il accélère la collecte de preuves.",
      },
    ],
  },
  deepDives: [
    {
      iteration: 1,
      question: "Quelle est l'hypothèse la plus risquée de ce dossier ? Que le fournisseur du LLM signe l'avenant région UE avant la mise en production.",
      finding:
        "Le registre DORA indique « avenant région UE en cours, clauses art. 30 en attente, stratégie de sortie absente ». Sans stratégie de sortie, la condition 4 ne peut pas être levée : prévoir un repli sur un modèle hébergé dans l'UE (à vérifier).",
      investigator: "cloud",
    },
    {
      iteration: 2,
      question: "Les conseillers suivent-ils le score au-delà du seuil de 90 % dans d'autres systèmes de la banque ?",
      finding: "L'inventaire IA ne recense aucun autre système de scoring de crédit ; le précédent cabinet (assureur, tarification) confirme la vigilance sur l'art. 22 RGPD.",
      investigator: "privacy",
    },
  ],
  voice: "devoteam",
};

function fail(message: string): never {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

/** Lists the entry names of a ZIP package (central directory). */
export function listZipEntries(zip: Buffer): string[] {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return [];
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const nameLen = zip.readUInt16LE(p + 28);
    names.push(zip.toString("utf8", p + 46, p + 46 + nameLen));
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return names;
}

/** Minimal ZIP reader (central directory) to extract one entry without extra dependencies. */
export function readZipEntry(zip: Buffer, name: string): string | null {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const entry = zip.toString("utf8", p + 46, p + 46 + nameLen);
    if (entry === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

async function main(): Promise<void> {
const OUT = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "/tmp/claude-0/s/638402053366/scratchpad/shots2/selftest.docx";
const generatedAt = new Date("2026-12-10T09:00:00Z");
const buffer = await buildDossierDocx(fixture, { brandName: "Devoteam", generatedAt });
if (buffer.subarray(0, 2).toString() !== "PK") fail("output is not a ZIP package");

const xml = readZipEntry(buffer, "word/document.xml") ?? fail("word/document.xml missing");
for (const needle of ["CreditSense", "Banque Hexagone (fictive)", "GO sous conditions", "10 décembre 2026", "310 000 €", "Juriste AI Act", "Validation humaine"]) {
  if (!xml.includes(needle)) fail(`document.xml does not contain ${JSON.stringify(needle)}`);
}
// Gaps must be sorted bloquant > majeur > mineur, original order kept within a severity.
const order = ["E3", "E1", "E2", "E7", "E9"].map((id) => xml.indexOf(`>${id}<`));
if (order.some((i) => i < 0) || order.some((v, i) => i > 0 && v < order[i - 1])) fail("gaps are not sorted by severity");

// Brand images: logo on the cover + section icons are embedded; the logo is never in a header/footer.
const media = listZipEntries(buffer).filter((e) => e.startsWith("word/media/"));
if (media.length < 10) fail(`expected the logo and brand icons in word/media, found ${media.length}`);
for (const part of listZipEntries(buffer).filter((e) => /^word\/(header|footer)\d*\.xml$/.test(e))) {
  if ((readZipEntry(buffer, part) ?? "").includes("<w:drawing")) fail(`${part} must not contain an image`);
}
const footerXml = listZipEntries(buffer)
  .filter((e) => /^word\/footer\d*\.xml$/.test(e))
  .map((e) => readZipEntry(buffer, e) ?? "")
  .join("");
if (!footerXml.includes("Building Agents of Change") || !footerXml.includes("Généré par IA")) fail("footer misses the tagline or the AI label");
// Optional sections disappear (no empty headings) when absent.
const plain = await buildDossierDocx({ ...fixture, whatThisMeansForYou: [], vote: undefined, deepDives: undefined }, { generatedAt });
const plainXml = readZipEntry(plain, "word/document.xml") ?? fail("plain document.xml missing");
for (const needle of ["Ce que cela signifie pour vous", "Arbitrage", "Approfondissements"]) {
  if (plainXml.includes(needle)) fail(`optional section ${JSON.stringify(needle)} rendered although empty`);
}

// Edge case: minimal dossier with every array empty (and garbage in optional fields) must not crash.
const empty = await buildDossierDocx(
  {
    ...fixture,
    projectName: "Projet vide \u0007",
    executiveSummary: [],
    sections: [],
    gaps: [],
    conditions: [],
    roadmap: [],
    challengesResolved: [],
    humanSignOff: [],
    costEstimate: undefined as unknown as Dossier["costEstimate"],
    whatThisMeansForYou: undefined as unknown as string[],
    vote: { ballots: [{ stance: "??", position: 42 }], question: "Q ?" } as unknown as Dossier["vote"],
    deepDives: [null, { iteration: -3, question: "Q", investigator: "nobody" }] as unknown as Dossier["deepDives"],
  },
  {},
);
if (empty.length < 1000) fail("empty dossier produced an unexpectedly small file");

const name = dossierFileName("Crédit Sense / V2 (pilote)", generatedAt);
if (name !== "Dossier-Credit-Sense-V2-pilote-2026-12-10.docx") fail(`unexpected file name ${name}`);

// Non-Devoteam brand: no logo, no tagline.
const other = await buildDossierDocx(fixture, { brandName: "Cabinet Exemple", generatedAt });
const otherMedia = listZipEntries(other).filter((e) => e.startsWith("word/media/")).length;
if (otherMedia !== media.length - 1) fail(`non-Devoteam brand should drop exactly the logo (${otherMedia} vs ${media.length})`);
if ((readZipEntry(other, "word/document.xml") ?? "").includes("Building Agents of Change")) fail("tagline leaked for a non-Devoteam brand");

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, buffer);
console.log(`OK ${OUT} (${buffer.length} bytes) · ${name}`);
if (process.argv.includes("--pdf")) toPdf(OUT);
}

/** Converts a file to PDF next to it with LibreOffice, when installed (skipped otherwise). */
export function toPdf(file: string): void {
  try {
    execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", dirname(file), file], { stdio: "ignore", timeout: 120_000 });
    console.log(`PDF ${file.replace(/\.[a-z]+$/, ".pdf")}`);
  } catch {
    console.log("soffice unavailable or conversion failed: PDF skipped");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
