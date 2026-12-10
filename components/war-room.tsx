"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentId } from "@/lib/agents";
import { Markdown } from "@/lib/markdown";
import { formatClock, replaySpeed, useElapsed, type RunState } from "@/lib/useRun";
import { AgentDrawer } from "./agent-drawer";
import type { StageCase } from "./clearance-app";
import { Constellation } from "./constellation";
import { Finale } from "./finale";
import { ChallengesList, SectionsProgress } from "./live-dossier";
import { MemoryPanel } from "./memory-panel";
import { Ticker } from "./ticker";
import type { Toast } from "./toasts";
import { BrandLockup, EngineBadge, Glyph, SectionLabel, formatTokens, formatUsd } from "./ui";
import { VerdictBanner } from "./verdict-banner";

export function WarRoom({
  brandName,
  run,
  stageCase,
  notify,
  onStop,
  onRetry,
  onBackToLobby,
  onNextProject,
  onOpenDossier,
}: {
  brandName: string;
  run: RunState;
  stageCase: StageCase;
  notify: (toast: Omit<Toast, "id">) => void;
  onStop: () => void;
  onRetry: (asReplay: boolean) => void;
  onBackToLobby: () => void;
  onNextProject: () => void;
  onOpenDossier: () => void;
}) {
  const [openAgent, setOpenAgent] = useState<AgentId | null>(null);
  const closeDrawer = useCallback(() => setOpenAgent(null), []);
  const elapsed = useElapsed(run.startedAt, run.endedAt);

  // The flip is carried by the verdict banner itself (big strip, flash, shake): one place for the eye.

  // A live engine was requested but the server fell back to the recorded replay: say so, once per run.
  const requestedEngine = run.request?.engine;
  const fellBack = run.engine === "replay" && (requestedEngine === "direct" || requestedEngine === "managed");
  const fallbackKey = fellBack ? (run.runId ?? "") : "";
  const notifiedFallback = useRef("");
  useEffect(() => {
    if (!fallbackKey || notifiedFallback.current === fallbackKey) return;
    notifiedFallback.current = fallbackKey;
    notify({
      tone: "info",
      title: "Moteur en direct indisponible",
      body: "Aucune clé API (ou code d'accès) sur ce déploiement : démonstration en rejeu enregistré.",
      durationMs: 8000,
    });
  }, [fallbackKey, notify]);

  // An accelerated replay shows the recorded duration (elapsed × speed), with the factor next to it.
  const speed = replaySpeed(run);
  const shownElapsed = elapsed * speed;

  // Finale: shortly after completion, once per run.
  const ready = run.status === "completed" && Boolean(run.dossier);
  const [finaleFor, setFinaleFor] = useState<string | null>(null);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const runKey = run.runId ?? String(run.startedAt ?? "");
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setFinaleFor(runKey), 700);
    return () => window.clearTimeout(timer);
  }, [ready, runKey]);
  const finaleOpen = ready && finaleFor === runKey && dismissedFor !== runKey && !openAgent;
  const closeFinale = useCallback(() => setDismissedFor(runKey), [runKey]);

  const metrics = run.metrics;
  const totalTokens = metrics ? metrics.inputTokens + metrics.outputTokens : 0;
  const organisation = run.organisation ?? stageCase.organisation;
  const title = run.caseTitle ?? stageCase.title;
  const isDemoCase = stageCase.id !== "custom";

  return (
    <div
      data-testid="war-room"
      data-status={run.status}
      className="flex h-dvh min-h-[640px] flex-col overflow-hidden bg-white"
    >
      {/* Top bar ------------------------------------------------------------------------------ */}
      <header className="flex h-[88px] shrink-0 items-center gap-6 border-b border-mist px-6">
        <div className="flex min-w-0 flex-1 items-center gap-5">
          <BrandLockup brandName={brandName} compact />
          <span aria-hidden="true" className="h-9 w-px bg-mist-deep" />
          <div className="min-w-0">
            <h1 className="truncate text-xl leading-tight font-semibold text-ink">{title}</h1>
            <p className="truncate text-xs text-ink-soft">{organisation}</p>
          </div>
          <EngineBadge engine={run.engine} />
        </div>

        <div className="flex shrink-0 items-center gap-4" aria-label="Chronomètre">
          <span
            className="inline-block w-[3em] text-right text-[44px] leading-none font-semibold tracking-[-0.02em] text-poppy tabular"
            role="timer"
            aria-live="off"
          >
            {formatClock(shownElapsed)}
          </span>
          <span className="flex flex-col text-xs leading-tight text-ink-soft">
            {speed !== 1 ? (
              <span className="font-medium text-poppy" title="Rejeu enregistré joué en accéléré : le chronomètre affiche la durée enregistrée">
                rejeu ×{Number(speed.toFixed(2)).toLocaleString("fr-FR")}
              </span>
            ) : null}
            <span className="font-medium text-ink">vs revue manuelle</span>
            <span>
              {stageCase.manualReviewDays} jours · {stageCase.manualExperts} experts
            </span>
          </span>
        </div>

        <div className="flex flex-1 items-center justify-end gap-4">
          <div className="text-right text-xs leading-tight text-ink-soft tabular" aria-label="Consommation">
            <span className="block">
              <span className="font-medium text-ink">{formatTokens(totalTokens)}</span> jetons
            </span>
            <span className="block">{metrics ? `≈ ${formatUsd(metrics.costUsd)}` : "—"}</span>
          </div>
          {run.status === "running" ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-mist-deep px-5 text-sm font-medium text-ink hover:border-poppy hover:bg-poppy-lighter"
            >
              <Glyph name="stop" size={14} />
              Arrêter
            </button>
          ) : run.status === "completed" && run.dossier ? (
            <button
              type="button"
              onClick={() => setDismissedFor(null)}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-poppy px-5 text-sm font-medium text-white hover:bg-poppy-dark"
            >
              <Glyph name="doc" size={16} />
              Résultat
            </button>
          ) : (
            <button
              type="button"
              onClick={onBackToLobby}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-mist-deep px-5 text-sm font-medium text-ink hover:bg-mist"
            >
              Accueil
            </button>
          )}
        </div>
      </header>

      {/* Stage ----------------------------------------------------------------------------------- */}
      <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(0,1fr)_300px] gap-4 px-4 py-4 min-[1440px]:grid-cols-[232px_minmax(0,1fr)_360px] min-[1440px]:gap-6 min-[1440px]:px-6 min-[1440px]:py-5 2xl:grid-cols-[320px_minmax(0,1fr)_440px]">
        <aside className="scroll-thin flex min-h-0 flex-col gap-4 overflow-y-auto pr-1" aria-label="Contexte">
          <ProjectSheet sheet={stageCase.sheet} collapsedByDefault={Boolean(run.plan)} />
          {run.plan ? (
            <section className="animate-rise rounded-[12px] bg-beige px-4 py-4" aria-label="Lecture du coordinateur">
              <SectionLabel>Lecture du coordinateur</SectionLabel>
              <p className="mt-2 text-[12.5px] leading-relaxed text-ink">{run.plan.summary}</p>
            </section>
          ) : null}
          <MemoryPanel organisation={organisation} recalled={run.recalled} learned={run.learned} status={run.status} />
        </aside>

        <main className="min-h-0 min-w-0" aria-label="Salle de crise">
          <Constellation run={run} onOpenAgent={setOpenAgent} />
        </main>

        <aside className="scroll-thin -mx-2 flex min-h-0 flex-col gap-5 overflow-y-auto px-2 py-1" aria-label="Dossier en construction">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-ink">Dossier en construction</h2>
            {run.dossier ? (
              <button
                type="button"
                onClick={onOpenDossier}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-poppy-lighter px-3 text-xs font-medium text-ink hover:bg-poppy-light"
              >
                Ouvrir
                <Glyph name="chevron" size={14} />
              </button>
            ) : null}
          </div>
          <VerdictBanner verdicts={run.verdicts} final={Boolean(run.dossier)} />
          <ChallengesList run={run} onOpenAgent={setOpenAgent} />
          <SectionsProgress run={run} onOpenAgent={setOpenAgent} />
        </aside>
      </div>

      <Ticker timeline={run.timeline} />

      {/* Overlays -------------------------------------------------------------------------------- */}
      {openAgent ? <AgentDrawer agentId={openAgent} run={run} onClose={closeDrawer} /> : null}

      {finaleOpen && run.dossier ? (
        <Finale
          dossier={run.dossier}
          elapsedMs={elapsed}
          stageCase={stageCase}
          learned={run.learned}
          recalled={run.recalled}
          verdicts={run.verdicts}
          challenges={run.challenges}
          speed={speed}
          notify={notify}
          onClose={closeFinale}
          onOpenDossier={onOpenDossier}
          onNextProject={onNextProject}
        />
      ) : null}

      {run.status === "error" && run.error ? (
        <ErrorPanel
          message={run.error.message}
          httpStatus={run.error.httpStatus}
          canReplay={isDemoCase && run.engine !== "replay" && run.request?.engine !== "replay"}
          canRetry={run.error.recoverable}
          onRetry={onRetry}
          onBackToLobby={onBackToLobby}
        />
      ) : null}

      {run.status === "stopped" ? (
        <div className="fixed inset-x-0 bottom-16 z-40 flex justify-center px-4">
          <div role="status" className="flex animate-rise items-center gap-4 rounded-full border border-mist-deep bg-white py-2 pr-2 pl-5">
            <span className="text-sm text-ink">
              Analyse arrêtée à <span className="font-semibold tabular">{formatClock(elapsed)}</span>
            </span>
            <button
              type="button"
              onClick={() => onRetry(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-poppy px-4 text-sm font-medium text-white hover:bg-poppy-dark"
            >
              <Glyph name="refresh" size={15} />
              Relancer
            </button>
            <button
              type="button"
              onClick={onBackToLobby}
              className="inline-flex h-9 items-center rounded-full px-4 text-sm font-medium text-ink hover:bg-mist"
            >
              Accueil
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProjectSheet({ sheet, collapsedByDefault }: { sheet: string; collapsedByDefault: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? !collapsedByDefault;
  return (
    <section className="rounded-[12px] bg-mist" aria-label="Fiche projet">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setOpen(!expanded)}
        className="flex w-full items-center justify-between rounded-[12px] px-4 py-3.5 text-left"
      >
        <span className="text-[11px] font-medium tracking-[0.14em] text-ink-soft uppercase">Fiche projet</span>
        <Glyph name="chevron" size={16} className={`text-ink-soft transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>
      {expanded ? (
        <div className="scroll-thin max-h-[320px] overflow-y-auto px-4 pb-4">
          <Markdown source={sheet} compact />
        </div>
      ) : null}
    </section>
  );
}

function ErrorPanel({
  message,
  httpStatus,
  canReplay,
  canRetry,
  onRetry,
  onBackToLobby,
}: {
  message: string;
  httpStatus?: number;
  canReplay: boolean;
  canRetry: boolean;
  onRetry: (asReplay: boolean) => void;
  onBackToLobby: () => void;
}) {
  // Focus the dialog itself rather than a button: no heavy focus ring on stage, Tab reaches the actions.
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => dialogRef.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6">
      <div className="absolute inset-0 animate-fade bg-[rgb(255_255_255/0.75)]" aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="run-error-title"
        aria-describedby="run-error-message"
        className="relative w-full max-w-[560px] animate-pop overflow-hidden rounded-[14px] border border-mist-deep bg-white outline-none"
      >
        <div className="bg-poppy px-6 py-2.5 text-[12px] font-medium tracking-[0.16em] text-white uppercase">Incident</div>
        <div className="px-7 py-6">
          <h2 id="run-error-title" className="text-xl font-semibold text-ink">
            L&apos;analyse s&apos;est interrompue
          </h2>
          <p id="run-error-message" className="mt-2 text-[15px] leading-relaxed text-ink">
            {frenchError(message)}
          </p>
          {httpStatus === 401 ? (
            <p className="mt-2 text-sm text-ink-soft">Saisissez le code d&apos;accès dans les réglages (roue crantée de l&apos;accueil).</p>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-3">
            {canReplay ? (
              <button
                type="button"
                onClick={() => onRetry(true)}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-poppy px-5 text-sm font-medium text-white hover:bg-poppy-dark"
              >
                <Glyph name="play" size={14} />
                Relancer en rejeu enregistré
              </button>
            ) : null}
            {canRetry ? (
              <button
                type="button"
                onClick={() => onRetry(false)}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-mist-deep px-5 text-sm font-medium text-ink hover:bg-mist"
              >
                <Glyph name="refresh" size={15} />
                Réessayer
              </button>
            ) : null}
            <button
              type="button"
              onClick={onBackToLobby}
              className="inline-flex h-11 items-center rounded-full px-5 text-sm font-medium text-ink hover:bg-mist"
            >
              Retour à l&apos;accueil
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Known API error codes, in French for the stage; anything else is shown as received. */
const API_ERRORS: { pattern: RegExp; message: string }[] = [
  { pattern: /overloaded_error|\b529\b|overloaded/i, message: "Le service Claude est momentanément surchargé. Réessayez dans un instant ou relancez en rejeu enregistré." },
  { pattern: /rate_limit_error|\b429\b/i, message: "Limite de débit de l'API atteinte. Patientez quelques secondes avant de relancer." },
  { pattern: /authentication_error|invalid x-api-key|\b401\b.*api/i, message: "Clé API refusée par le service Claude : vérifiez la configuration du serveur." },
  { pattern: /permission_error/i, message: "Cette clé API n'a pas accès au modèle ou à la fonctionnalité demandée." },
  { pattern: /api_error|internal server error/i, message: "Erreur interne du service Claude. Réessayez dans un instant." },
];

function frenchError(message: string): string {
  return API_ERRORS.find((e) => e.pattern.test(message))?.message ?? message;
}
