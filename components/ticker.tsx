"use client";

import { AGENTS } from "@/lib/agents";
import { formatClock, type TimelineEntry } from "@/lib/useRun";
import { AgentDot } from "./ui";
import { frTypo } from "@/lib/typo";

const KIND_WORD = { brief: "brief", report: "rapport", challenge: "contestation", revision: "révision", escalation: "escalade" } as const;

/** Bottom ticker: the last 8 narration / handoff lines, newest first. */
export function Ticker({ timeline }: { timeline: TimelineEntry[] }) {
  const items = timeline.slice(-8).reverse();
  return (
    <footer className="flex h-12 shrink-0 items-center gap-4 border-t border-mist bg-white px-6" aria-label="Fil de l'essaim">
      <span className="shrink-0 text-[11px] font-medium tracking-[0.14em] text-ink uppercase">Fil de l&apos;essaim</span>
      <ol className="fade-right flex min-w-0 flex-1 items-center gap-2 overflow-hidden" aria-live="off">
        {items.length === 0 ? <li className="text-xs text-ink-faint">En attente des premiers échanges…</li> : null}
        {items.map((entry, index) => (
          <li
            key={entry.id}
            className={`flex h-8 max-w-[380px] shrink-0 items-center gap-2 rounded-full px-3 text-xs ${
              index === 0 ? "animate-slide-in" : ""
            } ${entry.level === "warn" ? "bg-poppy-lighter" : "bg-mist"}`}
            title={frTypo(entry.message)}
          >
            <span className="font-medium text-ink-soft tabular">{formatClock(entry.at)}</span>
            {entry.kind === "handoff" && entry.agent && entry.to ? (
              <span className="inline-flex items-center gap-1" aria-label={`${AGENTS[entry.agent].name} vers ${AGENTS[entry.to].name}`}>
                <AgentDot agent={entry.agent} />
                <span aria-hidden="true" className="text-ink-faint">
                  →
                </span>
                <AgentDot agent={entry.to} />
              </span>
            ) : entry.agent ? (
              <AgentDot agent={entry.agent} />
            ) : null}
            <span className="truncate text-ink">
              {entry.kind === "handoff" && entry.handoffKind ? (
                <span className="font-medium">{KIND_WORD[entry.handoffKind]} · </span>
              ) : null}
              {frTypo(entry.message)}
            </span>
          </li>
        ))}
      </ol>
    </footer>
  );
}
