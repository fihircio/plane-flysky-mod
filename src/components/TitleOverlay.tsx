import React, { useEffect } from 'react';
import { GameMode, PlayerCount } from '../sim/types';

interface TitleOverlayProps {
  selectedMode: GameMode;
  selectedPlayers: PlayerCount;
  onSelectSession: (mode: GameMode, players: PlayerCount) => void;
  onStart: () => void;
  onOpenCalibration: () => void;
  persistedStampsCount: number;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  selectedMode,
  selectedPlayers,
  onSelectSession,
  onStart,
  onOpenCalibration,
  persistedStampsCount,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart]);

  const modes: Array<{ mode: GameMode; players: PlayerCount; label: string; detail: string; accent?: string }> = [
    { mode: 'free', players: 1, label: '1P Free Flight', detail: 'Solo + NPC Wingman' },
    { mode: 'free', players: 2, label: '2P Split-Screen Free', detail: 'Open ridge practice together' },
    { mode: 'round', players: 1, label: '1P Challenge Round', detail: '3-min soar & stamp hunt' },
    { mode: 'round', players: 2, label: '2P Split-Screen Round', detail: 'Co-op & head-to-head soar' },
    { mode: 'dogfight', players: 1, label: '1P Red vs Blue', detail: '2v2: You + Wingman vs Red' },
    { mode: 'dogfight', players: 2, label: '2P Red vs Blue', detail: 'Blue P1 vs Red P2 + AI' },
  ];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-10">
      {/* Top-Left Title Lockup over calm sky negative space */}
      <div className="max-w-xl pointer-events-auto">
        <div
          className="rounded-2xl p-6 md:p-7 border border-white/40 shadow-xl"
          style={{ backgroundColor: 'rgba(248, 250, 252, 0.90)' }}
        >
          {/* Bespoke inline SVG Title Emblem */}
          <div className="flex items-center gap-3.5 mb-2">
            <svg viewBox="0 0 56 36" className="w-12 h-8 shrink-0" aria-hidden="true">
              <path
                d="M4 22 C16 14, 34 8, 52 12 C38 15, 22 20, 8 28 Z"
                fill="#F05D43"
              />
              <path
                d="M10 25 C22 18, 38 14, 54 17 C40 20, 25 24, 14 31 Z"
                fill="#1E3A5F"
              />
              <circle cx="44" cy="12" r="2.2" fill="#F4B942" />
            </svg>
            <div>
              <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-slate-900 leading-none">
                RidgeWing Soar
              </h1>
              <p className="text-xs font-medium text-slate-600 mt-1">
                Coastal Ridge &amp; Thermal RC Motor-Glider Simulator
                {persistedStampsCount > 0 ? ` · ${persistedStampsCount}/5 Stamps Unlocked` : ''}
              </p>
            </div>
          </div>

          {/* 6-option Mission Selector */}
          <div className="grid grid-cols-2 gap-2.5 mt-4">
            {modes.map((m) => {
              const active = m.mode === selectedMode && m.players === selectedPlayers;
              const isCombat = m.mode === 'dogfight';
              return (
                <button
                  key={`${m.players}-${m.mode}`}
                  type="button"
                  onClick={() => onSelectSession(m.mode, m.players)}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? isCombat
                        ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] shadow-sm'
                        : 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : isCombat
                        ? 'bg-rose-50/70 text-slate-900 border-rose-200 hover:border-rose-400'
                        : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="font-display font-semibold text-sm whitespace-nowrap flex items-center justify-between gap-2">
                    <span>{m.label}</span>
                    {isCombat && (
                      <span className="inline-flex items-center gap-0.5 shrink-0">
                        <span className="w-2 h-2 rounded-full bg-sky-500" />
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                      </span>
                    )}
                  </div>
                  <div className={`text-[11px] mt-0.5 ${active ? 'text-slate-200' : 'text-slate-500'}`}>
                    {m.detail}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Primary Launch & Calibration Actions */}
          <div className="flex flex-wrap items-center gap-3 mt-5">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="flex-1 min-w-[170px] px-6 py-3 rounded-xl font-display font-bold text-base text-white bg-[#F05D43] hover:bg-[#dc4c33] shadow-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {selectedMode === 'dogfight' ? 'Launch Dogfight' : 'Launch Glider'}
            </button>
            <button
              type="button"
              onClick={onOpenCalibration}
              className="px-4 py-3 rounded-xl font-semibold text-sm text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              Controller Setup
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Safe-Margin Control Hint Line */}
      <div className="flex justify-center">
        <div
          className="px-4 py-2 rounded-xl text-xs font-medium text-slate-100 hud-text-shadow"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
        >
          P1: WASD + Shift/Ctrl · Space Fire · R Reset · C Cam &nbsp;|&nbsp; P2: Arrows + Enter/RShift · / Fire · V Cam &nbsp;|&nbsp; B Wingman · T Weather · Esc Pause
        </div>
      </div>
    </div>
  );
};
