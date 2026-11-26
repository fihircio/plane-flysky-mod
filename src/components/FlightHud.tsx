import React, { useState } from 'react';
import {
  AeroTuningConfig,
  ChallengeStampId,
  DogfightHudState,
  GameMode,
  GliderTelemetry,
  PlayerCount,
  PlayerId,
  RadarBlip,
  WeatherPresetId,
} from '../sim/types';
import { CHALLENGE_STAMPS } from '../sim/stamps';
import { getWeatherPreset } from '../sim/weather';

interface FlightHudProps {
  gameMode: GameMode;
  playerCount: PlayerCount;
  p1: GliderTelemetry | null;
  p2: GliderTelemetry | null;
  roundTimeRemainingSec: number;
  dogfightState: DogfightHudState | null;
  aeroTuning: AeroTuningConfig;
  weatherId: WeatherPresetId;
  wingmanEnabled: boolean;
  muted: boolean;
  activeStampToast: { playerId: PlayerId; stampId: ChallengeStampId } | null;
  onUpdateAeroTuning: (next: AeroTuningConfig) => void;
  onCycleCamera: (playerId: PlayerId) => void;
  onRespawn: (playerId: PlayerId) => void;
  onCycleWeather: () => void;
  onToggleWingman: () => void;
  onToggleMute: () => void;
  onOpenPause: () => void;
  onFinishRound: () => void;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

const VarioBar: React.FC<{ climbMs: number; compact?: boolean }> = ({ climbMs, compact }) => {
  const clamped = Math.max(-5, Math.min(5, climbMs));
  const pct = Math.abs(clamped) / 5;
  const isLift = clamped >= 0;
  return (
    <div className={`flex items-center gap-2 ${compact ? 'w-28' : 'w-36'}`}>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-200 hud-text-shadow">
        Vario
      </span>
      <div className="relative flex-1 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}>
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/40" />
        <div
          className="absolute top-0 bottom-0 transition-all duration-75"
          style={{
            left: isLift ? '50%' : `${50 - pct * 50}%`,
            width: `${pct * 50}%`,
            backgroundColor: isLift ? '#10B981' : '#F59E0B',
          }}
        />
      </div>
      <span className="font-mono-tabular text-xs font-bold text-white hud-text-shadow w-11 text-right">
        {climbMs >= 0 ? '+' : ''}{climbMs.toFixed(1)}
      </span>
    </div>
  );
};

const FpvCockpitOverlay: React.FC<{ t: GliderTelemetry }> = ({ t }) => {
  const rollRad = (t.rollDeg * Math.PI) / 180;
  const pitchOffsetPx = Math.max(-75, Math.min(75, t.pitchDeg * 2.2));
  const climbClamped = Math.max(-6, Math.min(6, t.climbRateMs));
  const varioHeightPct = (Math.abs(climbClamped) / 6) * 50;

  return (
    <div className="fixed inset-0 pointer-events-none z-10 overflow-hidden">
      {/* Subtle cockpit reticle & artificial horizon ladder centered */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative w-72 h-72 flex items-center justify-center">
          <svg viewBox="-120 -120 240 240" className="w-full h-full overflow-visible">
            {/* Rotating & pitching horizon ladder */}
            <g transform={`rotate(${-t.rollDeg}) translate(0, ${pitchOffsetPx})`}>
              {/* Horizon line */}
              <line x1="-88" y1="0" x2="-26" y2="0" stroke="#F8FAFC" strokeWidth="2.2" />
              <line x1="26" y1="0" x2="88" y2="0" stroke="#F8FAFC" strokeWidth="2.2" />
              {/* +10 and +20 pitch rungs */}
              <line x1="-44" y1="-26" x2="-16" y2="-26" stroke="#F8FAFC" strokeWidth="1.5" strokeDasharray="5 3" />
              <line x1="16" y1="-26" x2="44" y2="-26" stroke="#F8FAFC" strokeWidth="1.5" strokeDasharray="5 3" />
              <text x="50" y="-22" fill="#F8FAFC" fontSize="10" fontFamily="JetBrains Mono">+10</text>
              {/* -10 pitch rungs */}
              <line x1="-44" y1="26" x2="-16" y2="26" stroke="#FCD34D" strokeWidth="1.5" strokeDasharray="5 3" />
              <line x1="16" y1="26" x2="44" y2="26" stroke="#FCD34D" strokeWidth="1.5" strokeDasharray="5 3" />
              <text x="50" y="30" fill="#FCD34D" fontSize="10" fontFamily="JetBrains Mono">-10</text>
            </g>
            {/* Fixed center aircraft bore-sight */}
            <path d="M-18 0 L-6 0 L0 6 L6 0 L18 0" fill="none" stroke="#38BDF8" strokeWidth="2.4" />
            <circle cx="0" cy="0" r="2" fill="#38BDF8" />
          </svg>
        </div>
      </div>

      {/* Left FPV OSD Stack: Speed & Mode */}
      <div
        className="absolute left-6 top-1/2 -translate-y-1/2 px-3.5 py-3 rounded-xl border border-white/25 text-white"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}
      >
        <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Ground Speed</div>
        <div className="font-mono-tabular text-2xl font-bold leading-tight">
          {Math.round(t.groundSpeedKmh)} <span className="text-xs font-normal text-slate-300">km/h</span>
        </div>
        <div className="mt-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">Mode</div>
        <div className="font-mono-tabular text-sm font-bold text-amber-300">{t.flightMode}</div>
        <div className="mt-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">RSSI Link</div>
        <div className="font-mono-tabular text-sm font-bold text-emerald-300">{Math.round(t.rssiPct)}%</div>
      </div>

      {/* Right FPV OSD Stack: Altitude, Vario & Battery Voltage */}
      <div
        className="absolute right-6 top-1/2 -translate-y-1/2 flex items-center gap-3 px-3.5 py-3 rounded-xl border border-white/25 text-white"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}
      >
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Altitude ASL</div>
          <div className="font-mono-tabular text-2xl font-bold leading-tight">
            {Math.round(t.altitudeM)} <span className="text-xs font-normal text-slate-300">m</span>
          </div>
          <div className="mt-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">Pack Voltage</div>
          <div className={`font-mono-tabular text-sm font-bold ${t.voltageV < 14.1 ? 'text-rose-400' : 'text-white'}`}>
            {t.voltageV.toFixed(1)}V · {Math.round(t.batteryPct)}%
          </div>
          <div className="mt-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">Silent Soar</div>
          <div className="font-mono-tabular text-sm font-bold text-emerald-300">
            {t.motorOffSoarSec.toFixed(1)}s
          </div>
        </div>

        {/* Vertical visual variometer bar */}
        <div className="relative w-3 h-36 rounded-full overflow-hidden bg-slate-800 border border-white/20">
          <div className="absolute left-0 right-0 top-1/2 h-px bg-white/50" />
          <div
            className="absolute left-0 right-0 transition-all duration-75"
            style={{
              bottom: climbClamped >= 0 ? '50%' : `${50 - varioHeightPct}%`,
              height: `${varioHeightPct}%`,
              backgroundColor: climbClamped >= 0 ? '#10B981' : '#F59E0B',
            }}
          />
        </div>
      </div>

      {/* Bottom-center FPV heading & roll readout */}
      <div
        className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-lg border border-white/20 text-xs font-mono-tabular text-white"
        style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}
      >
        HDG {Math.round(t.headingDeg).toString().padStart(3, '0')}° · AGL {Math.round(t.aglM)}m ·{' '}
        {t.propFolded ? 'PROP FOLDED' : `MOTOR ${Math.round(t.throttle * 100)}%`} · [C] Exit FPV
      </div>
    </div>
  );
};

