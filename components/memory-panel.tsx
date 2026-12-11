"use client";

import type { MemoryItem } from "@/lib/protocol";
import type { MemoryOpEntry, RunStatus } from "@/lib/useRun";
import { formatClock } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AgentDot, SectionLabel } from "./ui";
import { frTypo } from "@/lib/typo";

type Tag = "réutilisé" | "appris" | "confirmé";

const TAG_BG: Record<Tag, string> = {
  réutilisé: "#FDDADE",
  confirmé: "#FDDADE",
  appris: "#D7EBE7",
};

/**
 * Memory across deals (S3), two scopes: "Organisation" (facts about this client) and "Cabinet"
 * (firm-wide lessons). Shows the Memory-tool command lines (« view /memories/cabinet.md ») and each fact
 * as réutilisé (recalled), confirmé (recalled and re-learned) or appris (learned at the end).
 */
export function MemoryPanel({
  organisation,
  recalled,
  learned,
  ops,
  status,
}: {
  organisation: string;
  recalled: MemoryItem[];
  learned: MemoryItem[];
  ops: MemoryOpEntry[];
  status: RunStatus;
}) {
  const isCabinet = (m: MemoryItem) => m.scope === "cabinet";
  const org = { recalled: recalled.filter((m) => !isCabinet(m)), learned: learned.filter((m) => !isCabinet(m)) };
  const cab = { recalled: recalled.filter(isCabinet), learned: learned.filter(isCabinet) };

  return (
    <section
      aria-label="Mémoire de l'essaim"
      data-testid="memory-panel"
      data-recalled={recalled.length}
      data-learned={learned.length}
      className="flex flex-col gap-3"
    >
      <div className="flex items-center gap-3">
        <BrandIcon name="dataHouse" size={30} tone={recalled.length || learned.length ? "red" : "grey"} />
        <div className="min-w-0">
          <h2 className="text-[14px] font-medium text-ink">Mémoire de l&apos;essaim</h2>
          <p className="truncate text-[11.5px] font-light text-ink">Outil Memory · deux portées</p>
        </div>
      </div>

      {ops.length ? (
        <ol className="space-y-1 rounded-[8px] bg-mist px-3 py-2.5" aria-label="Commandes de l'outil Memory">
          {ops.slice(-6).map((op) => (
            <li key={op.id} className="flex animate-fade items-baseline gap-2 text-[11.5px] leading-snug text-ink" data-testid="memory-op">
              <span className="w-9 shrink-0 text-ink-soft tabular">{formatClock(op.at)}</span>
              <span className="mono min-w-0 break-all">
                <span className="font-medium">{op.command}</span> {op.path}
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <Scope
        testId="memory-scope-cabinet"
        title="Cabinet"
        subtitle="Leçons transverses, réutilisées pour tous les clients"
        recalled={cab.recalled}
        learned={cab.learned}
        empty="Aucune leçon du cabinet pour l'instant : elles s'accumulent d'un client à l'autre."
      />
      <Scope
        title="Organisation"
        subtitle={organisation}
        recalled={org.recalled}
        learned={org.learned}
        empty={
          status === "running"
            ? "Premier projet instruit pour cette organisation : rien en mémoire. Le curateur retiendra les faits réutilisables en fin d'analyse."
            : "Rien en mémoire pour cette organisation."
        }
      />
    </section>
  );
}

function Scope({
  title,
  subtitle,
  recalled,
  learned,
  empty,
  testId,
}: {
  title: string;
  subtitle: string;
  recalled: MemoryItem[];
  learned: MemoryItem[];
  empty: string;
  testId?: string;
}) {
  const recalledKeys = new Set(recalled.map((m) => m.key));
  const fresh = learned.filter((m) => !recalledKeys.has(m.key));
  const confirmed = new Set(learned.filter((m) => recalledKeys.has(m.key)).map((m) => m.key));
  return (
    <div data-testid={testId} data-count={recalled.length + fresh.length} className="rounded-[8px] bg-mist px-3.5 py-3">
      <SectionLabel
        right={
          <span className="text-[11px] font-medium text-ink tabular">
            {recalled.length} réutilisé{recalled.length > 1 ? "s" : ""} · {fresh.length} appris
          </span>
        }
      >
        {title}
      </SectionLabel>
      <p className="mt-0.5 truncate text-[11px] font-light text-ink">{subtitle}</p>
      {recalled.length === 0 && fresh.length === 0 ? (
        <p className="mt-2 text-[12px] leading-relaxed font-light text-ink">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1.5" aria-live="polite">
          {recalled.map((m) => (
            <MemoryRow key={`r-${m.key}`} item={m} tag={confirmed.has(m.key) ? "confirmé" : "réutilisé"} />
          ))}
          {fresh.map((m, i) => (
            <MemoryRow key={`l-${m.key}`} item={m} tag="appris" delayMs={i * 140} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MemoryRow({ item, tag, delayMs = 0 }: { item: MemoryItem; tag: Tag; delayMs?: number }) {
  const learnedNow = tag === "appris";
  return (
    <li
      data-testid={learnedNow ? "memory-learned" : "memory-recalled"}
      className={`rounded-[6px] bg-white px-3 py-2 ${learnedNow ? "animate-slide-in" : ""}`}
      style={learnedNow ? { animationDelay: `${delayMs}ms` } : undefined}
    >
      <span className="flex items-center gap-2">
        <span className="rounded-full px-2 py-px text-[9.5px] font-medium tracking-wide text-ink uppercase" style={{ background: TAG_BG[tag] }}>
          {tag}
        </span>
        <AgentDot agent={item.agent} size={7} />
        <span className="truncate text-[10.5px] font-light text-ink">{item.source}</span>
      </span>
      <span className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink" title={item.fact}>
        {frTypo(item.fact)}
      </span>
    </li>
  );
}
