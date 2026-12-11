"use client";

/**
 * The agent constellation, laid out on a grid of rows and reserved LANES so that nothing overlaps:
 *
 *   row 1   ·            Coordinateur              ·
 *   lane 1  [label]   [label]   [label]   [label]          <- coordinator <-> specialists
 *   row 2   AI Act    RGPD      Cyber     Cloud
 *   lane 2  [label]   [label]   [label]   [label]          <- specialists <-> auditor / senior
 *   row 3   Senior        Auditeur·rice          Messager
 *
 * Edges are SVG curves measured from the real container size (ResizeObserver). Every handoff sends a
 * pulse along its edge (brief = target colour, report = grey, challenge = red dashed, revision = green,
 * escalation = senior colour dashed); its label lives only in the lane cell of the specialist's column,
 * so labels never cover a card. Edges without a lane cell (coordinator <-> auditor) are narrated by the
 * ticker. The senior partner joins row 3 on escalation; the messenger posts to #comite-ia.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AGENTS, SPECIALISTS, type AgentId } from "@/lib/agents";
import { stripMarkdown } from "@/lib/markdown";
import type { AgentState, HandoffEntry, NotifyEntry, RunState } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AGENT_ICON, AgentDot, StatusPill, STATUS_LABEL, tint } from "./ui";
import { frTypo } from "@/lib/typo";

export { AGENT_ICON };

type EdgeKind = HandoffEntry["kind"];

const KIND_LABEL: Record<EdgeKind, string> = {
  brief: "Brief",
  report: "Rapport",
  challenge: "Contestation",
  revision: "Révision",
  escalation: "Escalade",
};

const PULSE_MS = 1_150;
const LIFE_MS = 2_600;
const EXCERPT_CHARS = 170;
const LANE_H = 54;

interface Size {
  w: number;
  h: number;
}
interface Point {
  x: number;
  y: number;
}
interface Box extends Point {
  hw: number;
  hh: number;
}

function kindColor(kind: EdgeKind, to: AgentId): string {
  switch (kind) {
    case "brief":
      return AGENTS[to].color;
    case "report":
      return "#9B9B98";
    case "challenge":
      return "#F8485E";
    case "revision":
      return "#5AB891";
    case "escalation":
      return AGENTS.senior.color;
  }
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

interface Geometry {
  boxes: Record<AgentId, Box>;
  twoRows: boolean;
  /** Lane bands (y centre) and the four column centres, for the labels. Absent on two rows. */
  lanes?: { y1: number; y2: number; columns: number[]; columnW: number };
}

