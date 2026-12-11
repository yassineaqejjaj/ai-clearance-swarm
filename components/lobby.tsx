"use client";

import { useId, useState } from "react";
import { BrandIcon } from "./brand-icons";
import { ROSTER, AGENTS } from "@/lib/agents";
import { CASES, CUSTOM_CASE_ID, CUSTOM_SHEET_MAX_CHARS, ORGANISATION, findCase } from "@/lib/cases";
import { Markdown } from "@/lib/markdown";
import { useCabinetMemory, useOrganisationMemory } from "@/lib/memory";
import type { CustomDraft, EnginesInfo, MemoryResetTarget, Settings } from "./clearance-app";
import { SettingsPopover } from "./settings-popover";
import { AI_LABEL, AgentAvatar, AgentDot, BrandLockup, ENGINE_LABEL, Glyph, SectionLabel } from "./ui";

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
  onResetMemory: (target: MemoryResetTarget) => void;
  onLaunch: () => void;
}) {
  const isCustom = selectedCase === CUSTOM_CASE_ID;
  const kase = findCase(selectedCase);
  const organisation = isCustom ? custom.organisation.trim() || "Votre organisation" : (kase?.organisation ?? ORGANISATION);
  const memory = useOrganisationMemory(organisation);
  const cabinet = useCabinetMemory();
  const toggles = settings.options;
  const offToggles = [
    !toggles.firmVoice && "voix Devoteam",
    !toggles.vote && "vote",
    !toggles.escalation && "escalade",
    !toggles.deepDive && "approfondissements",
  ].filter(Boolean) as string[];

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
          <span className="hidden text-xs font-light text-ink lg:inline">Données fictives · aucune donnée client</span>
          <SettingsPopover
            settings={settings}
            onChange={onSettingsChange}
            engines={engines}
            enginesError={enginesError}
            onResetMemory={onResetMemory}
          />
        </div>
      </header>

      <main data-testid="lobby" className="mx-auto grid w-full max-w-[1440px] 2xl:max-w-[1680px] flex-1 grid-cols-1 gap-12 px-10 pt-5 pb-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Left: pitch, organisation, cases, launch */}
        <section className="flex min-w-0 flex-col" aria-labelledby="hero-title">
          <p className="inline-flex w-fit items-center gap-2 rounded-full bg-poppy-lighter px-3 py-1 text-xs font-medium text-ink">
            Comité IA · décision go / no-go
          </p>
          <h1
            id="hero-title"
            className="mt-4 text-[clamp(2.5rem,3.9vw,4.25rem)] leading-[1.04] font-light tracking-[-0.02em] text-ink 2xl:text-[88px]"
          >
            De 3 semaines
            <br />à <span className="font-semibold text-poppy">10 minutes.</span>
          </h1>
          <p className="mt-3 max-w-[640px] text-[17px] leading-relaxed font-light text-ink">
            Un essaim d&apos;agents Claude — juriste AI Act, expert·e RGPD, cyber, architecte cloud et un auditeur
            qui conteste — instruit le projet et rédige le dossier de décision. L&apos;humain valide au lieu de rédiger.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2" aria-label="L'équipe">
            <span className="flex items-center gap-2">
              {ROSTER.map((id) => (
                <span key={id} title={`${AGENTS[id].name} — ${AGENTS[id].role}`} className="relative">
                  <AgentAvatar agent={id} size={34} />
                  <span className="absolute -right-0.5 -bottom-0.5">
                    <AgentDot agent={id} size={7} />
                  </span>
                </span>
              ))}
              <span aria-hidden="true" className="mx-1 h-6 w-px bg-mist-deep" />
              {(["senior", "messenger"] as const).map((id) => (
                <span key={id} title={`${AGENTS[id].name} — ${AGENTS[id].role}`} className="relative">
                  <AgentAvatar agent={id} size={34} />
                  <span className="absolute -right-0.5 -bottom-0.5">
                    <AgentDot agent={id} size={7} />
                  </span>
                </span>
              ))}
            </span>
            <span className="text-sm font-light text-ink">
              6 agents + associé·e senior en escalade + messager Slack · AI Act · RGPD · DORA / NIS2 · souveraineté
            </span>
          </div>

          {/* Organisation */}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[8px] bg-mist px-5 py-3.5">
            <BrandIcon name="financialServices" size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium">{organisation}</p>
              <p className="text-xs font-light text-ink">
                {isCustom ? "Organisation de la fiche personnalisée" : "Banque de détail · données fictives"}
              </p>
            </div>
            <div className="flex basis-full flex-wrap items-center gap-2 pl-14" aria-live="polite" data-testid="lobby-memory">
              <MemoryChip
                count={memory.length}
                label={memory.length ? `${memory.length} fait${memory.length > 1 ? "s" : ""} · organisation` : "Aucun fait · organisation"}
                onReset={memory.length ? () => onResetMemory({ scope: "organisation", organisation }) : undefined}
                resetTitle="Oublier ce que l'équipe a appris sur cette organisation"
                testId="lobby-memory-organisation"
              />
              <MemoryChip
                count={cabinet.length}
                label={cabinet.length ? `${cabinet.length} leçon${cabinet.length > 1 ? "s" : ""} · cabinet` : "Aucune leçon · cabinet"}
                onReset={cabinet.length ? () => onResetMemory({ scope: "cabinet" }) : undefined}
                resetTitle="Oublier les leçons transverses du cabinet (tous clients)"
                testId="lobby-memory-cabinet"
              />
            </div>
          </div>

          {/* Cases */}
          <div className="mt-5">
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
          <div className="mt-5 flex flex-wrap items-center gap-5">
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
            <div className="text-sm font-light text-ink">
              {customProblem ? (
                <span className="text-ink">{customProblem}</span>
              ) : (
                <>
                  <span className="block">{engineSummary}</span>
                  {offToggles.length ? <span className="block">Désactivés : {offToggles.join(", ")}</span> : null}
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
              <SectionLabel right={<span className="text-xs font-light text-ink">Fiche reçue par le comité IA</span>}>
                Fiche projet
              </SectionLabel>
              <div className="scroll-thin mt-3 max-h-[calc(100dvh-190px)] min-h-[420px] flex-1 overflow-y-auto rounded-[8px] bg-mist px-7 py-6">
                {kase ? <Markdown source={kase.sheet} /> : null}
              </div>
            </>
          )}
        </section>
      </main>
      <footer className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-6 px-10 pb-5 text-xs font-light text-ink 2xl:max-w-[1680px]">
        <span>
          Devoteam <span aria-hidden="true">|</span> Building Agents of Change
        </span>
        <span>{AI_LABEL} · données fictives</span>
      </footer>
    </div>
  );
}

