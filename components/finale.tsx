"use client";

import { useEffect, useRef } from "react";
import { RISK_LABEL, ROLE_LABEL, VERDICT_LABEL, type Dossier, type Verdict } from "@/lib/dossier";
import { formatDuration, riskFlip, type RunState } from "@/lib/useRun";
import { BrandIcon, type BrandIconName } from "./brand-icons";
import type { StageCase } from "./clearance-app";
import { DownloadButton } from "./docx-button";
import type { Toast } from "./toasts";
import { AI_LABEL, Glyph, Pill, StatTile, VERDICT_COLOR, tint } from "./ui";
import { frTypo } from "@/lib/typo";

const VERDICT_ICON: Record<Verdict, BrandIconName> = {
  GO: "statusOnTrack",
  GO_SOUS_CONDITIONS: "statusAtRisk",
  NO_GO: "statusCritical",
};

/** The closing moment: "Dossier prêt en 2 min 07 s" vs "15 jours · 5 experts", and both deliverables. */
export function Finale({
  dossier,
  run,
  elapsedMs,
  stageCase,
  speed,
  notify,
  onClose,
  onOpenDossier,
  onNextProject,
}: {
  dossier: Dossier;
  run: RunState;
  elapsedMs: number;
  stageCase: StageCase;
  /** Replay speed factor (1 for live runs): an accelerated replay shows its recorded duration. */
  speed: number;
  notify: (toast: Omit<Toast, "id">) => void;
  onClose: () => void;
  onOpenDossier: () => void;
  onNextProject: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Focus the dialog itself (not a button): no focus ring flashing on stage, Tab still reaches the actions.
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { learned, recalled, verdicts, challenges } = run;
  const color = VERDICT_COLOR[dossier.verdict] ?? "#9B9B98";
  const accelerated = speed !== 1;
  const shownMs = elapsedMs * speed;
  const flip = riskFlip(verdicts);
  const blockingChallenges = challenges.filter((c) => c.severity === "bloquant").length;
  const recalledSources = [...new Set(recalled.map((m) => m.source))];
  const agentsCount = new Set([...run.roster, ...run.escalations.map((e) => e.to)]).size;
  const learnedCabinet = learned.filter((m) => m.scope === "cabinet").length;
  const learnedOrg = learned.length - learnedCabinet;
  const blockingGaps = dossier.gaps.filter((g) => g.severity === "bloquant").length;
  const voice = dossier.voice === "devoteam" || run.skillsApplied.some((s) => s.skill === "devoteam-voice");

  const onDone = (name: string) => notify({ tone: "success", title: "Fichier téléchargé", body: name, durationMs: 3000 });
  const onError = (message: string) => notify({ tone: "alert", title: "Téléchargement impossible", body: message });

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6" role="presentation">
      <div className="absolute inset-0 animate-fade bg-[rgb(255_255_255/0.85)]" aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="finale-title"
        data-testid="finale"
        data-verdict={dossier.verdict}
        data-risk={dossier.riskClass}
        tabIndex={-1}
        className="scroll-thin relative max-h-[calc(100dvh-48px)] w-full max-w-[1120px] animate-pop overflow-y-auto rounded-[8px] border border-mist bg-white outline-none 2xl:max-w-[1340px]"
      >
        <div className="flex items-center justify-between bg-poppy px-8 py-3">
          <p className="text-[12px] font-medium tracking-[0.16em] text-white uppercase">Dossier de décision prêt</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Revenir à la salle de crise"
            className="rounded-full p-1.5 text-white hover:bg-white/15"
          >
            <Glyph name="close" size={20} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-10 px-10 pt-8 pb-7 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <h2 id="finale-title" className="text-[22px] font-light text-ink">
              Dossier prêt en
            </h2>
            <p className="mt-1 text-[clamp(3.5rem,7vw,5.75rem)] leading-none font-semibold tracking-[-0.03em] text-poppy tabular 2xl:text-[120px]">
              {formatDuration(shownMs)}
            </p>
            {accelerated ? (
              <p className="mt-2 text-xs font-light text-ink" data-testid="finale-replay-note">
                Rejeu enregistré, joué en accéléré ×{Number(speed.toFixed(2)).toLocaleString("fr-FR")} (durée réelle de
                l&apos;exécution enregistrée)
              </p>
            ) : null}
            <div className="mt-5 grid grid-cols-3 gap-3">
              <StatTile value={`${stageCase.manualReviewDays} j`} label={`de revue manuelle · ${stageCase.manualExperts} experts`} />
              <StatTile value={agentsCount} label="agents, dont un auditeur qui conteste" />
              <StatTile value={challenges.length} label={`contestation${challenges.length > 1 ? "s" : ""} de l'auditeur`} />
            </div>
            {challenges.length ? (
              <p className="mt-5 text-[15px] leading-snug font-light text-ink" data-testid="finale-challenges">
                L&apos;auditeur a contesté <span className="font-medium">{challenges.length} conclusion{challenges.length > 1 ? "s" : ""}</span>
                {blockingChallenges ? ` (${blockingChallenges} bloquante${blockingChallenges > 1 ? "s" : ""})` : ""}
                {flip ? (
                  <>
                    {" "}→ requalification : <s>{RISK_LABEL[flip.before].toLowerCase()}</s>{" "}
                    <span className="font-semibold text-poppy">→ {RISK_LABEL[flip.after].toLowerCase()}</span>
                  </>
                ) : null}
                .
              </p>
            ) : null}
            <ul className="mt-3 space-y-1 text-[13.5px] leading-snug font-light text-ink">
              {run.escalations.length ? <li>Escalade : qualification confirmée par l&apos;associé·e juridique senior.</li> : null}
              {run.vote?.result ? (
                <li>
                  Vote à trois voix : <span className="font-medium">{frTypo(run.vote.result.decision)}</span>.
                </li>
              ) : null}
              {dossier.deepDives?.length ? (
                <li>
                  {dossier.deepDives.length} approfondissement{dossier.deepDives.length > 1 ? "s" : ""} sur les hypothèses les plus
                  risquées.
                </li>
              ) : null}
              <li>
                L&apos;humain ne rédige plus : il <span className="font-medium">valide</span>, section par section.
              </li>
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              {recalled.length ? (
                <Pill testId="finale-recalled" className="max-w-full">
                  <BrandIcon name="dataHouse" size={16} />
                  <span className="truncate">
                    L&apos;équipe se souvient : {recalled.length} fait{recalled.length > 1 ? "s" : ""} réutilisé
                    {recalled.length > 1 ? "s" : ""} de {recalledSources.join(", ")}
                  </span>
                </Pill>
              ) : null}
              {learned.length ? (
                <Pill>
                  <BrandIcon name="dataHouse" size={16} />
                  {learnedOrg} fait{learnedOrg > 1 ? "s" : ""} pour {dossier.organisation || stageCase.organisation}
                  {learnedCabinet ? ` · ${learnedCabinet} leçon${learnedCabinet > 1 ? "s" : ""} pour le cabinet` : ""}
                </Pill>
              ) : null}
              {voice ? <Pill>Voix Devoteam appliquée</Pill> : null}
            </div>
          </div>

          <div className="flex flex-col">
            <div className="rounded-[8px] px-5 py-4" style={{ background: tint(color, 0.2) }}>
              <p className="text-[11px] font-medium tracking-[0.14em] uppercase">{dossier.projectName}</p>
              <div className="mt-1 flex items-center gap-3">
                <BrandIcon name={VERDICT_ICON[dossier.verdict]} size={40} tone={dossier.verdict === "NO_GO" ? "red" : "grey"} />
                <p className="text-[32px] leading-tight font-semibold text-ink">{VERDICT_LABEL[dossier.verdict]}</p>
              </div>
              <p className="text-sm font-medium text-ink">
                {RISK_LABEL[dossier.riskClass]} · {ROLE_LABEL[dossier.role]}
              </p>
            </div>
            <ul className="mt-4 space-y-2.5">
              {dossier.executiveSummary.slice(0, 3).map((line, i) => (
                <li key={i} className="flex gap-3 text-[14px] leading-snug text-ink 2xl:text-[17px]">
                  <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-poppy" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            {dossier.conditions.length ? (
              <p className="mt-3 text-xs font-light text-ink">
                {dossier.conditions.length} condition{dossier.conditions.length > 1 ? "s" : ""} avant mise en production ·{" "}
                {blockingGaps} écart{blockingGaps > 1 ? "s" : ""} bloquant{blockingGaps > 1 ? "s" : ""}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-mist px-10 py-5">
          <DownloadButton kind="docx" dossier={dossier} onDone={onDone} onError={onError} />
          <DownloadButton kind="pptx" dossier={dossier} variant="secondary" onDone={onDone} onError={onError} />
          <button
            type="button"
            onClick={onOpenDossier}
            className="inline-flex h-12 items-center gap-2.5 rounded-full bg-mist px-6 text-[15px] font-medium text-ink hover:bg-mist-deep"
          >
            <Glyph name="doc" size={19} />
            Voir le dossier
          </button>
          <button
            type="button"
            onClick={onNextProject}
            data-testid="next-project"
            className="ml-auto inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-medium text-ink hover:bg-mist"
          >
            Projet suivant
            <Glyph name="arrow" size={19} />
          </button>
        </div>
        <p className="px-10 pb-4 text-[11px] font-light text-ink">{AI_LABEL}.</p>
      </div>
    </div>
  );
}
