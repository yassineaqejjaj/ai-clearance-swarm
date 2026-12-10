"use client";

/**
 * The agent constellation: coordinator at the top, the four specialists in an arc, the auditor at the
 * bottom. Edges are SVG curves measured from the real container size (ResizeObserver), so pulses and
 * labels stay aligned at 1440×900 as well as 1920×1080. Every `handoff` event sends a pulse along its
 * edge, coloured by kind (brief = target colour, report = grey, challenge = red dashed, revision = green),
 * with its label briefly visible at the edge's midpoint.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AGENTS, ROSTER, SPECIALISTS, type AgentId } from "@/lib/agents";
import { stripMarkdown } from "@/lib/markdown";
import type { AgentState, HandoffEntry, HandoffKind, RunState } from "@/lib/useRun";
import { BrandIcon, type BrandIconName } from "./brand-icons";
import { AgentAvatar, StatusPill, STATUS_LABEL, tint } from "./ui";

export const AGENT_ICON: Record<AgentId, BrandIconName> = {
  coordinator: "orchestration",
  aiact: "governance",
  privacy: "dataProtection",
  security: "trustCyber",
  cloud: "sovereignCloud",
  auditor: "audit",
};

const KIND_LABEL: Record<HandoffKind, string> = {
  brief: "Brief",
  report: "Rapport",
  challenge: "Contestation",
  revision: "Révision",
};

const PULSE_MS = 1_150;
const LIFE_MS = 2_600;
const EXCERPT_CHARS = 170;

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

function kindColor(kind: HandoffKind, to: AgentId): string {
  switch (kind) {
    case "brief":
      return AGENTS[to].color;
    case "report":
      return "#9B9B98";
    case "challenge":
      return "#F8485E";
    case "revision":
      return "#5AB891";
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

/** Card geometry for a given container size. */
function layout(size: Size) {
  const { w, h } = size;
  // No width floor: a floor wider than the slot makes neighbouring cards overlap on small screens.
  // Below ~160 px per slot, the specialists are laid out on two staggered rows instead.
  const twoRows = w / 4 - 12 < 160;
  const baseCh = h >= 860 ? 220 : h >= 700 ? 174 : 160;
  const ch = twoRows ? Math.max(120, Math.min(baseCh, Math.floor((h - 36) / 4))) : baseCh;
  const cw = Math.round(twoRows ? Math.min(252, w / 2 - 16) : Math.min(252, w / 4 - 12));
  const leadW = Math.round(Math.min(360, twoRows ? w * 0.6 : cw * 1.6));
  const midY = h / 2;
  const arc = Math.min(22, h * 0.03);
  const boxes = {} as Record<AgentId, Box>;
  boxes.coordinator = { x: w / 2, y: ch / 2 + 2, hw: leadW / 2, hh: ch / 2 };
  boxes.auditor = { x: w / 2, y: h - ch / 2 - 2, hw: leadW / 2, hh: ch / 2 };
  SPECIALISTS.forEach((id, i) => {
    if (twoRows) {
      const row = i < 2 ? -1 : 1;
      const col = i % 2;
      boxes[id] = { x: (w * (2 * col + 1)) / 4, y: midY + row * (ch / 2 + 6), hw: cw / 2, hh: ch / 2 };
    } else {
      const inner = i === 1 || i === 2;
      boxes[id] = { x: (w * (2 * i + 1)) / 8, y: midY + (inner ? -arc : arc), hw: cw / 2, hh: ch / 2 };
    }
  });
  return { boxes, cw, ch, leadW, twoRows };
}

/** Where the segment from a box centre toward `toward` leaves the box (plus a small gap). */
function exitPoint(box: Box, toward: Point, gap = 8): Point {
  const dx = toward.x - box.x;
  const dy = toward.y - box.y;
  if (dx === 0 && dy === 0) return { x: box.x, y: box.y };
  const t = Math.min(dx !== 0 ? (box.hw + gap) / Math.abs(dx) : Infinity, dy !== 0 ? (box.hh + gap) / Math.abs(dy) : Infinity);
  return { x: box.x + dx * t, y: box.y + dy * t };
}

