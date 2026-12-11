/**
 * Self-test for the executive deck.
 *   node --experimental-strip-types scripts/pptx-selftest.ts [output.pptx] [--pdf]
 * Builds the 5-slide deck from the CreditSense fixture (scripts/docx-selftest.ts, fictitious data,
 * with vote, deep dives and firm voice), checks the package (slide count, notes, brand rules),
 * then edge cases. With --pdf, converts it with LibreOffice when `soffice` is available.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { buildDossierPptx, deckFileName } from "../lib/pptx.ts";
import type { Dossier } from "../lib/dossier.ts";
import { fixture, listZipEntries, readZipEntry, toPdf } from "./docx-selftest.ts";

const OUT = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "/tmp/claude-0/s/638402053366/scratchpad/shots2/selftest.pptx";

function fail(message: string): never {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

const generatedAt = new Date("2026-12-10T09:00:00Z");
const buffer = await buildDossierPptx(fixture, { brandName: "Devoteam", generatedAt });
if (buffer.subarray(0, 2).toString() !== "PK") fail("output is not a ZIP package");

const entries = listZipEntries(buffer);
const slides = entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
if (slides.length !== 5) fail(`expected 5 slides, found ${slides.length}`);
const xml = slides.map((s) => readZipEntry(buffer, s) ?? fail(`${s} unreadable`));

const expect: [number, string][] = [
  [0, "CreditSense"],
  [0, "Banque Hexagone (fictive)"],
  [0, "10 décembre 2026"],
  [0, "Building Agents of Change"],
  [0, "Généré par IA"],
  [1, "GO sous conditions"],
  [1, "Haut risque"],
  [1, "4\u00A0conditions préalables"],
  [2, "3\u00A0écarts bloquants"],
  [2, "E3"],
  [3, "310\u00A0000\u00A0€"],
  [3, "Cadrage conformité"],
  [4, "DÉCISION DEMANDÉE AU COMITÉ"],
  [4, "Directrice des risques"],
  [4, "ARBITRAGE DES JURISTES"],
];
for (const [i, needle] of expect) if (!xml[i].includes(needle)) fail(`slide ${i + 1} does not contain ${JSON.stringify(needle)}`);

// Brand rules: logo (the only image wider than tall) only on the cover; footer + AI label on content slides;
// Montserrat everywhere; no gradients or shadows.
const relsOf = (i: number) => readZipEntry(buffer, `ppt/slides/_rels/slide${i + 1}.xml.rels`) ?? "";
const imageCount = (i: number) => (relsOf(i).match(/relationships\/image"/g) ?? []).length;
if (imageCount(0) !== 1) fail(`cover should carry exactly the logo, found ${imageCount(0)} image(s)`);
for (let i = 1; i < 5; i++) {
  if (!xml[i].includes("Devoteam | Building Agents of Change")) fail(`slide ${i + 1} misses the footer`);
  if (!xml[i].includes(`${i + 1} / 5`)) fail(`slide ${i + 1} misses its page number`);
  if (!xml[i].includes("Généré par IA")) fail(`slide ${i + 1} misses the AI label`);
  if (imageCount(i) > 1) fail(`slide ${i + 1} uses more than one icon`);
}
for (const [i, x] of xml.entries()) {
  if (/<a:gradFill|<a:outerShdw|<a:effectLst><a:/.test(x)) fail(`slide ${i + 1} contains a gradient or shadow`);
  if (/typeface="(?!Montserrat)/.test(x.replace(/typeface="\+m[nj]-(lt|ea|cs)"/g, ""))) fail(`slide ${i + 1} uses a non-Montserrat font`);
}
const notes = entries.filter((e) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(e));
if (notes.length !== 5) fail(`expected speaker notes on 5 slides, found ${notes.length}`);
for (const n of notes) {
  const body = readZipEntry(buffer, n) ?? "";
  if (!/[a-zé]{3,}[^<]*\.[^<]*[a-zé]{3,}/.test(body)) fail(`${n} has no talk track`);
}

// Edge cases: empty arrays, garbage, very long strings, another brand.
const long = "Lorem ipsum dolor sit amet ".repeat(80);
const edge = await buildDossierPptx(
  {
    ...fixture,
    projectName: `${long}\u0007`,
    verdict: "NO_GO",
    executiveSummary: [long, long, long, long],
    sections: [],
    gaps: Array.from({ length: 20 }, (_, i) => ({ id: `G${i}`, title: long, detail: long, owner: "nobody", severity: "??", reference: long })),
    conditions: Array.from({ length: 9 }, () => long),
    roadmap: Array.from({ length: 7 }, () => ({ phase: long, horizon: long, actions: [long, long, long, long], effortDays: Number.NaN })),
    humanSignOff: Array.from({ length: 12 }, () => long),
    costEstimate: undefined,
    whatThisMeansForYou: undefined,
    vote: "nope",
    deepDives: {},
  } as unknown as Dossier,
  { brandName: "Cabinet Exemple" },
);
if (edge.length < 10_000) fail("edge-case deck unexpectedly small");
const edgeCover = readZipEntry(edge, "ppt/slides/_rels/slide1.xml.rels") ?? "";
if (/relationships\/image"/.test(edgeCover)) fail("logo shown for a non-Devoteam brand");
const empty = await buildDossierPptx({ ...fixture, executiveSummary: [], gaps: [], conditions: [], roadmap: [], humanSignOff: [], vote: undefined }, {});
if (empty.length < 10_000) fail("empty deck unexpectedly small");

const name = deckFileName("Crédit Sense / V2 (pilote)", generatedAt);
if (name !== "Deck-Credit-Sense-V2-pilote-2026-12-10.pptx") fail(`unexpected file name ${name}`);

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, buffer);
if (process.argv.includes("--edge")) await writeFile(OUT.replace(/\.pptx$/, "-edge.pptx"), edge);
console.log(`OK ${OUT} (${buffer.length} bytes) · ${name}`);
if (process.argv.includes("--pdf")) {
  toPdf(OUT);
  if (process.argv.includes("--edge")) toPdf(OUT.replace(/\.pptx$/, "-edge.pptx"));
}
