/**
 * Word deliverable: turns a Dossier into a branded .docx (Devoteam 2026 design system, docs/BRAND.md).
 *
 * Imports are relative with explicit .ts extensions so this module loads both from
 * Next (bundler resolution) and from `node --experimental-strip-types` (scripts/docx-selftest.ts).
 *
 * The input may come from the browser and `isDossier` only checks the outer shape, so
 * every field is normalised defensively before rendering: the builder never throws on
 * missing arrays, unknown enum values, non-finite numbers or XML-illegal characters.
 * Brand images are read from public/brand at runtime; a missing image is skipped, never fatal.
 */

import { NBSP, frTypo } from "./typo.ts";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  HeightRule,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlignTable,
  WidthType,
  type IBorderOptions,
  type IRunOptions,
  type ITableCellBorders,
  type ParagraphChild,
} from "docx";
import { AGENTS, isAgentId, type AgentId } from "./agents.ts";
import {
  RISK_LABEL,
  ROLE_LABEL,
  VERDICT_LABEL,
  type AiActRole,
  type DeepDive,
  type Dossier,
  type DossierSection,
  type Finding,
  type FindingStatus,
  type Gap,
  type GapSeverity,
  type RiskClass,
  type RoadmapPhase,
  type Verdict,
  type VoteRecord,
} from "./dossier.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/* ------------------------------------------------------------------------------------------------
 * Shared helpers (also used by lib/pptx.ts): normalisation, French formatting, brand assets
 * --------------------------------------------------------------------------------------------- */

// Characters that are illegal in XML 1.0 (everything below 0x20 except tab, LF, CR) plus lone surrogates.
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function text(value: unknown, max = 8000): string {
  if (typeof value !== "string") return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
  const clean = value.replace(XML_ILLEGAL, "").replace(/\r\n?/g, "\n").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function list(value: unknown, max = 200): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

const VERDICTS = Object.keys(VERDICT_LABEL) as Verdict[];
const RISKS = Object.keys(RISK_LABEL) as RiskClass[];
const ROLES = Object.keys(ROLE_LABEL) as AiActRole[];
const FINDING_STATUSES: FindingStatus[] = ["conforme", "ecart", "a_verifier"];
const GAP_SEVERITIES: GapSeverity[] = ["bloquant", "majeur", "mineur"];
const STANCES: VoteRecord["ballots"][number]["stance"][] = ["prudent", "equilibre", "offensif"];
const POSITIONS: VoteRecord["ballots"][number]["position"][] = ["OUI", "NON", "NUANCE"];

function agentOf(value: unknown): AgentId {
  return isAgentId(value) ? value : "coordinator";
}

function normaliseVote(value: unknown): VoteRecord | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = record(value);
  const vote: VoteRecord = {
    question: text(v.question, 1000),
    decision: text(v.decision, 4000),
    rationale: text(v.rationale, 8000),
    ballots: list(v.ballots, 6).map((b) => {
      const r = record(b);
      return {
        stance: oneOf(r.stance, STANCES, "equilibre"),
        position: oneOf(r.position, POSITIONS, "NUANCE"),
        rationale: text(r.rationale, 4000),
      };
    }),
  };
  return vote.question || vote.decision || vote.ballots.length ? vote : undefined;
}

/** Defensive copy of a dossier: every field typed, bounded and XML-safe. Never throws. */
export function normaliseDossier(input: Dossier): Dossier {
  const d = record(input);
  const cost = record(d.costEstimate);
  const deepDives = list(d.deepDives, 10)
    .map((raw, i): DeepDive => {
      const r = record(raw);
      const iteration = Math.round(num(r.iteration));
      return {
        iteration: iteration > 0 ? iteration : i + 1,
        question: text(r.question, 1000),
        finding: text(r.finding, 8000),
        investigator: agentOf(r.investigator),
      };
    })
    .filter((dd) => dd.question || dd.finding);
  return {
    caseId: text(d.caseId, 200),
    projectName: text(d.projectName, 300) || "Projet sans nom",
    organisation: text(d.organisation, 300),
    verdict: oneOf(d.verdict, VERDICTS, "GO_SOUS_CONDITIONS"),
    riskClass: oneOf(d.riskClass, RISKS, "A_QUALIFIER"),
    role: oneOf(d.role, ROLES, "DEPLOYEUR"),
    executiveSummary: list(d.executiveSummary).map((s) => text(s)).filter(Boolean),
    verdictRationale: text(d.verdictRationale, 20000),
    sections: list(d.sections).map((raw): DossierSection => {
      const s = record(raw);
      return {
        agent: agentOf(s.agent),
        title: text(s.title, 300),
        summary: text(s.summary, 20000),
        findings: list(s.findings).map((f): Finding => {
          const r = record(f);
          return {
            label: text(r.label, 500),
            detail: text(r.detail),
            reference: text(r.reference, 500),
            status: oneOf(r.status, FINDING_STATUSES, "a_verifier"),
          };
        }),
      };
    }),
    gaps: list(d.gaps).map((g): Gap => {
      const r = record(g);
      return {
        id: text(r.id, 40),
        title: text(r.title, 500),
        detail: text(r.detail),
        owner: agentOf(r.owner),
        severity: oneOf(r.severity, GAP_SEVERITIES, "majeur"),
        reference: text(r.reference, 500),
      };
    }),
    conditions: list(d.conditions).map((s) => text(s)).filter(Boolean),
    roadmap: list(d.roadmap).map((p): RoadmapPhase => {
      const r = record(p);
      return {
        phase: text(r.phase, 300),
        horizon: text(r.horizon, 200),
        actions: list(r.actions).map((a) => text(a)).filter(Boolean),
        effortDays: Math.max(0, num(r.effortDays)),
      };
    }),
    costEstimate: {
      buildEur: Math.max(0, num(cost.buildEur)),
      runEurPerMonth: Math.max(0, num(cost.runEurPerMonth)),
      assumptions: text(cost.assumptions, 20000),
    },
    challengesResolved: list(d.challengesResolved)
      .map((c) => {
        const r = record(c);
        return { challenge: text(r.challenge), resolution: text(r.resolution) };
      })
      .filter((c) => c.challenge || c.resolution),
    humanSignOff: list(d.humanSignOff, 30).map((s) => text(s, 300)).filter(Boolean),
    whatThisMeansForYou: list(d.whatThisMeansForYou, 8).map((s) => text(s, 2000)).filter(Boolean),
    vote: normaliseVote(d.vote),
    deepDives: deepDives.length ? deepDives : undefined,
    voice: d.voice === "devoteam" || d.voice === "neutre" ? d.voice : undefined,
  };
}

