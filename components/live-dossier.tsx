"use client";

import { AGENTS, SPECIALISTS, type AgentId } from "@/lib/agents";
import type { DeepDive } from "@/lib/dossier";
import type { DeepDiveEntry, RunState } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AgentDot, SectionLabel, SeverityChip } from "./ui";
import { frTypo } from "@/lib/typo";
import { Markdown, stripMarkdown } from "@/lib/markdown";
import type { ReactNode } from "react";

export const SECTION_TITLE: Record<AgentId, string> = {
  coordinator: "Synthèse et verdict",
  aiact: "Qualification AI Act",
  privacy: "Données personnelles (RGPD)",
  security: "Sécurité IA · DORA / NIS2",
  cloud: "Hébergement, souveraineté, coûts",
  auditor: "Contre-expertise",
  senior: "Avis sur la qualification",
  messenger: "Fil #comite-ia",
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
        <p className="mt-2 rounded-[8px] bg-mist px-4 py-3 text-xs font-light text-ink">
          {run.agents.auditor.status === "idle"
            ? "L'auditeur relira chaque rapport et contestera les conclusions fragiles."
            : run.criticVerdict?.verdict === "VALIDE"
              ? "Aucune contestation : l'auditeur valide les analyses."
              : "L'auditeur relit les rapports…"}
        </p>
      ) : (
        <ChallengeItems allResolved={resolved === total}>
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
                  {/* The contested claim stays in the tooltip: a cut, struck-through claim is unreadable. */}
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                    <span className="font-medium">{AGENTS[c.target].name}</span>
                    <span className="text-ink-soft"> — révisé</span>
                  </span>
                </button>
              </li>
            ) : (
              <li key={c.id} className="animate-rise" data-testid="challenge" data-resolved="0">
                <button
                  type="button"
                  onClick={() => onOpenAgent(c.target)}
                  className="w-full rounded-[8px] bg-poppy-lighter px-3.5 py-2.5 text-left transition-colors hover:bg-poppy-light/60"
                >
                  <span className="flex items-center gap-2">
                    <SeverityChip severity={c.severity} />
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-ink-soft">
                      <AgentDot agent={c.target} />
                      <span className="truncate">{AGENTS[c.target].name}</span>
                    </span>
                    <span className="ml-auto shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium tracking-wide text-ink uppercase">
                      Ouvert
                    </span>
                  </span>
                  <span className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink">{c.issue}</span>
                </button>
              </li>
            ),
          )}
        </ChallengeItems>
      )}
    </section>
  );
}

/** Once every contestation is closed, the list folds into one line to free the column. */
function ChallengeItems({ allResolved, children }: { allResolved: boolean; children: ReactNode }) {
  if (!allResolved) return <ul className="mt-2 space-y-2">{children}</ul>;
  return (
    <details className="group mt-2">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[8px] bg-mist px-3 py-1.5 text-[12px] text-ink hover:bg-mist-deep/60">
        <span aria-hidden="true" className="text-[13px] font-semibold text-mint">
          ✓
        </span>
        <span className="flex-1">Toutes les contestations sont levées</span>
        <span className="text-[11px] font-light text-ink-soft group-open:hidden">Détail</span>
      </summary>
      <ul className="mt-2 space-y-2">{children}</ul>
    </details>
  );
}

export function SectionsProgress({ run, onOpenAgent }: { run: RunState; onOpenAgent: (agent: AgentId) => void }) {
  const order: AgentId[] = run.roster.includes("senior")
    ? [...SPECIALISTS, "senior", "auditor", "coordinator"]
    : SECTION_ORDER;
  const done = order.filter((id) => run.agents[id]?.headline).length;
  return (
    <section aria-label="Sections du dossier">
      <SectionLabel right={<span className="text-xs font-medium text-ink tabular">{done}/{order.length}</span>}>
        Livrables
      </SectionLabel>
      <ol className="mt-2 space-y-0.5">
        {order.map((id) => {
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
                        {frTypo(agent.headline)}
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

/** S8 — the escalation to the senior partner, as a persistent note under the verdict. */
export function EscalationNote({ run, onOpenAgent }: { run: RunState; onOpenAgent: (agent: AgentId) => void }) {
  const escalation = run.escalations.at(-1);
  if (!escalation) return null;
  const senior = run.agents[escalation.to];
  const done = senior?.status === "done";
  return (
    <button
      type="button"
      data-testid="escalation"
      onClick={() => onOpenAgent(escalation.to)}
      className="flex w-full animate-rise items-start gap-3 rounded-[8px] bg-mist px-4 py-3 text-left hover:bg-mist-deep/60"
    >
      <BrandIcon name={AGENTS[escalation.to].icon as "keyStakeholder"} size={30} tone={done ? "grey" : "red"} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium tracking-[0.14em] text-ink uppercase">Escalade</span>
        <span className="mt-0.5 block text-[11.5px] leading-snug font-light text-ink">
          {AGENTS[escalation.from].name} → {AGENTS[escalation.to].name}
        </span>
        <span className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink">{frTypo(escalation.reason)}</span>
        {senior?.headline ? (
          <span className="mt-1 line-clamp-2 text-[12px] leading-snug font-medium text-ink">→ {frTypo(senior.headline)}</span>
        ) : null}
      </span>
    </button>
  );
}

/** S10 — "Approfondissements": question -> investigator -> finding, STOP marker. */
export function DeepDivesList({
  entries,
  final,
  compact = false,
}: {
  entries: (DeepDiveEntry | DeepDive)[];
  /** The loop is over (appendix received): show the STOP marker. */
  final: boolean;
  compact?: boolean;
}) {
  if (!entries.length) return null;
  return (
    <ol className="space-y-2">
      {entries.map((d) => {
        const finding = "finding" in d ? d.finding : d.answer;
        const stop = "stop" in d ? d.stop : undefined;
        return (
          <li key={d.iteration} data-testid="deep-dive" className="animate-rise rounded-[8px] bg-mist px-3.5 py-3">
            <p className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex size-5 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-poppy tabular">
                {d.iteration}
              </span>
              <AgentDot agent={d.investigator} size={7} />
              <span className="truncate font-medium text-ink">{AGENTS[d.investigator]?.name ?? d.investigator}</span>
            </p>
            <p className={`mt-1.5 leading-snug font-medium text-ink ${compact ? "line-clamp-3 text-[12.5px]" : "text-[14px]"}`}>
              {frTypo(d.question)}
            </p>
            {finding ? (
              compact ? (
                <p className="mt-1 line-clamp-4 text-[12px] leading-snug text-ink">→ {frTypo(stripMarkdown(finding))}</p>
              ) : (
                <Markdown source={finding} compact className="mt-1 text-[13.5px] leading-snug text-ink" />
              )
            ) : (
              <p className="mt-1 animate-shimmer text-[12px] font-light text-ink">Investigation en cours…</p>
            )}
            {stop ? (
              <p className="mt-1.5 text-[10.5px] font-medium tracking-[0.14em] text-ink uppercase">Stop · le coordinateur clôt la boucle</p>
            ) : null}
          </li>
        );
      })}
      {final ? (
        <li className="flex items-center gap-2 px-1 text-[11px] font-medium tracking-[0.14em] text-ink uppercase" data-testid="deep-dive-stop">
          <span aria-hidden="true" className="h-px flex-1 bg-mist-deep" />
          Stop · hypothèses restantes couvertes
          <span aria-hidden="true" className="h-px flex-1 bg-mist-deep" />
        </li>
      ) : null}
    </ol>
  );
}