/** Card geometry for a given container size. */
function layout(size: Size): Geometry {
  const { w, h } = size;
  const boxes = {} as Record<AgentId, Box>;
  // Below ~160 px per column, the specialists are laid out on two rows and the lanes are dropped.
  const twoRows = w / 4 - 12 < 160;
  if (twoRows) {
    const gap = 10;
    const ch = Math.max(118, Math.min(200, Math.floor((h - 3 * gap) / 4)));
    const cw = Math.round(Math.min(252, w / 2 - 12));
    const leadW = Math.round(Math.min(360, w * 0.56));
    const rowY = (r: number) => r * (ch + gap) + ch / 2;
    boxes.coordinator = { x: w / 2, y: rowY(0), hw: leadW / 2, hh: ch / 2 };
    SPECIALISTS.forEach((id, i) => {
      boxes[id] = { x: (w * (2 * (i % 2) + 1)) / 4, y: rowY(i < 2 ? 1 : 2), hw: cw / 2, hh: ch / 2 };
    });
    const sideW = Math.round(Math.min(200, w * 0.26));
    const auditorW = Math.round(Math.min(320, w - 2 * sideW - 24));
    boxes.auditor = { x: w / 2, y: rowY(3), hw: auditorW / 2, hh: ch / 2 };
    boxes.senior = { x: sideW / 2, y: rowY(3), hw: sideW / 2, hh: ch / 2 };
    boxes.messenger = { x: w - sideW / 2, y: rowY(3), hw: sideW / 2, hh: ch / 2 };
    return { boxes, twoRows };
  }
  const ch = Math.max(132, Math.min(236, Math.floor((h - 2 * LANE_H) / 3)));
  const lane = Math.max(LANE_H, (h - 3 * ch) / 2);
  const cw = Math.round(Math.min(252, w / 4 - 12));
  const leadW = Math.round(Math.min(380, cw * 1.6));
  const columnW = w / 4;
  const columns = [0, 1, 2, 3].map((i) => columnW * i + columnW / 2);
  const row = [ch / 2, ch + lane + ch / 2, 2 * ch + 2 * lane + ch / 2];
  boxes.coordinator = { x: w / 2, y: row[0], hw: leadW / 2, hh: ch / 2 };
  SPECIALISTS.forEach((id, i) => {
    boxes[id] = { x: columns[i], y: row[1], hw: cw / 2, hh: ch / 2 };
  });
  boxes.auditor = { x: w / 2, y: row[2], hw: leadW / 2, hh: ch / 2 };
  boxes.senior = { x: columns[0], y: row[2], hw: cw / 2, hh: ch / 2 };
  boxes.messenger = { x: columns[3], y: row[2], hw: cw / 2, hh: ch / 2 };
  return {
    boxes,
    twoRows,
    lanes: { y1: ch + lane / 2, y2: 2 * ch + lane + lane / 2, columns, columnW },
  };
}

/** Where the segment from a box centre toward `toward` leaves the box (plus a small gap). */
function exitPoint(box: Box, toward: Point, gap = 6): Point {
  const dx = toward.x - box.x;
  const dy = toward.y - box.y;
  if (dx === 0 && dy === 0) return { x: box.x, y: box.y };
  const t = Math.min(dx !== 0 ? (box.hw + gap) / Math.abs(dx) : Infinity, dy !== 0 ? (box.hh + gap) / Math.abs(dy) : Infinity);
  return { x: box.x + dx * t, y: box.y + dy * t };
}