export { NBSP, frTypo };

/** fr-FR grouping uses U+202F (narrow no-break space), which some fonts lack: use a regular NBSP. */
export function frNumber(value: number, maxFractionDigits = 0): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: maxFractionDigits })
    .format(value)
    .replace(/[\u202F\u00A0\s]/g, NBSP);
}

export function frEuro(value: number): string {
  return `${frNumber(Math.round(value))}${NBSP}€`;
}

export function frDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }).format(date);
}

/** "<Prefix>-<ProjectName-slug>-<YYYY-MM-DD>.<ext>" (date in Europe/Paris). */
export function deliverableFileName(prefix: string, projectName: string, date: Date, ext: string): string {
  const slug =
    text(projectName, 300)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "projet";
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(safeDate);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${prefix}-${slug}-${get("year")}-${get("month")}-${get("day")}.${ext}`;
}

/** Official wordmark aspect ratio (public/brand/devoteam-logo.png is 354 × 106 px). */
export const LOGO_RATIO = 354 / 106;

export type BrandIconTone = "grey" | "red" | "white";

const BRAND_DIR = join(process.cwd(), "public", "brand");
const assetCache = new Map<string, Promise<Buffer | null>>();

/** Reads a file under public/brand once per process; resolves null (never rejects) when it is missing. */
function brandAsset(relative: string): Promise<Buffer | null> {
  let pending = assetCache.get(relative);
  if (!pending) {
    pending = readFile(join(BRAND_DIR, relative)).catch(() => null);
    assetCache.set(relative, pending);
  }
  return pending;
}

/** Brand icon PNG (256 px, transparent). Names are restricted to the icon library's identifiers. */
export function brandIconPng(name: string, tone: BrandIconTone): Promise<Buffer | null> {
  if (!/^[A-Za-z]{1,40}$/.test(name) || !["grey", "red", "white"].includes(tone)) return Promise.resolve(null);
  return brandAsset(join("icons", "png", `${name}-${tone}.png`));
}

export function brandLogoPng(variant: "dark" | "white"): Promise<Buffer | null> {
  return brandAsset(variant === "white" ? "devoteam-logo-white.png" : "devoteam-logo.png");
}

/* ------------------------------------------------------------------------------------------------
 * Brand charter (docs/BRAND.md)
 * --------------------------------------------------------------------------------------------- */

/**
 * Montserrat weights are exposed by the static font files as separate family names
 * ("Montserrat Light", …). The font table declares Arial as the alternative for each.
 */
const F = { light: "Montserrat Light", medium: "Montserrat Medium", semi: "Montserrat SemiBold" } as const;
const FALLBACK_FONT = "Arial";

const C = {
  text: "3C3C3A",
  muted: "6E6E6C",
  poppy: "F8485E",
  poppyLight: "FCA2AE",
  poppyLighter: "FDDADE",
  grey: "EFEEEE",
  rule: "DCDBDA",
  white: "FFFFFF",
  /** Low-opacity tints of the semantic accents (Fresh Mint, Intense Fire) for status pills only. */
  mintTint: "DEF1E9",
  fireTint: "FEEDCB",
} as const;

const VERDICT_STYLE: Record<Verdict, { pill: string; icon: string; caption: string }> = {
  GO: { pill: C.mintTint, icon: "statusOnTrack", caption: "Mise en production possible" },
  GO_SOUS_CONDITIONS: { pill: C.fireTint, icon: "statusAtRisk", caption: "Mise en production après levée des conditions" },
  NO_GO: { pill: C.poppyLighter, icon: "statusCritical", caption: "Mise en production refusée en l'état" },
};

const STATUS_STYLE: Record<FindingStatus, { label: string; fill: string; color: string }> = {
  conforme: { label: "Conforme", fill: C.mintTint, color: C.text },
  ecart: { label: "Écart", fill: C.poppyLighter, color: C.text },
  a_verifier: { label: "À vérifier", fill: C.fireTint, color: C.text },
};

const SEVERITY_STYLE: Record<GapSeverity, { label: string; fill: string; color: string; rank: number }> = {
  bloquant: { label: "Bloquant", fill: C.poppy, color: C.white, rank: 0 },
  majeur: { label: "Majeur", fill: C.fireTint, color: C.text, rank: 1 },
  mineur: { label: "Mineur", fill: C.grey, color: C.text, rank: 2 },
};

const SEVERITIES = Object.keys(SEVERITY_STYLE) as GapSeverity[];

const POSITION_STYLE: Record<VoteRecord["ballots"][number]["position"], { label: string; fill: string }> = {
  OUI: { label: "OUI", fill: C.mintTint },
  NON: { label: "NON", fill: C.poppyLighter },
  NUANCE: { label: "NUANCE", fill: C.fireTint },
};

const STANCE_LABEL: Record<VoteRecord["ballots"][number]["stance"], string> = {
  prudent: "Juriste prudent·e",
  equilibre: "Juriste équilibré·e",
  offensif: "Juriste offensif·ve",
};

/** Brand icon per top-level section (docs/BRAND.md assignments). */
const SECTION_ICON = {
  synthesis: "ai",
  forYou: "financialServices",
  verdict: "review",
  conditions: "control",
  analysis: "orchestration",
  gaps: "riskManagement",
  challenges: "audit",
  vote: "governance",
  roadmap: "process",
  budget: "finance",
  deepDives: "riskPlans",
  signOff: "keyStakeholder",
} as const;

const AI_LABEL = "Généré par IA — à valider par des experts humains";
const TAGLINE = "Building Agents of Change";

/** A4 portrait, 2 cm margins, all in twips (1 cm = 567 twips). */
const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const MARGIN = 1134;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN; // 9638

/** Font sizes in half-points. */
const SIZE = { body: 20, table: 17, small: 15, footer: 14, h1: 30, h2: 22 } as const;

/** Pixels at 96 dpi (docx ImageRun unit). */
const cmToPx = (cm: number) => Math.round((cm / 2.54) * 96);
const ICON_PX = cmToPx(0.9);

const NUM_BULLETS = "aic-bullets";
const NUM_CONDITIONS = "aic-conditions";

/* ------------------------------------------------------------------------------------------------
 * Primitives
 * --------------------------------------------------------------------------------------------- */

type RunStyle = Omit<IRunOptions, "text" | "children" | "break">;
type Align = (typeof AlignmentType)[keyof typeof AlignmentType];
type Block = Paragraph | Table;

const LIGHT: RunStyle = { font: F.light };
const MEDIUM: RunStyle = { font: F.medium };
const SEMI: RunStyle = { font: F.semi };

/** Splits on line breaks so multi-line model output keeps its shape in Word. */
function runs(value: string, style: RunStyle = {}): TextRun[] {
  const lines = value.split("\n");
  return lines.map((line, i) => new TextRun({ ...LIGHT, ...style, text: frTypo(line), break: i > 0 ? 1 : undefined }));
}

function para(value: string, style: RunStyle = {}, opts: { after?: number; before?: number; align?: Align; keepNext?: boolean } = {}): Paragraph {
  return new Paragraph({
    children: runs(value, style),
    spacing: { after: opts.after ?? 120, before: opts.before ?? 0 },
    alignment: opts.align,
    keepNext: opts.keepNext,
  });
}

/** Inline **bold** to Montserrat SemiBold runs; everything else Light. */
function mdRuns(line: string, style: RunStyle = {}): TextRun[] {
  const out: TextRun[] = [];
  const parts = line.split(/(\*\*[^*]+?\*\*)/g).filter(Boolean);
  for (const part of parts) {
    const bold = part.startsWith("**") && part.endsWith("**") && part.length > 4;
    const raw = bold ? part.slice(2, -2) : part.replace(/\*\*/g, "");
    out.push(new TextRun({ ...LIGHT, ...style, ...(bold ? SEMI : {}), text: frTypo(raw) }));
  }
  return out;
}

/**
 * Model-written long-form text (deep-dive findings): paragraphs, "- " bullets and **bold** labels.
 * Also re-opens text whose line breaks were collapsed upstream ("… **Label :** - item - item").
 */
function mdParagraphs(value: string, style: RunStyle = {}): Paragraph[] {
  const source = value
    .replace(/\s+(\*\*[^*\n]{2,60}?:\*\*)/g, "\n$1")
    .replace(/(:\*\*|:)\s+-\s+/g, "$1\n- ")
    .replace(/([.;!?…])\s+-\s+(?=\S)/g, "$1\n- ");
  const out: Paragraph[] = [];
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^[-*•]\s+(.*)$/.exec(line);
    if (m) {
      out.push(new Paragraph({ children: mdRuns(m[1], style), numbering: { reference: NUM_BULLETS, level: 0 }, spacing: { after: 40 } }));
    } else {
      out.push(new Paragraph({ children: mdRuns(line, style), spacing: { after: 80 } }));
    }
  }
  return out.length ? out : [para("Aucun constat.", style, { after: 0 })];
}

function placeholder(message: string): Paragraph {
  return para(message, { italics: true, color: C.muted }, { after: 160 });
}

/** Loaded brand images, resolved before the (synchronous) document tree is built. */
type ImageBank = Map<string, Buffer>;

function iconRun(bank: ImageBank, name: string, tone: BrandIconTone, px: number, lowerPt: number): ImageRun | null {
  const data = bank.get(`icon:${name}-${tone}`);
  if (!data) return null;
  return new ImageRun({
    type: "png",
    data,
    transformation: { width: px, height: px },
    decorative: true,
    run: lowerPt ? { position: `-${lowerPt}pt` } : undefined,
  });
}

function heading1(bank: ImageBank, n: number, label: string, icon: string): Paragraph {
  const children: ParagraphChild[] = [];
  const img = iconRun(bank, icon, "grey", ICON_PX, 7);
  if (img) children.push(img, new TextRun({ text: "  " }));
  children.push(new TextRun({ ...SEMI, text: `${n}.${NBSP}`, color: C.poppy }));
  children.push(new TextRun({ ...MEDIUM, text: label }));
  return new Paragraph({ heading: HeadingLevel.HEADING_1, children, keepNext: true });
}

function heading2(bank: ImageBank, label: string, icon: string | undefined, sub?: string): Paragraph {
  const children: ParagraphChild[] = [];
  const img = icon ? iconRun(bank, icon, "grey", ICON_PX, 8) : null;
  if (img) children.push(img, new TextRun({ text: "  " }));
  children.push(new TextRun({ ...MEDIUM, text: label }));
  if (sub) children.push(new TextRun({ ...LIGHT, text: `  ·  ${sub}`, color: C.muted, size: SIZE.small }));
  return new Paragraph({ heading: HeadingLevel.HEADING_2, children, keepNext: true });
}

function bullet(value: string, level = 0, style: RunStyle = {}): Paragraph {
  return new Paragraph({
    children: runs(value, style),
    numbering: { reference: NUM_BULLETS, level },
    spacing: { after: 80 },
  });
}

const RULE: IBorderOptions = { style: BorderStyle.SINGLE, size: 6, color: C.rule };
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "auto" };
const NO_BORDERS: ITableCellBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const WHITE_GAP: IBorderOptions = { style: BorderStyle.SINGLE, size: 48, color: C.white };

interface CellOpts {
  width: number;
  fill?: string;
  columnSpan?: number;
  borders?: ITableCellBorders;
  margins?: number;
  valign?: (typeof VerticalAlignTable)[keyof typeof VerticalAlignTable];
}

function cell(children: Paragraph[], o: CellOpts): TableCell {
  const m = o.margins ?? 90;
  return new TableCell({
    children: children.length ? children : [new Paragraph({ children: [] })],
    width: { size: o.width, type: WidthType.DXA },
    columnSpan: o.columnSpan,
    shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined,
    verticalAlign: o.valign ?? VerticalAlignTable.TOP,
    margins: { top: m, bottom: m, left: Math.max(110, m), right: Math.max(110, m) },
    borders: o.borders,
  });
}

/** Small table-sized paragraph(s). */
function cellText(value: string, style: RunStyle = {}, align?: Align, keepNext = false): Paragraph {
  return new Paragraph({
    children: runs(value || "—", { size: SIZE.table, ...style }),
    alignment: align,
    spacing: { after: 0 },
    keepNext,
  });
}

/** Status pill: shaded run (Word has no rounded inline shape), Medium Dark Grey text. */
function pillRun(label: string, fill: string, color: string = C.text, size: number = SIZE.small): TextRun {
  return new TextRun({
    ...MEDIUM,
    text: `${NBSP}${NBSP}${label}${NBSP}${NBSP}`,
    color,
    size,
    shading: { type: ShadingType.CLEAR, color: "auto", fill },
  });
}

function pillCell(label: string, fill: string, color: string, width: number, keepNext = false): TableCell {
  return cell([new Paragraph({ children: [pillRun(label, fill, color)], spacing: { after: 0 }, keepNext })], { width });
}

function headerRow(labels: string[], widths: number[]): TableRow {
  return new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: labels.map((label, i) =>
      // keepNext: the header row never stays alone at the bottom of a page.
      cell([cellText(label, { ...MEDIUM, color: C.white, size: SIZE.small }, undefined, true)], { width: widths[i], fill: C.poppy }),
    ),
  });
}

/** Data table: rows separated by Light Grey rules, no vertical lines. */
function grid(rows: TableRow[], widths: number[]): Table {
  return new Table({
    rows,
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: NONE, bottom: RULE, left: NONE, right: NONE, insideHorizontal: RULE, insideVertical: NONE },
  });
}

/** Borderless layout table (tiles, banners, cards). */
function layout(rows: TableRow[], widths: number[]): Table {
  return new Table({
    rows,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
  });
}

/** Proportional widths that add up exactly to `total`. */
function cols(...weights: number[]): number[] {
  return colsOf(CONTENT_WIDTH, ...weights);
}

function colsOf(total: number, ...weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / sum) * total));
  widths[widths.length - 1] += total - widths.reduce((a, b) => a + b, 0);
  return widths;
}

function spacer(after = 200): Paragraph {
  return new Paragraph({ children: [], spacing: { after } });
}

function agentName(id: AgentId): string {
  return AGENTS[id]?.name ?? id;
}

/** Light Grey stat tiles separated by white gutters: value SemiBold Red Poppy, label Light. */
function statTiles(items: { value: string; label: string }[], valueSize = 36): Table {
  const w = cols(...items.map(() => 1));
  return layout(
    [
      new TableRow({
        cantSplit: true,
        children: items.map((it, i) =>
          cell(
            [
              para(it.value, { ...SEMI, color: C.poppy, size: valueSize }, { after: 20 }),
              para(it.label, { size: SIZE.small }, { after: 0 }),
            ],
            {
              width: w[i],
              fill: C.grey,
              margins: 170,
              borders: { top: NONE, bottom: NONE, left: i > 0 ? WHITE_GAP : NONE, right: i < items.length - 1 ? WHITE_GAP : NONE },
            },
          ),
        ),
      }),
    ],
    w,
  );
}

/** White card with a Red Poppy header band (white uppercase Medium label). */
function bandCard(label: string, body: Paragraph[]): Table {
  const outline: IBorderOptions = { style: BorderStyle.SINGLE, size: 6, color: C.grey };
  return layout(
    [
      new TableRow({
        cantSplit: true,
        children: [
          cell([cellText(label.toUpperCase(), { ...MEDIUM, color: C.white, size: SIZE.small, characterSpacing: 20 }, undefined, true)], {
            width: CONTENT_WIDTH,
            fill: C.poppy,
            margins: 80,
            borders: { top: NONE, left: NONE, right: NONE, bottom: NONE },
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [cell(body, { width: CONTENT_WIDTH, margins: 160, borders: { top: NONE, left: outline, right: outline, bottom: outline } })],
      }),
    ],
    [CONTENT_WIDTH],
  );
}

/** Light Grey tile spanning the content width. */
function greyTile(body: Paragraph[]): Table {
  return layout([new TableRow({ cantSplit: true, children: [cell(body, { width: CONTENT_WIDTH, fill: C.grey, margins: 200, borders: NO_BORDERS })] })], [CONTENT_WIDTH]);
}

/* ------------------------------------------------------------------------------------------------
 * Blocks
 * --------------------------------------------------------------------------------------------- */

function verdictBanner(bank: ImageBank, d: Dossier, large: boolean): Table {
  const v = VERDICT_STYLE[d.verdict];
  const iconPx = cmToPx(large ? 1.6 : 1.2);
  const w = [iconPx * 15 + 420, CONTENT_WIDTH - (iconPx * 15 + 420)]; // 1 px = 15 twips
  const icon = iconRun(bank, v.icon, "grey", iconPx, 0);
  return layout(
    [
      new TableRow({
        cantSplit: true,
        children: [
          cell([new Paragraph({ children: icon ? [icon] : [], alignment: AlignmentType.CENTER, spacing: { after: 0 } })], {
            width: w[0],
            fill: C.grey,
            margins: 200,
            borders: NO_BORDERS,
            valign: VerticalAlignTable.CENTER,
          }),
          cell(
            [
              para("VERDICT", { ...MEDIUM, size: SIZE.small, characterSpacing: 40 }, { after: 40 }),
              para(VERDICT_LABEL[d.verdict], { ...SEMI, size: large ? 48 : 36 }, { after: 80 }),
              new Paragraph({ spacing: { after: 100 }, children: [pillRun(v.caption, v.pill, C.text, SIZE.small)] }),
              new Paragraph({
                spacing: { after: 0 },
                children: [
                  new TextRun({ ...LIGHT, text: `Classe de risque AI Act :${NBSP}`, size: SIZE.body }),
                  new TextRun({ ...MEDIUM, text: RISK_LABEL[d.riskClass], size: SIZE.body }),
                  new TextRun({ ...LIGHT, text: "   ·   Rôle :" + NBSP, size: SIZE.body }),
                  new TextRun({ ...MEDIUM, text: ROLE_LABEL[d.role], size: SIZE.body }),
                ],
              }),
            ],
            { width: w[1], fill: C.grey, margins: 220, borders: NO_BORDERS, valign: VerticalAlignTable.CENTER },
          ),
        ],
      }),
    ],
    w,
  );
}

function coverBlock(bank: ImageBank, d: Dossier, brandName: string, devoteam: boolean, generatedAt: Date): Block[] {
  const blocking = d.gaps.filter((g) => g.severity === "bloquant").length;
  const effort = d.roadmap.reduce((a, p) => a + p.effortDays, 0);

  const out: Block[] = [];
  const logo = bank.get("logo");
  if (devoteam && logo) {
    const width = cmToPx(4.5);
    out.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new ImageRun({
            type: "png",
            data: logo,
            transformation: { width, height: Math.round(width / LOGO_RATIO) },
            altText: { name: "Devoteam", title: "Devoteam", description: "Logo Devoteam" },
          }),
        ],
      }),
      para(TAGLINE, { color: C.muted, size: SIZE.small, characterSpacing: 10 }, { after: 0 }),
    );
  } else {
    out.push(para(brandName, { ...MEDIUM, size: 28 }, { after: 0 }));
  }

  out.push(
    new Paragraph({ spacing: { before: 1500, after: 0 }, children: [] }),
    para("DOSSIER DE DÉCISION IA", { ...MEDIUM, color: C.poppy, size: SIZE.small + 3, characterSpacing: 40 }, { after: 160 }),
    para(d.projectName, { size: 64 }, { after: 120 }),
    para(d.organisation || "Organisation non précisée", { size: 28 }, { after: 60 }),
    para(frDate(generatedAt), { color: C.muted }, { after: 200 }),
    new Paragraph({ spacing: { after: 560 }, children: [pillRun(AI_LABEL, C.poppyLighter, C.text, SIZE.small)] }),
    verdictBanner(bank, d, true),
    spacer(200),
    statTiles([
      { value: frNumber(blocking), label: blocking > 1 ? "écarts bloquants" : "écart bloquant" },
      { value: frNumber(d.gaps.length), label: d.gaps.length > 1 ? "écarts identifiés" : "écart identifié" },
      { value: `${frNumber(effort, 1)}${NBSP}j-h`, label: "charge de mise en conformité" },
      { value: frEuro(d.costEstimate.buildEur), label: "budget build estimé" },
    ]),
    spacer(560),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({ ...LIGHT, text: "Préparé par l'essaim AI Clearance — " }),
        new TextRun({ ...MEDIUM, text: brandName }),
      ],
    }),
    para(
      "Une équipe d'agents Claude spécialisés (coordination, AI Act, RGPD, cybersécurité, cloud, contre-expertise) a instruit ce dossier. Il constitue une aide à la décision : il doit être relu, amendé si nécessaire et validé par les experts humains désignés dans la section « Validation humaine ».",
      { size: SIZE.small, color: C.muted },
      { after: 0 },
    ),
  );
  return out;
}

function synthesisBlock(d: Dossier): Paragraph[] {
  if (!d.executiveSummary.length) return [placeholder("Aucune synthèse n'a été produite.")];
  return d.executiveSummary.map((s) => bullet(s));
}

function forYouBlock(d: Dossier): Block[] {
  return [greyTile(d.whatThisMeansForYou.map((s) => bullet(s)))];
}

function verdictBlock(bank: ImageBank, d: Dossier): Block[] {
  return [
    verdictBanner(bank, d, false),
    spacer(160),
    ...(d.verdictRationale ? [para(d.verdictRationale)] : [placeholder("Justification non renseignée.")]),
  ];
}

function conditionsBlock(d: Dossier): Paragraph[] {
  if (!d.conditions.length) {
    return [
      placeholder(
        d.verdict === "GO"
          ? "Aucune condition préalable : le projet peut être mis en production en l'état, sous réserve de la validation humaine."
          : "Aucune condition n'a été formalisée.",
      ),
    ];
  }
  return d.conditions.map(
    (c) =>
      new Paragraph({
        children: runs(c),
        numbering: { reference: NUM_CONDITIONS, level: 0 },
        spacing: { after: 100 },
      }),
  );
}

function sectionsBlock(bank: ImageBank, d: Dossier, n: number): Block[] {
  if (!d.sections.length) return [placeholder("Aucune analyse par expertise n'a été produite.")];
  const out: Block[] = [];
  const w = cols(2.2, 4.4, 2, 1.5);
  d.sections.forEach((s, i) => {
    const profile = AGENTS[s.agent];
    out.push(heading2(bank, `${n}.${i + 1}${NBSP} ${agentName(s.agent)}${s.title ? ` — ${s.title}` : ""}`, profile?.icon));
    out.push(s.summary ? para(s.summary) : placeholder("Pas de synthèse pour cette expertise."));
    if (!s.findings.length) {
      out.push(placeholder("Aucun constat détaillé."));
      return;
    }
    out.push(
      grid(
        [
          headerRow(["Point", "Constat", "Référence", "Statut"], w),
          ...s.findings.map((f) => {
            const st = STATUS_STYLE[f.status];
            return new TableRow({
              cantSplit: true,
              children: [
                cell([cellText(f.label, MEDIUM)], { width: w[0] }),
                cell([cellText(f.detail)], { width: w[1] }),
                cell([cellText(f.reference, { color: C.muted })], { width: w[2] }),
                pillCell(st.label, st.fill, st.color, w[3]),
              ],
            });
          }),
        ],
        w,
      ),
    );
    out.push(spacer(160));
  });
  return out;
}

function sortedGaps(gaps: Gap[]): Gap[] {
  return gaps
    .map((g, i) => ({ g, i }))
    .sort((a, b) => SEVERITY_STYLE[a.g.severity].rank - SEVERITY_STYLE[b.g.severity].rank || a.i - b.i)
    .map(({ g }) => g);
}

function gapsBlock(d: Dossier): Block[] {
  if (!d.gaps.length) return [placeholder("Aucun écart identifié.")];
  const w = cols(0.8, 4.6, 1.5, 1.8, 1.9);
  const counts = SEVERITIES.map((s) => {
    const n = d.gaps.filter((g) => g.severity === s).length;
    return `${n} ${SEVERITY_STYLE[s].label.toLowerCase()}${n > 1 ? "s" : ""}`;
  }).join(" · ");
  return [
    para(`${d.gaps.length} écart${d.gaps.length > 1 ? "s" : ""}${NBSP}: ${counts}.`, { color: C.muted }, { keepNext: true }),
    grid(
      [
        headerRow(["ID", "Écart", "Sévérité", "Responsable", "Référence"], w),
        ...sortedGaps(d.gaps).map((g, i) => {
          const sev = SEVERITY_STYLE[g.severity];
          return new TableRow({
            cantSplit: true,
            children: [
              cell([cellText(g.id || `E${i + 1}`, SEMI)], { width: w[0] }),
              cell([cellText(g.title, MEDIUM), ...(g.detail ? [cellText(g.detail)] : [])], { width: w[1] }),
              pillCell(sev.label, sev.fill, sev.color, w[2]),
              cell([cellText(agentName(g.owner))], { width: w[3] }),
              cell([cellText(g.reference, { color: C.muted })], { width: w[4] }),
            ],
          });
        }),
      ],
      w,
    ),
  ];
}

function challengesBlock(d: Dossier): Block[] {
  if (!d.challengesResolved.length) return [placeholder("La contre-expertise n'a soulevé aucune objection.")];
  const w = cols(1, 1);
  return [
    para(
      "L'auditeur·rice a relu les conclusions des spécialistes et contesté les points ci-dessous ; chaque contestation a été instruite avant la synthèse.",
      { color: C.muted },
    ),
    grid(
      [
        headerRow(["Contestation de l'auditeur·rice", "Résolution retenue"], w),
        ...d.challengesResolved.map(
          (c) =>
            new TableRow({
              cantSplit: true,
              children: [cell([cellText(c.challenge)], { width: w[0], fill: C.grey }), cell([cellText(c.resolution)], { width: w[1] })],
            }),
        ),
      ],
      w,
    ),
  ];
}

function voteBlock(vote: VoteRecord): Block[] {
  const w = cols(1.8, 1.2, 6.5);
  const out: Block[] = [
    para(
      "Sur le point le plus discutable du dossier, trois juristes AI Act aux postures distinctes ont voté indépendamment ; le coordinateur a ensuite arbitré.",
      { color: C.muted },
    ),
    greyTile([
      para("QUESTION SOUMISE AU VOTE", { ...MEDIUM, size: SIZE.small, characterSpacing: 30, color: C.muted }, { after: 60 }),
      para(vote.question || "Question non renseignée.", { ...MEDIUM, size: 22 }, { after: 0 }),
    ]),
    spacer(160),
  ];
  if (vote.ballots.length) {
    out.push(
      grid(
        [
          headerRow(["Posture", "Vote", "Argumentaire"], w),
          ...vote.ballots.map((b, i) => {
            const p = POSITION_STYLE[b.position];
            // The three ballots stay on one page (short table): keep each row with the next.
            const keep = i < vote.ballots.length - 1;
            return new TableRow({
              cantSplit: true,
              children: [
                cell([cellText(STANCE_LABEL[b.stance], MEDIUM, undefined, keep)], { width: w[0] }),
                pillCell(p.label, p.fill, C.text, w[1], keep),
                cell([cellText(b.rationale, {}, undefined, keep)], { width: w[2] }),
              ],
            });
          }),
        ],
        w,
      ),
      spacer(160),
    );
  }
  out.push(
    bandCard("Décision du coordinateur", [
      para(vote.decision || "Décision non renseignée.", { ...MEDIUM }, { after: vote.rationale ? 80 : 0 }),
      ...(vote.rationale ? [para(vote.rationale, { size: SIZE.table }, { after: 0 })] : []),
    ]),
  );
  return out;
}

function roadmapBlock(d: Dossier): Block[] {
  if (!d.roadmap.length) return [placeholder("Aucune feuille de route n'a été proposée.")];
  const w = cols(2, 1.5, 5, 1.3);
  const total = d.roadmap.reduce((a, p) => a + p.effortDays, 0);
  return [
    grid(
      [
        headerRow(["Phase", "Horizon", "Actions", "Charge (j-h)"], w),
        ...d.roadmap.map((p, i) => {
          // The last phase stays with the Total row.
          const keep = i === d.roadmap.length - 1;
          return new TableRow({
              cantSplit: true,
              children: [
                cell([cellText(p.phase, MEDIUM, undefined, keep)], { width: w[0] }),
                cell([cellText(p.horizon, {}, undefined, keep)], { width: w[1] }),
                cell(
                  p.actions.length
                    ? p.actions.map(
                        (a) =>
                          new Paragraph({
                            children: runs(a, { size: SIZE.table }),
                            numbering: { reference: NUM_BULLETS, level: 1 },
                            spacing: { after: 20 },
                            keepNext: keep,
                          }),
                      )
                    : [cellText("—", {}, undefined, keep)],
                  { width: w[2] },
                ),
                cell([cellText(frNumber(p.effortDays, 1), SEMI, AlignmentType.RIGHT, keep)], { width: w[3] }),
              ],
            });
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([cellText("Total", MEDIUM)], { width: w[0] + w[1] + w[2], columnSpan: 3, fill: C.grey }),
            cell([cellText(frNumber(total, 1), { ...SEMI, color: C.poppy }, AlignmentType.RIGHT)], { width: w[3], fill: C.grey }),
          ],
        }),
      ],
      w,
    ),
  ];
}

function budgetBlock(d: Dossier): Block[] {
  const { buildEur, runEurPerMonth, assumptions } = d.costEstimate;
  return [
    statTiles([
      { value: frEuro(buildEur), label: "Build — investissement initial" },
      { value: `${frEuro(runEurPerMonth)}${NBSP}/${NBSP}mois`, label: "Run — coût récurrent" },
      { value: frEuro(buildEur + 12 * runEurPerMonth), label: "Première année (build + 12 mois de run)" },
    ]),
    spacer(160),
    para("Hypothèses", MEDIUM, { after: 60, keepNext: true }),
    assumptions ? para(assumptions) : placeholder("Hypothèses non renseignées."),
    para("Montants hors taxes, ordre de grandeur à affiner lors du cadrage.", { size: SIZE.small, color: C.muted, italics: true }),
  ];
}

function deepDivesBlock(deepDives: DeepDive[]): Block[] {
  const out: Block[] = [
    para(
      "Après la remise du dossier, le coordinateur s'est demandé quelle était l'hypothèse la plus risquée, l'a confiée à un spécialiste, puis a décidé de poursuivre ou de s'arrêter.",
      { color: C.muted },
    ),
  ];
  deepDives.forEach((dd, i) => {
    out.push(
      bandCard(`Approfondissement ${dd.iteration || i + 1} · ${agentName(dd.investigator)}`, [
        para(dd.question || "Question non renseignée.", MEDIUM, { after: 80 }),
        ...mdParagraphs(dd.finding || "Aucun constat.", { size: SIZE.table }),
      ]),
      spacer(160),
    );
  });
  return out;
}

function signOffBlock(d: Dossier): Block[] {
  const w = cols(3, 3, 1.6, 2.4);
  const people = d.humanSignOff.length ? d.humanSignOff : ["", "", ""];
  const decision = "☐ GO\n☐ GO sous conditions\n☐ NO-GO";
  return [
    para(
      "Les agents instruisent, les humains décident. Chaque signataire atteste avoir relu le dossier et engage sa responsabilité sur la décision.",
      { color: C.muted },
    ),
    grid(
      [
        headerRow(["Nom / rôle", "Décision", "Date", "Signature"], w),
        ...people.map(
          (p) =>
            new TableRow({
              cantSplit: true,
              height: { value: 1000, rule: HeightRule.ATLEAST },
              children: [
                cell([cellText(p || " ", p ? MEDIUM : {})], { width: w[0] }),
                cell([cellText(decision, { color: C.muted })], { width: w[1] }),
                cell([cellText(" ")], { width: w[2] }),
                cell([cellText(" ")], { width: w[3] }),
              ],
            }),
        ),
      ],
      w,
    ),
    spacer(240),
    para("Avertissement", { ...MEDIUM, size: SIZE.small }, { after: 40, keepNext: true }),
    para(
      `${AI_LABEL}. Ce dossier a été produit par une équipe d'agents d'IA et ne constitue pas un avis juridique. Les références réglementaires (Règlement (UE) 2024/1689, RGPD, DORA, NIS2) et le calendrier d'application des obligations « haut risque » de l'AI Act — vérifier notamment si le report proposé par le « Digital Omnibus » a été adopté — doivent être confrontés aux textes en vigueur à la date de la décision.`,
      { size: SIZE.small, color: C.muted },
    ),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * Document
 * --------------------------------------------------------------------------------------------- */

export interface DossierDocxOptions {
  /** Shown on the cover ("Préparé par l'essaim AI Clearance — <brandName>"). Logo and tagline only for Devoteam. */
  brandName?: string;
  /** Date printed on the cover. Defaults to now. */
  generatedAt?: Date;
}

async function loadImages(d: Dossier, devoteam: boolean): Promise<ImageBank> {
  const icons = new Set<string>([...Object.values(SECTION_ICON).map((n) => `${n}-grey`), `${VERDICT_STYLE[d.verdict].icon}-grey`]);
  for (const s of d.sections) if (AGENTS[s.agent]?.icon) icons.add(`${AGENTS[s.agent].icon}-grey`);
  const bank: ImageBank = new Map();
  await Promise.all([
    ...[...icons].map(async (key) => {
      const cut = key.lastIndexOf("-");
      const data = await brandIconPng(key.slice(0, cut), key.slice(cut + 1) as BrandIconTone);
      if (data) bank.set(`icon:${key}`, data);
    }),
    devoteam
      ? brandLogoPng("dark").then((data) => {
          if (data) bank.set("logo", data);
        })
      : Promise.resolve(),
  ]);
  return bank;
}

export async function buildDossierDocx(dossier: Dossier, opts: DossierDocxOptions = {}): Promise<Buffer> {
  const d = normaliseDossier(dossier);
  const brandName = text(opts.brandName, 120) || "Devoteam";
  const devoteam = brandName.trim().toLowerCase() === "devoteam";
  const generatedAt = opts.generatedAt && !Number.isNaN(opts.generatedAt.getTime()) ? opts.generatedAt : new Date();
  const bank = await loadImages(d, devoteam);

  const footerText = `${AI_LABEL}   ·   AI Clearance · ${brandName}${devoteam ? ` | ${TAGLINE}` : ""} · page `;
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ ...LIGHT, text: footerText, size: SIZE.footer, color: C.muted }),
          new TextRun({ ...LIGHT, children: [PageNumber.CURRENT], size: SIZE.footer, color: C.muted }),
          new TextRun({ ...LIGHT, text: " / ", size: SIZE.footer, color: C.muted }),
          new TextRun({ ...LIGHT, children: [PageNumber.TOTAL_PAGES], size: SIZE.footer, color: C.muted }),
        ],
      }),
    ],
  });

  const header = new Header({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH }],
        border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.grey, space: 6 } },
        children: [
          new TextRun({ ...MEDIUM, text: d.projectName, size: SIZE.small }),
          new TextRun({ ...LIGHT, text: `\t${d.organisation ? `${d.organisation} · ` : ""}Dossier de décision IA`, size: SIZE.small, color: C.muted }),
        ],
      }),
    ],
  });

  // Sections are numbered dynamically: optional ones (firm voice, vote, deep dives) only appear when present.
  const chapters: { label: string; icon: string; blocks: (n: number) => Block[] }[] = [
    { label: "Synthèse", icon: SECTION_ICON.synthesis, blocks: () => synthesisBlock(d) },
    ...(d.whatThisMeansForYou.length ? [{ label: "Ce que cela signifie pour vous", icon: SECTION_ICON.forYou, blocks: () => forYouBlock(d) }] : []),
    { label: "Verdict et justification", icon: SECTION_ICON.verdict, blocks: () => verdictBlock(bank, d) },
    { label: "Conditions de mise en production", icon: SECTION_ICON.conditions, blocks: () => conditionsBlock(d) },
    { label: "Analyse par expertise", icon: SECTION_ICON.analysis, blocks: (n) => sectionsBlock(bank, d, n) },
    { label: "Écarts identifiés", icon: SECTION_ICON.gaps, blocks: () => gapsBlock(d) },
    { label: "Contre-expertise", icon: SECTION_ICON.challenges, blocks: () => challengesBlock(d) },
    ...(d.vote ? [{ label: "Arbitrage : vote des juristes", icon: SECTION_ICON.vote, blocks: () => voteBlock(d.vote as VoteRecord) }] : []),
    { label: "Feuille de route", icon: SECTION_ICON.roadmap, blocks: () => roadmapBlock(d) },
    { label: "Estimation budgétaire", icon: SECTION_ICON.budget, blocks: () => budgetBlock(d) },
    ...(d.deepDives?.length ? [{ label: "Approfondissements", icon: SECTION_ICON.deepDives, blocks: () => deepDivesBlock(d.deepDives as DeepDive[]) }] : []),
    { label: "Validation humaine", icon: SECTION_ICON.signOff, blocks: () => signOffBlock(d) },
  ];
  const body: Block[] = chapters.flatMap((c, i) => [heading1(bank, i + 1, c.label, c.icon), ...c.blocks(i + 1)]);

  const page = {
    size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
    margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN, header: 567, footer: 567 },
  };

  const doc = new Document({
    title: `Dossier de décision IA — ${d.projectName}`,
    subject: "Dossier go / no-go — AI Act, RGPD, DORA / NIS2, souveraineté cloud",
    creator: `AI Clearance — ${brandName}`,
    description: `${AI_LABEL}.`,
    keywords: "AI Act; RGPD; DORA; NIS2; gouvernance IA; Généré par IA",
    features: { updateFields: false },
    styles: {
      default: {
        document: {
          run: { font: F.light, size: SIZE.body, color: C.text },
          paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } },
        },
        heading1: {
          run: { font: F.medium, size: SIZE.h1, bold: false, color: C.text },
          paragraph: { spacing: { before: 440, after: 200 }, keepNext: true },
        },
        heading2: {
          run: { font: F.medium, size: SIZE.h2, bold: false, color: C.text },
          paragraph: { spacing: { before: 280, after: 120 }, keepNext: true },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: NUM_BULLETS,
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "■",
              alignment: AlignmentType.LEFT,
              style: { run: { color: C.poppy, size: 14 }, paragraph: { indent: { left: 400, hanging: 280 } } },
            },
            {
              level: 1,
              format: LevelFormat.BULLET,
              text: "–",
              alignment: AlignmentType.LEFT,
              style: { run: { color: C.poppy }, paragraph: { indent: { left: 240, hanging: 200 } } },
            },
          ],
        },
        {
          reference: NUM_CONDITIONS,
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: "%1.",
              alignment: AlignmentType.LEFT,
              style: { run: { color: C.poppy, font: F.semi }, paragraph: { indent: { left: 440, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: { page, titlePage: true },
        headers: { default: header, first: new Header({ children: [new Paragraph({ children: [] })] }) },
        footers: { default: footer, first: footer },
        children: coverBlock(bank, d, brandName, devoteam, generatedAt),
      },
      {
        properties: { page },
        headers: { default: header },
        footers: { default: footer },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc, false, [{ path: "word/fontTable.xml", data: FONT_TABLE_XML }]);
}

/**
 * Word has no CSS-like font stack. The closest equivalent is the font table: declaring each
 * Montserrat weight as a swiss / variable-pitch family with `w:altName="Arial"` makes Word substitute
 * Arial when Montserrat is not installed (LibreOffice also honours the family hint).
 * docx v9 writes an empty font table unless fonts are embedded, so we replace that part
 * through Packer's documented `overrides` parameter.
 */
const FONT_TABLE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  Object.values(F)
    .map(
      (name) =>
        `<w:font w:name="${name}"><w:altName w:val="${FALLBACK_FONT}"/><w:charset w:val="00"/>` +
        '<w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>',
    )
    .join("") +
  `<w:font w:name="${FALLBACK_FONT}"><w:panose1 w:val="020B0604020202020204"/><w:charset w:val="00"/>` +
  '<w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>' +
  "</w:fonts>";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** "Dossier-<ProjectName-slug>-<YYYY-MM-DD>.docx" (date in Europe/Paris). */
export function dossierFileName(projectName: string, date: Date = new Date()): string {
  return deliverableFileName("Dossier", projectName, date, "docx");
}
