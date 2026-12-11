"use client";

/**
 * The one-page state machine: LOBBY -> WAR ROOM (-> FINALE overlay) -> DOSSIER view.
 * Owns settings (engine, replay speed, access code), the case selection, toasts and the run hook.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CASES, CUSTOM_CASE_ID, ORGANISATION, findCase } from "@/lib/cases";
import { clearCabinetMemory, clearMemory, getRunMemory } from "@/lib/memory";
import type { EngineId, RunOptions, RunRequest } from "@/lib/protocol";
import { useRun } from "@/lib/useRun";
import { DossierView, type SectionSignOff, type SignOffMap } from "./dossier-view";
import { Lobby } from "./lobby";
import { Toasts, type Toast } from "./toasts";
import { WarRoom } from "./war-room";

export type EngineChoice = EngineId | "auto";

/** Presenter toggles for the stretch goals (sent as RunRequest.options). */
export type RunToggles = Required<RunOptions>;

export const DEFAULT_TOGGLES: RunToggles = { firmVoice: true, vote: true, escalation: true, deepDive: true };

export interface Settings {
  engine: EngineChoice;
  speed: number;
  accessCode: string;
  options: RunToggles;
}

/** Memory scope a presenter can reset: one organisation, the firm-wide lessons, or everything. */
export type MemoryResetTarget = { scope: "organisation"; organisation: string } | { scope: "cabinet" } | { scope: "all" };

export interface EnginesInfo {
  engines: EngineId[];
  protected: boolean;
}

export interface CustomDraft {
  sheet: string;
  organisation: string;
}

/** What the stage needs to know about the case being run (demo case or custom sheet). */
export interface StageCase {
  id: string;
  title: string;
  organisation: string;
  sheet: string;
  manualReviewDays: number;
  manualExperts: number;
}

type View = "lobby" | "warroom" | "dossier";

const ACCESS_CODE_KEY = "clearance.accessCode";
const DEFAULT_MANUAL = { days: 15, experts: 5 };