/** Quadratic curve between two boxes, bowing away from the constellation's vertical axis. */
function edgeBetween(from: Box, to: Box, centerX: number): string {
  const a = exitPoint(from, to);
  const b = exitPoint(to, from);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  const side = Math.sign(mx - centerX) || 1;
  if (Math.sign(nx) !== side && nx !== 0) {
    nx = -nx;
    ny = -ny;
  }
  const bow = Math.abs(mx - centerX) < 4 || Math.abs(dx) < 4 ? 0 : len * 0.1;
  const c = { x: mx + nx * bow, y: my + ny * bow };
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** Path a pulse follows. The senior has no direct edge to the coordinator: its report goes via the Juriste. */
function pulsePath(from: AgentId, to: AgentId, boxes: Record<AgentId, Box>, centerX: number): string | null {
  const a = boxes[from];
  const b = boxes[to];
  if (!a || !b || from === to) return null;
  const pair = [from, to].sort().join("|");
  if (pair === "coordinator|senior") {
    const via = boxes.aiact;
    return `${edgeBetween(a, via, centerX)} ${edgeBetween(via, b, centerX).replace(/^M/, "L")}`;
  }
  return edgeBetween(a, b, centerX);
}

const BASE_EDGES: [AgentId, AgentId][] = [
  ...SPECIALISTS.map((id) => ["coordinator", id] as [AgentId, AgentId]),
  ...SPECIALISTS.map((id) => [id, "auditor"] as [AgentId, AgentId]),
  ["coordinator", "auditor"],
];

const pairKey = (a: AgentId, b: AgentId) => [a, b].sort().join("|");

/** Lane cell (lane 1 or 2, column 0..3) of a handoff, or null when it has no label slot. */
function laneCell(h: HandoffEntry): { lane: 1 | 2; column: number } | null {
  const pair = new Set([h.from, h.to]);
  const specialist = SPECIALISTS.find((id) => pair.has(id));
  if (pair.has("senior")) return { lane: 2, column: 0 };
  if (!specialist) return null;
  const column = SPECIALISTS.indexOf(specialist);
  if (pair.has("coordinator")) return { lane: 1, column };
  if (pair.has("auditor")) return { lane: 2, column };
  return null;
}

// ---------------------------------------------------------------------------------------------

export function Constellation({
  run,
  onOpenAgent,
  onOpenChannel,
}: {
  run: RunState;
  onOpenAgent: (agent: AgentId) => void;
  /** Click on the messenger card: show the #comite-ia feed. */
  onOpenChannel?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Active pulses: every new handoff lives LIFE_MS on stage.
  const [active, setActive] = useState<HandoffEntry[]>([]);
  const lastSeen = useRef(0);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const fresh = run.handoffs.filter((h) => h.id > lastSeen.current);
    if (!fresh.length) {
      if (run.handoffs.length === 0) lastSeen.current = 0; // new run
      return;
    }
    lastSeen.current = fresh[fresh.length - 1].id;
    setActive((list) => [...list, ...fresh].slice(-12));
    for (const h of fresh) {
      const timer = window.setTimeout(() => {
        timers.current.delete(timer);
        setActive((list) => list.filter((x) => x.id !== h.id));
      }, LIFE_MS);
      timers.current.add(timer);
    }
  }, [run.handoffs]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending) window.clearTimeout(t);
      pending.clear();
    };
  }, []);

  const geometry = useMemo(() => (size.w > 0 ? layout(size) : null), [size]);
  const seniorJoined = run.roster.includes("senior") || run.escalations.length > 0;
  const messengerOn = run.roster.includes("messenger") || run.notifications.length > 0;
  const escalationEnabled = run.request?.options?.escalation !== false;

  const edges = useMemo(() => {
    const map = new Map<string, string>();
    if (!geometry) return map;
    const list: [AgentId, AgentId][] = seniorJoined ? [...BASE_EDGES, ["aiact", "senior"]] : BASE_EDGES;
    for (const [a, b] of list) map.set(pairKey(a, b), edgeBetween(geometry.boxes[a], geometry.boxes[b], size.w / 2));
    return map;
  }, [geometry, size.w, seniorJoined]);

  // Latest active handoff per edge drives the edge highlight.
  const activeByEdge = useMemo(() => {
    const map = new Map<string, HandoffEntry>();
    for (const h of active) map.set(pairKey(h.from, h.to), h);
    return map;
  }, [active]);

  // Latest active handoff per lane cell drives the label (one label per cell: no overlap possible).
  const labels = useMemo(() => {
    const map = new Map<string, { h: HandoffEntry; lane: 1 | 2; column: number }>();
    for (const h of active) {
      const cell = laneCell(h);
      if (cell) map.set(`${cell.lane}:${cell.column}`, { h, ...cell });
    }
    return [...map.values()];
  }, [active]);

  const auditorChallenges = useMemo(() => {
    const total = run.challenges.length;
    const open = run.challenges.filter((c) => !c.resolved).length;
    return { total, open };
  }, [run.challenges]);

  const briefs = useMemo(() => {
    const map = new Map<AgentId, string>();
    for (const b of run.plan?.briefs ?? []) map.set(b.agent, b.brief);
    const escalation = run.escalations.at(-1);
    if (escalation) map.set(escalation.to, escalation.reason);
    return map;
  }, [run.plan, run.escalations]);

  const cardIds: AgentId[] = ["coordinator", ...SPECIALISTS, "auditor"];

  return (
    <div ref={containerRef} className="relative h-full min-h-[480px] w-full" aria-label="Constellation des agents">
      {geometry && (
        <>
          <svg className="pointer-events-none absolute inset-0" width={size.w} height={size.h} aria-hidden="true">
            {[...edges.entries()].map(([key, d]) => {
              const hot = activeByEdge.get(key);
              const escalationEdge = key === pairKey("aiact", "senior");
              // While the senior partner works, the escalation edge is a solid Red Poppy line.
              const seniorLive = escalationEdge && (run.agents.senior?.status === "working" || run.agents.senior?.status === "revising");
              const color = seniorLive
                ? "#F8485E"
                : hot
                  ? kindColor(hot.kind, hot.to)
                  : escalationEdge
                    ? tint(AGENTS.senior.color, 0.7)
                    : "#E2E0E0";
              const dashed = !seniorLive && (hot?.kind === "challenge" || hot?.kind === "escalation" || escalationEdge);
              return (
                <path
                  key={key}
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={hot || seniorLive ? 2.5 : 1.5}
                  strokeDasharray={dashed ? "7 5" : undefined}
                  strokeLinecap="round"
                  data-testid={escalationEdge ? "escalation-edge" : undefined}
                  className={dashed && hot && !reducedMotion ? "edge-challenge-live" : undefined}
                  style={{ transition: "stroke 300ms ease, stroke-width 300ms ease" }}
                />
              );
            })}
            {!reducedMotion &&
              active.map((h) => {
                const path = pulsePath(h.from, h.to, geometry.boxes, size.w / 2);
                if (!path) return null;
                return <Pulse key={h.id} path={path} color={kindColor(h.kind, h.to)} />;
              })}
          </svg>

          {/* Lane labels: one cell per (lane, column), between two card rows — never over a card. */}
          {geometry.lanes
            ? labels.map(({ h, lane, column }) => {
                const lanes = geometry.lanes!;
                const color = kindColor(h.kind, h.to);
                const width = lanes.columnW - 10;
                return (
                  <div
                    key={h.id}
                    className="edge-label pointer-events-none absolute z-20 rounded-[8px] bg-white px-2.5 py-1"
                    style={{
                      left: lanes.columns[column],
                      top: lane === 1 ? lanes.y1 : lanes.y2,
                      width,
                      boxShadow: `inset 0 0 0 1.5px ${tint(color, 0.75)}`,
                    }}
                  >
                    <span className="flex items-center gap-1.5 truncate text-[10.5px] font-medium tracking-wide text-ink-soft uppercase">
                      <span aria-hidden="true" className="inline-block size-1.5 shrink-0 rounded-full" style={{ background: color }} />
                      <span className="truncate">
                        {KIND_LABEL[h.kind]} · {AGENTS[h.from].monogram} → {AGENTS[h.to].monogram}
                      </span>
                    </span>
                    <span className="block truncate text-[12px] leading-snug text-ink">{frTypo(h.label)}</span>
                  </div>
                );
              })
            : null}

          {cardIds.map((id) => {
            const box = geometry.boxes[id];
            const agent = run.agents[id];
            if (!box || !agent) return null;
            return (
              <Slot key={id} box={box}>
                <AgentCard
                  agent={agent}
                  brief={briefs.get(id)}
                  lead={id === "coordinator" || id === "auditor"}
                  narrow={box.hw * 2 < 190}
                  contestOpen={id === "auditor" ? auditorChallenges.open : 0}
                  contestTotal={id === "auditor" ? auditorChallenges.total : 0}
                  onOpen={onOpenAgent}
                />
              </Slot>
            );
          })}

          <Slot box={geometry.boxes.senior}>
            {seniorJoined ? (
              <div className="h-full animate-pop" data-testid="senior-card">
                <AgentCard
                  agent={run.agents.senior}
                  brief={briefs.get("senior")}
                  lead={false}
                  narrow={geometry.boxes.senior.hw * 2 < 190}
                  contestOpen={0}
                  contestTotal={0}
                  onOpen={onOpenAgent}
                />
              </div>
            ) : escalationEnabled ? (
              <GhostCard agent="senior" hint="Rejoint l'essaim si la qualification est à haut risque (escalade)." />
            ) : null}
          </Slot>

          {run.escalations.length ? <EscalationStrip key={run.escalations.length} entry={run.escalations.at(-1)!} /> : null}

          {messengerOn ? (
            <Slot box={geometry.boxes.messenger}>
              <MessengerCard agent={run.agents.messenger} notifications={run.notifications} onOpen={onOpenChannel} />
            </Slot>
          ) : null}
        </>
      )}
    </div>
  );
}

