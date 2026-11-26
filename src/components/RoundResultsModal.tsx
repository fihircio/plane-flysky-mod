import React from 'react';
import { ChallengeStampId, RoundResult } from '../sim/types';
import { CHALLENGE_STAMPS } from '../sim/stamps';

interface RoundResultsModalProps {
  result: RoundResult;
  allUnlockedStamps: ChallengeStampId[];
  onPlayAgain: () => void;
  onQuitToTitle: () => void;
}

export const RoundResultsModal: React.FC<RoundResultsModalProps> = ({
  result,
  allUnlockedStamps,
  onPlayAgain,
  onQuitToTitle,
}) => {
  const isDogfight = result.mode === 'dogfight';
  const headline = isDogfight
    ? result.winningTeam === 'blue'
      ? 'Blue Squadron Wins!'
      : result.winningTeam === 'red'
        ? 'Red Squadron Wins!'
        : 'Squadron Dogfight — Draw!'
    : result.playerCount === 2
      ? result.winnerId === 'tie'
        ? 'Co-Op Round Complete — Tie Flight!'
        : `Round Complete — Player ${result.winnerId} Leads!`
      : 'Soaring Round Complete';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900">
              {headline}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isDogfight
                ? `Final Score · Blue ${result.blueKills ?? 0} vs ${result.redKills ?? 0} Red · ${Math.round(result.durationSec)}s`
                : `Flight duration: ${Math.round(result.durationSec)}s · Coastal Ridge Soaring Log`}
            </p>
          </div>
        </div>

        {/* P1 vs P2 Comparison Grid */}
        <div className={`grid gap-4 mt-4 ${result.players.length === 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
          {result.players.map((p) => (
            <div key={p.playerId} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-base text-slate-900">
                  Player {p.playerId} {isDogfight ? `(${p.team === 'blue' ? 'Blue' : 'Red'})` : ''}
                </span>
                <span className="font-mono-tabular text-sm font-bold text-[#F05D43]">
                  {p.score} pts
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 mt-3 text-xs">
                {isDogfight ? (
                  <>
                    <div>
                      <div className="text-slate-500">Takedowns</div>
                      <div className="font-mono-tabular text-base font-bold text-sky-700">
                        {p.kills}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Times Downed</div>
                      <div className="font-mono-tabular text-base font-bold text-rose-700">
                        {p.deaths}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-slate-500">Motor-Off Soaring</div>
                      <div className="font-mono-tabular text-base font-bold text-slate-900">
                        {p.motorOffSoarSec.toFixed(1)}s
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Peak Altitude</div>
                      <div className="font-mono-tabular text-base font-bold text-slate-900">
                        {Math.round(p.peakAltitudeM)}m
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <div className="text-slate-500">Runway Landings</div>
                  <div className="font-mono-tabular text-sm font-semibold text-emerald-700">
                    {p.runwayLandings}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Hard Impacts</div>
                  <div className="font-mono-tabular text-sm font-semibold text-slate-700">
                    {p.crashes}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Challenge Stamps Collection */}
        <div className="mt-5 pt-4 border-t border-slate-200">
          <div className="font-display font-bold text-sm text-slate-900 mb-2.5">
            Challenge Stamps ({allUnlockedStamps.length}/{CHALLENGE_STAMPS.length} Collected)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {CHALLENGE_STAMPS.map((st) => {
              const earnedThisRound = result.players.some((p) => p.stamps.includes(st.id));
              const unlockedEver = allUnlockedStamps.includes(st.id);
              return (
                <div
                  key={st.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border ${
                    unlockedEver ? 'bg-white border-slate-300' : 'bg-slate-50 border-slate-200 opacity-60'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" fill={unlockedEver ? st.badgeColor : '#CBD5E1'} />
                    {unlockedEver && (
                      <path
                        d="M8 12.5 L11 15.5 L16.5 9.5"
                        stroke="#FFFFFF"
                        strokeWidth="2.2"
                        fill="none"
                        strokeLinecap="round"
                      />
                    )}
                  </svg>
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {st.title} {earnedThisRound ? '· Earned!' : ''}
                    </div>
                    <div className="text-[11px] text-slate-600 leading-snug">{st.description}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onQuitToTitle}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
          >
            Title Screen
          </button>
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-[#F05D43] hover:bg-[#dc4c33] cursor-pointer"
          >
            Fly Another Round
          </button>
        </div>
      </div>
    </div>
  );
};
