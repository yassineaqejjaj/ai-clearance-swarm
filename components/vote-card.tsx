"use client";

/**
 * S9 — the voting pattern on stage. Three parallel copies of the Juriste AI Act (prudent / équilibré /
 * offensif) vote OUI / NON / NUANCE on the contentious call; the coordinator synthesises.
 *
 * VoteCard is the prominent version (over the constellation, readable from the back of the room):
 * ballots reveal one by one — even when they arrive in the same network chunk, each waits ~0,7 s after
 * the previous one — then the decision. VoteSummary is the compact version for the dossier column.
 */

import type { VotePosition, VoteStance } from "@/lib/protocol";
import type { VoteBallot, VoteState } from "@/lib/useRun";
import { BrandIcon } from "./brand-icons";
import { AGENT_ICON, Glyph, tint } from "./ui";
import { frTypo } from "@/lib/typo";

export const STANCE_LABEL: Record<VoteStance, string> = {
  prudent: "Prudent",
  equilibre: "Équilibré",
  offensif: "Offensif",
};

const STANCE_ORDER: VoteStance[] = ["prudent", "equilibre", "offensif"];

export const POSITION_STYLE: Record<VotePosition, { label: string; bg: string; dot: string }> = {
  OUI: { label: "Oui", bg: tint("#5AB891", 0.28), dot: "#5AB891" },
  NON: { label: "Non", bg: "#FDDADE", dot: "#F8485E" },
  NUANCE: { label: "Nuancé", bg: tint("#FCC354", 0.35), dot: "#E0A21F" },
};

const REVEAL_GAP_MS = 700;

/** Reveal delay per ballot (ms after it arrived), so simultaneous ballots still appear one by one. */
function revealDelays(ballots: VoteBallot[]): Map<string, number> {
  const sorted = [...ballots].sort((a, b) => a.at - b.at);
  const delays = new Map<string, number>();
  let previous = -Infinity;
  for (const ballot of sorted) {
    const revealAt = Math.max(ballot.at, previous + REVEAL_GAP_MS);
    delays.set(ballot.voterId, revealAt - ballot.at);
    previous = revealAt;
  }
  return delays;
}

function orderedVoters(vote: VoteState) {
  const voters = vote.voters.length
    ? vote.voters
    : STANCE_ORDER.map((stance) => ({ voterId: stance, stance, label: STANCE_LABEL[stance] }));
  return [...voters].sort((a, b) => STANCE_ORDER.indexOf(a.stance) - STANCE_ORDER.indexOf(b.stance));
}

