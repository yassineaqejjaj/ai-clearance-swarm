"use client";

import { useId, useState, type ReactNode } from "react";
import { AGENTS } from "@/lib/agents";
import {
  RISK_LABEL,
  ROLE_LABEL,
  VERDICT_LABEL,
  type Dossier,
  type DossierSection,
  type FindingStatus,
  type GapSeverity,
} from "@/lib/dossier";
import { BrandIcon, type BrandIconName } from "./brand-icons";
import { DownloadButton } from "./docx-button";
import { DeepDivesList } from "./live-dossier";
import type { Toast } from "./toasts";
import {
  AGENT_ICON,
  AI_LABEL,
  AgentDot,
  BandCard,
  BrandLockup,
  Glyph,
  Pill,
  SeverityChip,
  StatTile,
  TH,
  VERDICT_COLOR,
  formatEur,
  tint,
} from "./ui";
import { PositionChip, STANCE_LABEL } from "./vote-card";
import { frTypo } from "@/lib/typo";

const VERDICT_ICON: Record<Dossier["verdict"], BrandIconName> = {
  GO: "statusOnTrack",
  GO_SOUS_CONDITIONS: "statusAtRisk",
  NO_GO: "statusCritical",
};

export type SectionSignOff = { state: "approved" } | { state: "rework"; note: string };
export type SignOffMap = Record<number, SectionSignOff>;

const FINDING_STYLE: Record<FindingStatus, { label: string; bg: string; dot: string }> = {
  conforme: { label: "Conforme", bg: tint("#5AB891", 0.22), dot: "#5AB891" },
  ecart: { label: "Écart", bg: "#FDDADE", dot: "#F8485E" },
  a_verifier: { label: "À vérifier", bg: tint("#FCC354", 0.3), dot: "#E0A21F" },
};

const SEVERITY_RANK: Record<GapSeverity, number> = { bloquant: 0, majeur: 1, mineur: 2 };

function FindingChip({ status }: { status: FindingStatus }) {
  const s = FINDING_STYLE[status] ?? FINDING_STYLE.a_verifier;
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap text-ink" style={{ background: s.bg }}>
      <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: s.dot }} />
      {s.label}
    </span>
  );
}

