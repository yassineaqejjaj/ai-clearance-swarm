/**
 * Word deliverable: turns a Dossier into a branded .docx (Devoteam charter).
 *
 * Imports are relative with explicit .ts extensions so this module loads both from
 * Next (bundler resolution) and from `node --experimental-strip-types` (scripts/docx-selftest.ts).
 *
 * The input may come from the browser and `isDossier` only checks the outer shape, so
 * every field is normalised defensively before rendering: the builder never throws on
 * missing arrays, unknown enum values, non-finite numbers or XML-illegal characters.
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  HeightRule,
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
} from "docx";
import { AGENTS, isAgentId, type AgentId } from "./agents.ts";
import {
  RISK_LABEL,
  ROLE_LABEL,
  VERDICT_LABEL,
  type AiActRole,
  type Dossier,
  type DossierSection,
  type Finding,
  type FindingStatus,
  type Gap,
  type GapSeverity,
  type RiskClass,
  type RoadmapPhase,
  type Verdict,
} from "./dossier.ts";

/* ------------------------------------------------------------------------------------------------
 * Brand charter
 * --------------------------------------------------------------------------------------------- */

const FONT = "Montserrat";
const FALLBACK_FONT = "Arial";

const C = {
  text: "3C3C3A",
  muted: "6E6E6C",
  poppy: "F8485E",
  grey: "EFEEEE",
  rose: "FDDADE",
  beige: "EFEADC",
  rule: "D9D8D6",
  white: "FFFFFF",
  green: "5AB891",
  amber: "FCC354",
} as const;

const VERDICT_STYLE: Record<Verdict, { fill: string; text: string }> = {
  GO: { fill: C.green, text: C.white },
  GO_SOUS_CONDITIONS: { fill: C.amber, text: C.text },
  NO_GO: { fill: C.poppy, text: C.white },
};

const STATUS_STYLE: Record<FindingStatus, { label: string; fill: string; text: string }> = {
  conforme: { label: "Conforme", fill: "DDF1E8", text: "1F6B4A" },
  ecart: { label: "Écart", fill: C.rose, text: "B3192E" },
  a_verifier: { label: "À vérifier", fill: "FEEDC6", text: "7A5200" },
};

const SEVERITY_STYLE: Record<GapSeverity, { label: string; fill: string; text: string; rank: number }> = {
  bloquant: { label: "Bloquant", fill: C.poppy, text: C.white, rank: 0 },
  majeur: { label: "Majeur", fill: C.amber, text: C.text, rank: 1 },
  mineur: { label: "Mineur", fill: C.grey, text: C.text, rank: 2 },
};

/** A4 portrait, 2 cm margins, all in twips (1 cm = 567 twips). */
const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const MARGIN = 1134;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN; // 9638

/** Font sizes in half-points. */
const SIZE = { body: 20, table: 17, small: 15, footer: 14 } as const;

const NUM_BULLETS = "aic-bullets";
const NUM_CONDITIONS = "aic-conditions";

/* ------------------------------------------------------------------------------------------------
 * Normalisation (never trust the input)
 * --------------------------------------------------------------------------------------------- */

// Characters that are illegal in XML 1.0 (everything below 0x20 except tab, LF, CR) plus lone surrogates.
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function text(value: unknown, max = 8000): string {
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
const STATUSES = Object.keys(STATUS_STYLE) as FindingStatus[];
const SEVERITIES = Object.keys(SEVERITY_STYLE) as GapSeverity[];

function agentOf(value: unknown): AgentId {
  return isAgentId(value) ? value : "coordinator";
}

function normalise(input: Dossier): Dossier {
  const d = record(input);
  const cost = record(d.costEstimate);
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
            status: oneOf(r.status, STATUSES, "a_verifier"),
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
        severity: oneOf(r.severity, SEVERITIES, "majeur"),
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
  };
}

/* ------------------------------------------------------------------------------------------------
 * French formatting
 * --------------------------------------------------------------------------------------------- */

const NBSP = " ";

/** fr-FR grouping uses U+202F (narrow no-break space), which some fonts lack: use a regular NBSP. */
function frNumber(value: number, maxFractionDigits = 0): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: maxFractionDigits })
    .format(value)
    .replace(/[  \s]/g, NBSP);
}