export function PositionChip({ position, large = false }: { position: VotePosition; large?: boolean }) {
  const style = POSITION_STYLE[position] ?? POSITION_STYLE.NUANCE;
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full font-semibold tracking-wide text-ink uppercase ${
        large ? "h-11 px-5 text-[22px]" : "h-6 px-2.5 text-[11px]"
      }`}
      style={{ background: style.bg }}
    >
      <span aria-hidden="true" className={`${large ? "size-2.5" : "size-1.5"} rounded-full`} style={{ background: style.dot }} />
      {position === "NUANCE" ? "Nuance" : position}
    </span>
  );
}

export function VoteCard({ vote, onClose }: { vote: VoteState; onClose?: () => void }) {
  const delays = revealDelays(vote.ballots);
  const lastDelay = Math.max(0, ...vote.ballots.map((b) => (delays.get(b.voterId) ?? 0) + b.at));
  const resultDelay = vote.result ? Math.max(0, lastDelay + REVEAL_GAP_MS - vote.result.at) : 0;
  const voters = orderedVoters(vote);

  return (
    <section
      data-testid="vote-card"
      data-ballots={vote.ballots.length}
      data-decided={vote.result ? "1" : "0"}
      aria-label="Vote du Juriste AI Act"
      className="w-full max-w-[1100px] animate-pop overflow-hidden rounded-[8px] border border-mist bg-white"
    >
      <div className="flex items-center gap-3 bg-poppy px-6 py-2.5">
        <h2 className="text-[12px] font-medium tracking-[0.16em] text-white uppercase">
          Arbitrage contesté · vote à trois voix du Juriste AI Act
        </h2>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Réduire le vote"
            className="ml-auto rounded-full p-1 text-white hover:bg-white/15"
          >
            <Glyph name="close" size={18} />
          </button>
        ) : null}
      </div>
      <div className="px-7 pt-5 pb-6">
        <p className="text-[26px] leading-snug font-light text-ink 2xl:text-[32px]">{frTypo(vote.question)}</p>
        <ol className="mt-5 grid grid-cols-3 gap-4">
          {voters.map((voter) => {
            const ballot = vote.ballots.find((b) => b.voterId === voter.voterId) ?? vote.ballots.find((b) => b.stance === voter.stance);
            return (
              <li key={voter.voterId} className="flex min-h-[200px] flex-col rounded-[8px] bg-mist px-4 py-4 2xl:min-h-[240px]">
                <div className="flex items-center gap-2.5">
                  <BrandIcon name={AGENT_ICON.aiact} size={30} tone={ballot ? "red" : "grey"} />
                  <div className="min-w-0">
                    <p className="text-[18px] leading-tight font-medium text-ink">{STANCE_LABEL[voter.stance]}</p>
                    <p className="truncate text-[11.5px] font-light text-ink">{voter.label}</p>
                  </div>
                </div>
                {ballot ? (
                  <div
                    data-testid="vote-ballot"
                    data-position={ballot.position}
                    className="mt-3 flex flex-1 animate-rise flex-col"
                    style={{ animationDelay: `${delays.get(ballot.voterId) ?? 0}ms` }}
                  >
                    <PositionChip position={ballot.position} large />
                    <p className="mt-3 line-clamp-6 text-[15px] leading-snug text-ink min-[1400px]:line-clamp-7 2xl:text-[17px]" title={ballot.rationale}>
                      {frTypo(ballot.rationale)}
                    </p>
                  </div>
                ) : (
                  <p className="mt-4 animate-shimmer text-[15px] font-light text-ink">Délibère…</p>
                )}
              </li>
            );
          })}
        </ol>
        {vote.result ? (
          <div
            className="mt-5 flex min-h-[132px] animate-rise flex-wrap content-start items-baseline gap-x-5 gap-y-1 rounded-[8px] bg-poppy-lighter px-5 py-3.5"
            style={{ animationDelay: `${resultDelay}ms` }}
            data-testid="vote-result"
          >
            <p className="text-[11px] font-medium tracking-[0.14em] text-ink uppercase">Décision du coordinateur</p>
            <p className="text-[24px] leading-tight font-semibold text-ink 2xl:text-[28px]">{frTypo(vote.result.decision)}</p>
            <p className="text-[13px] font-medium text-ink tabular">
              {vote.result.tally.OUI ?? 0} oui · {vote.result.tally.NON ?? 0} non · {vote.result.tally.NUANCE ?? 0} nuancé
            </p>
            <p className="basis-full text-[13.5px] leading-snug font-light text-ink line-clamp-4" title={vote.result.rationale}>
              {frTypo(vote.result.rationale)}
            </p>
          </div>
        ) : (
          // Same height as the decision block, so the card does not jump when it arrives.
          <p className="mt-5 flex min-h-[132px] items-center rounded-[8px] bg-mist px-5 text-[13px] font-light text-ink">
            Le coordinateur tranchera après les trois votes.
          </p>
        )}
      </div>
    </section>
  );
}

/** Compact vote for the dossier column (after the overlay is gone). */
export function VoteSummary({ vote, onExpand }: { vote: VoteState; onExpand: () => void }) {
  return (
    <section aria-label="Vote" data-testid="vote-summary">
      <button type="button" onClick={onExpand} className="w-full rounded-[8px] bg-mist px-4 py-3 text-left hover:bg-mist-deep/60">
        <p className="text-[11px] font-medium tracking-[0.14em] text-ink uppercase">Vote à trois voix</p>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-ink">{frTypo(vote.question)}</p>
        <p className="mt-2 flex flex-wrap gap-1.5">
          {vote.ballots.map((b) => (
            <span key={b.voterId} className="inline-flex items-center gap-1 text-[11px] font-light text-ink">
              {STANCE_LABEL[b.stance]} <PositionChip position={b.position} />
            </span>
          ))}
        </p>
        {vote.result ? <p className="mt-2 text-[13px] font-medium text-ink">→ {frTypo(vote.result.decision)}</p> : null}
      </button>
    </section>
  );
}