export function DossierView({
  brandName,
  dossier,
  notify,
  signOff,
  onSignOff,
  onBack,
  onNextProject,
}: {
  brandName: string;
  dossier: Dossier;
  notify: (toast: Omit<Toast, "id">) => void;
  signOff: SignOffMap;
  onSignOff: (index: number, value: SectionSignOff | null) => void;
  onBack: () => void;
  onNextProject: () => void;
}) {
  const total = dossier.sections.length;
  const approved = dossier.sections.filter((_, i) => signOff[i]?.state === "approved").length;
  const reworks = dossier.sections.filter((_, i) => signOff[i]?.state === "rework").length;
  const gaps = [...dossier.gaps].sort((a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3));
  const color = VERDICT_COLOR[dossier.verdict] ?? "#9B9B98";
  const onDone = (name: string) => notify({ tone: "success", title: "Fichier téléchargé", body: name, durationMs: 3000 });
  const onError = (message: string) => notify({ tone: "alert", title: "Téléchargement impossible", body: message });
  const meaning = dossier.whatThisMeansForYou ?? [];
  const deepDives = dossier.deepDives ?? [];

  return (
    <div className="min-h-dvh bg-white">
      <header className="sticky top-0 z-30 border-b border-mist bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[76px] max-w-[1280px] items-center gap-5 px-8">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink hover:bg-mist"
          >
            <Glyph name="chevron" size={16} className="rotate-180" />
            Salle de crise
          </button>
          <BrandLockup brandName={brandName} compact />
          <div className="ml-auto flex items-center gap-4">
            <div className="text-right" aria-live="polite">
              <p className="text-sm font-medium text-ink tabular">
                {approved}/{total} sections validées
              </p>
              <p className="text-xs font-light text-ink">
                {reworks ? `${reworks} reprise${reworks > 1 ? "s" : ""} demandée${reworks > 1 ? "s" : ""}` : "Validation humaine requise"}
              </p>
            </div>
            <div className="h-2 w-28 overflow-hidden rounded-full bg-mist" aria-hidden="true">
              <div className="h-full rounded-full bg-mint transition-[width] duration-500" style={{ width: `${total ? (approved / total) * 100 : 0}%` }} />
            </div>
            <DownloadButton kind="docx" dossier={dossier} onDone={onDone} onError={onError} className="h-11 px-5 text-sm" />
            <DownloadButton kind="pptx" dossier={dossier} variant="secondary" onDone={onDone} onError={onError} className="h-11 px-5 text-sm" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-8 px-8 pt-10 pb-20">
        {/* Title ------------------------------------------------------------------------------- */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <p className="text-[11px] font-medium tracking-[0.16em] text-ink uppercase">Dossier de décision go / no-go</p>
            <h1 className="mt-2 text-[44px] leading-tight font-light tracking-[-0.01em] text-ink">{dossier.projectName}</h1>
            <p className="mt-1 text-base font-light text-ink">{dossier.organisation}</p>
            <p className="mt-4 flex flex-wrap gap-2">
              <span className="inline-flex h-6 items-center rounded-full bg-beige px-3 text-xs font-medium text-ink">{AI_LABEL}</span>
              {dossier.voice === "devoteam" ? (
                <Pill testId="skill-applied" title="Skill devoteam-voice appliquée par le coordinateur">
                  Voix Devoteam appliquée
                </Pill>
              ) : null}
            </p>
          </div>
          <div className="rounded-[8px] px-6 py-5" style={{ background: tint(color, 0.2) }}>
            <p className="text-[11px] font-medium tracking-[0.14em] uppercase">Verdict</p>
            <div className="mt-1 flex items-center gap-3">
              <BrandIcon name={VERDICT_ICON[dossier.verdict] ?? "statusAtRisk"} size={40} tone={dossier.verdict === "NO_GO" ? "red" : "grey"} />
              <p className="text-[34px] leading-tight font-semibold text-ink">{VERDICT_LABEL[dossier.verdict] ?? dossier.verdict}</p>
            </div>
            <p className="text-sm font-medium text-ink">
              {RISK_LABEL[dossier.riskClass] ?? dossier.riskClass} · {ROLE_LABEL[dossier.role] ?? dossier.role}
            </p>
          </div>
        </div>

        {/* Executive summary --------------------------------------------------------------------- */}
        <BandCard label="Synthèse pour le comité" icon="ai">
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {dossier.executiveSummary.map((line, i) => (
              <li key={i} className="rounded-[8px] bg-mist px-5 py-4 text-[14px] leading-relaxed text-ink">
                <span className="mb-2 block text-2xl font-semibold text-poppy tabular">{i + 1}</span>
                {line}
              </li>
            ))}
          </ul>
          <div className="mt-5 grid grid-cols-3 gap-3">
            <StatTile value={VERDICT_LABEL[dossier.verdict] ?? dossier.verdict} label="Verdict" />
            <StatTile value={RISK_LABEL[dossier.riskClass] ?? dossier.riskClass} label="Classe de risque AI Act" />
            <StatTile value={dossier.conditions.length} label={`condition${dossier.conditions.length > 1 ? "s" : ""} avant mise en production`} />
          </div>
          <h3 className="mt-6 text-sm font-medium text-ink">Justification du verdict</h3>
          <p className="mt-1.5 max-w-[920px] text-[15px] leading-relaxed text-ink">{dossier.verdictRationale}</p>
          {dossier.conditions.length ? (
            <>
              <h3 className="mt-6 text-sm font-medium text-ink">Conditions avant mise en production</h3>
              <ol className="mt-2 space-y-2">
                {dossier.conditions.map((c, i) => (
                  <li key={i} className="flex gap-3 text-[14px] leading-relaxed text-ink">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-poppy-lighter text-xs font-semibold tabular">
                      {i + 1}
                    </span>
                    {c}
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </BandCard>

        {/* Firm voice (S1): what this means for the client */}
        {meaning.length ? (
          <BandCard label="Ce que cela signifie pour vous" icon="keyStakeholder" testId="what-this-means">
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {meaning.map((line, i) => (
                <li key={i} className="flex gap-3 rounded-[8px] bg-mist px-4 py-3.5 text-[14px] leading-relaxed text-ink">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-poppy" />
                  {line}
                </li>
              ))}
            </ul>
          </BandCard>
        ) : null}

        {/* Vote (S9) */}
        {dossier.vote ? (
          <BandCard label="Arbitrage contesté : vote à trois voix" icon="governance" testId="dossier-vote">
            <p className="text-[18px] leading-snug font-light text-ink">{frTypo(dossier.vote.question)}</p>
            <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {dossier.vote.ballots.map((b, i) => (
                <li key={i} className="rounded-[8px] bg-mist px-4 py-3.5">
                  <p className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-medium text-ink">{STANCE_LABEL[b.stance] ?? b.stance}</span>
                    <PositionChip position={b.position} />
                  </p>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-ink">{frTypo(b.rationale)}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 rounded-[8px] bg-poppy-lighter px-4 py-3 text-[15px] text-ink">
              <span className="font-medium">Décision : {frTypo(dossier.vote.decision)}.</span>{" "}
              <span className="font-light">{frTypo(dossier.vote.rationale)}</span>
            </p>
          </BandCard>
        ) : null}

        {/* What the auditor changed: the differentiator, right after the synthesis */}
        {dossier.challengesResolved.length ? (
          <BandCard label="Contre-expertise : ce que l'auditeur a changé" icon="audit">
            <ul className="space-y-3">
              {dossier.challengesResolved.map((c, i) => (
                <li key={i} className="grid grid-cols-1 gap-2 rounded-[8px] bg-mist px-4 py-3.5 md:grid-cols-2 md:gap-5">
                  <p className="text-[13.5px] text-ink">
                    <span className="block text-[10px] font-medium tracking-wide text-ink uppercase">Contestation</span>
                    {c.challenge}
                  </p>
                  <p className="text-[13.5px] text-ink">
                    <span className="block text-[10px] font-medium tracking-wide text-ink uppercase">Résolution</span>
                    {c.resolution}
                  </p>
                </li>
              ))}
            </ul>
          </BandCard>
        ) : null}

        {/* Sections with human sign-off ------------------------------------------------------------- */}
        {dossier.sections.map((section, index) => (
          <SectionCard
            key={`${section.agent}-${index}`}
            section={section}
            value={signOff[index]}
            onChange={(value) => onSignOff(index, value)}
          />
        ))}

        {/* Gaps ----------------------------------------------------------------------------------- */}
        {gaps.length ? (
          <BandCard label="Écarts à traiter" icon="riskManagement">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="bg-poppy">
                    <th scope="col" className={TH}>Sévérité</th>
                    <th scope="col" className={TH}>Écart</th>
                    <th scope="col" className={TH}>Responsable</th>
                    <th scope="col" className={TH}>Référence</th>
                  </tr>
                </thead>
                <tbody>
                  {gaps.map((gap) => (
                    <tr key={gap.id} className="border-b border-mist align-top">
                      <td className="px-3 py-3">
                        <SeverityChip severity={gap.severity} />
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-ink">{gap.title}</p>
                        <p className="mt-0.5 font-light text-ink">{gap.detail}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <AgentDot agent={gap.owner} />
                          {AGENTS[gap.owner]?.name ?? gap.owner}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-light text-ink">{gap.reference}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </BandCard>
        ) : null}

        {/* Roadmap & cost --------------------------------------------------------------------------- */}
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1.6fr_1fr]">
          <BandCard label="Feuille de route" icon="process">
            <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {dossier.roadmap.map((phase, i) => (
                <li key={i} className="rounded-[8px] bg-mist px-4 py-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-medium text-ink">{phase.phase}</p>
                    <p className="text-sm font-semibold whitespace-nowrap text-poppy tabular">{phase.effortDays} j</p>
                  </div>
                  <p className="text-xs font-light text-ink">{phase.horizon}</p>
                  <ul className="mt-2 space-y-1">
                    {phase.actions.map((a, j) => (
                      <li key={j} className="flex gap-2 text-[13px] leading-snug text-ink">
                        <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-ink" />
                        {a}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </BandCard>
          <div className="flex flex-col gap-8 self-start">
            <BandCard label="Budget" icon="finance">
              <div className="grid grid-cols-2 gap-3">
                <StatTile value={formatEur(dossier.costEstimate.buildEur)} label="Build (mise en conformité)" />
                <StatTile value={formatEur(dossier.costEstimate.runEurPerMonth)} label="Run par mois" />
              </div>
              <p className="mt-3 text-[13px] leading-relaxed font-light text-ink">{dossier.costEstimate.assumptions}</p>
            </BandCard>
            <BandCard label="Signataires" icon="keyStakeholder">
              <p className="text-[13px] font-light text-ink">Les humains restent responsables de la décision :</p>
              <ul className="mt-3 space-y-2">
                {dossier.humanSignOff.map((who, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-[8px] bg-mist px-3 py-2.5 text-[13.5px] text-ink">
                    <span aria-hidden="true" className="size-4 shrink-0 rounded-[4px] border-2 border-ink-faint bg-white" />
                    {who}
                  </li>
                ))}
              </ul>
            </BandCard>
          </div>
        </div>

        {/* Deep dives (S10) */}
        {deepDives.length ? (
          <BandCard label="Approfondissements" icon="riskPlans" testId="dossier-deep-dives">
            <p className="mb-3 text-[13px] font-light text-ink">
              Après le dossier, le coordinateur a cherché l&apos;hypothèse la plus risquée et l&apos;a confiée à un
              spécialiste, jusqu&apos;à décider de s&apos;arrêter.
            </p>
            <DeepDivesList entries={deepDives} final />
          </BandCard>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-mist pt-8">
          <DownloadButton kind="docx" dossier={dossier} onDone={onDone} onError={onError} />
          <DownloadButton kind="pptx" dossier={dossier} variant="secondary" onDone={onDone} onError={onError} />
          <button
            type="button"
            onClick={onNextProject}
            className="ml-auto inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-medium text-ink hover:bg-mist"
          >
            Projet suivant
            <Glyph name="arrow" size={19} />
          </button>
        </div>
      </main>
    </div>
  );
}

function SectionCard({
  section,
  value,
  onChange,
}: {
  section: DossierSection;
  value: SectionSignOff | undefined;
  onChange: (value: SectionSignOff | null) => void;
}) {
  const [drafting, setDrafting] = useState(false);
  const [note, setNote] = useState("");
  const noteId = useId();
  const profile = AGENTS[section.agent];
  const approved = value?.state === "approved";
  const rework = value?.state === "rework" ? value : null;

  return (
    <section
      className="overflow-hidden rounded-[8px] border transition-colors"
      style={{ borderColor: approved ? tint("#5AB891", 0.7) : rework ? "#FCA2AE" : "#EFEEEE" }}
      aria-label={section.title}
    >
      <div className="flex min-h-[44px] items-center gap-2.5 bg-poppy px-6 py-2">
        <h2 className="text-[12px] leading-none font-medium tracking-[0.14em] text-white uppercase">{profile?.name ?? section.agent}</h2>
        <span className="ml-auto flex items-center">
          {profile ? <BrandIcon name={AGENT_ICON[section.agent]} size={26} tone="white" /> : null}
        </span>
      </div>
      <div className="px-6 py-5">
        <div className="flex items-start gap-3">
          {profile ? (
            <span className="mt-2.5">
              <AgentDot agent={section.agent} size={9} />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            <h3 className="text-xl font-medium text-ink">{section.title}</h3>
            <p className="mt-1 text-[14.5px] leading-relaxed text-ink">{section.summary}</p>
          </div>
        </div>

        {section.findings.length ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="bg-poppy">
                  <th scope="col" className={TH}>Constat</th>
                  <th scope="col" className={TH}>Référence</th>
                  <th scope="col" className={TH}>Statut</th>
                </tr>
              </thead>
              <tbody>
                {section.findings.map((f, i) => (
                  <tr key={i} className="border-b border-mist align-top">
                    <td className="px-3 py-3">
                      <p className="font-medium text-ink">{frTypo(f.label)}</p>
                      <p className="mt-0.5 font-light text-ink">{f.detail}</p>
                    </td>
                    <td className="w-[22%] px-3 py-3 font-light text-ink">{f.reference}</td>
                    <td className="w-[1%] px-3 py-3">
                      <FindingChip status={f.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {/* Human-in-the-loop sign-off */}
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[8px] bg-mist px-4 py-3">
          {approved ? (
            <>
              <span className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                <span className="flex size-6 items-center justify-center rounded-full bg-mint text-white">
                  <Glyph name="check" size={14} strokeWidth={3} />
                </span>
                Section approuvée
              </span>
              <button type="button" onClick={() => onChange(null)} className="ml-auto text-xs font-medium text-ink-soft underline-offset-2 hover:underline">
                Annuler
              </button>
            </>
          ) : rework ? (
            <>
              <span className="text-sm font-medium text-ink">Reprise demandée</span>
              <span className="min-w-0 flex-1 text-sm text-ink-soft italic">« {rework.note} »</span>
              <button type="button" onClick={() => onChange(null)} className="text-xs font-medium text-ink-soft underline-offset-2 hover:underline">
                Annuler
              </button>
            </>
          ) : drafting ? (
            <form
              className="flex w-full flex-wrap items-center gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) return;
                onChange({ state: "rework", note: note.trim() });
                setDrafting(false);
                setNote("");
              }}
            >
              <label htmlFor={noteId} className="sr-only">
                Note de reprise
              </label>
              <input
                id={noteId}
                autoFocus
                value={note}
                maxLength={400}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ce qui doit être repris (ex. préciser la base légale)…"
                className="h-10 min-w-[280px] flex-1 rounded-[8px] border border-mist-deep bg-white px-3 text-sm placeholder:text-ink-faint"
              />
              <button
                type="submit"
                disabled={!note.trim()}
                className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-medium text-white disabled:opacity-40"
              >
                Envoyer
              </button>
              <button type="button" onClick={() => setDrafting(false)} className="h-10 rounded-full px-3 text-sm text-ink-soft hover:text-ink">
                Annuler
              </button>
            </form>
          ) : (
            <>
              <span className="text-sm text-ink-soft">Votre validation :</span>
              <button
                type="button"
                onClick={() => onChange({ state: "approved" })}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-ink hover:bg-[#D7EBE7]"
              >
                <Glyph name="check" size={15} strokeWidth={2.4} />
                Approuver
              </button>
              <button
                type="button"
                onClick={() => setDrafting(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-ink hover:bg-poppy-lighter"
              >
                <Glyph name="undo" size={15} />
                Demander une reprise
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
