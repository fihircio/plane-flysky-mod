import React, { useEffect, useState } from 'react';
import {
  ChannelName,
  ControllerProfile,
  LiveAxisSnapshot,
  PlayerId,
} from '../sim/types';
import {
  createDefaultCalibrationProfiles,
  createDefaultChannels,
  InputManager,
} from '../sim/input';

interface CalibrationModalProps {
  inputManager: InputManager;
  onClose: () => void;
}

const CHANNELS: Array<{ key: ChannelName; label: string }> = [
  { key: 'roll', label: 'Roll (Aileron)' },
  { key: 'pitch', label: 'Pitch (Elevator)' },
  { key: 'yaw', label: 'Yaw (Rudder)' },
  { key: 'throttle', label: 'Throttle' },
  { key: 'aux', label: 'Aux Switch' },
];

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  inputManager,
  onClose,
}) => {
  const [activePlayer, setActivePlayer] = useState<PlayerId>(1);
  const [profiles, setProfiles] = useState<Record<PlayerId, ControllerProfile>>(() => ({
    1: { ...inputManager.profiles[1], channels: { ...inputManager.profiles[1].channels } },
    2: { ...inputManager.profiles[2], channels: { ...inputManager.profiles[2].channels } },
  }));
  const [live, setLive] = useState<LiveAxisSnapshot>(() => inputManager.getLiveAxisSnapshot());

  useEffect(() => {
    const id = window.setInterval(() => {
      setLive(inputManager.getLiveAxisSnapshot());
    }, 50);
    return () => window.clearInterval(id);
  }, [inputManager]);

  const current = profiles[activePlayer];
  const rawAxes = activePlayer === 1 ? live.p1RawAxes : live.p2RawAxes;
  const mapped = activePlayer === 1 ? live.p1Mapped : live.p2Mapped;

  const updateProfiles = (next: Record<PlayerId, ControllerProfile>) => {
    setProfiles(next);
    inputManager.setProfiles(next);
  };

  const updateChannel = (
    ch: ChannelName,
    patch: Partial<ControllerProfile['channels'][ChannelName]>
  ) => {
    const next: Record<PlayerId, ControllerProfile> = {
      ...profiles,
      [activePlayer]: {
        ...current,
        channels: {
          ...current.channels,
          [ch]: { ...current.channels[ch], ...patch },
        },
      },
    };
    updateProfiles(next);
  };

  const getMappedValue = (ch: ChannelName): number => {
    if (ch === 'roll') return mapped.roll;
    if (ch === 'pitch') return mapped.pitch;
    if (ch === 'yaw') return mapped.yaw;
    if (ch === 'throttle') return mapped.throttle * 2 - 1;
    return mapped.auxMode;
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Controller Calibration</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Assign USB transmitters or gamepads, tune deadzone/expo curves, and test live axis travel.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
          >
            Done
          </button>
        </div>

        {/* Player Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActivePlayer(1)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                activePlayer === 1 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Player 1 (FlySky / Primary)
            </button>
            <button
              type="button"
              onClick={() => setActivePlayer(2)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                activePlayer === 2 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Player 2 (DualShock / Co-Pilot)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = {
                  ...profiles,
                  [activePlayer]: {
                    ...current,
                    presetName: 'FlySky FS-SM100 USB',
                    channels: createDefaultChannels('flysky'),
                  },
                };
                updateProfiles(next);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              FlySky Preset
            </button>
            <button
              type="button"
              onClick={() => {
                const next = {
                  ...profiles,
                  [activePlayer]: {
                    ...current,
                    presetName: 'PS4 DualShock 4',
                    channels: createDefaultChannels('dualshock'),
                  },
                };
                updateProfiles(next);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              DualShock Preset
            </button>
          </div>
        </div>

        {/* Gamepad Device Assignment */}
        <div className="mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-700">
            <span className="font-semibold">Connected Controllers:</span>{' '}
            {live.connectedGamepads.length === 0
              ? 'None detected yet (move a stick or press a button, or use Keyboard)'
              : `${live.connectedGamepads.length} USB/Bluetooth HID device(s) active`}
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <span>Assigned Device:</span>
            <select
              value={current.gamepadIndex === null ? 'auto' : String(current.gamepadIndex)}
              onChange={(e) => {
                const val = e.target.value;
                const idx = val === 'auto' ? null : Number(val);
                const gp = live.connectedGamepads.find((g) => g.index === idx);
                updateProfiles({
                  ...profiles,
                  [activePlayer]: {
                    ...current,
                    gamepadIndex: idx,
                    gamepadId: gp ? gp.id : 'Auto / Keyboard Fallback',
                  },
                });
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
            >
              <option value="auto">Auto-Detect + Keyboard</option>
              {live.connectedGamepads.map((gp) => (
                <option key={gp.index} value={gp.index}>
                  [{gp.index}] {gp.id.slice(0, 38)} ({gp.axesCount} axes)
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Per-Channel Live Axis Bars & Tuning Sliders */}
        <div className="mt-4 space-y-3">
          {CHANNELS.map(({ key, label }) => {
            const cfg = current.channels[key];
            const rawVal = cfg.axisIndex < rawAxes.length ? rawAxes[cfg.axisIndex] : 0;
            const outVal = getMappedValue(key);
            const pctOut = Math.max(-1, Math.min(1, outVal));

            return (
              <div key={key} className="p-3.5 rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-[200px]">
                    <span className="font-display font-bold text-sm text-slate-900 w-32">{label}</span>
                    <label className="text-xs text-slate-600 flex items-center gap-1.5">
                      <span>Axis</span>
                      <select
                        value={cfg.axisIndex}
                        onChange={(e) => updateChannel(key, { axisIndex: Number(e.target.value) })}
                        className="px-2 py-1 rounded border border-slate-300 bg-slate-50 font-mono-tabular text-xs"
                      >
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                          <option key={idx} value={idx}>
                            #{idx}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Live visual axis bar */}
                  <div className="flex-1 min-w-[200px] flex items-center gap-2">
                    <div className="relative flex-1 h-3 rounded-full bg-slate-200 overflow-hidden">
                      {key === 'throttle' ? (
                        <div
                          className="absolute top-0 bottom-0 left-0 transition-all duration-75"
                          style={{
                            width: `${Math.round(mapped.throttle * 100)}%`,
                            backgroundColor: activePlayer === 1 ? '#F05D43' : '#0EA5E9',
                          }}
                        />
                      ) : (
                        <>
                          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400" />
                          <div
                            className="absolute top-0 bottom-0 transition-all duration-75"
                            style={{
                              left: pctOut >= 0 ? '50%' : `${50 + pctOut * 50}%`,
                              width: `${Math.abs(pctOut) * 50}%`,
                              backgroundColor: activePlayer === 1 ? '#F05D43' : '#0EA5E9',
                            }}
                          />
                        </>
                      )}
                    </div>
                    <span className="font-mono-tabular text-xs text-slate-700 w-24 text-right">
                      {key === 'throttle' ? `${Math.round(mapped.throttle * 100)}%` : outVal.toFixed(2)} (raw {rawVal.toFixed(2)})
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3 pt-2.5 border-t border-slate-100 items-center">
                  <label className="text-xs text-slate-700">
                    <div className="flex justify-between mb-1">
                      <span>Deadzone</span>
                      <span className="font-mono-tabular">{Math.round(cfg.deadzone * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.35}
                      step={0.01}
                      value={cfg.deadzone}
                      onChange={(e) => updateChannel(key, { deadzone: Number(e.target.value) })}
                      className="w-full accent-slate-900"
                    />
                  </label>

                  <label className="text-xs text-slate-700">
                    <div className="flex justify-between mb-1">
                      <span>Expo Curve</span>
                      <span className="font-mono-tabular">{Math.round(cfg.expo * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.05}
                      value={cfg.expo}
                      onChange={(e) => updateChannel(key, { expo: Number(e.target.value) })}
                      className="w-full accent-slate-900"
                    />
                  </label>

                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer md:justify-end">
                    <input
                      type="checkbox"
                      checked={cfg.invert}
                      onChange={(e) => updateChannel(key, { invert: e.target.checked })}
                      className="w-4 h-4 accent-[#F05D43]"
                    />
                    <span>Invert Channel</span>
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={() => updateProfiles(createDefaultCalibrationProfiles())}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
          >
            Reset All to Defaults
          </button>
          <span className="text-xs text-slate-500">Saved automatically to browser storage</span>
        </div>
      </div>
    </div>
  );
};
