"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AGENTS, type AgentId } from "@/lib/agents";
import { Markdown } from "@/lib/markdown";
import { fanOutLabel, formatClock, replaySpeed, useElapsed, type FocusPanel, type RunState } from "@/lib/useRun";
import { AgentDrawer } from "./agent-drawer";
import type { StageCase } from "./clearance-app";
import { Constellation } from "./constellation";
import { Finale } from "./finale";
import { ChallengesList, DeepDivesList, EscalationNote, SectionsProgress } from "./live-dossier";
import { MemoryPanel } from "./memory-panel";
import { ChannelPanel, RegistryPanel } from "./side-panels";
import { Ticker } from "./ticker";
import type { Toast } from "./toasts";
import { AI_LABEL, BrandLockup, EngineBadge, Glyph, Pill, SectionLabel, formatTokens, formatUsd } from "./ui";
import { VerdictBanner } from "./verdict-banner";
import { VoteCard, VoteSummary } from "./vote-card";

const TAB_DWELL_MS = 3_500;
const MANUAL_HOLD_MS = 20_000;

const TABS: { id: FocusPanel; label: string }[] = [
  { id: "sheet", label: "Fiche" },
  { id: "memory", label: "Mémoire" },
  { id: "registry", label: "Registre MCP" },
  { id: "channel", label: "#comite-ia" },
];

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

  // Left column tabs, with auto-switch to the panel of the latest key moment.
  const tabs = useAutoTabs(run.focus, run.startedAt ?? 0);

  // Deep dives (S10): the running one is announced in the header and its list is scrolled into view.
  const activeDive = [...run.deepDives].reverse().find((d) => !d.answer) ?? null;
  const deepDivesRef = useRef<HTMLElement | null>(null);
  const diveCount = run.deepDives.length;
  useEffect(() => {
    if (!diveCount) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    deepDivesRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [diveCount]);

  // Finale: shortly after completion, once per run.
  const ready = run.status === "completed" && Boolean(run.dossier);
  const [finaleFor, setFinaleFor] = useState<string | null>(null);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const runKey = run.runId ?? String(run.startedAt ?? "");
  // When the team just learned something (S3), leave the memory panel on screen a little longer
  // before the finale covers it.
  const learnedCount = run.learned.length;
  useEffect(() => {
    if (!ready) return;
    if (learnedCount > 0) tabs.select("memory");
    const timer = window.setTimeout(() => setFinaleFor(runKey), learnedCount > 0 ? Math.max(1_500, 2_600 / speed) : 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, runKey]);
  const finaleOpen = ready && finaleFor === runKey && dismissedFor !== runKey && !openAgent;
  const closeFinale = useCallback(() => setDismissedFor(runKey), [runKey]);


  // Vote overlay: prominent while the vote runs, folds into the dossier column a few seconds after the
  // decision (or when the presenter closes it).
  const vote = run.vote;
  const [voteFolded, setVoteFolded] = useState<string | null>(null);
  const voteKey = vote ? `${runKey}:${vote.voteId}` : "";
  const decided = Boolean(vote?.result);
  useEffect(() => {
    if (!voteKey || !decided) return;
    const timer = window.setTimeout(() => setVoteFolded(voteKey), Math.max(3_500, 9_000 / speed));
    return () => window.clearTimeout(timer);
  }, [voteKey, decided, speed]);
  const voteOverlay = Boolean(vote) && voteFolded !== voteKey && !finaleOpen;

  const metrics = run.metrics;
  const totalTokens = metrics ? metrics.inputTokens + metrics.outputTokens : 0;
  const organisation = run.organisation ?? stageCase.organisation;
  const title = run.caseTitle ?? stageCase.title;
  const isDemoCase = stageCase.id !== "custom";
  const fanOut = fanOutLabel(run);
  const voice = run.skillsApplied.find((s) => s.skill === "devoteam-voice") ?? run.skillsApplied.at(-1);

  const counts: Record<FocusPanel, number> = {
    sheet: 0,
    memory: run.recalled.length + run.learned.length,
    registry: run.mcpCalls.length,
    channel: run.notifications.length,
  };

  return (
    <div data-testid="war-room" data-status={run.status} className="flex h-dvh min-h-[640px] flex-col overflow-hidden bg-white">
      {/* Top bar ------------------------------------------------------------------------------ */}
      <header className="flex h-[80px] shrink-0 items-center gap-6 border-b border-mist px-6">
        <div className="flex min-w-0 flex-1 items-center gap-5">
          <BrandLockup brandName={brandName} compact />
          <span aria-hidden="true" className="h-9 w-px bg-mist-deep" />
          <div className="min-w-[240px]">
            <h1 className="truncate text-xl leading-tight font-medium text-ink">{title}</h1>
            {/* The « (fictive) » disclaimer is never truncated away. */}
            <p className="flex min-w-0 items-baseline gap-1 text-xs font-light text-ink">
              <span className="truncate">{organisation.replace(/\s*\((?:fictive?|fictif)\)\s*$/i, "")}</span>
              {/\((?:fictive?|fictif)\)\s*$/i.test(organisation) ? <span className="shrink-0">(fictive)</span> : null}
            </p>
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
          <span className="flex flex-col text-xs leading-tight font-light text-ink">
            {speed !== 1 ? (
              <span className="font-medium" title="Rejeu enregistré joué en accéléré : le chronomètre affiche la durée enregistrée">
                rejeu ×{Number(speed.toFixed(2)).toLocaleString("fr-FR")}
              </span>
            ) : null}
            <span className="hidden font-medium min-[1500px]:inline">vs revue manuelle</span>
            <span className="hidden min-[1500px]:inline">
              {stageCase.manualReviewDays} jours · {stageCase.manualExperts} experts
            </span>
          </span>
        </div>

        <div className="flex flex-1 items-center justify-end gap-4">
          <div className="text-right text-xs leading-tight font-light text-ink tabular" aria-label="Consommation">
            <span className="block">
              <span className="font-medium">{formatTokens(totalTokens)}</span> jetons
            </span>
            <span className="block">{metrics ? `≈ ${formatUsd(metrics.costUsd)}` : "—"}</span>
          </div>
          {run.status === "running" ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-mist px-5 text-sm font-medium text-ink hover:bg-poppy-lighter"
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
              className="inline-flex h-11 items-center gap-2 rounded-full bg-mist px-5 text-sm font-medium text-ink hover:bg-mist-deep"
            >
              Accueil
            </button>
          )}
        </div>
      </header>

      {/* Stage ----------------------------------------------------------------------------------- */}
      <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_300px] gap-4 px-4 py-4 min-[1440px]:grid-cols-[316px_minmax(0,1fr)_336px] min-[1440px]:gap-5 min-[1440px]:px-5 2xl:grid-cols-[360px_minmax(0,1fr)_440px] 2xl:gap-6 2xl:px-6">
        <aside className="flex min-h-0 flex-col" aria-label="Contexte">
          <div role="tablist" aria-label="Panneaux de contexte" className="flex shrink-0 gap-0.5 rounded-[8px] bg-mist p-1">
            {TABS.map((t) => {
              const active = tabs.tab === t.id;
              const fresh = !active && counts[t.id] > (tabs.seen[t.id] ?? 0);
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={active}
                  aria-controls={`panel-${t.id}`}
                  data-testid={`tab-${t.id}`}
                  onClick={() => tabs.select(t.id)}
                  className={`relative flex h-9 min-w-0 flex-auto items-center justify-center gap-1 rounded-[6px] px-1.5 text-[11px] font-medium whitespace-nowrap text-ink transition-colors 2xl:text-[12px] ${
                    active ? "bg-white" : "hover:bg-white/60"
                  }`}
                >
                  <span>{t.label}</span>
                  {counts[t.id] ? <span className="shrink-0 text-[10px] font-semibold text-poppy tabular">{counts[t.id]}</span> : null}
                  {fresh ? <span aria-hidden="true" className="absolute top-1 right-1 size-1.5 animate-breathe rounded-full bg-poppy" /> : null}
                </button>
              );
            })}
          </div>
          <TabPanels active={tabs.tab} onSeen={tabs.markSeen} counts={counts}>
            {{
              sheet: (
                <div className="flex flex-col gap-3">
                  {run.plan ? (
                    <section className="animate-rise rounded-[8px] bg-beige px-4 py-3.5" aria-label="Lecture du coordinateur">
                      <SectionLabel>Lecture du coordinateur</SectionLabel>
                      <p className="mt-2 text-[12.5px] leading-relaxed text-ink">{run.plan.summary}</p>
                    </section>
                  ) : null}
                  <section className="rounded-[8px] bg-mist px-4 py-3.5" aria-label="Fiche projet">
                    <SectionLabel>Fiche projet</SectionLabel>
                    <div className="mt-2">
                      <Markdown source={stageCase.sheet} compact />
                    </div>
                  </section>
                </div>
              ),
              memory: (
                <MemoryPanel
                  organisation={organisation}
                  recalled={run.recalled}
                  learned={run.learned}
                  ops={run.memoryOps}
                  status={run.status}
                />
              ),
              registry: <RegistryPanel calls={run.mcpCalls} status={run.status} />,
              channel: <ChannelPanel notifications={run.notifications} status={run.status} />,
            }}
          </TabPanels>
        </aside>

        <main className="relative flex min-h-0 min-w-0 flex-col gap-2" aria-label="Salle de crise">
          <div className="flex h-7 shrink-0 items-center gap-2 overflow-hidden" aria-label="Jalons de l'essaim">
            {fanOut ? (
              <Pill testId="fanout" className="animate-fade" title="Les quatre briefs partent dans un seul message : les spécialistes travaillent en parallèle.">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-poppy" />
                {fanOut}
              </Pill>
            ) : (
              <span className="text-[11.5px] font-light text-ink">
                {run.status === "running" ? "Le coordinateur lit la fiche et prépare les briefs…" : ""}
              </span>
            )}
            {run.mcpCalls.length ? (
              <Pill className="animate-fade">
                {run.mcpCalls.length} appel{run.mcpCalls.length > 1 ? "s" : ""} MCP
              </Pill>
            ) : null}
            {run.escalations.length ? (
              <Pill className="animate-fade" title={`Escalade vers ${AGENTS.senior.name}`}>
                Escalade senior
              </Pill>
            ) : null}
            {activeDive ? (
              <Pill testId="deepdive-badge" className="animate-fade" title={activeDive.question}>
                <span aria-hidden="true" className="size-1.5 rounded-full bg-poppy" />
                Approfondissement n°{"\u00A0"}{activeDive.iteration} · {AGENTS[activeDive.investigator]?.name ?? activeDive.investigator}
              </Pill>
            ) : null}
            {voice ? (
              <Pill
                testId="skill-applied"
                className="animate-fade"
                title={`Skill ${voice.skill} appliquée par ${AGENTS[voice.agent]?.name ?? voice.agent}`}
              >
                {voice.label}
              </Pill>
            ) : null}
          </div>
          <div className="relative min-h-0 flex-1">
            <Constellation run={run} onOpenAgent={setOpenAgent} onOpenChannel={() => tabs.select("channel")} />
            {voteOverlay && vote ? (
              <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-[rgb(255_255_255/0.85)] p-2 pt-[4vh]">
                <VoteCard vote={vote} onClose={() => setVoteFolded(voteKey)} />
              </div>
            ) : null}
          </div>
        </main>

        <aside className="scroll-thin -mx-2 flex min-h-0 flex-col gap-4 overflow-y-auto px-2 py-1" aria-label="Dossier en construction">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-medium text-ink">Dossier en construction</h2>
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
          <EscalationNote run={run} onOpenAgent={setOpenAgent} />
          {vote && !voteOverlay ? <VoteSummary vote={vote} onExpand={() => setVoteFolded(null)} /> : null}
          {run.deepDives.length ? (
            <section ref={deepDivesRef} aria-label="Approfondissements" className="scroll-mt-2">
              <SectionLabel
                right={
                  <span className="text-xs font-medium text-ink tabular">
                    {run.deepDives.filter((d) => d.answer).length}/{run.deepDives.length}
                  </span>
                }
              >
                Approfondissements
              </SectionLabel>
              <div className="mt-2">
                <DeepDivesList entries={run.deepDives} final={Boolean(run.dossier?.deepDives)} compact />
              </div>
            </section>
          ) : null}
          <ChallengesList run={run} onOpenAgent={setOpenAgent} />
          <SectionsProgress run={run} onOpenAgent={setOpenAgent} />
          <p className="pb-1 text-[11px] font-light text-ink">{AI_LABEL}.</p>
        </aside>
      </div>

      <Ticker timeline={run.timeline} />

      {/* Overlays -------------------------------------------------------------------------------- */}
      {openAgent ? <AgentDrawer agentId={openAgent} run={run} onClose={closeDrawer} /> : null}

      {finaleOpen && run.dossier ? (
        <Finale
          dossier={run.dossier}
          run={run}
          elapsedMs={elapsed}
          stageCase={stageCase}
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
          <div role="status" className="flex animate-rise items-center gap-4 rounded-full border border-mist bg-white py-2 pr-2 pl-5">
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

/**
 * Tab state with auto-switch: each key moment (memory, registry call, channel post) brings its panel to
 * the front, but a panel stays at least TAB_DWELL_MS on screen, and a tab chosen by hand holds for
 * MANUAL_HOLD_MS. A new run starts on the project sheet.
 */
function useAutoTabs(focus: RunState["focus"], runStart: number) {
  const [tab, setTab] = useState<FocusPanel>("sheet");
  const [seen, setSeen] = useState<Partial<Record<FocusPanel, number>>>({});
  const shownAt = useRef(0);
  const manualUntil = useRef(0);
  const pending = useRef<number | null>(null);

  const clearPending = useCallback(() => {
    if (pending.current !== null) {
      window.clearTimeout(pending.current);
      pending.current = null;
    }
  }, []);

  // New run: back to the project sheet. (State reset during render, keyed on the run start.)
  const [runFor, setRunFor] = useState(runStart);
  if (runFor !== runStart) {
    setRunFor(runStart);
    setTab("sheet");
    setSeen({});
  }
  useEffect(() => {
    clearPending();
    manualUntil.current = 0;
    shownAt.current = 0;
  }, [runStart, clearPending]);

  const target = focus?.panel;
  const seq = focus?.seq ?? 0;
  useEffect(() => {
    if (!target || !seq) return;
    if (Date.now() < manualUntil.current) return;
    const apply = () => {
      pending.current = null;
      if (Date.now() < manualUntil.current) return;
      shownAt.current = Date.now();
      setTab(target);
    };
    clearPending();
    const wait = Math.max(0, shownAt.current + TAB_DWELL_MS - Date.now());
    if (wait === 0) apply();
    else pending.current = window.setTimeout(apply, wait);
  }, [target, seq, clearPending]);

  useEffect(() => clearPending, [clearPending]);

  const select = useCallback(
    (id: FocusPanel) => {
      clearPending();
      manualUntil.current = Date.now() + MANUAL_HOLD_MS;
      shownAt.current = Date.now();
      setTab(id);
    },
    [clearPending],
  );

  const markSeen = useCallback((id: FocusPanel, count: number) => {
    setSeen((current) => (current[id] === count ? current : { ...current, [id]: count }));
  }, []);

  return { tab, select, seen, markSeen };
}

/** All panels stay mounted (no state loss, stable lists); only the active one is shown. */
function TabPanels({
  active,
  counts,
  onSeen,
  children,
}: {
  active: FocusPanel;
  counts: Record<FocusPanel, number>;
  onSeen: (id: FocusPanel, count: number) => void;
  children: Record<FocusPanel, ReactNode>;
}) {
  const activeCount = counts[active];
  useEffect(() => onSeen(active, activeCount), [active, activeCount, onSeen]);
  return (
    <>
      {TABS.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`panel-${t.id}`}
          aria-labelledby={`tab-${t.id}`}
          hidden={active !== t.id}
          data-scroll-panel
          className="scroll-thin mt-3 min-h-0 flex-1 overflow-y-auto pr-1"
        >
          {children[t.id]}
        </div>
      ))}
    </>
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
        className="relative w-full max-w-[560px] animate-pop overflow-hidden rounded-[8px] border border-mist bg-white outline-none"
      >
        <div className="bg-poppy px-6 py-2.5 text-[12px] font-medium tracking-[0.16em] text-white uppercase">Incident</div>
        <div className="px-7 py-6">
          <h2 id="run-error-title" className="text-xl font-medium text-ink">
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
