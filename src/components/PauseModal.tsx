import React, { useState } from 'react';
import {
  FlightMode,
  GLIDER_COLOR_SWATCHES,
  GliderColorScheme,
  PlayerAssistConfig,
  PlayerCount,
  PlayerId,
} from '../sim/types';
import { DEFAULT_ASSIST_P1, DEFAULT_ASSIST_P2 } from '../sim/aerodynamics';

interface PauseModalProps {
  playerCount: PlayerCount;
  p1Assist: PlayerAssistConfig;
  p2Assist: PlayerAssistConfig;
  p1Scheme: GliderColorScheme;
  p2Scheme: GliderColorScheme;
  onUpdateAssist: (playerId: PlayerId, next: PlayerAssistConfig) => void;
  onSelectColor: (playerId: PlayerId, scheme: GliderColorScheme) => void;
  onResume: () => void;
  onReset: () => void;
  onOpenCalibration: () => void;
  onQuitToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  playerCount,
  p1Assist,
  p2Assist,
  p1Scheme,
  p2Scheme,
  onUpdateAssist,
  onSelectColor,
  onResume,
  onReset,
  onOpenCalibration,
  onQuitToTitle,
}) => {
  const [editPlayer, setEditPlayer] = useState<PlayerId>(1);
  const assist = editPlayer === 1 ? p1Assist : p2Assist;
  const scheme = editPlayer === 1 ? p1Scheme : p2Scheme;

  const toggleKidAssist = (enabled: boolean) => {
    const base = editPlayer === 1 ? DEFAULT_ASSIST_P1 : DEFAULT_ASSIST_P2;
    if (enabled) {
      onUpdateAssist(editPlayer, {
        ...assist,
        kidAssist: true,
        flightMode: 'ASSIST',
        rollPitchDamping: 1.45,
        sinkRateMultiplier: 0.82,
        expoRates: 0.78,
      });
    } else {
      onUpdateAssist(editPlayer, {
        ...base,
        kidAssist: false,
        flightMode: 'CRUISE',
        rollPitchDamping: 1.0,
        sinkRateMultiplier: 1.0,
        expoRates: 1.0,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15, 23, 42, 0.70)' }}>
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <h2 className="font-display text-2xl font-bold text-slate-900">Flight Paused</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResume}
              className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-[#F05D43] hover:bg-[#dc4c33] cursor-pointer"
            >
              Resume Flight
            </button>
          </div>
        </div>

        {/* Quick Actions Row */}
        <div className="grid grid-cols-3 gap-2.5 mt-4">
          <button
            type="button"
            onClick={onReset}
            className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
          >
            Instant Reset
          </button>
          <button
            type="button"
            onClick={onOpenCalibration}
            className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
          >
            Calibration
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-rose-50 text-rose-700 cursor-pointer"
          >
            Quit to Title
          </button>
        </div>

        {/* Per-Player Aircraft & Assist Settings */}
        <div className="mt-5 pt-4 border-t border-slate-200">
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="font-display font-bold text-sm text-slate-900">
              Aircraft Paint &amp; Flight Assists
            </span>
            {playerCount === 2 && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEditPlayer(1)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    editPlayer === 1 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Player 1
                </button>
                <button
                  type="button"
                  onClick={() => setEditPlayer(2)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    editPlayer === 2 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Player 2
                </button>
              </div>
            )}
          </div>

          {/* Color Swatch Picker */}
          <div className="mb-4">
            <div className="text-xs font-medium text-slate-600 mb-2">Glider Livery Swatch</div>
            <div className="flex flex-wrap gap-2">
              {GLIDER_COLOR_SWATCHES.map((sw) => {
                const selected = sw.id === scheme.id;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => onSelectColor(editPlayer, sw)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                      selected ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                    }`}
                  >
                    <span className="inline-flex items-center">
                      <span className="w-3 h-3 rounded-l-sm border border-black/15" style={{ backgroundColor: sw.primary }} />
                      <span className="w-3 h-3 rounded-r-sm border border-black/15" style={{ backgroundColor: sw.accent }} />
                    </span>
                    <span>{sw.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Kid Assist Preset & Flight Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 mb-4">
            <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={assist.kidAssist}
                onChange={(e) => toggleKidAssist(e.target.checked)}
                className="w-4 h-4 accent-[#F05D43]"
              />
              <span>Kid Assist Preset (Auto-level &amp; gentle sink)</span>
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span>Mode</span>
              <select
                value={assist.flightMode}
                onChange={(e) =>
                  onUpdateAssist(editPlayer, { ...assist, flightMode: e.target.value as FlightMode })
                }
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value="ASSIST">ASSIST</option>
                <option value="CRUISE">CRUISE</option>
                <option value="ACRO">ACRO</option>
              </select>
            </label>
          </div>

          {/* Assist Multipliers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-700">
            <label>
              <div className="flex justify-between mb-1">
                <span>Roll/Pitch Damping</span>
                <span className="font-mono-tabular">{assist.rollPitchDamping.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={assist.rollPitchDamping}
                onChange={(e) =>
                  onUpdateAssist(editPlayer, { ...assist, rollPitchDamping: Number(e.target.value) })
                }
                className="w-full accent-slate-900"
              />
            </label>

            <label>
              <div className="flex justify-between mb-1">
                <span>Sink-Rate Multiplier</span>
                <span className="font-mono-tabular">{assist.sinkRateMultiplier.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.55}
                max={1.4}
                step={0.05}
                value={assist.sinkRateMultiplier}
                onChange={(e) =>
                  onUpdateAssist(editPlayer, { ...assist, sinkRateMultiplier: Number(e.target.value) })
                }
                className="w-full accent-slate-900"
              />
            </label>

            <label>
              <div className="flex justify-between mb-1">
                <span>Control Rates / Expo</span>
                <span className="font-mono-tabular">{assist.expoRates.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={1.3}
                step={0.05}
                value={assist.expoRates}
                onChange={(e) =>
                  onUpdateAssist(editPlayer, { ...assist, expoRates: Number(e.target.value) })
                }
                className="w-full accent-slate-900"
              />
            </label>

            <label>
              <div className="flex justify-between mb-1">
                <span>Battery Capacity</span>
                <span className="font-mono-tabular">{assist.batteryCapacityMah} mAh</span>
              </div>
              <input
                type="range"
                min={1200}
                max={4000}
                step={200}
                value={assist.batteryCapacityMah}
                onChange={(e) =>
                  onUpdateAssist(editPlayer, { ...assist, batteryCapacityMah: Number(e.target.value) })
                }
                className="w-full accent-slate-900"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
