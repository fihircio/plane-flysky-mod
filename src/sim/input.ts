import {
  ChannelCalibration,
  ChannelName,
  ControlInputs,
  ControllerProfile,
  LiveAxisSnapshot,
  PlayerId,
} from './types';

const CALIBRATION_STORAGE_KEY = 'ridgewing_calibration_v1';

export function createDefaultChannels(preset: 'flysky' | 'dualshock'): Record<ChannelName, ChannelCalibration> {
  if (preset === 'dualshock') {
    return {
      roll: { axisIndex: 2, deadzone: 0.08, expo: 0.25, invert: false },
      pitch: { axisIndex: 3, deadzone: 0.08, expo: 0.25, invert: true },
      yaw: { axisIndex: 0, deadzone: 0.1, expo: 0.2, invert: false },
      throttle: { axisIndex: 1, deadzone: 0.06, expo: 0.0, invert: true },
      aux: { axisIndex: 4, deadzone: 0.05, expo: 0.0, invert: false },
    };
  }
  // FlySky FS-SM100 USB HID transmitter (Mode 2 standard joystick axes)
  return {
    roll: { axisIndex: 0, deadzone: 0.04, expo: 0.2, invert: false },
    pitch: { axisIndex: 1, deadzone: 0.04, expo: 0.2, invert: false },
    yaw: { axisIndex: 3, deadzone: 0.05, expo: 0.15, invert: false },
    throttle: { axisIndex: 2, deadzone: 0.02, expo: 0.0, invert: false },
    aux: { axisIndex: 4, deadzone: 0.05, expo: 0.0, invert: false },
  };
}

export function createDefaultCalibrationProfiles(): Record<PlayerId, ControllerProfile> {
  return {
    1: {
      gamepadIndex: null,
      gamepadId: 'FlySky FS-SM100 / Keyboard',
      presetName: 'FlySky FS-SM100 USB',
      channels: createDefaultChannels('flysky'),
    },
    2: {
      gamepadIndex: null,
      gamepadId: 'PS4 DualShock / Keyboard',
      presetName: 'PS4 DualShock 4',
      channels: createDefaultChannels('dualshock'),
    },
  };
}

export function loadCalibrationProfiles(): Record<PlayerId, ControllerProfile> {
  const defaults = createDefaultCalibrationProfiles();
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<PlayerId, ControllerProfile>>;
    return {
      1: parsed[1] ? { ...defaults[1], ...parsed[1], channels: { ...defaults[1].channels, ...parsed[1].channels } } : defaults[1],
      2: parsed[2] ? { ...defaults[2], ...parsed[2], channels: { ...defaults[2].channels, ...parsed[2].channels } } : defaults[2],
    };
  } catch {
    return defaults;
  }
}