const ESCALATION_STRIP_MS = 5_000;

/** S8 — a 5 s strip announcing the escalation, readable from the back of the room. */
function EscalationStrip({ entry }: { entry: { from: AgentId; to: AgentId; reason: string } }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), ESCALATION_STRIP_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  const to = entry.to === "senior" ? "Associé·e senior" : AGENTS[entry.to].name;
  return (
    <div
      data-testid="escalation-strip"
      role="status"
      className="pointer-events-none absolute top-2 left-1/2 z-20 w-[min(640px,92%)] -translate-x-1/2 animate-pop rounded-[8px] bg-mist px-5 py-3"
    >
      <p className="text-[11px] font-medium tracking-[0.14em] text-poppy uppercase">Escalade</p>
      <p className="mt-0.5 text-[20px] leading-tight font-medium text-ink 2xl:text-[24px]">
        {frTypo(`${AGENTS[entry.from].name} → ${to} : qualification confiée pour avis`)}
      </p>
    </div>
  );
}

function Slot({ box, children }: { box: Box; children: React.ReactNode }) {
  return (
    <div className="absolute z-10" style={{ left: box.x - box.hw, top: box.y - box.hh, width: box.hw * 2, height: box.hh * 2 }}>
      {children}
    </div>
  );
}

function Pulse({ path, color }: { path: string; color: string }) {
  const groupRef = useRef<SVGGElement>(null);
  // Layout effect: start before paint, so the dot never flashes at the SVG origin.
  useLayoutEffect(() => {
    // SMIL animations inserted after page load must be started explicitly (begin="indefinite").
    const animations = groupRef.current?.querySelectorAll<SVGAnimationElement>("animate, animateMotion") ?? [];
    for (const animation of animations) {
      try {
        animation.beginElement();
      } catch {
        // No SMIL support: the edge highlight and the label still convey the handoff.
      }
    }
  }, []);
  const motion = {
    path,
    dur: `${PULSE_MS}ms`,
    begin: "indefinite",
    fill: "freeze" as const,
    calcMode: "spline" as const,
    keyPoints: "0;1",
    keyTimes: "0;1",
    keySplines: "0.4 0 0.2 1",
  };
  return (
    <g ref={groupRef}>
      <circle r={6} fill={color}>
        <animateMotion {...motion} />
        <animate attributeName="opacity" values="1;1;0" keyTimes="0;0.85;1" dur={`${LIFE_MS}ms`} begin="indefinite" fill="freeze" />
      </circle>
    </g>
  );
}