interface EdgeGeometry {
  d: string;
  mid: Point;
}

/** Quadratic curve between two boxes, bowing away from the constellation's vertical axis. */
function edgeBetween(from: Box, to: Box, centerX: number): EdgeGeometry {
  const a = exitPoint(from, to);
  const b = exitPoint(to, from);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular offset, signed so the curve bows outward (towards the side the edge is on).
  let nx = -dy / len;
  let ny = dx / len;
  const side = Math.sign(mx - centerX) || 1;
  if (Math.sign(nx) !== side && nx !== 0) {
    nx = -nx;
    ny = -ny;
  }
  const bow = Math.abs(mx - centerX) < 4 ? 0 : len * 0.12;
  const c = { x: mx + nx * bow, y: my + ny * bow };
  const mid = { x: 0.25 * a.x + 0.5 * c.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * c.y + 0.25 * b.y };
  return { d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`, mid };
}

const BASE_EDGES: [AgentId, AgentId][] = [
  ...SPECIALISTS.map((id) => ["coordinator", id] as [AgentId, AgentId]),
  ...SPECIALISTS.map((id) => [id, "auditor"] as [AgentId, AgentId]),
  ["coordinator", "auditor"],
];

const pairKey = (a: AgentId, b: AgentId) => [a, b].sort().join("|");

const LABEL_HALF_HEIGHT = 28;
const isSpecialist = (id: AgentId) => SPECIALISTS.includes(id);

/** Centre point and width of a handoff label (the label is translated by -50% / -50%). */
function labelAnchor(h: HandoffEntry, boxes: Record<AgentId, Box>, size: Size): { x: number; y: number; width: number } | null {
  const from = boxes[h.from];
  const to = boxes[h.to];
  if (!from || !to || h.from === h.to) return null;
  const specialistId = isSpecialist(h.from) ? h.from : isSpecialist(h.to) ? h.to : null;
  const other = specialistId === h.from ? h.to : h.from;
  let x: number;
  let y: number;
  let width: number;
  if (specialistId && !isSpecialist(other)) {
    const spec = boxes[specialistId];
    width = Math.min(260, spec.hw * 2 - 4);
    x = spec.x;
    y = boxes[other].y < spec.y ? spec.y - spec.hh - LABEL_HALF_HEIGHT - 6 : spec.y + spec.hh + LABEL_HALF_HEIGHT + 6;
  } else {
    width = 260;
    x = (from.x + to.x) / 2;
    y = (from.y + to.y) / 2;
  }
  const half = width / 2;
  return { x: Math.min(size.w - half, Math.max(half, x)), y, width };
}

// ---------------------------------------------------------------------------------------------

export function Constellation({
  run,
  onOpenAgent,
}: {
  run: RunState;
  onOpenAgent: (agent: AgentId) => void;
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

  const edges = useMemo(() => {
    if (!geometry) return new Map<string, EdgeGeometry>();
    const map = new Map<string, EdgeGeometry>();
    for (const [a, b] of BASE_EDGES) map.set(pairKey(a, b), edgeBetween(geometry.boxes[a], geometry.boxes[b], size.w / 2));
    return map;
  }, [geometry, size.w]);

  // Latest active handoff per edge drives the edge highlight and the label.
  const activeByEdge = useMemo(() => {
    const map = new Map<string, HandoffEntry>();
    for (const h of active) map.set(pairKey(h.from, h.to), h);
    return map;
  }, [active]);

  // The auditor's own card tells the adversarial story: how many conclusions it is contesting.
  const auditorChallenges = useMemo(() => {
    const total = run.challenges.length;
    const open = run.challenges.filter((c) => !c.resolved).length;
    return { total, open };
  }, [run.challenges]);

  const briefs = useMemo(() => {
    const map = new Map<AgentId, string>();
    for (const b of run.plan?.briefs ?? []) map.set(b.agent, b.brief);
    return map;
  }, [run.plan]);

  return (
    <div ref={containerRef} className="relative h-full min-h-[540px] w-full" aria-label="Constellation des agents">
      {geometry && (
        <>
          <svg className="pointer-events-none absolute inset-0" width={size.w} height={size.h} aria-hidden="true">
            {BASE_EDGES.map(([a, b]) => {
              const key = pairKey(a, b);
              const edge = edges.get(key);
              if (!edge) return null;
              const hot = activeByEdge.get(key);
              const color = hot ? kindColor(hot.kind, hot.to) : "#E2E0E0";
              const dashed = hot?.kind === "challenge";
              return (
                <path
                  key={key}
                  d={edge.d}
                  fill="none"
                  stroke={color}
                  strokeWidth={hot ? 2.5 : 1.5}
                  strokeDasharray={dashed ? "7 5" : undefined}
                  strokeLinecap="round"
                  className={dashed && !reducedMotion ? "edge-challenge-live" : undefined}
                  style={{ transition: "stroke 300ms ease, stroke-width 300ms ease" }}
                />
              );
            })}
            {!reducedMotion &&
              active.map((h) => {
                const fromBox = geometry.boxes[h.from];
                const toBox = geometry.boxes[h.to];
                if (!fromBox || !toBox || h.from === h.to) return null;
                const path = edgeBetween(fromBox, toBox, size.w / 2).d;
                return <Pulse key={h.id} path={path} color={kindColor(h.kind, h.to)} />;
              })}
          </svg>

          {/* Edge labels (HTML for crisp wrapping), anchored next to the specialist end of the edge so
              simultaneous labels (four briefs, four reports) sit side by side instead of piling up. */}
          {/* On two rows there is no free space around the cards: the ticker carries the handoff labels. */}
          {(geometry.twoRows ? [] : [...activeByEdge.values()]).map((h) => {
            const anchor = labelAnchor(h, geometry.boxes, size);
            if (!anchor) return null;
            const color = kindColor(h.kind, h.to);
            return (
              <div
                key={h.id}
                className="edge-label pointer-events-none absolute z-20 rounded-[8px] border bg-white px-2.5 py-1.5"
                style={{ left: anchor.x, top: anchor.y, width: anchor.width, borderColor: tint(color, 0.7) }}
              >
                <span className="block truncate text-[11px] font-semibold tracking-wide uppercase" style={{ color: h.kind === "report" ? "#6E6E6B" : "#3C3C3A" }}>
                  <span aria-hidden="true" className="mr-1.5 inline-block size-1.5 rounded-full align-middle" style={{ background: color }} />
                  {KIND_LABEL[h.kind]} · {AGENTS[h.from].monogram} → {AGENTS[h.to].monogram}
                </span>
                <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-ink">{h.label}</span>
              </div>
            );
          })}

          {ROSTER.map((id) => {
            const box = geometry.boxes[id];
            const agent = run.agents[id];
            if (!box || !agent) return null;
            return (
              <div
                key={id}
                className="absolute z-10"
                style={{ left: box.x - box.hw, top: box.y - box.hh, width: box.hw * 2, height: box.hh * 2 }}
              >
                <AgentCard
                  agent={agent}
                  brief={briefs.get(id)}
                  lead={id === "coordinator" || id === "auditor"}
                  showIcon={box.hw * 2 >= 228}
                  narrow={box.hw * 2 < 190}
                  contestOpen={id === "auditor" ? auditorChallenges.open : 0}
                  contestTotal={id === "auditor" ? auditorChallenges.total : 0}
                  onOpen={onOpenAgent}
                />
              </div>
            );
          })}
        </>
      )}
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
      <circle r={13} fill={color} opacity={0.22}>
        <animateMotion {...motion} />
        <animate attributeName="opacity" values="0.22;0.22;0" keyTimes="0;0.8;1" dur={`${LIFE_MS}ms`} begin="indefinite" fill="freeze" />
      </circle>
      <circle r={6} fill={color}>
        <animateMotion {...motion} />
        <animate attributeName="opacity" values="1;1;0" keyTimes="0;0.85;1" dur={`${LIFE_MS}ms`} begin="indefinite" fill="freeze" />
      </circle>
    </g>
  );
}

// ---------------------------------------------------------------------------------------------

function excerptOf(text: string): string {
  const flat = stripMarkdown(text).replace(/\s+/g, " ").trim();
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
};

const AgentCard = memo(function AgentCard({
  agent,
  brief,
  lead,
  showIcon,
  narrow,
  contestOpen,
  contestTotal,
  onOpen,
}: {
  agent: AgentState;
  brief?: string;
  lead: boolean;
  showIcon: boolean;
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
    agent.status === "idle"
      ? IDLE_HINT[agent.id]
      : brief
        ? `Brief : ${brief}`
        : live
          ? "Analyse en cours…"
          : IDLE_HINT[agent.id];
  const contesting = contestOpen > 0;
  const statusLabel =
    agent.id === "coordinator" && agent.status === "waiting"
      ? "Attend les rapports"
      : contesting
        ? `Conteste ${contestOpen} conclusion${contestOpen > 1 ? "s" : ""}`
        : contestTotal > 0
          ? `Contre-expertise close · ${contestTotal}/${contestTotal}`
          : undefined;

  const borderColor = challenged || contesting
    ? "#F8485E"
    : live
      ? profile.color
      : agent.status === "done"
        ? tint("#5AB891", 0.6)
        : "#EFEEEE";

  return (
    <button
      type="button"
      onClick={() => onOpen(agent.id)}
      aria-label={`${profile.name}, ${statusLabel ?? STATUS_LABEL[agent.status]}. Ouvrir l'analyse complète.`}
      className={`group flex h-full w-full flex-col rounded-[12px] border-2 p-3 text-left transition-colors duration-300 ${
        challenged ? "bg-[#FFF5F6]" : "bg-white"
      } hover:bg-[#FAFAFA]`}
      style={{ borderColor }}
    >
      <span className="flex items-center gap-2.5">
        <AgentAvatar agent={agent.id} size={lead ? 34 : 30} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[13px] leading-tight font-semibold text-ink">{profile.name}</span>
          {narrow ? null : <span className="block truncate text-[11px] leading-tight text-ink-soft">{profile.role}</span>}
        </span>
        {showIcon ? (
          <BrandIcon name={AGENT_ICON[agent.id]} size={24} tone={live || challenged ? "red" : "grey"} className="shrink-0" />
        ) : null}
      </span>

      <span className="mt-2 flex items-center gap-1.5">
        <StatusPill status={contesting ? "challenged" : agent.status} label={statusLabel} pulse={contesting} />
        {agent.outputs > 1 && agent.id !== "coordinator" ? (
          <span className="rounded-full bg-mist px-2 py-0.5 text-[10px] font-medium text-ink-soft">v{agent.outputs}</span>
        ) : null}
      </span>

      <span className="live-excerpt mt-2 min-h-0 flex-1 text-[13px] leading-[1.4] text-ink 2xl:text-[14px]">
        {excerpt ? (
          <span className="block">
            {excerpt}
            {live ? <span aria-hidden="true" className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-caret" style={{ background: profile.color }} /> : null}
          </span>
        ) : (
          <span className="block text-ink-soft italic">{placeholder}</span>
        )}
      </span>

      <span className="mt-1.5 flex h-4 items-center gap-1.5 text-[11.5px] text-ink-soft">
        {agent.tool ? (
          <>
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: profile.color }} />
            <span className="truncate">{agent.tool}</span>
          </>
        ) : (
          <span className="truncate opacity-60">{agent.note ?? ""}</span>
        )}
      </span>
    </button>
  );
});
