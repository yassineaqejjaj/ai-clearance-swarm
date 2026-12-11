/**
 * Writes every demo input to demo-data/, from the code that the app actually uses (single source of truth):
 *   - the two project sheets of lib/cases.ts;
 *   - the registre-ia MCP data of lib/mcp/registry.ts (inventory, committee decisions, DORA suppliers,
 *     firm precedents), as readable markdown tables and as JSON.
 * The extra sheets in demo-data/fiches-a-coller/ are hand-written and not touched here.
 *
 *   node --experimental-strip-types scripts/export-demo-data.ts
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { CASES, ORGANISATION } from "../lib/cases.ts";
import { BANQUE_HEXAGONE, CABINET_PRECEDENTS } from "../lib/mcp/registry.ts";

const OUT = path.resolve(import.meta.dirname, "..", "demo-data");
const cell = (s: string | undefined) => (s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (headers: string[], rows: (string | undefined)[][]) =>
  [`| ${headers.join(" | ")} |`, `|${headers.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const banner = "> Données **fictives** de démonstration. Fichier généré par `scripts/export-demo-data.ts` : ne pas éditer à la main, modifier la source indiquée.\n";

async function main() {
  await mkdir(path.join(OUT, "registre-ia"), { recursive: true });

  let n = 1;
  for (const c of CASES) {
    const file = `0${n++}-fiche-${c.id}.md`;
    await writeFile(
      path.join(OUT, file),
      `${banner}> Source : \`lib/cases.ts\` · cas \`${c.id}\` · revue manuelle de référence : ${c.manualReviewDays} jours, ${c.manualExperts} experts.\n\n${c.sheet.trim()}\n`,
    );
    console.log(`demo-data/${file}`);
  }

  const o = BANQUE_HEXAGONE;
  const files: [string, string][] = [
    [
      "inventaire-systemes-ia.md",
      `# Inventaire des systèmes d'IA — ${o.displayName}\n\nOutil MCP : \`inventaire_ia\`.\n\n` +
        table(["ID", "Système", "Finalité", "Qualification", "Statut", "Responsable", "Note"], o.inventory.map((i) => [i.id, i.name, i.purpose, i.qualification, i.status, i.owner, i.note])),
    ],
    [
      "decisions-comite-ia.md",
      `# Décisions du comité IA — ${o.displayName}\n\nOutil MCP : \`rechercher_precedents\` (avec les précédents du cabinet).\n\n` +
        table(["ID", "Date", "Projet", "Verdict", "Qualification", "Conditions", "Leçon"], o.decisions.map((d) => [d.id, d.date, d.project, d.verdict, d.qualification, d.conditions, d.lesson])),
    ],
    [
      "registre-fournisseurs-dora.md",
      `# Registre d'informations DORA (fournisseurs TIC) — ${o.displayName}\n\nOutil MCP : \`registre_fournisseurs\`.\n\n` +
        table(["Réf.", "Fournisseur", "Service", "Hébergement", "Clauses art. 30", "Stratégie de sortie", "Criticité", "Note"], o.suppliers.map((s) => [s.ref, s.supplier, s.service, s.hosting, s.art30, s.exit, s.criticality, s.note])),
    ],
    [
      "precedents-cabinet.md",
      `# Précédents du cabinet (anonymisés, tous clients)\n\nOutil MCP : \`rechercher_precedents\`.\n\n` +
        table(["ID", "Client", "Année", "Projet", "Qualification", "Issue", "Leçon"], CABINET_PRECEDENTS.map((p) => [p.id, p.client, p.year, p.project, p.qualification, p.outcome, p.lesson])),
    ],
  ];
  for (const [file, body] of files) {
    await writeFile(path.join(OUT, "registre-ia", file), `${banner}> Source : \`lib/mcp/registry.ts\`.\n\n${body}\n`);
    console.log(`demo-data/registre-ia/${file}`);
  }

  const strip = <T extends { keywords: string }>(xs: T[]) => xs.map(({ keywords: _k, ...rest }) => rest);
  const json = {
    _note: "Données fictives de démonstration, générées depuis lib/mcp/registry.ts.",
    organisation: ORGANISATION,
    inventaire: strip(o.inventory),
    decisions_comite: strip(o.decisions),
    fournisseurs_dora: strip(o.suppliers),
    precedents_cabinet: strip(CABINET_PRECEDENTS),
  };
  await writeFile(path.join(OUT, "registre-ia", "registre-ia.json"), `${JSON.stringify(json, null, 2)}\n`);
  console.log("demo-data/registre-ia/registre-ia.json");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
