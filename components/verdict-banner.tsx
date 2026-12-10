"use client";

import { useEffect, useState } from "react";
import { RISK_LABEL, VERDICT_LABEL, type RiskClass, type Verdict } from "@/lib/dossier";
import type { VerdictEntry } from "@/lib/useRun";
import { BrandIcon, type BrandIconName } from "./brand-icons";
import { VERDICT_COLOR, tint } from "./ui";

const VERDICT_ICON: Record<Verdict, BrandIconName> = {
  GO: "statusOnTrack",
  GO_SOUS_CONDITIONS: "statusAtRisk",
  NO_GO: "statusCritical",
};

/** Card tint follows the risk class (what actually flips), not the verdict (which may not change). */
function cardBackground(risk: RiskClass, verdict: Verdict): string {
  if (risk === "HAUT_RISQUE" || risk === "INTERDIT") return tint("#F8485E", 0.16);
  return tint(VERDICT_COLOR[verdict], 0.2);
}

const STRIP_MS = 5_000;

/** Big "before → after" strip shown for a few seconds after a requalification. */
function FlipStrip({ before, after }: { before: string; after: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), STRIP_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div
      data-testid="flip-strip"
      className="mb-3 animate-pop rounded-[10px] bg-poppy px-4 py-3 text-white"
    >
      <p className="text-[11px] font-semibold tracking-[0.14em] uppercase opacity-90">L&apos;auditeur a requalifié le système</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-[26px] leading-tight font-semibold 2xl:text-[32px]">
        <s className="font-normal opacity-80">{before}</s>
        <span aria-hidden="true">→</span>
        <span className="uppercase">{after}</span>
      </p>
    </div>
  );
}

/** Index of the last entry that changed the verdict or the risk class (0 when none). */
export function countFlips(verdicts: VerdictEntry[]): number {
  let flips = 0;
  for (let i = 1; i < verdicts.length; i++) {
    if (verdicts[i].verdict !== verdicts[i - 1].verdict || verdicts[i].riskClass !== verdicts[i - 1].riskClass) flips++;
  }
  return flips;
}

/**
 * The live verdict gauge. Re-mounted (key = number of flips) on each change of qualification, so the
 * flash + shake animation replays: the flip must be unmistakable from the back of the room.
 */
export function VerdictBanner({ verdicts, final }: { verdicts: VerdictEntry[]; final: boolean }) {
  const current = verdicts.at(-1);
  const flips = countFlips(verdicts);
  // The qualification before the most recent change, shown struck through.
  let previous: VerdictEntry | undefined;
  for (let i = verdicts.length - 1; i > 0; i--) {
    if (verdicts[i].riskClass !== verdicts[i - 1].riskClass || verdicts[i].verdict !== verdicts[i - 1].verdict) {
      previous = verdicts[i - 1];
      break;
    }
  }

  const announcement = current
    ? `Verdict ${final ? "final" : "provisoire"} : ${VERDICT_LABEL[current.verdict]}, ${RISK_LABEL[current.riskClass]}, confiance ${Math.round(current.confidence * 100)} %.`
    : "";

  return (
    <section
      aria-label="Verdict"
      data-testid="verdict-banner"
      data-verdict={current?.verdict ?? ""}
      data-risk={current?.riskClass ?? ""}
      data-final={final ? "1" : "0"}
      data-flips={flips}
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {!current ? (
        <div className="rounded-[12px] bg-mist px-5 py-5">
          <p className="text-[11px] font-medium tracking-[0.14em] text-ink-soft uppercase">Verdict provisoire</p>
          <p className="mt-2 animate-shimmer text-2xl font-light text-ink-soft">Qualification en cours…</p>
          <div className="mt-4 h-1.5 rounded-full bg-white" />
          <p className="mt-3 text-xs text-ink-soft">Le verdict apparaît dès le premier rapport de spécialiste.</p>
        </div>
      ) : (
        <div
          key={flips}
          className={`rounded-[12px] px-5 py-4 ${flips > 0 ? "flash-ring" : "animate-fade"}`}
          style={{ background: cardBackground(current.riskClass, current.verdict) }}
        >
          {flips > 0 && previous ? (
            <FlipStrip
              before={previous.riskClass !== current.riskClass ? RISK_LABEL[previous.riskClass] : VERDICT_LABEL[previous.verdict]}
              after={previous.riskClass !== current.riskClass ? RISK_LABEL[current.riskClass] : VERDICT_LABEL[current.verdict]}
            />
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-medium tracking-[0.14em] text-ink uppercase">
              {final ? "Verdict du dossier" : "Verdict provisoire"}
            </p>
            {flips > 0 ? (
              <span className="rounded-full bg-poppy px-3 py-0.5 text-xs font-semibold tracking-wide text-white uppercase">
                Requalifié
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full"
              style={{ background: VERDICT_COLOR[current.verdict] }}
            >
              <BrandIcon name={VERDICT_ICON[current.verdict]} size={24} tone={current.verdict === "GO_SOUS_CONDITIONS" ? "grey" : "white"} />
            </span>
            <div className="min-w-0">
              <p className="text-[22px] leading-tight font-semibold whitespace-nowrap text-ink 2xl:text-[28px]">
                {VERDICT_LABEL[current.verdict]}
              </p>
              <p className="flex flex-wrap items-baseline gap-x-2 text-lg leading-snug font-semibold text-ink">
                {RISK_LABEL[current.riskClass]}
                {previous && previous.riskClass !== current.riskClass ? (
                  <span className="text-sm font-normal text-ink-soft">
                    avant : <s>{RISK_LABEL[previous.riskClass]}</s>
                  </span>
                ) : null}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-white"
              role="meter"
              aria-label="Confiance"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(current.confidence * 100)}
            >
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out"
                style={{ width: `${Math.round(current.confidence * 100)}%`, background: "#3C3C3A" }}
              />
            </div>
            <span className="w-24 text-right text-xs font-medium text-ink tabular">
              Confiance {Math.round(current.confidence * 100)} %
            </span>
          </div>
          <p className="mt-2.5 line-clamp-3 text-[12.5px] leading-snug text-ink">{current.reason}</p>
        </div>
      )}
    </section>
  );
}