function readAccessCode(): string {
  try {
    return window.sessionStorage.getItem(ACCESS_CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeAccessCode(code: string): void {
  try {
    if (code) window.sessionStorage.setItem(ACCESS_CODE_KEY, code);
    else window.sessionStorage.removeItem(ACCESS_CODE_KEY);
  } catch {
    // sessionStorage unavailable: the code lives in memory only.
  }
}

function parseEngine(value: string | null): EngineChoice | null {
  return value === "auto" || value === "replay" || value === "direct" || value === "managed" ? value : null;
}

/** URL toggles: &voice=0 &vote=0 &escalation=0 &deepdive=0 (also "false" / "off"; anything else keeps the default). */
function parseToggles(params: URLSearchParams): RunToggles {
  const flag = (...names: string[]) => {
    for (const name of names) {
      const value = params.get(name)?.toLowerCase();
      if (value === "0" || value === "false" || value === "off" || value === "non") return false;
      if (value === "1" || value === "true" || value === "on" || value === "oui") return true;
    }
    return true;
  };
  return {
    firmVoice: flag("voice", "firmVoice"),
    vote: flag("vote"),
    escalation: flag("escalation", "escalade"),
    deepDive: flag("deepdive", "deepDive"),
  };
}

export function stageCaseFor(request: RunRequest | undefined, fallbackId: string): StageCase {
  const id = request?.caseId ?? fallbackId;
  const known = findCase(id);
  if (known) {
    return {
      id: known.id,
      title: known.title,
      organisation: known.organisation,
      sheet: known.sheet,
      manualReviewDays: known.manualReviewDays,
      manualExperts: known.manualExperts,
    };
  }
  const sheet = request?.customSheet ?? "";
  const title = /^#\s+(.+)$/m.exec(sheet)?.[1]?.replace(/^Fiche projet( IA)?\s*[—–-]\s*/i, "").trim();
  return {
    id: CUSTOM_CASE_ID,
    title: title || "Votre projet",
    organisation: request?.customOrganisation?.trim() || "Votre organisation",
    sheet,
    manualReviewDays: DEFAULT_MANUAL.days,
    manualExperts: DEFAULT_MANUAL.experts,
  };
}

export function ClearanceApp({ brandName }: { brandName: string }) {
  const { state: runState, start, stop, reset } = useRun();
  const [view, setView] = useState<View>("lobby");
  const [selectedCase, setSelectedCase] = useState<string>(CASES[0].id);
  const [custom, setCustom] = useState<CustomDraft>({ sheet: "", organisation: "" });
  const [settings, setSettings] = useState<Settings>({ engine: "auto", speed: 1, accessCode: "", options: DEFAULT_TOGGLES });
  const [engines, setEngines] = useState<EnginesInfo | null>(null);
  const [enginesError, setEnginesError] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const bootstrapped = useRef(false);
  const [signOff, setSignOff] = useState<{ run: string; map: SignOffMap }>({ run: "", map: {} });
  const runKey = runState.runId ?? String(runState.startedAt ?? "");
  const currentSignOff = signOff.run === runKey ? signOff.map : {};
  const updateSignOff = useCallback(
    (index: number, value: SectionSignOff | null) => {
      setSignOff((current) => {
        const map = current.run === runKey ? { ...current.map } : {};
        if (value) map[index] = value;
        else delete map[index];
        return { run: runKey, map };
      });
    },
    [runKey],
  );

  const notify = useCallback((toast: Omit<Toast, "id">) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list.slice(-3), { ...toast, id }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), toast.durationMs ?? 5200);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  // Engines available on this deployment ------------------------------------------------------
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/run", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as Partial<EnginesInfo>;
        const list = Array.isArray(body.engines)
          ? body.engines.filter((e): e is EngineId => e === "replay" || e === "direct" || e === "managed")
          : ["replay" as const];
        setEngines({ engines: list.length ? list : ["replay"], protected: Boolean(body.protected) });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEnginesError(true);
        setEngines({ engines: ["replay"], protected: false });
      });
    return () => controller.abort();
  }, []);

  const liveAvailable = Boolean(engines?.engines.some((e) => e !== "replay"));

  // Launch -------------------------------------------------------------------------------------
  const launch = useCallback(
    (caseId: string, override?: Partial<Settings>, draft?: CustomDraft) => {
      const s = { ...settings, ...override };
      const isCustom = caseId === CUSTOM_CASE_ID;
      const organisation = isCustom ? (draft?.organisation ?? "").trim() : (findCase(caseId)?.organisation ?? ORGANISATION);
      const request: RunRequest = {
        caseId,
        // A custom sheet cannot be replayed: let the server pick the live engine.
        engine: isCustom && s.engine === "replay" ? "auto" : s.engine,
        speed: s.speed,
        memory: getRunMemory(organisation),
        options: { ...s.options },
        ...(s.accessCode ? { accessCode: s.accessCode } : {}),
        ...(isCustom ? { customSheet: draft?.sheet.trim() ?? "", customOrganisation: organisation } : {}),
      };
      start(request);
      setView("warroom");
    },
    [start, settings],
  );

  // URL parameters: ?case=creditsense&autostart=1&speed=4&engine=replay&voice=0&vote=0 ------------
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = readAccessCode();
    const caseParam = params.get("case");
    const speedParam = Number(params.get("speed"));
    const engineParam = parseEngine(params.get("engine"));
    const next: Settings = {
      engine: engineParam ?? "auto",
      speed: Number.isFinite(speedParam) && speedParam > 0 ? speedParam : 1,
      accessCode: code,
      options: parseToggles(params),
    };
    setSettings(next);
    const caseId = caseParam && findCase(caseParam) ? caseParam : CASES[0].id;
    setSelectedCase(caseId);
    if (params.get("autostart") === "1" && findCase(caseId)) {
      // Defer one tick so the initial render (lobby) is committed before the war room mounts.
      window.setTimeout(() => {
        const request: RunRequest = {
          caseId,
          engine: next.engine,
          speed: next.speed,
          memory: getRunMemory(findCase(caseId)?.organisation ?? ORGANISATION),
          options: { ...next.options },
          ...(next.accessCode ? { accessCode: next.accessCode } : {}),
        };
        start(request);
        setView("warroom");
      }, 0);
    }
  }, [start]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      if (patch.accessCode !== undefined) writeAccessCode(patch.accessCode);
      if (patch.options) next.options = { ...current.options, ...patch.options };
      return next;
    });
  }, []);

  const resetMemory = useCallback(
    (target: MemoryResetTarget) => {
      if (target.scope === "organisation") {
        clearMemory(target.organisation);
        notify({ tone: "info", title: "Mémoire de l'organisation effacée", body: target.organisation });
      } else if (target.scope === "cabinet") {
        clearCabinetMemory();
        notify({ tone: "info", title: "Leçons du cabinet effacées", body: "Les autres clients ne bénéficient plus de ces leçons." });
      } else {
        clearMemory();
        notify({ tone: "info", title: "Mémoire réinitialisée", body: "L'équipe repart d'une page blanche." });
      }
    },
    [notify],
  );

  // Navigation ---------------------------------------------------------------------------------
  const backToLobby = useCallback(
    (preselect?: string) => {
      reset();
      if (preselect) setSelectedCase(preselect);
      setView("lobby");
    },
    [reset],
  );

  const nextProject = useCallback(() => {
    const current = runState.request?.caseId ?? selectedCase;
    const index = CASES.findIndex((c) => c.id === current);
    const next = CASES[(index + 1) % CASES.length] ?? CASES[0];
    backToLobby(next.id);
  }, [backToLobby, runState.request?.caseId, selectedCase]);

  const retry = useCallback(
    (asReplay: boolean) => {
      const request = runState.request;
      if (!request) return;
      if (asReplay && !findCase(request.caseId)) return;
      start(asReplay ? { ...request, engine: "replay" } : request);
    },
    [runState.request, start],
  );

  const stageCase = useMemo(() => stageCaseFor(runState.request, selectedCase), [runState.request, selectedCase]);

  // Scroll to top on view change (the dossier view is long).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  return (
    <>
      {view === "lobby" && (
        <Lobby
          brandName={brandName}
          selectedCase={selectedCase}
          onSelectCase={setSelectedCase}
          custom={custom}
          onCustomChange={setCustom}
          settings={settings}
          onSettingsChange={updateSettings}
          engines={engines}
          enginesError={enginesError}
          liveAvailable={liveAvailable}
          onResetMemory={resetMemory}
          onLaunch={() => launch(selectedCase, undefined, custom)}
        />
      )}
      {(view === "warroom" || (view === "dossier" && !runState.dossier)) && (
        <WarRoom
          brandName={brandName}
          run={runState}
          stageCase={stageCase}
          notify={notify}
          onStop={stop}
          onRetry={retry}
          onBackToLobby={() => backToLobby()}
          onNextProject={nextProject}
          onOpenDossier={() => setView("dossier")}
        />
      )}
      {view === "dossier" && runState.dossier && (
        <DossierView
          brandName={brandName}
          dossier={runState.dossier}
          notify={notify}
          signOff={currentSignOff}
          onSignOff={updateSignOff}
          onBack={() => setView("warroom")}
          onNextProject={nextProject}
        />
      )}
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