// ---------------------------------------------------------------------------------------------

function excerptOf(text: string): string {
  const flat = frTypo(stripMarkdown(text).replace(/\s+/g, " ").trim());
  if (flat.length <= EXCERPT_CHARS) return flat;
  const cut = flat.slice(-EXCERPT_CHARS);
  const space = cut.indexOf(" ");
  return `…${space > 0 && space < 30 ? cut.slice(space + 1) : cut}`;
}

const IDLE_HINT: Record<AgentId, string> = {
  coordinator: "Prêt·e à lire la fiche projet.",
  aiact: "Attend le brief du coordinateur.",
  privacy: "Attend le brief du coordinateur.",
  security: "Attend le brief du coordinateur.",
  cloud: "Attend le brief du coordinateur.",
  auditor: "Interviendra quand les quatre rapports seront remis.",
  senior: "Rejoint l'essaim en cas d'escalade.",
  messenger: "Publie l'avancement dans #comite-ia.",
};

/** Card surface per state: Light Grey tile at rest, white with a Red Poppy outline when active. */
function cardSurface(agent: AgentState, contesting: boolean): { bg: string; ring: string } {
  const live = agent.status === "working" || agent.status === "revising";
  if (agent.status === "challenged" || contesting) return { bg: "#FDDADE", ring: "#F8485E" };
  if (live) return { bg: "#FFFFFF", ring: "#3C3C3A" };
  if (agent.status === "briefed") return { bg: "#FFFFFF", ring: "#E2E0E0" };
  return { bg: "#EFEEEE", ring: "transparent" };
}

