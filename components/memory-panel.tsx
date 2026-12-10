"use client";

import type { MemoryItem } from "@/lib/protocol";
import type { RunStatus } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AgentDot, SectionLabel } from "./ui";

/** "Mémoire de l'organisation": recalled facts (réutilisé) and the ones learned at the end (appris). */
export function MemoryPanel({
  organisation,
  recalled,
  learned,
  status,
}: {
  organisation: string;
  recalled: MemoryItem[];
  learned: MemoryItem[];
  status: RunStatus;
}) {
  const recalledKeys = new Set(recalled.map((m) => m.key));
  const fresh = learned.filter((m) => !recalledKeys.has(m.key));
  const confirmed = new Set(learned.filter((m) => recalledKeys.has(m.key)).map((m) => m.key));

  return (
    <section
      aria-label="Mémoire de l'organisation"
      data-testid="memory-panel"
      data-recalled={recalled.length}
      data-learned={learned.length}
      className="rounded-[12px] bg-mist px-4 py-4"
    >
      <SectionLabel
        right={<BrandIcon name="dataHouse" size={22} tone={recalled.length || learned.length ? "red" : "grey"} />}
      >
        Mémoire de l&apos;organisation
      </SectionLabel>
      <p className="mt-1 truncate text-xs text-ink-soft">{organisation}</p>

      {recalled.length === 0 && learned.length === 0 ? (
        <p className="mt-3 text-[12px] leading-relaxed text-ink-soft">
          {status === "running"
            ? "Premier projet instruit pour cette organisation : rien en mémoire. Le curateur retiendra les faits réutilisables en fin d'analyse."
            : "Rien en mémoire pour cette organisation."}
        </p>
      ) : (
        <ul className="mt-3 space-y-2" aria-live="polite">
          {recalled.map((m) => (
            <MemoryRow key={`r-${m.key}`} item={m} tag={confirmed.has(m.key) ? "confirmé" : "réutilisé"} />
          ))}
          {fresh.map((m, i) => (
            <MemoryRow key={`l-${m.key}`} item={m} tag="appris" delayMs={i * 140} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MemoryRow({ item, tag, delayMs = 0 }: { item: MemoryItem; tag: "réutilisé" | "appris" | "confirmé"; delayMs?: number }) {
  const learnedNow = tag === "appris";
  return (
    <li
      data-testid={tag === "appris" ? "memory-learned" : "memory-recalled"}
      className={`rounded-[8px] bg-white px-3 py-2.5 ${learnedNow ? "animate-slide-in" : ""}`}
      style={learnedNow ? { animationDelay: `${delayMs}ms` } : undefined}
    >
      <span className="flex items-center gap-2">
        <span
          className="rounded-full px-2 py-px text-[9.5px] font-semibold tracking-wide uppercase"
          style={{ background: learnedNow ? "#D7EBE7" : "#FDDADE" }}
        >
          {tag}
        </span>
        <AgentDot agent={item.agent} size={7} />
        <span className="truncate text-[10.5px] text-ink-soft">{item.source}</span>
      </span>
      <span className="mt-1 block text-[12px] leading-snug text-ink">{item.fact}</span>
    </li>
  );
}