function frEuro(value: number): string {
  return `${frNumber(Math.round(value))}${NBSP}€`;
}

function frDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  }).format(date);
}

/* ------------------------------------------------------------------------------------------------
 * Primitives
 * --------------------------------------------------------------------------------------------- */

type RunStyle = Omit<IRunOptions, "text" | "children" | "break">;

/** Splits on line breaks so multi-line model output keeps its shape in Word. */
function runs(value: string, style: RunStyle = {}): TextRun[] {
  const lines = value.split("\n");
  return lines.map((line, i) => new TextRun({ ...style, text: line, break: i > 0 ? 1 : undefined }));
}

function para(value: string, style: RunStyle = {}, opts: { after?: number; before?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; keepNext?: boolean } = {}): Paragraph {
  return new Paragraph({
    children: runs(value, style),
    spacing: { after: opts.after ?? 120, before: opts.before ?? 0 },
    alignment: opts.align,
    keepNext: opts.keepNext,
  });
}

function placeholder(message: string): Paragraph {
  return para(message, { italics: true, color: C.muted }, { after: 160 });
}

function heading1(label: string): Paragraph {
  return new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(label)], keepNext: true });
}

function heading2(label: string, sub?: string): Paragraph {
  const children = [new TextRun(label)];
  if (sub) children.push(new TextRun({ text: `  ·  ${sub}`, bold: false, color: C.muted, size: SIZE.small }));
  return new Paragraph({ heading: HeadingLevel.HEADING_2, children, keepNext: true });
}

function bullet(value: string, level = 0): Paragraph {
  return new Paragraph({
    children: runs(value),
    numbering: { reference: NUM_BULLETS, level },
    spacing: { after: 80 },
  });
}

const RULE: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: C.rule };
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "auto" };
const NO_BORDERS: ITableCellBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };

interface CellOpts {
  width: number;
  fill?: string;
  columnSpan?: number;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  borders?: ITableCellBorders;
  margins?: number;
}

function cell(children: Paragraph[], o: CellOpts): TableCell {
  const m = o.margins ?? 90;
  return new TableCell({
    children: children.length ? children : [new Paragraph({ children: [] })],
    width: { size: o.width, type: WidthType.DXA },
    columnSpan: o.columnSpan,
    shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined,
    verticalAlign: VerticalAlignTable.TOP,
    margins: { top: m, bottom: m, left: 110, right: 110 },
    borders: o.borders,
  });
}

/** Small table-sized paragraph(s). */
function cellText(value: string, style: RunStyle = {}, align?: (typeof AlignmentType)[keyof typeof AlignmentType]): Paragraph {
  return new Paragraph({
    children: runs(value || "—", { size: SIZE.table, ...style }),
    alignment: align,
    spacing: { after: 0 },
  });
}

function chip(label: string, fill: string, color: string, width: number): TableCell {
  return cell([cellText(label, { bold: true, color, size: SIZE.small }, AlignmentType.CENTER)], { width, fill });
}

function headerRow(labels: string[], widths: number[]): TableRow {
  return new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: labels.map((label, i) =>
      cell([cellText(label, { bold: true, color: C.white, size: SIZE.small })], { width: widths[i], fill: C.text }),
    ),
  });
}

function grid(rows: TableRow[], widths: number[]): Table {
  return new Table({
    rows,
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: RULE, bottom: RULE, left: RULE, right: RULE, insideHorizontal: RULE, insideVertical: RULE },
  });
}

/** Proportional widths that add up exactly to the content width. */
function cols(...weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / total) * CONTENT_WIDTH));
  widths[widths.length - 1] += CONTENT_WIDTH - widths.reduce((a, b) => a + b, 0);
  return widths;
}

function spacer(after = 200): Paragraph {
  return new Paragraph({ children: [], spacing: { after } });
}

function agentName(id: AgentId): string {
  return AGENTS[id]?.name ?? id;
}

/* ------------------------------------------------------------------------------------------------
 * Blocks
 * --------------------------------------------------------------------------------------------- */

