"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { EngineId } from "@/lib/protocol";
import type { EngineChoice, EnginesInfo, MemoryResetTarget, RunToggles, Settings } from "./clearance-app";
import { ENGINE_LABEL, Glyph } from "./ui";

export const SPEEDS = [0.5, 1, 2, 4] as const;
const ALL_ENGINES: EngineId[] = ["replay", "direct", "managed"];

const TOGGLES: { key: keyof RunToggles; label: string; hint: string }[] = [
  { key: "firmVoice", label: "Voix Devoteam", hint: "Le dossier final est réécrit dans la voix du cabinet." },
  { key: "vote", label: "Vote", hint: "Trois Juristes (prudent, équilibré, offensif) votent sur l'arbitrage contesté." },
  { key: "escalation", label: "Escalade", hint: "Un haut risque part chez l'associé·e juridique senior." },
  { key: "deepDive", label: "Approfondissements", hint: "Après le dossier, boucle sur l'hypothèse la plus risquée." },
];

const ENGINE_HINT: Record<EngineChoice, string> = {
  auto: "Le meilleur moteur disponible sur ce déploiement.",
  replay: "Exécution réelle enregistrée, rejouée à l'identique. Sans réseau ni clé.",
  direct: "Agents Claude en direct via l'API Messages.",
  managed: "Agents Claude gérés (Managed Agents) avec leurs skills.",
};

export function SettingsPopover({
  settings,
  onChange,
  engines,
  enginesError,
  onResetMemory,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  engines: EnginesInfo | null;
  enginesError: boolean;
  onResetMemory: (target: MemoryResetTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const available = engines?.engines ?? ["replay"];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const engineValue: EngineChoice =
    settings.engine === "auto" || available.includes(settings.engine) ? settings.engine : "auto";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Réglages"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex size-11 items-center justify-center rounded-full transition-colors ${
          open ? "bg-poppy-lighter text-ink" : "text-ink-soft hover:bg-mist hover:text-ink"
        }`}
      >
        <Glyph name="gear" size={20} />
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Réglages de la démonstration"
          className="scroll-thin absolute top-full right-0 z-50 mt-2 max-h-[calc(100dvh-96px)] w-[380px] animate-pop overflow-y-auto rounded-[8px] border border-mist bg-white p-5"
        >
          <p className="text-[11px] font-medium tracking-[0.14em] text-ink uppercase">Réglages</p>

          <label className="mt-4 block text-sm font-medium" htmlFor={`${panelId}-engine`}>
            Moteur
          </label>
          <select
            id={`${panelId}-engine`}
            value={engineValue}
            onChange={(e) => onChange({ engine: e.target.value as EngineChoice })}
            className="mt-1.5 h-10 w-full rounded-[8px] border border-mist-deep bg-white px-3 text-sm"
          >
            <option value="auto">Automatique</option>
            {ALL_ENGINES.map((engine) => (
              <option key={engine} value={engine} disabled={!available.includes(engine)}>
                {ENGINE_LABEL[engine]}
                {engine === "direct" ? " (API Messages)" : ""}
                {available.includes(engine) ? "" : " — indisponible"}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs font-light text-ink">
            {enginesError ? "Impossible d'interroger le serveur : seul le rejeu enregistré est proposé." : ENGINE_HINT[engineValue]}
          </p>

          <fieldset className="mt-5">
            <legend className="text-sm font-medium">Vitesse du rejeu</legend>
            <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-[8px] bg-mist p-1" role="radiogroup">
              {SPEEDS.map((speed) => {
                const active = settings.speed === speed;
                return (
                  <button
                    key={speed}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChange({ speed })}
                    className={`h-8 rounded-[6px] text-sm font-medium tabular transition-colors ${
                      active ? "bg-white text-ink" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    {speed.toLocaleString("fr-FR")}×
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="mt-5 block text-sm font-medium" htmlFor={`${panelId}-code`}>
            Code d&apos;accès
          </label>
          <input
            id={`${panelId}-code`}
            type="password"
            autoComplete="off"
            value={settings.accessCode}
            onChange={(e) => onChange({ accessCode: e.target.value })}
            placeholder={engines?.protected ? "Requis pour les moteurs en direct" : "Facultatif"}
            className="mt-1.5 h-10 w-full rounded-[8px] border border-mist-deep bg-white px-3 text-sm placeholder:text-ink-faint"
          />
          <p className="mt-1.5 text-xs font-light text-ink">Conservé pour cet onglet uniquement.</p>

          <fieldset className="mt-5 border-t border-mist pt-4">
            <legend className="sr-only">Motifs de l&apos;essaim</legend>
            <p className="text-sm font-medium">Motifs de l&apos;essaim</p>
            <ul className="mt-2 space-y-1">
              {TOGGLES.map((t) => {
                const on = settings.options[t.key];
                return (
                  <li key={t.key}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      data-testid={`toggle-${t.key}`}
                      onClick={() => onChange({ options: { ...settings.options, [t.key]: !on } })}
                      className="flex w-full items-center gap-3 rounded-[8px] px-2 py-1.5 text-left hover:bg-mist"
                    >
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-poppy" : "bg-mist-deep"}`}
                      >
                        <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{t.label}</span>
                        <span className="block text-xs font-light text-ink">{t.hint}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <div className="mt-5 border-t border-mist pt-4">
            <p className="text-sm font-medium">Mémoire (ce navigateur)</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onResetMemory({ scope: "cabinet" })}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-mist px-3 text-xs font-medium whitespace-nowrap text-ink hover:bg-poppy-lighter"
              >
                <Glyph name="undo" size={14} />
                Leçons du cabinet
              </button>
              <button
                type="button"
                onClick={() => onResetMemory({ scope: "all" })}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-mist px-3 text-xs font-medium whitespace-nowrap text-ink hover:bg-poppy-lighter"
              >
                <Glyph name="undo" size={14} />
                Tout réinitialiser
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