const AgentCard = memo(function AgentCard({
  agent,
  brief,
  lead,
  narrow,
  contestOpen,
  contestTotal,
  onOpen,
}: {
  agent: AgentState;
  brief?: string;
  lead: boolean;
  narrow: boolean;
  /** Auditor only: contestations still open / emitted in total. */
  contestOpen: number;
  contestTotal: number;
  onOpen: (agent: AgentId) => void;
}) {
  const profile = AGENTS[agent.id];
  const live = agent.status === "working" || agent.status === "revising";
  const challenged = agent.status === "challenged";
  const excerpt = agent.text ? excerptOf(agent.text) : "";
  const placeholder =
    agent.status === "idle" ? IDLE_HINT[agent.id] : brief ? `Brief : ${brief}` : live ? "Analyse en cours…" : IDLE_HINT[agent.id];
  const contesting = contestOpen > 0;
  const statusLabel =
    agent.id === "coordinator" && agent.status === "waiting"
      ? agent.note || "Attend les rapports"
      : contesting
        ? `Conteste ${contestOpen} conclusion${contestOpen > 1 ? "s" : ""}`
        : contestTotal > 0
          ? `Contre-expertise close · ${contestTotal}/${contestTotal}`
          : undefined;
  const surface = cardSurface(agent, contesting);
  const voice = agent.skills.find((s) => /voix/i.test(s));

  return (
    <button
      type="button"
      onClick={() => onOpen(agent.id)}
      data-agent={agent.id}
      data-status={agent.status}
      aria-label={`${profile.name}, ${statusLabel ?? STATUS_LABEL[agent.status]}. Ouvrir l'analyse complète.`}
      className={`relative flex h-full w-full flex-col rounded-[8px] p-3 text-left transition-colors duration-300 hover:brightness-[0.98] ${
        challenged ? "flash-ring" : ""
      }`}
      style={{ background: surface.bg, boxShadow: `inset 0 0 0 2px ${surface.ring}` }}
    >
      <span className="flex items-start gap-2.5">
        <BrandIcon name={AGENT_ICON[agent.id]} size={lead ? 34 : 30} tone={live || challenged || contesting ? "red" : "grey"} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <AgentDot agent={agent.id} size={7} />
            <span className="line-clamp-2 text-[13px] leading-tight font-medium text-ink">
              {narrow && agent.id === "senior" ? "Associé·e senior" : profile.name}
            </span>
          </span>
          {narrow ? null : <span className="block truncate text-[11px] leading-tight font-light text-ink">{profile.role}</span>}
        </span>
      </span>

      <span className="mt-2 flex flex-wrap items-center gap-1.5">
        <StatusPill status={contesting ? "challenged" : agent.status} label={statusLabel} pulse={contesting} />
        {agent.outputs > 1 && agent.id !== "coordinator" ? (
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-ink">v{agent.outputs}</span>
        ) : null}
        {voice ? (
          <span className="inline-flex h-6 items-center rounded-full bg-poppy-lighter px-2 text-[10.5px] font-medium text-ink" title={voice}>
            Voix Devoteam
          </span>
        ) : null}
      </span>

      <span className="live-excerpt mt-2 min-h-0 flex-1 text-[13px] leading-[1.4] text-ink 2xl:text-[14px]">
        {excerpt ? (
          <span className="block">
            {excerpt}
            {live ? <span aria-hidden="true" className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-caret bg-poppy" /> : null}
          </span>
        ) : (
          <span className="block font-light text-ink-soft italic">{placeholder}</span>
        )}
      </span>

      <span className="mt-1.5 flex h-4 items-center gap-1.5 text-[11.5px] text-ink-soft">
        {agent.tool ? <span className="truncate">{agent.tool}</span> : <span className="truncate opacity-60">{agent.note ?? ""}</span>}
      </span>

      {agent.mcpCalls > 0 ? (
        // Re-mounted on every registry call: the "MCP" chip pops then fades (the pulse on the calling agent).
        <span
          key={agent.mcpCalls}
          aria-hidden="true"
          className="mcp-ping pointer-events-none absolute right-2 -bottom-2.5 z-10 inline-flex h-5 items-center rounded-full bg-poppy px-2 text-[10px] font-medium tracking-wide text-white"
        >
          Registre IA · MCP
        </span>
      ) : null}
    </button>
  );
});

function GhostCard({ agent, hint }: { agent: AgentId; hint: string }) {
  const profile = AGENTS[agent];
  return (
    <div className="flex h-full w-full flex-col rounded-[8px] p-3 opacity-60" style={{ boxShadow: "inset 0 0 0 1.5px #E2E0E0" }} aria-hidden="true">
      <span className="flex items-start gap-2.5">
        <BrandIcon name={AGENT_ICON[agent]} size={28} tone="grey" />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[13px] leading-tight font-medium text-ink">{profile.name}</span>
          <span className="block truncate text-[11px] font-light text-ink">{profile.role}</span>
        </span>
      </span>
      <span className="mt-auto text-[12px] leading-snug font-light text-ink">{hint}</span>
    </div>
  );
}

const MessengerCard = memo(function MessengerCard({
  agent,
  notifications,
  onOpen,
}: {
  agent: AgentState;
  notifications: NotifyEntry[];
  onOpen?: () => void;
}) {
  const last = notifications.at(-1);
  const live = agent.status === "working";
  const delivered = notifications.filter((n) => n.delivered).length;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-agent="messenger"
      aria-label={`Messager : ${notifications.length} message(s) dans #comite-ia. Afficher le fil.`}
      className="flex h-full w-full flex-col rounded-[8px] p-3 text-left transition-colors duration-300"
      style={{ background: live ? "#FFFFFF" : "#EFEEEE", boxShadow: `inset 0 0 0 2px ${live ? "#3C3C3A" : "transparent"}` }}
    >
      <span className="flex items-start gap-2.5">
        <BrandIcon name={AGENT_ICON.messenger} size={30} tone={live ? "red" : "grey"} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <AgentDot agent="messenger" size={7} />
            <span className="truncate text-[13px] leading-tight font-medium text-ink">{AGENTS.messenger.name}</span>
          </span>
          <span className="block truncate text-[11px] leading-tight font-light text-ink">
            #comite-ia · {notifications.length} message{notifications.length > 1 ? "s" : ""}
          </span>
        </span>
      </span>
      <span className="mt-2 flex items-center gap-1.5">
        <StatusPill status={live ? "working" : notifications.length ? "waiting" : "idle"} label={live ? "Rédige" : notifications.length ? "En veille" : "En attente"} />
        {notifications.length ? (
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-ink">
            {delivered ? `Slack · ${delivered} livré${delivered > 1 ? "s" : ""}` : "Aperçu"}
          </span>
        ) : null}
      </span>
      <span className="live-excerpt mt-2 min-h-0 flex-1 text-[12.5px] leading-[1.4] text-ink">
        {last ? (
          <span key={last.id} className="block animate-fade">
            {frTypo(last.text)}
          </span>
        ) : (
          <span className="block font-light text-ink-soft italic">{IDLE_HINT.messenger}</span>
        )}
      </span>
    </button>
  );
});
