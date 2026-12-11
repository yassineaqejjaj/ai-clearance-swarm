"use client";

import { useEffect, useRef } from "react";
import { AGENTS, type AgentId } from "@/lib/agents";
import { Markdown } from "@/lib/markdown";
import { formatClock, type RunState } from "@/lib/useRun";
import { SECTION_TITLE } from "./live-dossier";
import { AI_LABEL, AgentAvatar, AgentDot, Glyph, SectionLabel, SeverityChip, StatusPill } from "./ui";
import { frTypo } from "@/lib/typo";

/** Side drawer with the full markdown output of one agent, its brief, challenges and tool trail. */
export function AgentDrawer({ agentId, run, onClose }: { agentId: AgentId; run: RunState; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const agent = run.agents[agentId];
  const profile = AGENTS[agentId];
  const escalation = run.escalations.filter((e) => e.to === agentId).at(-1);
  const brief = run.plan?.briefs.find((b) => b.agent === agentId)?.brief ?? escalation?.reason;
  const mcpCalls = run.mcpCalls.filter((c) => c.agent === agentId);
  const challenges = agentId === "auditor" ? run.challenges : run.challenges.filter((c) => c.target === agentId);
  const live = agent.status === "working" || agent.status === "revising";
  const revision = splitRevision(agent.text);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  // Follow the stream while the agent writes, unless the reader scrolled up.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !live) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [agent.text, live]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-end" role="presentation">
      <button
        type="button"
        aria-label="Fermer le panneau"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 animate-fade cursor-default bg-[rgb(60_60_58/0.22)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-drawer-title"
        className="relative flex h-full w-[min(640px,92vw)] animate-drawer flex-col border-l border-mist-deep bg-white"
      >
        <header className="flex items-start gap-4 border-b border-mist px-7 pt-6 pb-5">
          <AgentAvatar agent={agentId} size={44} active={live} />
          <div className="min-w-0 flex-1">
            <h2 id="agent-drawer-title" className="flex items-center gap-2 text-xl font-medium text-ink">
              <AgentDot agent={agentId} size={9} />
              {profile.name}
            </h2>
            <p className="text-sm font-light text-ink">
              {profile.role} · {SECTION_TITLE[agentId]}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <StatusPill status={agent.status} />
              <span className="text-xs text-ink-soft">Skill : {profile.skill}</span>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="-mt-1 -mr-2 rounded-full p-2 text-ink-soft hover:bg-mist hover:text-ink"
          >
            <Glyph name="close" size={20} />
          </button>
        </header>

        <div ref={bodyRef} className="scroll-thin flex-1 space-y-7 overflow-y-auto px-7 py-6">
          {brief ? (
            <section>
              <SectionLabel>{escalation && !run.plan?.briefs.some((b) => b.agent === agentId) ? "Motif de l'escalade" : "Brief du coordinateur"}</SectionLabel>
              <p className="mt-2 rounded-[8px] bg-beige px-4 py-3 text-sm leading-relaxed text-ink">{brief}</p>
            </section>
          ) : null}
          {agentId === "coordinator" && run.plan ? (
            <section>
              <SectionLabel>Lecture du dossier</SectionLabel>
              <p className="mt-2 rounded-[8px] bg-beige px-4 py-3 text-sm leading-relaxed text-ink">{run.plan.summary}</p>
            </section>
          ) : null}

          {agentId === "messenger" ? (
            <section>
              <SectionLabel>Messages publiés</SectionLabel>
              <ol className="mt-2 space-y-2">
                {run.notifications.map((n) => (
                  <li key={n.id} className="rounded-[8px] bg-mist px-4 py-2.5 text-sm text-ink">
                    <span className="mr-2 text-xs text-ink-soft tabular">{formatClock(n.at)}</span>
                    {frTypo(n.text)}
                    <span className="ml-2 text-[10px] font-medium tracking-wide uppercase">{n.delivered ? "Livré" : "Aperçu"}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section>
            <SectionLabel>{agentId === "auditor" ? "Contre-expertise" : revision ? "Analyse (révisée)" : "Analyse"}</SectionLabel>
            <div className="mt-3">
              {agent.text ? (
                <>
                  <Markdown source={revision ? revision.revised : agent.text} />
                  {live ? (
                    <span aria-hidden="true" className="mt-1 inline-block h-4 w-[2px] animate-caret" style={{ background: profile.color }} />
                  ) : null}
                  {revision ? (
                    <details className="mt-5 rounded-[8px] bg-mist px-4 py-3">
                      <summary className="cursor-pointer text-xs font-medium text-ink">Version initiale (contestée)</summary>
                      <div className="mt-3 opacity-80">
                        <Markdown source={revision.initial} compact />
                      </div>
                    </details>
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-ink-soft italic">Pas encore de contribution.</p>
              )}
            </div>
          </section>

          {challenges.length ? (
            <section>
              <SectionLabel>{agentId === "auditor" ? "Contestations émises" : "Contestations reçues"}</SectionLabel>
              <ul className="mt-3 space-y-2.5">
                {challenges.map((c) => (
                  <li key={c.id} className={`rounded-[8px] px-4 py-3 ${c.resolved ? "bg-mist" : "bg-poppy-lighter"}`}>
                    <div className="flex items-center gap-2">
                      <SeverityChip severity={c.severity} />
                      {agentId === "auditor" ? (
                        <span className="text-xs font-medium text-ink-soft">→ {AGENTS[c.target].name}</span>
                      ) : null}
                      <span className="ml-auto text-[10px] font-semibold tracking-wide uppercase">
                        {c.resolved ? "Résolu" : "Ouvert"}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-ink">
                      <span className="font-medium">Affirmé : </span>
                      {frTypo(c.claim)}
                    </p>
                    <p className="mt-1 text-sm text-ink">
                      <span className="font-medium">Objection : </span>
                      {c.issue}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {mcpCalls.length ? (
            <section>
              <SectionLabel>Registre IA · MCP</SectionLabel>
              <ol className="mt-2 space-y-1.5">
                {mcpCalls.map((c) => (
                  <li key={c.id} className="rounded-[8px] bg-mist px-4 py-2.5 text-[13px] text-ink">
                    <span className="mono font-medium">{c.tool}</span>
                    <span className="mono text-ink-soft">({c.args})</span>
                    <span className="mt-0.5 block">→ {c.result}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {agent.tools.length ? (
            <section>
              <SectionLabel>Outils et skills consultés</SectionLabel>
              <ol className="mt-2 space-y-1">
                {agent.tools.map((t, i) => (
                  <li key={`${t.at}-${i}`} className="flex gap-3 text-[13px]">
                    <span className="w-11 shrink-0 text-ink-soft tabular">{formatClock(t.at)}</span>
                    <span className="text-ink">{t.label}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>
        <footer className="border-t border-mist px-7 py-3 text-[11px] text-ink-soft">
          {AI_LABEL}.
        </footer>
      </aside>
    </div>
  );
}

const REVISION_HEADING = "\n---\n**Révision après contre-expertise**\n";

/** Splits « initial report / revision » (separator shared by every engine): the latest version leads. */
function splitRevision(text: string): { initial: string; revised: string } | null {
  const at = text.lastIndexOf(REVISION_HEADING);
  if (at < 0) return null;
  return { initial: text.slice(0, at).trim(), revised: text.slice(at + REVISION_HEADING.length).trim() };
}
