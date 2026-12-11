/**
 * Executive deck: turns a Dossier into a 5-slide branded .pptx (Devoteam 2026 deck rules, docs/BRAND.md).
 *
 *   1 Cover · 2 Verdict & synthesis · 3 Qualification & key gaps · 4 Roadmap & budget · 5 Decision & human sign-off
 *
 * Same conventions as lib/docx.ts (relative .ts imports so `node --experimental-strip-types` can load it,
 * defensive normalisation of browser input, brand images read from public/brand at runtime and skipped
 * when missing). Geometry is in inches on a 13.333 × 7.5 in (16:9 "wide") canvas; text is clipped to
 * budgets so that model output can never overflow a shape.
 */

import PptxGenJS from "pptxgenjs";
import { AGENTS } from "./agents.ts";
import { RISK_LABEL, ROLE_LABEL, VERDICT_LABEL, type Dossier, type Gap, type GapSeverity, type Verdict } from "./dossier.ts";
import {
  brandIconPng,
  brandLogoPng,
  deliverableFileName,
  frDate,
  frEuro,
  frNumber,
  frTypo,
  LOGO_RATIO,
  NBSP,
  normaliseDossier,
  text,
} from "./docx.ts";

/* ------------------------------------------------------------------------------------------------
 * Brand charter
 * --------------------------------------------------------------------------------------------- */

const F = { light: "Montserrat Light", medium: "Montserrat Medium", semi: "Montserrat SemiBold" } as const;

const C = {
  text: "3C3C3A",
  muted: "6E6E6C",
  poppy: "F8485E",
  poppyLighter: "FDDADE",
  grey: "EFEEEE",
  rule: "DCDBDA",
  white: "FFFFFF",
  mintTint: "DEF1E9",
  fireTint: "FEEDCB",
} as const;

const AI_LABEL = "Généré par IA — à valider par des experts humains";
const TAGLINE = "Building Agents of Change";

const W = 13.333;
const H = 7.5;
const MX = 0.6; // horizontal margin
const CW = W - 2 * MX; // content width
const TOP = 1.55; // content top (below the title)
const FOOT_Y = 6.98;
const RADIUS = 0.08; // ≈ 8 px tiles
const ICON = 0.36; // one icon size for the whole deck

const SEVERITY: Record<GapSeverity, { label: string; fill: string; color: string; rank: number }> = {
  bloquant: { label: "Bloquant", fill: C.poppy, color: C.white, rank: 0 },
  majeur: { label: "Majeur", fill: C.fireTint, color: C.text, rank: 1 },
  mineur: { label: "Mineur", fill: C.grey, color: C.text, rank: 2 },
};

/* ------------------------------------------------------------------------------------------------
 * Text helpers
 * --------------------------------------------------------------------------------------------- */

