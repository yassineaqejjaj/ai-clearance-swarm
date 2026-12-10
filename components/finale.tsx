"use client";

import { useEffect, useRef } from "react";
import { RISK_LABEL, ROLE_LABEL, VERDICT_LABEL, type Dossier } from "@/lib/dossier";
import type { MemoryItem } from "@/lib/protocol";
import { formatDuration, riskFlip, type ChallengeEntry, type VerdictEntry } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import type { StageCase } from "./clearance-app";
import { DocxButton } from "./docx-button";
import type { Toast } from "./toasts";
import { Glyph, VERDICT_COLOR, tint } from "./ui";

/** The closing moment: "Dossier prêt en 2 min 07 s" vs "15 jours · 5 experts". */
export function Finale({
  dossier,
  elapsedMs,
  stageCase,
  learned,
  recalled,
  verdicts,
  challenges,
  speed,
  notify,
  onClose,
  onOpenDossier,
  onNextProject,
}: {
  dossier: Dossier;
  elapsedMs: number;
  stageCase: StageCase;
  learned: MemoryItem[];
  recalled: MemoryItem[];
  verdicts: VerdictEntry[];
  challenges: ChallengeEntry[];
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

  const color = VERDICT_COLOR[dossier.verdict];
  const accelerated = speed !== 1;
  const shownMs = elapsedMs * speed;
  const flip = riskFlip(verdicts);
  const blockingChallenges = challenges.filter((c) => c.severity === "bloquant").length;
  const recalledSources = [...new Set(recalled.map((m) => m.source))];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6" role="presentation">
      <div className="absolute inset-0 animate-fade bg-[rgb(255_255_255/0.78)] backdrop-blur-[3px]" aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="finale-title"
        data-testid="finale"
        data-verdict={dossier.verdict}
        data-risk={dossier.riskClass}
        tabIndex={-1}
        className="scroll-thin relative max-h-[calc(100dvh-48px)] w-full max-w-[1080px] animate-pop overflow-y-auto rounded-[16px] border border-mist-deep bg-white outline-none 2xl:max-w-[1320px]"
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

        <div className="grid grid-cols-1 gap-10 px-10 pt-9 pb-8 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <h2 id="finale-title" className="text-[22px] font-light text-ink">
              Dossier prêt en
            </h2>
            <p className="mt-1 text-[clamp(3.5rem,7vw,5.75rem)] leading-none font-semibold tracking-[-0.03em] text-poppy tabular 2xl:text-[120px]">
              {formatDuration(shownMs)}
            </p>
            {accelerated ? (
              <p className="mt-2 text-xs text-ink-soft" data-testid="finale-replay-note">
                Rejeu enregistré, joué en accéléré ×{Number(speed.toFixed(2)).toLocaleString("fr-FR")} (durée réelle de l&apos;exécution enregistrée)
              </p>
            ) : null}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-[10px] bg-mist px-4 py-3.5">
                <p className="text-2xl font-semibold text-ink tabular">
                  {stageCase.manualReviewDays} jours
                </p>
                <p className="text-xs text-ink-soft">
                  de revue manuelle · {stageCase.manualExperts} experts
                </p>
              </div>
              <div className="rounded-[10px] bg-mist px-4 py-3.5">
                <p className="text-2xl font-semibold text-ink tabular">6 agents</p>
                <p className="text-xs text-ink-soft">dont un auditeur qui conteste</p>
              </div>
            </div>
            {challenges.length ? (
              <p className="mt-5 text-[15px] leading-snug text-ink" data-testid="finale-challenges">
                L&apos;auditeur a contesté <span className="font-semibold">{challenges.length} conclusion{challenges.length > 1 ? "s" : ""}</span>
                {blockingChallenges ? ` (${blockingChallenges} bloquante${blockingChallenges > 1 ? "s" : ""})` : ""}
                {flip ? (
                  <>
                    {" "}→ requalification : <s className="text-ink-soft">{RISK_LABEL[flip.before].toLowerCase()}</s>{" "}
                    <span className="font-semibold text-poppy">→ {RISK_LABEL[flip.after].toLowerCase()}</span>
                  </>
                ) : null}
                .
              </p>
            ) : null}
            <p className="mt-3 text-[15px] leading-relaxed font-light text-ink">
              L&apos;humain ne rédige plus : il <span className="font-medium">valide</span>, section par section.
            </p>
            {recalled.length ? (
              <p
                className="mt-4 inline-flex max-w-full items-center gap-2 rounded-full bg-[#D7EBE7] px-3 py-1.5 text-xs font-medium text-ink"
                data-testid="finale-recalled"
              >
                <BrandIcon name="dataHouse" size={18} />
                <span className="truncate">
                  L&apos;équipe se souvient : {recalled.length} fait{recalled.length > 1 ? "s" : ""} réutilisé
                  {recalled.length > 1 ? "s" : ""} de {recalledSources.join(", ")}
                </span>
              </p>
            ) : null}
            {learned.length ? (
              <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#D7EBE7] px-3 py-1.5 text-xs font-medium text-ink">
                <BrandIcon name="dataHouse" size={18} />
                {learned.length} fait{learned.length > 1 ? "s" : ""} mémorisé{learned.length > 1 ? "s" : ""} pour{" "}
                {dossier.organisation || stageCase.organisation}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col">
            <div className="rounded-[12px] px-5 py-4" style={{ background: tint(color, 0.2) }}>
              <p className="text-[11px] font-medium tracking-[0.14em] uppercase">{dossier.projectName}</p>
              <p className="mt-1 text-[32px] leading-tight font-semibold text-ink">{VERDICT_LABEL[dossier.verdict]}</p>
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
              <p className="mt-3 text-xs text-ink-soft">
                {dossier.conditions.length} condition{dossier.conditions.length > 1 ? "s" : ""} avant mise en production ·{" "}
                {dossier.gaps.filter((g) => g.severity === "bloquant").length} écart(s) bloquant(s)
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-mist px-10 py-5">
          <DocxButton
            dossier={dossier}
            onDone={(name) => notify({ tone: "success", title: "Dossier téléchargé", body: name })}
            onError={(message) => notify({ tone: "alert", title: "Téléchargement impossible", body: message })}
          />
          <button
            type="button"
            onClick={onOpenDossier}
            className="inline-flex h-12 items-center gap-2.5 rounded-full border border-mist-deep bg-white px-6 text-[15px] font-medium text-ink hover:bg-mist"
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
        <p className="px-10 pb-4 text-[11px] text-ink-soft">Généré par IA — à valider par des experts humains.</p>
      </div>
    </div>
  );
}