export function saveCalibrationProfiles(profiles: Record<PlayerId, ControllerProfile>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Pure calibration math: applies invert, radial deadzone rescaling, and cubic expo curve.
 */
export function applyDeadzoneAndExpo(
  rawAxis: number,
  deadzone: number,
  expo: number,
  invert: boolean
): number {
  let v = Math.max(-1, Math.min(1, Number.isFinite(rawAxis) ? rawAxis : 0));
  if (invert) v = -v;

  const dz = Math.max(0, Math.min(0.45, deadzone));
  const absV = Math.abs(v);
  if (absV <= dz) return 0;

  const scaled = (absV - dz) / (1 - dz);
  const sign = Math.sign(v);
  const k = Math.max(0, Math.min(0.95, expo));
  // Blend linear and cubic curve
  const curved = (1 - k) * scaled + k * scaled * scaled * scaled;
  return sign * Math.max(0, Math.min(1, curved));
}

export function mapRawAxesToControls(
  axes: readonly number[],
  profile: ControllerProfile,
  throttleFallback: number
): ControlInputs {
  const getAxis = (idx: number): number => (idx >= 0 && idx < axes.length ? axes[idx] : 0);

  const roll = applyDeadzoneAndExpo(
    getAxis(profile.channels.roll.axisIndex),
    profile.channels.roll.deadzone,
    profile.channels.roll.expo,
    profile.channels.roll.invert
  );
  const pitch = applyDeadzoneAndExpo(
    getAxis(profile.channels.pitch.axisIndex),
    profile.channels.pitch.deadzone,
    profile.channels.pitch.expo,
    profile.channels.pitch.invert
  );
  const yaw = applyDeadzoneAndExpo(
    getAxis(profile.channels.yaw.axisIndex),
    profile.channels.yaw.deadzone,
    profile.channels.yaw.expo,
    profile.channels.yaw.invert
  );

  let throttle = throttleFallback;
  const tIdx = profile.channels.throttle.axisIndex;
  if (tIdx >= 0 && tIdx < axes.length) {
    const tMapped = applyDeadzoneAndExpo(
      axes[tIdx],
      profile.channels.throttle.deadzone,
      profile.channels.throttle.expo,
      profile.channels.throttle.invert
    );
    // Map -1..+1 stick travel to 0..1 throttle
    throttle = Math.max(0, Math.min(1, (tMapped + 1) * 0.5));
  }

  const auxMode = applyDeadzoneAndExpo(
    getAxis(profile.channels.aux.axisIndex),
    profile.channels.aux.deadzone,
    profile.channels.aux.expo,
    profile.channels.aux.invert
  );

  return { roll, pitch, yaw, throttle, auxMode };
}

export class InputManager {
  public keysHeld = new Set<string>();
  public p1KeyThrottle = 0;
  public p2KeyThrottle = 0;
  public profiles: Record<PlayerId, ControllerProfile>;

  private prevGamepadButtons: Record<number, boolean[]> = {};
  private onP1Reset?: () => void;
  private onP2Reset?: () => void;
  private onP1Camera?: () => void;
  private onP2Camera?: () => void;
  private onPauseToggle?: () => void;
  private onMuteToggle?: () => void;
  private onWeatherCycle?: () => void;
  private onWingmanToggle?: () => void;

  constructor(callbacks: {
    onP1Reset?: () => void;
    onP2Reset?: () => void;
    onP1Camera?: () => void;
    onP2Camera?: () => void;
    onPauseToggle?: () => void;
    onMuteToggle?: () => void;
    onWeatherCycle?: () => void;
    onWingmanToggle?: () => void;
  }) {
    this.profiles = loadCalibrationProfiles();
    this.onP1Reset = callbacks.onP1Reset;
    this.onP2Reset = callbacks.onP2Reset;
    this.onP1Camera = callbacks.onP1Camera;
    this.onP2Camera = callbacks.onP2Camera;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onMuteToggle = callbacks.onMuteToggle;
    this.onWeatherCycle = callbacks.onWeatherCycle;
    this.onWingmanToggle = callbacks.onWingmanToggle;
  }

  public setProfiles(profiles: Record<PlayerId, ControllerProfile>): void {
    this.profiles = profiles;
    saveCalibrationProfiles(profiles);
  }

  public clearHeld(): void {
    this.keysHeld.clear();
  }

  public handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      if (document.body.dataset.state === 'playing') {
        e.preventDefault();
      }
    }

    const firstPress = !this.keysHeld.has(code);
    this.keysHeld.add(code);

    if (!firstPress) return;

    if (code === 'KeyR') this.onP1Reset?.();
    else if (code === 'Backspace') this.onP2Reset?.();
    else if (code === 'KeyC') this.onP1Camera?.();
    else if (code === 'KeyV') this.onP2Camera?.();
    else if (code === 'Escape' || code === 'KeyP') this.onPauseToggle?.();
    else if (code === 'KeyM') this.onMuteToggle?.();
    else if (code === 'KeyT') this.onWeatherCycle?.();
    else if (code === 'KeyB') this.onWingmanToggle?.();
    else if (code === 'Digit0') this.p1KeyThrottle = 0;
    else if (code === 'KeyF') this.p1KeyThrottle = 1;
    else if (code === 'Backslash') this.p2KeyThrottle = 0;
  };

  public handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  public attach(): () => void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeld);
    const onVis = () => {
      if (document.hidden) this.clearHeld();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('blur', this.clearHeld);
      document.removeEventListener('visibilitychange', onVis);
    };
  }

  private resolveGamepadForPlayer(playerId: PlayerId, gamepads: (Gamepad | null)[]): Gamepad | null {
    const assigned = this.profiles[playerId].gamepadIndex;
    if (assigned !== null && gamepads[assigned]) {
      return gamepads[assigned];
    }
    // Auto-match by name if unassigned
    const otherAssigned = this.profiles[playerId === 1 ? 2 : 1].gamepadIndex;
    for (let i = 0; i < gamepads.length; i++) {
      const gp = gamepads[i];
      if (!gp || i === otherAssigned) continue;
      const idLower = gp.id.toLowerCase();
      if (playerId === 1 && (idLower.includes('flysky') || idLower.includes('ppm') || idLower.includes('tx') || i === 0)) {
        return gp;
      }
      if (playerId === 2 && (idLower.includes('dualshock') || idLower.includes('sony') || idLower.includes('054c') || i === 1)) {
        return gp;
      }
    }
    return null;
  }

  private pollGamepadEdgeButtons(gp: Gamepad, playerId: PlayerId): void {
    const prev = this.prevGamepadButtons[gp.index] || [];
    const curr = gp.buttons.map((b) => b.pressed);
    // Button 0 (Cross/A): Reset when crashed; Button 2 (Square/X) or 3 (Triangle/Y): Camera cycle
    if (curr[3] && !prev[3]) {
      if (playerId === 1) this.onP1Camera?.();
      else this.onP2Camera?.();
    }
    if (curr[0] && !prev[0]) {
      if (playerId === 1) this.onP1Reset?.();
      else this.onP2Reset?.();
    }
    if (curr[9] && !prev[9]) {
      this.onPauseToggle?.();
    }
    this.prevGamepadButtons[gp.index] = curr;
  }

  public sampleInputs(dt: number, activePlayers: 1 | 2): { p1: ControlInputs; p2: ControlInputs } {
    // Update keyboard throttle ramps
    if (this.keysHeld.has('ShiftLeft')) this.p1KeyThrottle = Math.min(1, this.p1KeyThrottle + dt * 0.85);
    if (this.keysHeld.has('ControlLeft')) this.p1KeyThrottle = Math.max(0, this.p1KeyThrottle - dt * 1.1);

    if (this.keysHeld.has('Enter') || this.keysHeld.has('ShiftRight')) {
      this.p2KeyThrottle = Math.min(1, this.p2KeyThrottle + dt * 0.85);
    }
    if (this.keysHeld.has('ControlRight')) {
      this.p2KeyThrottle = Math.max(0, this.p2KeyThrottle - dt * 1.1);
    }

    // Keyboard axes
    const p1KeyRoll = (this.keysHeld.has('KeyD') ? 1 : 0) - (this.keysHeld.has('KeyA') ? 1 : 0);
    const p1KeyPitch = (this.keysHeld.has('KeyS') ? 1 : 0) - (this.keysHeld.has('KeyW') ? 1 : 0);
    const p1KeyYaw = (this.keysHeld.has('KeyE') ? 1 : 0) - (this.keysHeld.has('KeyQ') ? 1 : 0);

    // In 1P mode, allow Arrow keys as convenient mirror for P1 too!
    const arrowRoll = (this.keysHeld.has('ArrowRight') ? 1 : 0) - (this.keysHeld.has('ArrowLeft') ? 1 : 0);
    const arrowPitch = (this.keysHeld.has('ArrowDown') ? 1 : 0) - (this.keysHeld.has('ArrowUp') ? 1 : 0);
    const p2KeyYaw = (this.keysHeld.has('Period') || this.keysHeld.has('KeyM') ? 1 : 0) -
      (this.keysHeld.has('Comma') || this.keysHeld.has('KeyN') ? 1 : 0);

    const p1FireKey = this.keysHeld.has('Space') || this.keysHeld.has('KeyJ');
    const p2FireKey = this.keysHeld.has('Slash') || this.keysHeld.has('Quote');

    let p1: ControlInputs = {
      roll: activePlayers === 1 ? Math.max(-1, Math.min(1, p1KeyRoll + arrowRoll)) : p1KeyRoll,
      pitch: activePlayers === 1 ? Math.max(-1, Math.min(1, p1KeyPitch + arrowPitch)) : p1KeyPitch,
      yaw: p1KeyYaw,
      throttle: this.p1KeyThrottle,
      auxMode: 0,
      fire: p1FireKey,
    };

    let p2: ControlInputs = {
      roll: arrowRoll,
      pitch: arrowPitch,
      yaw: p2KeyYaw,
      throttle: this.p2KeyThrottle,
      auxMode: 0,
      fire: p2FireKey,
    };

    const gamepads = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    const gp1 = this.resolveGamepadForPlayer(1, gamepads);
    const gp2 = this.resolveGamepadForPlayer(2, gamepads);

    if (gp1) {
      this.pollGamepadEdgeButtons(gp1, 1);
      const mapped = mapRawAxesToControls(gp1.axes, this.profiles[1], this.p1KeyThrottle);
      if (Math.abs(p1.roll) < 0.05) p1.roll = mapped.roll;
      if (Math.abs(p1.pitch) < 0.05) p1.pitch = mapped.pitch;
      if (Math.abs(p1.yaw) < 0.05) p1.yaw = mapped.yaw;
      if (!this.keysHeld.has('ShiftLeft') && !this.keysHeld.has('ControlLeft')) {
        p1.throttle = mapped.throttle;
      }
      p1.auxMode = mapped.auxMode;
      if (gp1.buttons[1]?.pressed || gp1.buttons[5]?.pressed || gp1.buttons[7]?.pressed) {
        p1.fire = true;
      }
    }

    if (gp2) {
      this.pollGamepadEdgeButtons(gp2, 2);
      const mapped = mapRawAxesToControls(gp2.axes, this.profiles[2], this.p2KeyThrottle);
      if (Math.abs(p2.roll) < 0.05) p2.roll = mapped.roll;
      if (Math.abs(p2.pitch) < 0.05) p2.pitch = mapped.pitch;
      if (Math.abs(p2.yaw) < 0.05) p2.yaw = mapped.yaw;
      if (!this.keysHeld.has('Enter') && !this.keysHeld.has('ShiftRight') && !this.keysHeld.has('ControlRight')) {
        p2.throttle = mapped.throttle;
      }
      p2.auxMode = mapped.auxMode;
      if (gp2.buttons[1]?.pressed || gp2.buttons[5]?.pressed || gp2.buttons[7]?.pressed) {
        p2.fire = true;
      }
    }

    return { p1, p2 };
  }

  public getLiveAxisSnapshot(): LiveAxisSnapshot {
    const gamepads = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    const connectedGamepads = gamepads
      .filter((g): g is Gamepad => g !== null)
      .map((g) => ({
        index: g.index,
        id: g.id,
        axesCount: g.axes.length,
        buttonsCount: g.buttons.length,
      }));

    const gp1 = this.resolveGamepadForPlayer(1, gamepads);
    const gp2 = this.resolveGamepadForPlayer(2, gamepads);
    const p1RawAxes = gp1 ? Array.from(gp1.axes) : [];
    const p2RawAxes = gp2 ? Array.from(gp2.axes) : [];

    const sampled = this.sampleInputs(0, 2);

    return {
      connectedGamepads,
      p1RawAxes,
      p2RawAxes,
      p1Mapped: sampled.p1,
      p2Mapped: sampled.p2,
    };
  }
}