/** Clips to `max` characters on a word boundary, with an ellipsis; applies French typography. */
function clip(value: string, max: number): string {
  const v = frTypo(value.replace(/\s*\n+\s*/g, " "));
  if (v.length <= max) return v;
  const cut = v.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** Clips to what fits in `lines` lines of a `widthIn`-wide box at `fontSize` (Montserrat Light ≈ 0.55 em/char). */
function clipLines(value: string, widthIn: number, fontSize: number, lines: number): string {
  const perLine = Math.max(8, Math.floor((widthIn * 72) / (fontSize * 0.55)));
  return clip(value, Math.floor(perLine * lines * 0.9));
}

function plural(n: number, one: string, many: string): string {
  return `${frNumber(n)}${NBSP}${n > 1 ? many : one}`;
}

/** Largest font size (≤ max) at which `value` fits on one line of `widthIn` inches (Montserrat SemiBold ≈ 0.64 em/char). */
function fitSize(value: string, widthIn: number, max: number, min = 14): number {
  const est = Math.floor((widthIn * 72) / Math.max(1, value.length * 0.64));
  return Math.max(min, Math.min(max, est));
}

/* ------------------------------------------------------------------------------------------------
 * Takeaway titles (sentence case, ≈ 8 words)
 * --------------------------------------------------------------------------------------------- */

function verdictTitle(d: Dossier): string {
  const n = d.conditions.length;
  const lead = d.projectName.length <= 22 ? `${d.projectName} : ` : "";
  switch (d.verdict) {
    case "GO":
      return frTypo(`${lead}${lead ? "feu" : "Feu"} vert pour la mise en production`);
    case "NO_GO":
      return frTypo(`${lead}${lead ? "mise" : "Mise"} en production refusée en l'état`);
    default:
      return frTypo(
        n
          ? `${lead}${lead ? "feu" : "Feu"} vert sous ${plural(n, "condition préalable", "conditions préalables")}`
          : `${lead}${lead ? "feu" : "Feu"} vert sous conditions à formaliser`,
      );
  }
}

function gapsTitle(d: Dossier, blocking: number): string {
  const risk = RISK_LABEL[d.riskClass];
  if (!d.gaps.length) return frTypo(`${risk} : aucun écart identifié par l'essaim`);
  if (!blocking) return frTypo(`${risk} : aucun écart bloquant, ${plural(d.gaps.length, "écart", "écarts")} à traiter`);
  return frTypo(`${risk} : ${plural(blocking, "écart bloquant", "écarts bloquants")} à lever d'abord`);
}

function roadmapTitle(d: Dossier): string {
  const phases = d.roadmap.length;
  if (!phases) return "Feuille de route à construire lors du cadrage";
  return frTypo(`Mise en conformité en ${plural(phases, "phase", "phases")} pour ${frEuro(d.costEstimate.buildEur)}`);
}

function decisionTitle(verdict: Verdict): string {
  switch (verdict) {
    case "GO":
      return frTypo("Décision attendue : valider le GO du comité");
    case "NO_GO":
      return frTypo("Décision attendue : confirmer le NO-GO et réorienter");
    default:
      return frTypo("Décision attendue : valider le GO sous conditions");
  }
}

/* ------------------------------------------------------------------------------------------------
 * Slide primitives
 * --------------------------------------------------------------------------------------------- */

type Slide = PptxGenJS.Slide;
type Images = Map<string, string>; // key -> "image/png;base64,…"

function addTitle(slide: Slide, title: string): void {
  slide.addText(title, {
    x: MX,
    y: 0.45,
    w: CW,
    h: 0.85,
    fontFace: F.light,
    fontSize: 28,
    color: C.text,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
}

function addFooter(slide: Slide, page: number, total: number, brandLine: string): void {
  const common = { y: FOOT_Y, h: 0.3, fontFace: F.light, fontSize: 9, color: C.muted, margin: 0, valign: "middle" as const };
  slide.addText(brandLine, { ...common, x: MX, w: 4.6 });
  slide.addText(AI_LABEL, { ...common, x: MX + 4.6, w: CW - 4.6 - 1.2, align: "center" });
  slide.addText(`${page} / ${total}`, { ...common, x: W - MX - 1.2, w: 1.2, align: "right" });
}

/** Small column label (Medium, uppercase, tracked) with an optional brand icon on its left (never on a tile). */
function addLabel(slide: Slide, images: Images, label: string, x: number, y: number, w: number, icon?: string): void {
  const data = icon ? images.get(icon) : undefined;
  if (data) slide.addImage({ data, x, y: y - 0.03, w: ICON, h: ICON, altText: "" });
  const offset = data ? ICON + 0.12 : 0;
  slide.addText(label.toUpperCase(), {
    x: x + offset,
    y,
    w: w - offset,
    h: 0.3,
    fontFace: F.medium,
    fontSize: 11,
    color: C.text,
    charSpacing: 2,
    margin: 0,
    valign: "middle",
  });
}

function tile(slide: Slide, x: number, y: number, w: number, h: number, fill: string = C.grey): void {
  slide.addShape("roundRect", { x, y, w, h, rectRadius: RADIUS, fill: { color: fill }, line: { type: "none" } });
}

/** Stat tile: Light Grey tile, value SemiBold Red Poppy (28 pt when it fits), label Light 10 pt. */
function statTile(slide: Slide, x: number, y: number, w: number, h: number, value: string, label: string): void {
  tile(slide, x, y, w, h);
  const inner = w - 0.5;
  // Same anchors in every tile: value box from the top padding, label right below it.
  const valueH = Math.min(0.62, h * 0.5);
  slide.addText(value, {
    x: x + 0.25,
    y: y + 0.2,
    w: inner,
    h: valueH,
    fontFace: F.semi,
    fontSize: fitSize(value, inner, 28),
    color: C.poppy,
    margin: 0,
    valign: "middle",
    fit: "shrink",
  });
  slide.addText(label, { x: x + 0.25, y: y + 0.26 + valueH, w: inner, h: Math.max(0.3, h - valueH - 0.4), fontFace: F.light, fontSize: 10, color: C.text, margin: 0, valign: "top" });
}

/** Pill: Poppy Lighter (or semantic tint) rounded shape, Dark Grey Medium text. */
function pill(slide: Slide, x: number, y: number, label: string, fill: string = C.poppyLighter, color: string = C.text): number {
  const w = Math.min(4.5, 0.3 + label.length * 0.085);
  slide.addText(label, {
    x,
    y,
    w,
    h: 0.32,
    shape: "roundRect",
    rectRadius: 0.16,
    fill: { color: fill },
    line: { type: "none" },
    fontFace: F.medium,
    fontSize: 10,
    color,
    align: "center",
    valign: "middle",
    margin: 0,
  });
  return w;
}

const NO_LINE: PptxGenJS.BorderProps = { type: "none" };
const SEP: PptxGenJS.BorderProps = { type: "solid", pt: 0.75, color: C.rule };

function headerCell(label: string): PptxGenJS.TableCell {
  return {
    text: label,
    options: { fill: { color: C.poppy }, color: C.white, fontFace: F.medium, fontSize: 10, bold: false, valign: "middle", border: [NO_LINE, NO_LINE, NO_LINE, NO_LINE] },
  };
}

function bodyCell(value: string, opts: PptxGenJS.TableCellProps = {}): PptxGenJS.TableCell {
  return { text: value || "—", options: { fontFace: F.light, fontSize: 10, color: C.text, valign: "middle", border: [NO_LINE, NO_LINE, SEP, NO_LINE], ...opts } };
}

function sortedGaps(gaps: Gap[]): Gap[] {
  return gaps
    .map((g, i) => ({ g, i }))
    .sort((a, b) => SEVERITY[a.g.severity].rank - SEVERITY[b.g.severity].rank || a.i - b.i)
    .map(({ g }) => g);
}

/* ------------------------------------------------------------------------------------------------
 * Slides
 * --------------------------------------------------------------------------------------------- */

function coverSlide(pptx: PptxGenJS, d: Dossier, images: Images, brandName: string, devoteam: boolean, date: Date): void {
  const s = pptx.addSlide();
  s.background = { color: C.white };
  const logo = images.get("logo");
  if (devoteam && logo) {
    const lw = 2.3;
    s.addImage({ data: logo, x: MX, y: 0.6, w: lw, h: lw / LOGO_RATIO, altText: "Devoteam" });
  } else {
    s.addText(brandName, { x: MX, y: 0.6, w: 6, h: 0.5, fontFace: F.medium, fontSize: 20, color: C.text, margin: 0 });
  }
  if (devoteam) {
    s.addText(TAGLINE, { x: MX, y: 1.38, w: 6, h: 0.3, fontFace: F.light, fontSize: 12, color: C.muted, margin: 0 });
  }

  s.addText("DOSSIER DE DÉCISION IA · COMITÉ DES RISQUES", {
    x: MX,
    y: 2.75,
    w: CW,
    h: 0.35,
    fontFace: F.medium,
    fontSize: 13,
    color: C.poppy,
    charSpacing: 3,
    margin: 0,
  });
  s.addText(clip(d.projectName, 60), { x: MX, y: 3.15, w: CW, h: 1.1, fontFace: F.light, fontSize: 54, color: C.text, margin: 0, valign: "top", fit: "shrink" });
  s.addText(clip(d.organisation || "Organisation non précisée", 90), { x: MX, y: 4.3, w: CW, h: 0.45, fontFace: F.light, fontSize: 20, color: C.text, margin: 0 });
  s.addText(frDate(date), { x: MX, y: 4.78, w: CW, h: 0.35, fontFace: F.light, fontSize: 14, color: C.muted, margin: 0 });
  pill(s, MX, 5.55, AI_LABEL);
  s.addText(`AI Clearance · ${brandName}`, { x: MX, y: FOOT_Y, w: 6, h: 0.3, fontFace: F.light, fontSize: 9, color: C.muted, margin: 0 });

  s.addNotes(
    frTypo(
      `Nous présentons aujourd'hui le dossier de décision IA de ${d.projectName}${d.organisation ? ` pour ${d.organisation}` : ""}. ` +
        "Il a été instruit en quelques minutes par une équipe d'agents spécialisés (AI Act, RGPD, cybersécurité, cloud) et contre-expertisé avant la synthèse. " +
        "C'est une aide à la décision : la décision et la responsabilité restent humaines.",
    ),
  );
}

function verdictSlide(pptx: PptxGenJS, d: Dossier, images: Images, page: number, total: number, brandLine: string): void {
  const s = pptx.addSlide();
  addTitle(s, verdictTitle(d));

  const leftW = 7.55;
  addLabel(s, images, "Synthèse", MX, TOP, leftW, "ai");
  const bullets = (d.executiveSummary.length ? d.executiveSummary : ["Aucune synthèse n'a été produite."]).slice(0, 3);
  // One text box per bullet, height proportional to its length, with a Red Poppy square marker
  // (pptxgenjs cannot colour a bullet glyph). Long bullets shrink instead of being cut.
  const texts = bullets.map((b) => clip(b, 520));
  const textW = leftW - 0.35;
  const perLine = (size: number) => Math.max(8, Math.floor((textW * 72) / (size * 0.55)));
  const avail = 4.75;
  const spacing = 0.18;
  const lineH = (size: number) => (size * 1.25) / 72;
  const linesAt = (size: number) => texts.map((t) => Math.max(1, Math.ceil(t.length / perLine(size))));
  let size = 14;
  while (size > 10 && linesAt(size).reduce((a, n) => a + n * lineH(size), 0) + spacing * (texts.length - 1) > avail) size -= 1;
  let by = TOP + 0.5;
  texts.forEach((t, i) => {
    const h = Math.max(lineH(size), linesAt(size)[i] * lineH(size)) + 0.08;
    s.addShape("rect", { x: MX, y: by + lineH(size) / 2 - 0.045, w: 0.09, h: 0.09, fill: { color: C.poppy }, line: { type: "none" } });
    s.addText(t, { x: MX + 0.35, y: by, w: textW, h, fontFace: F.light, fontSize: size, color: C.text, valign: "top", margin: 0, fit: "shrink" });
    by += h + spacing;
  });

  const x = MX + leftW + 0.45;
  const w = W - MX - x;
  const th = 1.48;
  const gap = 0.16;
  statTile(s, x, TOP, w, th, VERDICT_LABEL[d.verdict], "Verdict de l'essaim");
  statTile(s, x, TOP + th + gap, w, th, RISK_LABEL[d.riskClass], `Classe de risque AI Act · ${ROLE_LABEL[d.role].toLowerCase()}`);
  statTile(s, x, TOP + 2 * (th + gap), w, th, frNumber(d.conditions.length), d.conditions.length > 1 ? "conditions avant mise en production" : "condition avant mise en production");
  addFooter(s, page, total, brandLine);

  const first = d.executiveSummary[0] ? clip(d.executiveSummary[0], 220) : "";
  s.addNotes(
    frTypo(
      `Le verdict est ${VERDICT_LABEL[d.verdict]} : le système est qualifié « ${RISK_LABEL[d.riskClass].toLowerCase()} » et l'organisation est ${ROLE_LABEL[d.role].toLowerCase()} au sens de l'AI Act. ` +
        (first ? `Le point clé : ${first} ` : "") +
        (d.conditions.length ? `${plural(d.conditions.length, "condition doit", "conditions doivent")} être levées avant toute mise en production.` : "Aucune condition préalable n'a été formalisée."),
    ),
  );
}

function gapsSlide(pptx: PptxGenJS, d: Dossier, images: Images, page: number, total: number, brandLine: string): void {
  const s = pptx.addSlide();
  const blocking = d.gaps.filter((g) => g.severity === "bloquant").length;
  addTitle(s, gapsTitle(d, blocking));

  // Qualification strip: pills (Poppy Lighter), one line.
  let px = MX;
  for (const label of [`AI Act : ${RISK_LABEL[d.riskClass]}`, `Rôle : ${ROLE_LABEL[d.role]}`, `Verdict : ${VERDICT_LABEL[d.verdict]}`]) {
    px += pill(s, px, TOP, frTypo(label)) + 0.15;
  }

  addLabel(s, images, "Écarts prioritaires", MX, TOP + 0.62, CW, "riskManagement");
  const rows = sortedGaps(d.gaps).slice(0, 6);
  const colW = [0.6, 5.35, 1.2, 1.55, CW - 0.6 - 5.35 - 1.2 - 1.55];
  if (rows.length) {
    const table: PptxGenJS.TableRow[] = [
      ["ID", "Écart", "Sévérité", "Responsable", "Référence"].map(headerCell),
      ...rows.map((g, i): PptxGenJS.TableRow => {
        const sev = SEVERITY[g.severity];
        // The title alone (text before « — »): the detail lives in the Word dossier.
        const label = clip(g.title.split(/\s+[—–]\s+/)[0] || g.title, 120);
        return [
          bodyCell(g.id || `E${i + 1}`, { fontFace: F.semi }),
          bodyCell(label),
          bodyCell(sev.label, { fill: { color: sev.fill }, color: sev.color, fontFace: F.medium, align: "center" }),
          bodyCell(clip(AGENTS[g.owner]?.name ?? g.owner, 40), { fontSize: 9.5 }),
          bodyCell(clip(g.reference, 110), { color: C.muted, fontSize: 9 }),
        ];
      }),
    ];
    s.addTable(table, { x: MX, y: TOP + 1.05, w: CW, colW, rowH: 0.5, margin: [0.04, 0.1, 0.04, 0.1], autoPage: false });
    if (d.gaps.length > rows.length) {
      s.addText(frTypo(`+ ${plural(d.gaps.length - rows.length, "autre écart détaillé", "autres écarts détaillés")} dans le dossier Word.`), {
        x: MX,
        y: FOOT_Y - 0.4,
        w: CW,
        h: 0.3,
        fontFace: F.light,
        fontSize: 10,
        color: C.muted,
        margin: 0,
      });
    }
  } else {
    s.addText("Aucun écart identifié par l'essaim.", { x: MX, y: TOP + 1.1, w: CW, h: 0.4, fontFace: F.light, fontSize: 14, color: C.muted, margin: 0 });
  }
  addFooter(s, page, total, brandLine);

  const top = rows[0];
  s.addNotes(
    frTypo(
      `Qualification : ${RISK_LABEL[d.riskClass].toLowerCase()}, avec un rôle de ${ROLE_LABEL[d.role].toLowerCase()}. ` +
        `L'essaim a relevé ${plural(d.gaps.length, "écart", "écarts")}, dont ${plural(blocking, "bloquant", "bloquants")}. ` +
        (top ? `Le premier à traiter : « ${clip(top.title, 120)} » (${clip(top.reference, 60)}).` : ""),
    ).trim(),
  );
}

function roadmapSlide(pptx: PptxGenJS, d: Dossier, images: Images, page: number, total: number, brandLine: string): void {
  const s = pptx.addSlide();
  addTitle(s, roadmapTitle(d));
  addLabel(s, images, "Feuille de route", MX, TOP, CW, "process");

  const phases = d.roadmap.slice(0, 4);
  const gap = 0.2;
  const y = TOP + 0.5;
  const h = 3.25;
  if (phases.length) {
    const w = (CW - gap * (phases.length - 1)) / phases.length;
    phases.forEach((p, i) => {
      const x = MX + i * (w + gap);
      tile(s, x, y, w, h);
      s.addText(String(i + 1).padStart(2, "0"), { x: x + 0.25, y: y + 0.2, w: 1, h: 0.45, fontFace: F.semi, fontSize: 22, color: C.poppy, margin: 0 });
      const iw = w - 0.5;
      // The tile number already numbers the phase: strip a leading « 1. » from its title.
      const title = (p.phase || "").replace(/^\s*\d+\s*[.)]\s*/, "") || `Phase ${i + 1}`;
      s.addText(clipLines(title, iw, 13, 2), { x: x + 0.25, y: y + 0.7, w: iw, h: 0.5, fontFace: F.medium, fontSize: 13, color: C.text, margin: 0, valign: "top", fit: "shrink" });
      s.addText(frTypo(`${p.horizon || "Horizon à préciser"} · ${frNumber(p.effortDays, 1)}${NBSP}j-h`), {
        x: x + 0.25,
        y: y + 1.22,
        w: iw,
        h: 0.42,
        fontFace: F.light,
        fontSize: 10,
        color: C.muted,
        margin: 0,
        valign: "top",
        fit: "shrink",
      });
      const actions = p.actions.slice(0, 2);
      if (actions.length) {
        s.addText(
          actions.map((a, j) => ({ text: clipLines(a, w - 0.75, 10.5, 5), options: { bullet: { indent: 12 }, breakLine: j < actions.length - 1, paraSpaceAfter: 4 } })),
          { x: x + 0.25, y: y + 1.68, w: w - 0.5, h: h - 1.8, fontFace: F.light, fontSize: 10.5, color: C.text, valign: "top", margin: 0, fit: "shrink" },
        );
      }
    });
  } else {
    s.addText("Aucune feuille de route n'a été proposée : à construire lors du cadrage.", { x: MX, y, w: CW, h: 0.4, fontFace: F.light, fontSize: 14, color: C.muted, margin: 0 });
  }

  const effort = d.roadmap.reduce((a, p) => a + p.effortDays, 0);
  const { buildEur, runEurPerMonth } = d.costEstimate;
  const ty = y + h + 0.25;
  const tw = (CW - 2 * gap) / 3;
  const th = FOOT_Y - 0.2 - ty;
  statTile(s, MX, ty, tw, th, frEuro(buildEur), "Build — investissement initial (HT)");
  statTile(s, MX + tw + gap, ty, tw, th, `${frEuro(runEurPerMonth)}${NBSP}/${NBSP}mois`, "Run — coût récurrent (HT)");
  statTile(s, MX + 2 * (tw + gap), ty, tw, th, `${frNumber(effort, 1)}${NBSP}j-h`, "Charge totale de mise en conformité");
  addFooter(s, page, total, brandLine);

  s.addNotes(
    frTypo(
      (phases.length
        ? `La mise en conformité se déroule en ${plural(d.roadmap.length, "phase", "phases")}, de « ${clip(phases[0].phase, 60)} » à « ${clip(phases[phases.length - 1].phase, 60)} », pour ${frNumber(effort, 1)} jours-homme. `
        : "La feuille de route reste à construire lors du cadrage. ") +
        `Le budget est estimé à ${frEuro(buildEur)} de build et ${frEuro(runEurPerMonth)} par mois de run, hors taxes. ` +
        (d.costEstimate.assumptions ? `Hypothèses : ${clip(d.costEstimate.assumptions, 200)}` : "Ces montants sont un ordre de grandeur à affiner."),
    ),
  );
}

function decisionSlide(pptx: PptxGenJS, d: Dossier, images: Images, page: number, total: number, brandLine: string): void {
  const s = pptx.addSlide();
  addTitle(s, decisionTitle(d.verdict));

  // Left: white card with a Red Poppy header band.
  const lw = 7.4;
  const cardY = TOP;
  const cardH = FOOT_Y - 0.25 - cardY;
  s.addShape("rect", { x: MX, y: cardY, w: lw, h: cardH, fill: { color: C.white }, line: { color: C.grey, width: 1 } });
  s.addText("DÉCISION DEMANDÉE AU COMITÉ", {
    x: MX,
    y: cardY,
    w: lw,
    h: 0.45,
    fill: { color: C.poppy },
    fontFace: F.medium,
    fontSize: 11,
    color: C.white,
    charSpacing: 2,
    margin: [14, 0, 0, 0], // [left, right, bottom, top] in points
    valign: "middle",
  });
  const ask =
    d.verdict === "NO_GO"
      ? `Confirmer le NO-GO de ${d.projectName} en l'état et mandater une réorientation du projet.`
      : `Approuver le ${VERDICT_LABEL[d.verdict]} de ${d.projectName}${d.conditions.length ? ", sous réserve des conditions suivantes :" : "."}`;
  s.addText(clip(ask, 160), { x: MX + 0.25, y: cardY + 0.6, w: lw - 0.5, h: 0.65, fontFace: F.medium, fontSize: 14, color: C.text, margin: 0, valign: "top", fit: "shrink" });

  // Four conditions, each up to its first « ; » (the full wording is in the Word dossier).
  const conds = d.conditions.slice(0, 4).map((c) => c.split(/\s*;\s*/)[0] || c);
  const voteLine = Boolean(d.vote?.decision);
  const condH = cardH - 1.45 - (voteLine ? 1.0 : 0);
  if (conds.length) {
    s.addText(
      [
        ...conds.map((c, i) => ({
          text: clip(c, 190),
          options: { bullet: { type: "number" as const, indent: 18 }, breakLine: i < conds.length - 1 || d.conditions.length > conds.length, paraSpaceAfter: 6 },
        })),
        ...(d.conditions.length > conds.length
          ? [{ text: frTypo(`+ ${plural(d.conditions.length - conds.length, "autre condition", "autres conditions")} dans le dossier.`), options: { color: C.muted } }]
          : []),
      ],
      { x: MX + 0.25, y: cardY + 1.3, w: lw - 0.5, h: condH, fontFace: F.light, fontSize: 12, color: C.text, valign: "top", margin: 0, fit: "shrink" },
    );
  }
  if (voteLine) {
    const vy = cardY + cardH - 0.95;
    s.addText("ARBITRAGE DES JURISTES", { x: MX + 0.25, y: vy, w: lw - 0.5, h: 0.25, fontFace: F.medium, fontSize: 10, color: C.muted, charSpacing: 2, margin: 0 });
    s.addText(clip(d.vote?.decision ?? "", 180), {
      x: MX + 0.25,
      y: vy + 0.28,
      w: lw - 0.5,
      h: 0.55,
      fontFace: F.light,
      fontSize: 11,
      color: C.text,
      margin: 0,
      valign: "top",
      fit: "shrink",
    });
  }

  // Right: human sign-off table.
  const x = MX + lw + 0.45;
  const w = W - MX - x;
  addLabel(s, images, "Validation humaine", x, TOP, w, "keyStakeholder");
  const people = (d.humanSignOff.length ? d.humanSignOff : ["Signataire 1", "Signataire 2", "Signataire 3"]).slice(0, 6);
  // Names are never cut: a wide signatory column (two lines at 9.5 pt), a narrow date column.
  const dateW = 0.6;
  const decisionW = 1.35;
  const nameW = w - dateW - decisionW;
  const rowH = 0.5;
  const tableY = TOP + 0.5;
  s.addTable(
    [
      ["Signataire", "Décision", "Date"].map(headerCell),
      ...people.map((p): PptxGenJS.TableRow => [bodyCell(frTypo(text(p, 90)), { fontFace: F.medium, fontSize: 9.5 }), bodyCell(" "), bodyCell(" ")]),
    ],
    { x, y: tableY, w, colW: [nameW, decisionW, dateW], rowH, margin: [0.04, 0.1, 0.04, 0.1], autoPage: false },
  );
  // Check boxes drawn as shapes (no ☐ glyph: it falls back to a non-brand font) next to Montserrat labels.
  people.forEach((_, i) => {
    const cy = tableY + rowH * (i + 1) + rowH / 2;
    let cx = x + nameW + 0.1;
    for (const label of ["GO", "NO-GO"]) {
      s.addShape("rect", { x: cx, y: cy - 0.06, w: 0.12, h: 0.12, fill: { color: C.white }, line: { color: C.text, width: 0.75 } });
      const lw2 = label === "GO" ? 0.3 : 0.55;
      s.addText(label, { x: cx + 0.16, y: cy - 0.11, w: lw2, h: 0.22, fontFace: F.medium, fontSize: 8.5, color: C.text, margin: 0, valign: "middle" });
      cx += 0.16 + lw2 + 0.04;
    }
  });
  s.addText("Les agents instruisent, les humains décident et signent.", {
    x,
    y: FOOT_Y - 0.6,
    w,
    h: 0.35,
    fontFace: F.light,
    fontSize: 10,
    color: C.muted,
    margin: 0,
  });
  addFooter(s, page, total, brandLine);

  s.addNotes(
    frTypo(
      `Nous demandons au comité de ${d.verdict === "NO_GO" ? "confirmer le NO-GO" : `valider le ${VERDICT_LABEL[d.verdict]}`} de ${d.projectName}. ` +
        (d.vote?.question ? `Le point discuté, « ${clip(d.vote.question, 140)} », a été tranché par un vote de trois juristes : ${clip(d.vote.decision, 160)} ` : "") +
        `La signature de ${people.length > 1 ? `${people.slice(0, -1).join(", ")} et ${people[people.length - 1]}` : people[0]} engage la décision : l'IA instruit, les humains décident.`,
    ),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Deck
 * --------------------------------------------------------------------------------------------- */

export interface DossierPptxOptions {
  /** Brand shown on the deck. Logo and tagline only for Devoteam. */
  brandName?: string;
  /** Date printed on the cover. Defaults to now. */
  generatedAt?: Date;
}

export const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const DECK_ICONS = ["ai", "riskManagement", "process", "keyStakeholder"] as const;

async function loadImages(devoteam: boolean): Promise<Images> {
  const images: Images = new Map();
  const toData = (b: Buffer) => `image/png;base64,${b.toString("base64")}`;
  await Promise.all([
    ...DECK_ICONS.map(async (name) => {
      const b = await brandIconPng(name, "grey");
      if (b) images.set(name, toData(b));
    }),
    devoteam
      ? brandLogoPng("dark").then((b) => {
          if (b) images.set("logo", toData(b));
        })
      : Promise.resolve(),
  ]);
  return images;
}

export async function buildDossierPptx(dossier: Dossier, opts: DossierPptxOptions = {}): Promise<Buffer> {
  const d = normaliseDossier(dossier);
  const brandName = text(opts.brandName, 120) || "Devoteam";
  const devoteam = brandName.trim().toLowerCase() === "devoteam";
  const date = opts.generatedAt && !Number.isNaN(opts.generatedAt.getTime()) ? opts.generatedAt : new Date();
  const images = await loadImages(devoteam);
  const brandLine = devoteam ? `${brandName} | ${TAGLINE}` : `AI Clearance · ${brandName}`;

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.theme = { headFontFace: F.light, bodyFontFace: F.light };
  pptx.author = `AI Clearance — ${brandName}`;
  pptx.company = brandName;
  pptx.title = `Dossier de décision IA — ${d.projectName}`;
  pptx.subject = AI_LABEL;

  const total = 5;
  coverSlide(pptx, d, images, brandName, devoteam, date);
  verdictSlide(pptx, d, images, 2, total, brandLine);
  gapsSlide(pptx, d, images, 3, total, brandLine);
  roadmapSlide(pptx, d, images, 4, total, brandLine);
  decisionSlide(pptx, d, images, 5, total, brandLine);

  const out = await pptx.write({ outputType: "nodebuffer", compression: true });
  if (Buffer.isBuffer(out)) return out;
  if (out instanceof Uint8Array) return Buffer.from(out);
  if (out instanceof ArrayBuffer) return Buffer.from(new Uint8Array(out));
  throw new Error("pptxgenjs returned an unexpected output type");
}

/** "Deck-<ProjectName-slug>-<YYYY-MM-DD>.pptx" (date in Europe/Paris). */
export function deckFileName(projectName: string, date: Date = new Date()): string {
  return deliverableFileName("Deck", projectName, date, "pptx");
}
