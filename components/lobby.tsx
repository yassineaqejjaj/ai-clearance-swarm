"use client";

import { useId, useState } from "react";
import { BrandIcon } from "./brand-icons";
import { ROSTER, AGENTS } from "@/lib/agents";
import { CASES, CUSTOM_CASE_ID, CUSTOM_SHEET_MAX_CHARS, ORGANISATION, findCase } from "@/lib/cases";
import { Markdown } from "@/lib/markdown";
import { useOrganisationMemory } from "@/lib/memory";
import type { CustomDraft, EnginesInfo, Settings } from "./clearance-app";
import { SettingsPopover } from "./settings-popover";
import { AgentAvatar, BrandLockup, ENGINE_LABEL, Glyph, SectionLabel } from "./ui";

const MIN_SHEET = 200;

export function Lobby({
  brandName,
  selectedCase,
  onSelectCase,
  custom,
  onCustomChange,
  settings,
  onSettingsChange,
  engines,
  enginesError,
  liveAvailable,
  onResetMemory,
  onLaunch,
}: {
  brandName: string;
  selectedCase: string;
  onSelectCase: (id: string) => void;
  custom: CustomDraft;
  onCustomChange: (draft: CustomDraft) => void;
  settings: Settings;
  onSettingsChange: (patch: Partial<Settings>) => void;
  engines: EnginesInfo | null;
  enginesError: boolean;
  liveAvailable: boolean;
  onResetMemory: (organisation?: string) => void;
  onLaunch: () => void;
}) {
  const isCustom = selectedCase === CUSTOM_CASE_ID;
  const kase = findCase(selectedCase);
  const organisation = isCustom ? custom.organisation.trim() || "Votre organisation" : (kase?.organisation ?? ORGANISATION);
  const memory = useOrganisationMemory(organisation);

  const sheetLength = custom.sheet.trim().length;
  const customProblem = !isCustom
    ? null
    : !liveAvailable
      ? "Une fiche personnalisée nécessite le moteur en direct (clé API Anthropic)."
      : !custom.organisation.trim()
        ? "Indiquez le nom de l'organisation."
        : sheetLength < MIN_SHEET
          ? `La fiche doit faire au moins ${MIN_SHEET} caractères (${sheetLength} actuellement).`
          : sheetLength > CUSTOM_SHEET_MAX_CHARS
            ? `La fiche est limitée à ${CUSTOM_SHEET_MAX_CHARS.toLocaleString("fr-FR")} caractères.`
            : null;
  const canLaunch = !customProblem;

  const engineSummary =
    settings.engine === "auto"
      ? `Moteur automatique${engines ? ` (${engines.engines.map((e) => ENGINE_LABEL[e]).join(", ")})` : ""}`
      : `Moteur ${ENGINE_LABEL[settings.engine]}`;
  const replayLikely = !isCustom && (settings.engine === "replay" || (settings.engine === "auto" && !liveAvailable));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-[1440px] 2xl:max-w-[1680px] items-center justify-between px-10 pt-6 pb-0">
        <BrandLockup brandName={brandName} />
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-ink-soft lg:inline">Données fictives · aucune donnée client</span>
          <SettingsPopover
            settings={settings}
            onChange={onSettingsChange}
            engines={engines}
            enginesError={enginesError}
            onResetMemory={() => onResetMemory()}
          />
        </div>
      </header>

      <main data-testid="lobby" className="mx-auto grid w-full max-w-[1440px] 2xl:max-w-[1680px] flex-1 grid-cols-1 gap-12 px-10 pt-6 pb-8 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Left: pitch, organisation, cases, launch */}
        <section className="flex min-w-0 flex-col" aria-labelledby="hero-title">
          <p className="inline-flex w-fit items-center gap-2 rounded-full bg-poppy-lighter px-3 py-1 text-xs font-medium text-ink">
            Comité IA · décision go / no-go
          </p>
          <h1
            id="hero-title"
            className="mt-4 text-[clamp(2.75rem,4.4vw,4.25rem)] leading-[1.04] font-light tracking-[-0.02em] text-ink 2xl:text-[88px]"
          >
            De 3 semaines
            <br />à <span className="font-semibold text-poppy">4 minutes.</span>
          </h1>
          <p className="mt-4 max-w-[640px] text-lg leading-relaxed font-light text-ink">
            Un essaim d&apos;agents Claude — juriste AI Act, expert·e RGPD, cyber, architecte cloud et un auditeur
            qui conteste — instruit le projet et rédige le dossier de décision. L&apos;humain valide au lieu de rédiger.
          </p>

          <div className="mt-5 flex items-center gap-1.5" aria-label="L'équipe">
            {ROSTER.map((id) => (
              <span key={id} title={`${AGENTS[id].name} — ${AGENTS[id].role}`}>
                <AgentAvatar agent={id} size={30} />
              </span>
            ))}
            <span className="ml-3 text-sm text-ink-soft">6 agents · AI Act · RGPD · DORA / NIS2 · souveraineté</span>
          </div>

          {/* Organisation */}
          <div className="mt-6 flex items-center gap-4 rounded-[10px] bg-mist px-5 py-4">
            <BrandIcon name="financialServices" size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium">{organisation}</p>
              <p className="text-xs text-ink-soft">
                {isCustom ? "Organisation de la fiche personnalisée" : "Banque de détail · données fictives"}
              </p>
            </div>
            <span
              className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-medium whitespace-nowrap"
              style={{ background: memory.length ? "#FDDADE" : "#FFFFFF" }}
              aria-live="polite"
            >
              <BrandIcon name="dataHouse" size={18} tone={memory.length ? "red" : "grey"} />
              {memory.length
                ? `${memory.length} fait${memory.length > 1 ? "s" : ""} mémorisé${memory.length > 1 ? "s" : ""}`
                : "Aucune mémoire"}
            </span>
            {memory.length > 0 && (
              <button
                type="button"
                onClick={() => onResetMemory(organisation)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-ink-soft hover:bg-white hover:text-ink"
                title="Oublier ce que l'équipe a appris sur cette organisation"
              >
                <Glyph name="undo" size={14} />
                Réinitialiser
              </button>
            )}
          </div>

          {/* Cases */}
          <div className="mt-6">
            <SectionLabel>Projet à instruire</SectionLabel>
            <div role="radiogroup" aria-label="Projet à instruire" className="mt-3 grid grid-cols-3 gap-3">
              {CASES.map((c) => (
                <CaseCard
                  key={c.id}
                  selected={selectedCase === c.id}
                  onSelect={() => onSelectCase(c.id)}
                  title={c.title}
                  tagline={c.tagline}
                  footer={`Revue manuelle : ${c.manualReviewDays} jours · ${c.manualExperts} experts`}
                />
              ))}
              <CaseCard
                selected={isCustom}
                onSelect={() => onSelectCase(CUSTOM_CASE_ID)}
                title="Votre projet"
                tagline="Collez votre propre fiche projet : l'essaim l'instruit en direct."
                footer={liveAvailable ? "Moteur en direct disponible" : "Nécessite le moteur en direct"}
                disabled={!liveAvailable}
              />
            </div>
          </div>

          {/* Launch */}
          <div className="mt-6 flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={onLaunch}
              data-testid="launch"
              disabled={!canLaunch}
              className="group inline-flex h-16 items-center gap-3 rounded-full bg-poppy pr-7 pl-8 text-lg font-medium text-white transition-colors hover:bg-poppy-dark disabled:cursor-not-allowed disabled:bg-mist-deep disabled:text-ink-soft"
            >
              Lancer l&apos;analyse
              <Glyph name="arrow" size={22} className="transition-transform group-enabled:group-hover:translate-x-1" />
            </button>
            <div className="text-sm text-ink-soft">
              {customProblem ? (
                <span className="text-ink">{customProblem}</span>
              ) : (
                <>
                  <span className="block">{engineSummary}</span>
                  {enginesError ? (
                    <span className="block font-medium text-[#8A5A00]" data-testid="engines-error">
                      Serveur injoignable : rejeu uniquement
                    </span>
                  ) : null}
                  {replayLikely && settings.speed !== 1 ? (
                    <span className="block">Rejeu accéléré ×{settings.speed.toLocaleString("fr-FR")}</span>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Right: the project sheet */}
        <section className="flex min-h-0 min-w-0 flex-col" aria-label="Fiche projet">
          {isCustom ? (
            <CustomSheetEditor draft={custom} onChange={onCustomChange} disabled={!liveAvailable} />
          ) : (
            <>
              <SectionLabel right={<span className="text-xs text-ink-soft">Fiche reçue par le comité IA</span>}>
                Fiche projet
              </SectionLabel>
              <div className="scroll-thin mt-3 max-h-[calc(100dvh-172px)] min-h-[420px] flex-1 overflow-y-auto rounded-[10px] bg-mist px-7 py-6">
                {kase ? <Markdown source={kase.sheet} /> : null}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function CaseCard({
  selected,
  onSelect,
  title,
  tagline,
  footer,
  disabled = false,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  tagline: string;
  footer: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      disabled={disabled}
      className={`flex h-[164px] flex-col rounded-[10px] border-2 p-4 text-left transition-colors ${
        selected ? "border-poppy bg-white" : "border-transparent bg-mist hover:bg-mist-deep"
      } disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-mist`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-base font-semibold text-ink">{title}</span>
        <span
          aria-hidden="true"
          className={`flex size-5 items-center justify-center rounded-full border-2 ${
            selected ? "border-poppy bg-poppy text-white" : "border-mist-deep bg-white"
          }`}
        >
          {selected ? <Glyph name="check" size={12} strokeWidth={3} /> : null}
        </span>
      </span>
      <span className="mt-2 line-clamp-4 text-[13px] leading-snug text-ink">{tagline}</span>
      <span className="mt-auto pt-2 text-xs font-medium text-ink-soft">{footer}</span>
    </button>
  );
}

function CustomSheetEditor({
  draft,
  onChange,
  disabled,
}: {
  draft: CustomDraft;
  onChange: (draft: CustomDraft) => void;
  disabled: boolean;
}) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const id = useId();
  const length = draft.sheet.trim().length;
  const over = length > CUSTOM_SHEET_MAX_CHARS;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SectionLabel
        right={
          <div className="flex rounded-full bg-mist p-0.5 text-xs" role="tablist" aria-label="Mode">
            {(["edit", "preview"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`h-7 rounded-full px-3 font-medium ${tab === t ? "bg-white text-ink" : "text-ink-soft"}`}
              >
                {t === "edit" ? "Éditer" : "Aperçu"}
              </button>
            ))}
          </div>
        }
      >
        Votre fiche projet
      </SectionLabel>

      <p className="mt-3 rounded-[8px] bg-beige px-4 py-2.5 text-xs leading-relaxed text-ink">
        <strong className="font-semibold">Attention :</strong> ne collez aucune donnée confidentielle (C2) ou secrète
        (C3), ni donnée personnelle réelle. La fiche est envoyée aux modèles Claude pour analyse.
      </p>

      <label htmlFor={`${id}-org`} className="mt-4 text-sm font-medium">
        Organisation
      </label>
      <input
        id={`${id}-org`}
        value={draft.organisation}
        disabled={disabled}
        maxLength={120}
        onChange={(e) => onChange({ ...draft, organisation: e.target.value })}
        placeholder="ex. Assurances Horizon (fictive)"
        className="mt-1.5 h-11 rounded-[8px] border border-mist-deep bg-white px-3 text-sm placeholder:text-ink-faint disabled:bg-mist"
      />

      <div className="mt-4 flex items-center justify-between">
        <label htmlFor={`${id}-sheet`} className="text-sm font-medium">
          Fiche projet (markdown)
        </label>
        <span className={`text-xs tabular ${over || (length > 0 && length < MIN_SHEET) ? "text-poppy" : "text-ink-soft"}`}>
          {length.toLocaleString("fr-FR")} / {CUSTOM_SHEET_MAX_CHARS.toLocaleString("fr-FR")}
        </span>
      </div>
      {tab === "edit" ? (
        <textarea
          id={`${id}-sheet`}
          value={draft.sheet}
          disabled={disabled}
          onChange={(e) => onChange({ ...draft, sheet: e.target.value })}
          placeholder={
            "# Fiche projet IA — Nom du projet\n\n## Objectif\n…\n\n## Fonctionnement\n…\n\n## Données utilisées\n…\n\n## Architecture envisagée\n…\n\n## Gouvernance actuelle\n…"
          }
          className="scroll-thin mt-1.5 min-h-[360px] flex-1 resize-none rounded-[10px] border border-mist-deep bg-white px-4 py-3 font-mono text-[13px] leading-relaxed placeholder:text-ink-faint disabled:bg-mist"
        />
      ) : (
        <div className="scroll-thin mt-1.5 min-h-[360px] flex-1 overflow-y-auto rounded-[10px] bg-mist px-6 py-5">
          {draft.sheet.trim() ? (
            <Markdown source={draft.sheet} />
          ) : (
            <p className="text-sm text-ink-soft">La fiche apparaîtra ici.</p>
          )}
        </div>
      )}
    </div>
  );
}