const DogfightTargetOverlay: React.FC<{
  state: DogfightHudState;
  playerCount: PlayerCount;
}> = ({ state, playerCount }) => {
  const renderViewport = (vp: 1 | 2) => {
    const blips = state.blips.filter((b) => b.viewport === vp);
    const boundsClass =
      playerCount === 1
        ? 'fixed inset-0'
        : vp === 1
          ? 'fixed top-0 bottom-0 left-0 right-1/2'
          : 'fixed top-0 bottom-0 left-1/2 right-0';

    return (
      <div key={vp} className={`${boundsClass} pointer-events-none z-10 overflow-hidden`}>
        {/* Center aiming reticle */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <svg viewBox="-24 -24 48 48" className="w-10 h-10 opacity-80" aria-hidden="true">
            <circle cx="0" cy="0" r="10" fill="none" stroke={vp === 1 ? '#38BDF8' : '#FB7185'} strokeWidth="1.6" strokeDasharray="4 4" />
            <circle cx="0" cy="0" r="2" fill="#FFFFFF" />
            {state.hitMarkerSec > 0 && (
              <g stroke="#FACC15" strokeWidth="2.4" strokeLinecap="round">
                <line x1="-14" y1="-14" x2="-6" y2="-6" />
                <line x1="14" y1="-14" x2="6" y2="-6" />
                <line x1="-14" y1="14" x2="-6" y2="6" />
                <line x1="14" y1="14" x2="6" y2="6" />
              </g>
            )}
          </svg>
        </div>

        {/* Target markers */}
        {blips.map((b: RadarBlip) => {
          const leftPct = (b.screenX * 0.5 + 0.5) * 100;
          const topPct = (-b.screenY * 0.5 + 0.5) * 100;
          const color = b.team === 'red' ? '#F43F5E' : '#38BDF8';
          return (
            <div
              key={b.id}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            >
              <div
                className="w-4 h-4 rotate-45 border-2"
                style={{
                  borderColor: color,
                  backgroundColor: b.inFront ? 'transparent' : color,
                  opacity: b.inFront ? 0.95 : 0.72,
                }}
              />
              <div
                className="mt-1 px-1.5 py-0.5 rounded text-[10px] font-mono-tabular font-bold text-white whitespace-nowrap"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.75)', borderLeft: `3px solid ${color}` }}
              >
                {b.label} · {b.distanceM}m
              </div>
              {b.isEnemy && (
                <div className="w-10 h-1 rounded-full bg-slate-900/80 overflow-hidden mt-0.5">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100))}%`,
                      backgroundColor: color,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      {renderViewport(1)}
      {playerCount === 2 && renderViewport(2)}
    </>
  );
};

const PlayerMinimalSplitHud: React.FC<{
  t: GliderTelemetry;
  gameMode: GameMode;
  side: 'left' | 'right';
  onCycleCamera: () => void;
  onRespawn: () => void;
}> = ({ t, gameMode, side, onCycleCamera, onRespawn }) => {
  const isP1 = t.playerId === 1;
  const isDogfight = gameMode === 'dogfight';
  const accent = isDogfight ? (t.team === 'blue' ? '#38BDF8' : '#FB7185') : isP1 ? '#F05D43' : '#F4B942';

  return (
    <div
      className={`fixed top-3 bottom-3 pointer-events-none z-10 flex flex-col justify-between p-3 ${
        side === 'left' ? 'left-0 right-1/2 pr-4' : 'left-1/2 right-0 pl-4'
      }`}
    >
      {/* Top outer-corner telemetry & battery/camera stacked cleanly away from center divider */}
      <div className={`flex flex-col gap-2 ${side === 'left' ? 'items-start' : 'items-end'}`}>
        <div
          className="px-3 py-2 rounded-xl border border-white/25 text-white shadow-md"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: accent }} />
              <span className="font-display font-bold text-sm">
                Player {t.playerId}
              </span>
              <span className="text-xs text-slate-300">· {t.flightMode}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-12 h-2 rounded-full bg-slate-700 overflow-hidden">
                <div
                  className="h-full transition-all"
                  style={{
                    width: `${Math.round(t.batteryPct)}%`,
                    backgroundColor: t.batteryPct > 25 ? '#38BDF8' : '#EF4444',
                  }}
                />
              </div>
              <span className="font-mono-tabular text-[11px] font-bold">{Math.round(t.batteryPct)}%</span>
            </div>
          </div>

          <div className="flex items-baseline gap-3 mt-1 font-mono-tabular">
            <span className="text-lg font-bold">{Math.round(t.altitudeM)}m</span>
            {isDogfight ? (
              <>
                <span className="text-xs font-bold" style={{ color: accent }}>
                  HP {t.hp}/{t.maxHp}
                </span>
                <span className="text-xs text-amber-300 font-bold">KO {t.kills}</span>
              </>
            ) : (
              <>
                <span className="text-xs text-emerald-300">Soar {Math.round(t.totalSoarSec)}s</span>
                <span className="text-xs text-sky-300">{Math.round(t.groundSpeedKmh)} km/h</span>
              </>
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-3">
            <VarioBar climbMs={t.climbRateMs} compact />
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              className="pointer-events-auto px-2 py-0.5 rounded-md text-[11px] font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-white/20 cursor-pointer whitespace-nowrap"
            >
              Cam: {t.cameraMode.toUpperCase()} [{isP1 ? 'C' : 'V'}]
            </button>
          </div>
        </div>
      </div>

      {/* Crash / Landing Status Banner */}
      {t.crashed && (
        <div className="self-center pointer-events-auto">
          <div
            className="px-4 py-2.5 rounded-xl border border-amber-300/60 text-white text-center shadow-lg"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
          >
            <div className="font-display font-bold text-sm text-amber-300">
              {isDogfight ? 'Shot Down!' : 'Hard Landing!'} {t.detachedParts.length > 0 ? `(${t.detachedParts.join(', ')} detached)` : ''}
            </div>
            <div className="text-xs text-slate-200 mt-0.5">
              {t.respawnTimerSec > 0
                ? `Respawning in ${t.respawnTimerSec.toFixed(1)}s`
                : 'Ready to relaunch'}
            </div>
            <button
              type="button"
              onClick={onRespawn}
              className="mt-2 px-3 py-1 rounded-lg text-xs font-bold bg-[#F05D43] text-white cursor-pointer"
            >
              Instant Respawn [{isP1 ? 'R' : 'Backspace'}]
            </button>
          </div>
        </div>
      )}

      {/* Bottom corner minimal readable status */}
      <div className={`flex items-end ${side === 'left' ? 'justify-start' : 'justify-end'}`}>
        <div
          className="px-2.5 py-1 rounded-lg text-[11px] text-white font-medium flex items-center gap-2.5 border border-white/15"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}
        >
          <span>
            {isDogfight
              ? `${t.team === 'blue' ? 'BLUE TEAM' : 'RED TEAM'} · Fire [${isP1 ? 'Space' : '/'}]`
              : t.inThermal
                ? 'In Thermal Lift!'
                : t.propFolded
                  ? 'Prop Folded · Soaring'
                  : 'Motor Climbing'}
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono-tabular font-bold">Score {t.score}</span>
        </div>
      </div>
    </div>
  );
};

export const FlightHud: React.FC<FlightHudProps> = ({
  gameMode,
  playerCount,
  p1,
  p2,
  roundTimeRemainingSec,
  dogfightState,
  aeroTuning,
  weatherId,
  wingmanEnabled,
  muted,
  activeStampToast,
  onUpdateAeroTuning,
  onCycleCamera,
  onRespawn,
  onCycleWeather,
  onToggleWingman,
  onToggleMute,
  onOpenPause,
  onFinishRound,
}) => {
  const [tuningOpen, setTuningOpen] = useState(false);

  if (!p1) return null;

  const isDogfight = gameMode === 'dogfight';
  const weatherPreset = getWeatherPreset(weatherId);
  const toastStamp = activeStampToast
    ? CHALLENGE_STAMPS.find((s) => s.id === activeStampToast.stampId)
    : null;

  return (
    <>
      {isDogfight && dogfightState && (
        <DogfightTargetOverlay state={dogfightState} playerCount={playerCount} />
      )}

      {/* 1P Mode HUD */}
      {playerCount === 1 && (
        <>
          {p1.cameraMode === 'fpv' && <FpvCockpitOverlay t={p1} />}

          {/* Top-Left Primary Telemetry Cluster */}
          {p1.cameraMode !== 'fpv' && (
            <div className="fixed top-4 left-4 z-10 pointer-events-none">
              <div
                className="px-4 py-3 rounded-xl border border-white/25 text-white shadow-lg"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <div className="flex items-baseline gap-4">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">Altitude</div>
                    <div className="font-mono-tabular text-2xl font-bold leading-none">
                      {Math.round(p1.altitudeM)}<span className="text-xs font-normal text-slate-300 ml-0.5">m</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">Speed</div>
                    <div className="font-mono-tabular text-xl font-bold leading-none">
                      {Math.round(p1.groundSpeedKmh)}<span className="text-xs font-normal text-slate-300 ml-0.5">km/h</span>
                    </div>
                  </div>
                  {isDogfight ? (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Hull HP</div>
                      <div className="font-mono-tabular text-xl font-bold text-sky-300 leading-none">
                        {p1.hp}<span className="text-xs font-normal text-slate-300 ml-0.5">/{p1.maxHp}</span>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Soaring</div>
                      <div className="font-mono-tabular text-xl font-bold text-emerald-300 leading-none">
                        {Math.round(p1.motorOffSoarSec)}s
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-4">
                  <VarioBar climbMs={p1.climbRateMs} />
                  <div className="flex items-center gap-1.5 font-mono-tabular text-xs">
                    {isDogfight ? (
                      <>
                        <span className="text-amber-300 font-bold">KO {p1.kills}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-sky-300 font-bold">[Space] Fire</span>
                      </>
                    ) : (
                      <>
                        <span className={p1.batteryPct < 25 ? 'text-rose-400 font-bold' : 'text-sky-300 font-bold'}>
                          {Math.round(p1.batteryPct)}%
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-200">{p1.propFolded ? 'Folded' : `Thr ${Math.round(p1.throttle * 100)}%`}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Crash / Safe Runway Landing Callout in 1P */}
          {p1.crashed && (
            <div className="fixed inset-x-0 top-24 z-20 flex justify-center pointer-events-none">
              <div
                className="pointer-events-auto px-5 py-3.5 rounded-xl border border-amber-300/60 text-white text-center shadow-xl"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.90)' }}
              >
                <div className="font-display font-bold text-base text-amber-300">
                  Impact! Detached: {p1.detachedParts.join(', ') || 'Airframe'}
                </div>
                <div className="text-xs text-slate-300 mt-1">
                  {gameMode === 'round'
                    ? `Auto-launching in ${p1.respawnTimerSec.toFixed(1)}s`
                    : 'Press R or click below to launch a fresh glider'}
                </div>
                <button
                  type="button"
                  onClick={() => onRespawn(1)}
                  className="mt-2.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-[#F05D43] hover:bg-[#dc4c33] text-white cursor-pointer"
                >
                  Instant Relaunch [R]
                </button>
              </div>
            </div>
          )}

          {/* Free Flight Collapsible Live Aero Tuning Drawer */}
          {gameMode === 'free' && (
            <div className="fixed bottom-4 left-4 z-20 pointer-events-auto">
              <button
                type="button"
                aria-expanded={tuningOpen}
                onClick={() => setTuningOpen((v) => !v)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 shadow-md cursor-pointer"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
              >
                {tuningOpen ? '▾ Hide Live Aero Tuning' : '▴ Live Aero Tuning & Telemetry'}
              </button>

              {tuningOpen && (
                <div
                  className="mt-2 w-80 p-4 rounded-xl border border-white/25 text-white shadow-xl space-y-3"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.90)' }}
                >
                  <div className="grid grid-cols-2 gap-2 pb-2.5 border-b border-white/15 font-mono-tabular text-xs">
                    <div>Airspeed: <span className="font-bold text-sky-300">{p1.airspeedMs.toFixed(1)} m/s</span></div>
                    <div>AoA: <span className="font-bold text-amber-300">{p1.aoaDeg.toFixed(1)}°</span></div>
                    <div>Climb: <span className="font-bold text-emerald-300">{p1.climbRateMs >= 0 ? '+' : ''}{p1.climbRateMs.toFixed(2)} m/s</span></div>
                    <div>Wing CL: <span className="font-bold text-white">{p1.cl.toFixed(2)}</span></div>
                  </div>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span>Wind Speed</span>
                      <span className="font-mono-tabular">{aeroTuning.windSpeedMs.toFixed(1)} m/s</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={18}
                      step={0.5}
                      value={aeroTuning.windSpeedMs}
                      onChange={(e) => onUpdateAeroTuning({ ...aeroTuning, windSpeedMs: Number(e.target.value) })}
                      className="w-full accent-[#F05D43]"
                    />
                  </label>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span>Wind Direction</span>
                      <span className="font-mono-tabular">{Math.round(aeroTuning.windDirectionDeg)}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={355}
                      step={5}
                      value={aeroTuning.windDirectionDeg}
                      onChange={(e) => onUpdateAeroTuning({ ...aeroTuning, windDirectionDeg: Number(e.target.value) })}
                      className="w-full accent-[#F05D43]"
                    />
                  </label>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span>Thermal Strength ({weatherPreset.label}: {Math.round(weatherPreset.thermalMultiplier * 100)}%)</span>
                      <span className="font-mono-tabular">
                        {(aeroTuning.thermalStrength * weatherPreset.thermalMultiplier).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      value={aeroTuning.thermalStrength}
                      onChange={(e) => onUpdateAeroTuning({ ...aeroTuning, thermalStrength: Number(e.target.value) })}
                      className="w-full accent-[#F05D43]"
                    />
                  </label>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span>Gravity / Sink Scale</span>
                      <span className="font-mono-tabular">{aeroTuning.gravitySinkScale.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.4}
                      step={0.05}
                      value={aeroTuning.gravitySinkScale}
                      onChange={(e) => onUpdateAeroTuning({ ...aeroTuning, gravitySinkScale: Number(e.target.value) })}
                      className="w-full accent-[#F05D43]"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* 2P Split-Screen HUD */}
      {playerCount === 2 && (
        <>
          <div className="fixed top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-slate-900/80 z-10 pointer-events-none" />
          <PlayerMinimalSplitHud
            t={p1}
            gameMode={gameMode}
            side="left"
            onCycleCamera={() => onCycleCamera(1)}
            onRespawn={() => onRespawn(1)}
          />
          {p2 && (
            <PlayerMinimalSplitHud
              t={p2}
              gameMode={gameMode}
              side="right"
              onCycleCamera={() => onCycleCamera(2)}
              onRespawn={() => onRespawn(2)}
            />
          )}
        </>
      )}

      {/* Shared Top-Center Round Clock or Red vs Blue Dogfight Scoreboard */}
      {gameMode === 'round' && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 pointer-events-auto">
          <div
            className="px-4 py-2 rounded-xl border border-white/25 text-white font-mono-tabular text-sm font-bold shadow-md"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          >
            Round · {formatClock(roundTimeRemainingSec)}
          </div>
          <button
            type="button"
            onClick={onFinishRound}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-white/20 cursor-pointer whitespace-nowrap"
          >
            Finish Round
          </button>
        </div>
      )}

      {isDogfight && dogfightState && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 pointer-events-auto">
          <div
            className="px-4 py-2 rounded-xl border border-white/25 text-white font-mono-tabular text-sm font-bold shadow-lg flex items-center gap-3 whitespace-nowrap"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
          >
            <span className="text-sky-400">BLUE {dogfightState.blueKills}</span>
            <span className="text-slate-400 text-xs">vs</span>
            <span className="text-rose-400">{dogfightState.redKills} RED</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-200">{formatClock(roundTimeRemainingSec)}</span>
          </div>
          <button
            type="button"
            onClick={onFinishRound}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-white/20 cursor-pointer whitespace-nowrap"
          >
            Finish Battle
          </button>
        </div>
      )}

      {/* Top-Right Compact Utility Controls (1P) or Bottom-Center Dock (2P) */}
      <div
        className={`fixed z-20 flex items-center gap-2 pointer-events-auto ${
          playerCount === 1 ? 'top-4 right-4' : 'bottom-3 left-1/2 -translate-x-1/2'
        }`}
      >
        {playerCount === 1 && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera(1);
            }}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
          >
            Cam: {p1.cameraMode.toUpperCase()} [C]
          </button>
        )}
        {playerCount === 1 && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRespawn(1);
            }}
            aria-label="Reset Glider"
            className="px-3 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
          >
            Reset [R]
          </button>
        )}
        {!isDogfight && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleWingman();
            }}
            aria-label={wingmanEnabled ? 'Disable NPC Wingman' : 'Enable NPC Wingman'}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
          >
            Wingman: {wingmanEnabled ? 'ON' : 'OFF'} [B]
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleWeather();
          }}
          aria-label={`Cycle Weather (${weatherPreset.label})`}
          className="px-3 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
        >
          Weather: {weatherPreset.label} [T]
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute Variometer Audio' : 'Mute Variometer Audio'}
          className="px-3 py-2 rounded-xl text-xs font-semibold text-white border border-white/25 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
        >
          {muted ? 'Unmute [M]' : 'Audio [M]'}
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenPause();
          }}
          aria-label="Pause Simulation"
          className="px-3 py-2 rounded-xl text-xs font-semibold text-white bg-[#F05D43] hover:bg-[#dc4c33] cursor-pointer whitespace-nowrap"
        >
          Pause [P]
        </button>
      </div>

      {/* Challenge Stamp Earned Popup */}
      {toastStamp && activeStampToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div
            className="px-5 py-3 rounded-xl border-2 text-white shadow-2xl flex items-center gap-3"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              borderColor: toastStamp.badgeColor,
            }}
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill={toastStamp.badgeColor} />
              <path d="M8 12.5 L11 15.5 L16.5 9.5" stroke="#FFFFFF" strokeWidth="2.2" fill="none" strokeLinecap="round" />
            </svg>
            <div>
              <div className="font-display font-bold text-sm">
                Player {activeStampToast.playerId} Earned: {toastStamp.title}
              </div>
              <div className="text-xs text-slate-300">{toastStamp.description}</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