function coverBlock(d: Dossier, brandName: string, generatedAt: Date): (Paragraph | Table)[] {
  const verdict = VERDICT_STYLE[d.verdict];
  const banner = grid(
    [
      new TableRow({
        cantSplit: true,
        children: [
          cell(
            [
              para("VERDICT", { bold: true, color: verdict.text, size: SIZE.small, characterSpacing: 40 }, { after: 40 }),
              para(VERDICT_LABEL[d.verdict], { bold: true, color: verdict.text, size: 52 }, { after: 80 }),
              new Paragraph({
                spacing: { after: 0 },
                children: [
                  new TextRun({ text: "Classe de risque AI Act : ", color: verdict.text, size: SIZE.body }),
                  new TextRun({ text: RISK_LABEL[d.riskClass], bold: true, color: verdict.text, size: SIZE.body }),
                  new TextRun({ text: "   ·   Rôle : ", color: verdict.text, size: SIZE.body }),
                  new TextRun({ text: ROLE_LABEL[d.role], bold: true, color: verdict.text, size: SIZE.body }),
                ],
              }),
            ],
            { width: CONTENT_WIDTH, fill: verdict.fill, borders: NO_BORDERS, margins: 260 },
          ),
        ],
      }),
    ],
    [CONTENT_WIDTH],
  );

  const blocking = d.gaps.filter((g) => g.severity === "bloquant").length;
  const effort = d.roadmap.reduce((a, p) => a + p.effortDays, 0);
  const kpiWidths = cols(1, 1, 1, 1);
  const kpi = (value: string, label: string, w: number) =>
    cell(
      [
        para(value, { bold: true, color: C.poppy, size: 36 }, { after: 20 }),
        para(label, { color: C.text, size: SIZE.small }, { after: 0 }),
      ],
      { width: w, fill: C.beige, borders: { top: NONE, bottom: NONE, left: NONE, right: { style: BorderStyle.SINGLE, size: 12, color: C.white } }, margins: 160 },
    );
  const kpis = grid(
    [
      new TableRow({
        cantSplit: true,
        children: [
          kpi(frNumber(blocking), blocking > 1 ? "écarts bloquants" : "écart bloquant", kpiWidths[0]),
          kpi(frNumber(d.gaps.length), d.gaps.length > 1 ? "écarts identifiés" : "écart identifié", kpiWidths[1]),
          kpi(`${frNumber(effort, 1)}${NBSP}j-h`, "charge de mise en conformité", kpiWidths[2]),
          kpi(frEuro(d.costEstimate.buildEur), "budget build estimé", kpiWidths[3]),
        ],
      }),
    ],
    kpiWidths,
  );

  return [
    new Paragraph({ spacing: { before: 1400, after: 0 }, children: [] }),
    new Paragraph({
      spacing: { after: 160 },
      border: { left: { style: BorderStyle.SINGLE, size: 36, color: C.poppy, space: 10 } },
      children: [new TextRun({ text: "Dossier de décision IA", smallCaps: true, bold: true, color: C.poppy, size: 26, characterSpacing: 30 })],
    }),
    para(d.projectName, { bold: true, size: 60, color: C.text }, { after: 120 }),
    para(d.organisation || "Organisation non précisée", { size: 28, color: C.text }, { after: 60 }),
    para(frDate(generatedAt), { size: SIZE.body, color: C.muted }, { after: 600 }),
    banner,
    spacer(240),
    kpis,
    spacer(600),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({ text: "Préparé par l'essaim AI Clearance — ", color: C.text, size: SIZE.body }),
        new TextRun({ text: brandName, bold: true, color: C.text, size: SIZE.body }),
      ],
    }),
    para(
      "Six agents Claude spécialisés (coordination, AI Act, RGPD, cybersécurité, cloud, contre-expertise) ont instruit ce dossier. Il constitue une aide à la décision : il doit être relu, amendé si nécessaire et validé par les experts humains désignés en section 9.",
      { size: SIZE.small, color: C.muted },
      { after: 0 },
    ),
  ];
}

function synthesisBlock(d: Dossier): Paragraph[] {
  if (!d.executiveSummary.length) return [placeholder("Aucune synthèse n'a été produite.")];
  return d.executiveSummary.map((s) => bullet(s));
}

