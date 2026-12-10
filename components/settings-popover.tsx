"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { EngineId } from "@/lib/protocol";
import type { EngineChoice, EnginesInfo, Settings } from "./clearance-app";
import { ENGINE_LABEL, Glyph } from "./ui";

export const SPEEDS = [0.5, 1, 2, 4] as const;
const ALL_ENGINES: EngineId[] = ["replay", "direct", "managed"];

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
  onResetMemory: () => void;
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
          className="absolute top-full right-0 z-50 mt-2 w-[360px] animate-pop rounded-[12px] border border-mist-deep bg-white p-5"
        >
          <p className="text-[11px] font-medium tracking-[0.14em] text-ink-soft uppercase">Réglages</p>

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
          <p className="mt-1.5 text-xs text-ink-soft">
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
          <p className="mt-1.5 text-xs text-ink-soft">Conservé pour cet onglet uniquement.</p>

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-mist pt-4">
            <span className="text-xs whitespace-nowrap text-ink-soft">Mémoire : ce navigateur</span>
            <button
              type="button"
              onClick={() => onResetMemory()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap text-ink hover:bg-poppy-lighter"
            >
              <Glyph name="undo" size={14} />
              Réinitialiser la mémoire
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
