"use client";

import { AGENTS, SPECIALISTS, type AgentId } from "@/lib/agents";
import type { RunState } from "@/lib/useRun";
import { AgentDot, SectionLabel, SeverityChip } from "./ui";

export const SECTION_TITLE: Record<AgentId, string> = {
  coordinator: "Synthèse et verdict",
  aiact: "Qualification AI Act",
  privacy: "Données personnelles (RGPD)",
  security: "Sécurité IA · DORA / NIS2",
  cloud: "Hébergement, souveraineté, coûts",
  auditor: "Contre-expertise",
};

const SECTION_ORDER: AgentId[] = [...SPECIALISTS, "auditor", "coordinator"];

export function ChallengesList({ run, onOpenAgent }: { run: RunState; onOpenAgent: (agent: AgentId) => void }) {
  const total = run.challenges.length;
  const resolved = run.challenges.filter((c) => c.resolved).length;
  return (
    <section aria-label="Contestations de l'auditeur">
      <SectionLabel
        right={
          total ? (
            <span className="text-xs font-medium text-ink tabular">
              {resolved}/{total} résolue{resolved > 1 ? "s" : ""}
            </span>
          ) : null
        }
      >
        Contre-expertise
      </SectionLabel>
      {total === 0 ? (
        <p className="mt-2 rounded-[10px] bg-mist px-4 py-3 text-xs text-ink-soft">
          {run.agents.auditor.status === "idle"
            ? "L'auditeur relira chaque rapport et contestera les conclusions fragiles."
            : run.criticVerdict?.verdict === "VALIDE"
              ? "Aucune contestation : l'auditeur valide les analyses."
              : "L'auditeur relit les rapports…"}
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {run.challenges.map((c) =>
            c.resolved ? (
              // Resolved: one compact line, so the column does not jump as contestations close.
              <li key={c.id} className="animate-fade" data-testid="challenge" data-resolved="1">
                <button
                  type="button"
                  onClick={() => onOpenAgent(c.target)}
                  className="flex w-full items-center gap-2 rounded-[8px] bg-mist px-3 py-1.5 text-left hover:bg-mist-deep/60"
                  title={`${c.claim} — ${c.issue}`}
                >
                  <span aria-hidden="true" className="text-[13px] font-semibold text-mint">
                    ✓
                  </span>
                  <SeverityChip severity={c.severity} />
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                    <span className="font-medium">{AGENTS[c.target].name}</span>
                    <span className="text-ink-soft"> — résolu : </span>
                    <span className="text-ink-soft line-through">{c.claim}</span>
                  </span>
                </button>
              </li>
            ) : (
              <li key={c.id} className="animate-rise" data-testid="challenge" data-resolved="0">
                <button
                  type="button"
                  onClick={() => onOpenAgent(c.target)}
                  className="w-full rounded-[10px] border border-poppy-light bg-white px-3.5 py-2.5 text-left transition-colors hover:bg-[#FFF5F6]"
                >
                  <span className="flex items-center gap-2">
                    <SeverityChip severity={c.severity} />
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-ink-soft">
                      <AgentDot agent={c.target} />
                      <span className="truncate">{AGENTS[c.target].name}</span>
                    </span>
                    <span className="ml-auto shrink-0 rounded-full bg-poppy-lighter px-2 py-0.5 text-[10px] font-semibold tracking-wide text-ink uppercase">
                      Ouvert
                    </span>
                  </span>
                  <span className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink">{c.issue}</span>
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}

export function SectionsProgress({ run, onOpenAgent }: { run: RunState; onOpenAgent: (agent: AgentId) => void }) {
  const done = SECTION_ORDER.filter((id) => run.agents[id]?.headline).length;
  return (
    <section aria-label="Sections du dossier">
      <SectionLabel right={<span className="text-xs font-medium text-ink tabular">{done}/{SECTION_ORDER.length}</span>}>
        Livrables
      </SectionLabel>
      <ol className="mt-2 space-y-0.5">
        {SECTION_ORDER.map((id) => {
          const agent = run.agents[id];
          if (!agent) return null;
          const revised = agent.outputs > 1 && id !== "coordinator";
          const writing = agent.status === "working" || agent.status === "revising";
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpenAgent(id)}
                className="flex w-full items-start gap-3 rounded-[10px] px-3 py-1.5 text-left hover:bg-mist 2xl:py-2.5"
              >
                <span className="mt-1">
                  <AgentDot agent={id} size={9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[12.5px] font-medium text-ink">{SECTION_TITLE[id]}</span>
                    <span
                      className={`ml-auto shrink-0 rounded-full px-1.5 py-px text-[9.5px] font-semibold tracking-wide uppercase ${
                        revised ? "bg-[#D7EBE7] text-ink" : agent.headline ? "bg-mist text-ink" : "text-ink-faint"
                      } ${writing && !agent.headline ? "animate-shimmer" : ""}`}
                    >
                      {revised ? "Révisé" : agent.headline ? "Rédigé" : writing ? "En cours" : "En attente"}
                    </span>
                  </span>
                  {agent.headline ? (
                    <span className="hidden 2xl:block">
                      <span key={agent.outputs} className="mt-0.5 line-clamp-2 animate-fade text-[12px] leading-snug text-ink">
                        {agent.headline}
                      </span>
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
