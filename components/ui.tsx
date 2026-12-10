/**
 * Small shared UI primitives: functional glyphs (controls only — identity icons come from the brand
 * library in brand-icons.tsx), avatar, status pills, badges and the brand lockup.
 * No hooks: usable from server and client components.
 */

import type { ReactNode, SVGProps } from "react";
import { AGENTS, type AgentId } from "@/lib/agents";
import type { RiskClass, Verdict } from "@/lib/dossier";
import type { AgentStatus, EngineId, Severity } from "@/lib/protocol";

// ---------------------------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------------------------

/** "#RRGGBB" + alpha -> "rgb(r g b / a)". */
export function tint(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return hex;
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alpha})`;
}

export const VERDICT_COLOR: Record<Verdict, string> = {
  GO: "#5AB891",
  GO_SOUS_CONDITIONS: "#FCC354",
  NO_GO: "#F8485E",
};

export const SEVERITY_COLOR: Record<Severity, string> = {
  bloquant: "#F8485E",
  majeur: "#FCC354",
  mineur: "#9B9B98",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  bloquant: "Bloquant",
  majeur: "Majeur",
  mineur: "Mineur",
};

export const RISK_SHORT: Record<RiskClass, string> = {
  INTERDIT: "Interdit",
  HAUT_RISQUE: "Haut risque",
  RISQUE_LIMITE: "Risque limité",
  RISQUE_MINIMAL: "Risque minimal",
  A_QUALIFIER: "À qualifier",
};

// ---------------------------------------------------------------------------------------------
// Glyphs (UI controls)
// ---------------------------------------------------------------------------------------------

type GlyphName =
  | "gear"
  | "close"
  | "stop"
  | "play"
  | "download"
  | "chevron"
  | "check"
  | "refresh"
  | "arrow"
  | "doc"
  | "undo"
  | "spark";

const GLYPHS: Record<GlyphName, ReactNode> = {
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9c.26.6.85 1 1.51 1.03H21a2 2 0 1 1 0 4h-.09c-.66.03-1.25.43-1.51 1.03Z" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />,
  play: <path d="M8 5.5v13l10.5-6.5L8 5.5Z" />,
  download: <path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 19.5h14" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  refresh: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" />,
  arrow: <path d="M5 12h14m0 0-5.5-5.5M19 12l-5.5 5.5" />,
  doc: <path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20V3.5Zm7 0V8h4M9.5 12.5h6m-6 3.5h6" />,
  undo: <path d="M9 14 4.5 9.5 9 5M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-3" />,
  spark: <path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18m0-12-2.5 2.5m-7 7L6 18" />,
};

export function Glyph({
  name,
  size = 18,
  strokeWidth = 1.8,
  ...rest
}: { name: GlyphName; size?: number; strokeWidth?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  const filled = name === "stop" || name === "play";
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {GLYPHS[name]}
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Agent identity
// ---------------------------------------------------------------------------------------------

export function AgentAvatar({ agent, size = 32 }: { agent: AgentId; size?: number }) {
  const profile = AGENTS[agent];
  const light = agent === "cloud"; // Intense Fire is too light for white text
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-wide select-none"
      style={{
        width: size,
        height: size,
        background: profile.color,
        color: light ? "#3C3C3A" : "#FFFFFF",
        fontSize: Math.round(size * 0.36),
      }}
    >
      {profile.monogram}
    </span>
  );
}

export function AgentDot({ agent, size = 8 }: { agent: AgentId; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: AGENTS[agent].color }}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Pills & badges
// ---------------------------------------------------------------------------------------------

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "En attente",
  briefed: "Briefé·e",
  working: "Analyse en cours",
  waiting: "Rapport remis",
  challenged: "Contesté·e",
  revising: "Révision",
  done: "Terminé",
  error: "Erreur",
};

const STATUS_STYLE: Record<AgentStatus, { bg: string; dot: string }> = {
  idle: { bg: "#EFEEEE", dot: "#9B9B98" },
  briefed: { bg: "#EFEADC", dot: "#3C3C3A" },
  working: { bg: "#FDDADE", dot: "#F8485E" },
  waiting: { bg: "#D7EBE7", dot: "#5AB891" },
  challenged: { bg: "#FDDADE", dot: "#F8485E" },
  revising: { bg: tint("#FCC354", 0.3), dot: "#E0A21F" },
  done: { bg: tint("#5AB891", 0.22), dot: "#5AB891" },
  error: { bg: "#FDDADE", dot: "#F8485E" },
};

export function StatusPill({ status, label, pulse = false }: { status: AgentStatus; label?: string; pulse?: boolean }) {
  const style = STATUS_STYLE[status];
  const live = pulse || status === "working" || status === "revising";
  return (
    <span
      className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap text-ink"
      style={{ background: style.bg }}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${live ? "animate-breathe" : ""}`}
        style={{ background: style.dot }}
      />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

export function SeverityChip({ severity }: { severity: Severity }) {
  const color = SEVERITY_COLOR[severity];
  return (
    <span
      className="inline-flex h-5 items-center rounded-full px-2 text-[10px] font-semibold tracking-wide uppercase text-ink"
      style={{ background: tint(color, severity === "mineur" ? 0.25 : 0.28) }}
    >
      <span aria-hidden="true" className="mr-1.5 size-1.5 rounded-full" style={{ background: color }} />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export const ENGINE_LABEL: Record<EngineId, string> = {
  replay: "Rejeu enregistré",
  direct: "En direct",
  managed: "En direct · Managed Agents",
};

export function EngineBadge({ engine }: { engine?: EngineId }) {
  if (!engine) return null;
  const live = engine !== "replay";
  return (
    <span
      className="inline-flex h-7 items-center gap-2 rounded-full px-3 text-xs font-medium whitespace-nowrap"
      style={{ background: live ? "#FDDADE" : "#EFEEEE" }}
      title={
        engine === "replay"
          ? "Enregistrement d'une exécution réelle, rejoué à l'identique"
          : engine === "direct"
            ? "Agents Claude en direct (API Messages)"
            : "Agents Claude gérés (Managed Agents)"
      }
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${live ? "animate-breathe" : ""}`}
        style={{ background: live ? "#F8485E" : "#9B9B98" }}
      />
      {ENGINE_LABEL[engine]}
    </span>
  );
}

/** "AI Clearance — by [logo]" lockup. */
export function BrandLockup({ brandName, compact = false }: { brandName: string; compact?: boolean }) {
  const isDevoteam = brandName.trim().toLowerCase() === "devoteam";
  return (
    <span className="inline-flex items-center gap-3 whitespace-nowrap">
      <span className={`${compact ? "text-lg" : "text-xl"} font-semibold tracking-tight text-ink`}>
        AI <span className="text-poppy">Clearance</span>
      </span>
      <span aria-hidden="true" className="h-5 w-px bg-mist-deep" />
      <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-soft">
        by
        {isDevoteam ? (
          // Plain <img>: static brand asset, already optimised, must render identically offline.
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/brand/devoteam-logo.png" alt="Devoteam" className={compact ? "h-4 w-auto" : "h-[18px] w-auto"} />
        ) : (
          <span className="text-sm font-semibold text-ink">{brandName}</span>
        )}
      </span>
    </span>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[11px] font-medium tracking-[0.14em] text-ink-soft uppercase">{children}</h2>
      {right}
    </div>
  );
}

export function formatEur(value: number): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(
    value,
  );
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
  if (value >= 1_000) return `${Math.round(value / 1_000).toLocaleString("fr-FR")} k`;
  return value.toLocaleString("fr-FR");
}

export function formatUsd(value: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