function verdictBlock(d: Dossier): (Paragraph | Table)[] {
  const v = VERDICT_STYLE[d.verdict];
  const w = cols(1, 3);
  const summary = grid(
    [
      new TableRow({
        cantSplit: true,
        children: [
          chip(VERDICT_LABEL[d.verdict], v.fill, v.text, w[0]),
          cell(
            [
              cellText(`Classe de risque : ${RISK_LABEL[d.riskClass]}`, { bold: true }),
              cellText(`Rôle au sens de l'AI Act : ${ROLE_LABEL[d.role]}`),
            ],
            { width: w[1], fill: C.grey },
          ),
        ],
      }),
    ],
    w,
  );
  return [
    summary,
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

function sectionsBlock(d: Dossier): (Paragraph | Table)[] {
  if (!d.sections.length) return [placeholder("Aucune analyse par expertise n'a été produite.")];
  const out: (Paragraph | Table)[] = [];
  const w = cols(2.2, 4.4, 2, 1.4);
  d.sections.forEach((s, i) => {
    const profile = AGENTS[s.agent];
    out.push(heading2(`4.${i + 1}  ${agentName(s.agent)}${s.title ? ` — ${s.title}` : ""}`, profile?.role));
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
                cell([cellText(f.label, { bold: true })], { width: w[0] }),
                cell([cellText(f.detail)], { width: w[1] }),
                cell([cellText(f.reference, { color: C.muted })], { width: w[2] }),
                chip(st.label, st.fill, st.text, w[3]),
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

function gapsBlock(d: Dossier): (Paragraph | Table)[] {
  if (!d.gaps.length) return [placeholder("Aucun écart identifié.")];
  const sorted = d.gaps
    .map((g, i) => ({ g, i }))
    .sort((a, b) => SEVERITY_STYLE[a.g.severity].rank - SEVERITY_STYLE[b.g.severity].rank || a.i - b.i)
    .map(({ g }) => g);
  const w = cols(0.8, 4.6, 1.4, 1.8, 1.9);
  const counts = SEVERITIES.map((s) => {
    const n = d.gaps.filter((g) => g.severity === s).length;
    return `${n} ${SEVERITY_STYLE[s].label.toLowerCase()}${n > 1 ? "s" : ""}`;
  }).join(" · ");
  return [
    para(`${d.gaps.length} écart${d.gaps.length > 1 ? "s" : ""} : ${counts}.`, { color: C.muted }),
    grid(
      [
        headerRow(["ID", "Écart", "Sévérité", "Responsable", "Référence"], w),
        ...sorted.map((g, i) => {
          const sev = SEVERITY_STYLE[g.severity];
          return new TableRow({
            cantSplit: true,
            children: [
              cell([cellText(g.id || `E${i + 1}`, { bold: true })], { width: w[0] }),
              cell(
                [cellText(g.title, { bold: true }), ...(g.detail ? [cellText(g.detail)] : [])],
                { width: w[1] },
              ),
              chip(sev.label, sev.fill, sev.text, w[2]),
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

function challengesBlock(d: Dossier): (Paragraph | Table)[] {
  if (!d.challengesResolved.length) return [placeholder("La contre-expertise n'a soulevé aucune objection.")];
  const w = cols(1, 1);
  return [
    para(
      `L'${agentName("auditor").toLowerCase()} a relu les conclusions des spécialistes et contesté les points ci-dessous ; chaque contestation a été instruite avant la synthèse.`,
      { color: C.muted },
    ),
    grid(
      [
        headerRow(["Contestation de l'auditeur", "Résolution retenue"], w),
        ...d.challengesResolved.map(
          (c) =>
            new TableRow({
              cantSplit: true,
              children: [
                cell([cellText(c.challenge)], { width: w[0], fill: C.rose }),
                cell([cellText(c.resolution)], { width: w[1] }),
              ],
            }),
        ),
      ],
      w,
    ),
  ];
}

function roadmapBlock(d: Dossier): (Paragraph | Table)[] {
  if (!d.roadmap.length) return [placeholder("Aucune feuille de route n'a été proposée.")];
  const w = cols(2, 1.5, 5, 1.3);
  const total = d.roadmap.reduce((a, p) => a + p.effortDays, 0);
  return [
    grid(
      [
        headerRow(["Phase", "Horizon", "Actions", "Charge (j-h)"], w),
        ...d.roadmap.map(
          (p) =>
            new TableRow({
              cantSplit: true,
              children: [
                cell([cellText(p.phase, { bold: true })], { width: w[0] }),
                cell([cellText(p.horizon)], { width: w[1] }),
                cell(
                  p.actions.length
                    ? p.actions.map(
                        (a) =>
                          new Paragraph({
                            children: runs(a, { size: SIZE.table }),
                            numbering: { reference: NUM_BULLETS, level: 1 },
                            spacing: { after: 20 },
                          }),
                      )
                    : [cellText("—")],
                  { width: w[2] },
                ),
                cell([cellText(frNumber(p.effortDays, 1), { bold: true }, AlignmentType.RIGHT)], { width: w[3] }),
              ],
            }),
        ),
        new TableRow({
          cantSplit: true,
          children: [
            cell([cellText("Total", { bold: true })], { width: w[0] + w[1] + w[2], columnSpan: 3, fill: C.beige }),
            cell([cellText(frNumber(total, 1), { bold: true, color: C.poppy }, AlignmentType.RIGHT)], {
              width: w[3],
              fill: C.beige,
            }),
          ],
        }),
      ],
      w,
    ),
  ];
}

function budgetBlock(d: Dossier): (Paragraph | Table)[] {
  const { buildEur, runEurPerMonth, assumptions } = d.costEstimate;
  const w = cols(1, 1, 1);
  const figure = (value: string, label: string, width: number) =>
    cell(
      [
        para(value, { bold: true, color: C.poppy, size: 36 }, { after: 20 }),
        para(label, { size: SIZE.small }, { after: 0 }),
      ],
      { width, fill: C.beige, margins: 180 },
    );
  return [
    grid(
      [
        new TableRow({
          cantSplit: true,
          children: [
            figure(frEuro(buildEur), "Build — investissement initial", w[0]),
            figure(`${frEuro(runEurPerMonth)}${NBSP}/${NBSP}mois`, "Run — coût récurrent", w[1]),
            figure(frEuro(buildEur + 12 * runEurPerMonth), "Première année (build + 12 mois de run)", w[2]),
          ],
        }),
      ],
      w,
    ),
    spacer(160),
    para("Hypothèses", { bold: true }, { after: 60, keepNext: true }),
    assumptions ? para(assumptions) : placeholder("Hypothèses non renseignées."),
    para("Montants hors taxes, ordre de grandeur à affiner lors du cadrage.", { size: SIZE.small, color: C.muted, italics: true }),
  ];
}

function signOffBlock(d: Dossier): (Paragraph | Table)[] {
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
                cell([cellText(p || " ", { bold: Boolean(p) })], { width: w[0] }),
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
    para("Avertissement", { bold: true, size: SIZE.small }, { after: 40, keepNext: true }),
    para(
      "Ce dossier a été généré par une équipe d'agents d'IA et ne constitue pas un avis juridique. Les références réglementaires (Règlement (UE) 2024/1689, RGPD, DORA, NIS2) et le calendrier d'application de l'AI Act — susceptible d'évoluer, notamment avec la proposition « Digital Omnibus » — doivent être vérifiés au regard des textes en vigueur à la date de la décision.",
      { size: SIZE.small, color: C.muted },
    ),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * Document
 * --------------------------------------------------------------------------------------------- */

export interface DossierDocxOptions {
  /** Shown on the cover ("Préparé par l'essaim AI Clearance — <brandName>"). */
  brandName?: string;
  /** Date printed on the cover. Defaults to now. */
  generatedAt?: Date;
}

export async function buildDossierDocx(dossier: Dossier, opts: DossierDocxOptions = {}): Promise<Buffer> {
  const d = normalise(dossier);
  const brandName = text(opts.brandName, 120) || "Devoteam";
  const generatedAt = opts.generatedAt && !Number.isNaN(opts.generatedAt.getTime()) ? opts.generatedAt : new Date();

  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: C.rule, space: 6 } },
        children: [
          new TextRun({
            text: "AI Clearance — dossier généré par une équipe d'agents Claude, à valider par des experts humains · page ",
            size: SIZE.footer,
            color: C.muted,
          }),
          new TextRun({ children: [PageNumber.CURRENT], size: SIZE.footer, color: C.muted }),
          new TextRun({ text: " / ", size: SIZE.footer, color: C.muted }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], size: SIZE.footer, color: C.muted }),
        ],
      }),
    ],
  });

  const header = new Header({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH }],
        border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.rule, space: 6 } },
        children: [
          new TextRun({ text: d.projectName, bold: true, size: SIZE.small, color: C.text }),
          new TextRun({ text: `\t${d.organisation ? `${d.organisation} · ` : ""}Dossier de décision IA`, size: SIZE.small, color: C.muted }),
        ],
      }),
    ],
  });

  const body: (Paragraph | Table)[] = [
    heading1("1. Synthèse"),
    ...synthesisBlock(d),
    heading1("2. Verdict et justification"),
    ...verdictBlock(d),
    heading1("3. Conditions de mise en production"),
    ...conditionsBlock(d),
    heading1("4. Analyse par expertise"),
    ...sectionsBlock(d),
    heading1("5. Écarts identifiés"),
    ...gapsBlock(d),
    heading1("6. Contre-expertise"),
    ...challengesBlock(d),
    heading1("7. Feuille de route"),
    ...roadmapBlock(d),
    heading1("8. Estimation budgétaire"),
    ...budgetBlock(d),
    heading1("9. Validation humaine"),
    ...signOffBlock(d),
  ];

  const doc = new Document({
    title: `Dossier de décision IA — ${d.projectName}`,
    subject: "Dossier go / no-go — AI Act, RGPD, DORA / NIS2, souveraineté cloud",
    creator: `AI Clearance — ${brandName}`,
    description: "Dossier généré par une équipe d'agents Claude, à valider par des experts humains.",
    keywords: "AI Act; RGPD; DORA; NIS2; gouvernance IA",
    features: { updateFields: false },
    styles: {
      default: {
        document: {
          run: { font: FONT, size: SIZE.body, color: C.text },
          paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } },
        },
        heading1: {
          run: { font: FONT, size: 30, bold: true, color: C.text },
          paragraph: {
            spacing: { before: 420, after: 180 },
            keepNext: true,
            border: { left: { style: BorderStyle.SINGLE, size: 36, color: C.poppy, space: 10 } },
          },
        },
        heading2: {
          run: { font: FONT, size: 22, bold: true, color: C.text },
          paragraph: { spacing: { before: 280, after: 100 }, keepNext: true },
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
              style: { run: { color: C.poppy, bold: true }, paragraph: { indent: { left: 440, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN, header: 567, footer: 567 },
          },
          titlePage: true,
        },
        headers: { default: header, first: new Header({ children: [new Paragraph({ children: [] })] }) },
        footers: { default: footer, first: footer },
        children: coverBlock(d, brandName, generatedAt),
      },
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN, header: 567, footer: 567 },
          },
        },
        headers: { default: header },
        footers: { default: footer },
        children: body,
      },
    ],
  });

  return Packer.toBuffer(doc, false, [{ path: "word/fontTable.xml", data: FONT_TABLE_XML }]);
}

/**
 * Word has no CSS-like font stack. The closest equivalent is the font table: declaring
 * Montserrat as a swiss / variable-pitch family with `w:altName="Arial"` makes Word substitute
 * Arial when Montserrat is not installed (LibreOffice also honours the family hint).
 * docx v9 writes an empty font table unless fonts are embedded, so we replace that part
 * through Packer's documented `overrides` parameter.
 */
const FONT_TABLE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:font w:name="${FONT}"><w:altName w:val="${FALLBACK_FONT}"/><w:charset w:val="00"/>` +
  '<w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>' +
  `<w:font w:name="${FALLBACK_FONT}"><w:panose1 w:val="020B0604020202020204"/><w:charset w:val="00"/>` +
  '<w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>' +
  "</w:fonts>";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** "Dossier-<ProjectName-slug>-<YYYY-MM-DD>.docx" (date in Europe/Paris). */
export function dossierFileName(projectName: string, date: Date = new Date()): string {
  const slug =
    text(projectName, 300)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "projet";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `Dossier-${slug}-${get("year")}-${get("month")}-${get("day")}.docx`;
}