function MemoryChip({
  count,
  label,
  onReset,
  resetTitle,
  testId,
}: {
  count: number;
  label: string;
  onReset?: () => void;
  resetTitle: string;
  testId: string;
}) {
  return (
    <span
      data-testid={testId}
      data-count={count}
      className="inline-flex h-8 items-center gap-1.5 rounded-full pr-1 pl-2.5 text-xs font-medium whitespace-nowrap text-ink"
      style={{ background: count ? "#FDDADE" : "#FFFFFF" }}
    >
      <BrandIcon name="dataHouse" size={18} tone={count ? "red" : "grey"} />
      {label}
      {onReset ? (
        <button
          type="button"
          onClick={onReset}
          title={resetTitle}
          aria-label={resetTitle}
          className="inline-flex size-6 items-center justify-center rounded-full hover:bg-white"
        >
          <Glyph name="undo" size={13} />
        </button>
      ) : (
        <span className="w-1.5" />
      )}
    </span>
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
      className={`flex min-h-[150px] flex-col rounded-[8px] p-4 text-left transition-colors ${
        selected ? "bg-white shadow-[inset_0_0_0_2px_#F8485E]" : "bg-mist hover:bg-mist-deep"
      } disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-mist`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-base font-medium text-ink">{title}</span>
        <span
          aria-hidden="true"
          className={`flex size-5 items-center justify-center rounded-full border-2 ${
            selected ? "border-poppy bg-poppy text-white" : "border-mist-deep bg-white"
          }`}
        >
          {selected ? <Glyph name="check" size={12} strokeWidth={3} /> : null}
        </span>
      </span>
      <span className="mt-2 text-[13px] leading-snug font-light text-ink">{tagline}</span>
      <span className="mt-auto pt-2 text-xs font-light text-ink">{footer}</span>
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
        <strong className="font-medium">Attention :</strong> ne collez aucune donnée confidentielle (C2) ou secrète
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
