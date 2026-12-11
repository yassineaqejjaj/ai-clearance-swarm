"use client";

/**
 * Left-column panels of the War Room besides the project sheet and the memory:
 *  - RegistryPanel: the synthetic "registre-ia" MCP server (S5), one row per mcp.call (tool, args, result);
 *  - ChannelPanel: the Messager's team channel #comite-ia (S6), brand-styled (not Slack's colours),
 *    with the delivery state of each line (delivered to the Slack webhook, or preview only).
 */

import { useEffect, useRef } from "react";
import { AGENTS } from "@/lib/agents";
import { formatClock, type McpCallEntry, type NotifyEntry, type RunStatus } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AGENT_ICON, AgentDot } from "./ui";
import { frTypo } from "@/lib/typo";

export function RegistryPanel({ calls, status }: { calls: McpCallEntry[]; status: RunStatus }) {
  const newestFirst = [...calls].reverse();
  return (
    <section aria-label="Registre IA · MCP" className="flex flex-col gap-3" data-count={calls.length}>
      <div className="flex items-center gap-3">
        <BrandIcon name="dataFoundations" size={30} tone={calls.length ? "red" : "grey"} />
        <div className="min-w-0">
          <h2 className="text-[14px] font-medium text-ink">Registre IA · MCP</h2>
          <p className="truncate text-[11.5px] font-light text-ink">
            Serveur <span className="mono">registre-ia</span> · inventaire, registre DORA, précédents
          </p>
        </div>
      </div>
      {calls.length === 0 ? (
        <p className="rounded-[8px] bg-mist px-3.5 py-3 text-[12px] leading-relaxed font-light text-ink">
          {status === "running"
            ? "Les spécialistes interrogeront le registre de l'organisation (inventaire IA, registre d'informations DORA, décisions passées du comité)."
            : "Aucun appel au registre pendant cette analyse."}
        </p>
      ) : (
        <ol className="space-y-2" aria-live="polite">
          {newestFirst.map((call, index) => (
            <li
              key={call.id}
              data-testid="mcp-call"
              data-tool={call.tool}
              className={`rounded-[8px] bg-mist px-3.5 py-2.5 ${index === 0 ? "animate-slide-in" : ""}`}
            >
              <div className="flex items-center gap-2 text-[11px]">
                <span className="w-9 shrink-0 text-ink-soft tabular">{formatClock(call.at)}</span>
                <AgentDot agent={call.agent} size={7} />
                <span className="truncate font-medium text-ink">{AGENTS[call.agent]?.name ?? call.agent}</span>
              </div>
              <p className="mt-1 text-[12px] leading-snug [overflow-wrap:anywhere] text-ink">
                <span className="mono font-medium">{call.tool}</span>
                <span className="mono text-ink-soft">({call.args})</span>
              </p>
              <p className="mt-1 flex gap-1.5 text-[12px] leading-snug text-ink">
                <span aria-hidden="true" className="shrink-0 font-medium text-poppy">
                  →
                </span>
                <span className="line-clamp-3">{call.result}</span>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function ChannelPanel({ notifications, status }: { notifications: NotifyEntry[]; status: RunStatus }) {
  const listRef = useRef<HTMLOListElement>(null);
  const channel = notifications.at(-1)?.channel ?? "#comite-ia";
  const delivered = notifications.filter((n) => n.delivered).length;

  // Chronological like a chat: keep the newest line in view (inside the panel only).
  useEffect(() => {
    const el = listRef.current;
    const scroller = el?.closest<HTMLElement>("[data-scroll-panel]");
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [notifications.length]);

  return (
    <section aria-label={`Canal ${channel}`} className="flex flex-col gap-3" data-count={notifications.length}>
      <div className="flex items-center gap-3">
        <BrandIcon name={AGENT_ICON.messenger} size={30} tone={notifications.length ? "red" : "grey"} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-medium text-ink">{channel}</h2>
          <p className="truncate text-[11.5px] font-light text-ink">
            {notifications.length === 0
              ? "Le Messager publie une ligne à chaque étape clé"
              : delivered
                ? `Webhook Slack : ${delivered}/${notifications.length} livré${delivered > 1 ? "s" : ""}`
                : "Aperçu local (webhook Slack non configuré)"}
          </p>
        </div>
      </div>
      {notifications.length === 0 ? (
        <p className="rounded-[8px] bg-mist px-3.5 py-3 text-[12px] leading-relaxed font-light text-ink">
          {status === "running" ? "En attente du premier jalon (plan envoyé)…" : "Aucun message publié."}
        </p>
      ) : (
        <ol ref={listRef} className="space-y-2" aria-live="polite">
          {notifications.map((n, index) => (
            <li
              key={n.id}
              data-testid="notify"
              data-delivered={n.delivered ? "1" : "0"}
              className={`flex gap-2.5 rounded-[8px] bg-mist px-3 py-2.5 ${index === notifications.length - 1 ? "animate-rise" : ""}`}
            >
              <BrandIcon name={AGENT_ICON.messenger} size={22} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[11px]">
                  <span className="font-medium text-ink">{AGENTS.messenger.name}</span>
                  <span className="text-ink-soft tabular">{formatClock(n.at)}</span>
                  <span
                    className="ml-auto rounded-full px-1.5 py-px text-[9.5px] font-medium tracking-wide text-ink uppercase"
                    style={{ background: n.delivered ? "#D7EBE7" : "#FFFFFF" }}
                    title={n.delivered ? "Publié dans Slack" : "Non envoyé : aperçu dans la salle uniquement"}
                  >
                    {n.delivered ? "Livré" : "Aperçu"}
                  </span>
                </p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-ink">{frTypo(n.text)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
