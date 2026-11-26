export type PlayerId = 1 | 2;
export type GameMode = 'free' | 'round' | 'dogfight';
export type TeamId = 'blue' | 'red';
export type PlayerCount = 1 | 2;
export type ScreenState = 'title' | 'playing' | 'paused' | 'calibration' | 'gameover';
export type CameraMode = 'chase' | 'pilot' | 'fpv';
export type FlightMode = 'ASSIST' | 'CRUISE' | 'ACRO';
export type WeatherPresetId = 'clear' | 'overcast' | 'golden';

export type ChannelName = 'roll' | 'pitch' | 'yaw' | 'throttle' | 'aux';

export interface ChannelCalibration {
  axisIndex: number;
  deadzone: number; // 0 .. 0.35
  expo: number;     // 0 .. 0.85
  invert: boolean;
}

export interface ControllerProfile {
  gamepadIndex: number | null; // null = keyboard only / auto
  gamepadId: string;
  presetName: string;
  channels: Record<ChannelName, ChannelCalibration>;
}

export interface PlayerAssistConfig {
  kidAssist: boolean;
  flightMode: FlightMode;
  rollPitchDamping: number; // 0.5 .. 2.2
  sinkRateMultiplier: number; // 0.55 .. 1.4
  expoRates: number; // 0.4 .. 1.3
  batteryCapacityMah: number; // 1200 .. 4000
}

export interface AeroTuningConfig {
  windSpeedMs: number;      // 2 .. 18 m/s
  windDirectionDeg: number; // 0 .. 360 deg (direction wind blows FROM)
  thermalStrength: number;  // 0 .. 2.0 multiplier
  gravitySinkScale: number; // 0.6 .. 1.4 multiplier
}

export interface GliderColorScheme {
  id: string;
  name: string;
  primary: string;
  accent: string;
  trim: string;
}

export const GLIDER_COLOR_SWATCHES: GliderColorScheme[] = [
  {
    id: 'coral-white',
    name: 'Coral Wing',
    primary: '#F8FAFC',
    accent: '#F05D43',
    trim: '#1E3A5F',
  },
  {
    id: 'sunny-sky',
    name: 'Sunny Sky',
    primary: '#F4B942',
    accent: '#38BDF8',
    trim: '#1E3A5F',
  },
  {
    id: 'emerald-ivory',
    name: 'Coastal Mint',
    primary: '#F1F5F9',
    accent: '#10B981',
    trim: '#0F172A',
  },
  {
    id: 'cobalt-amber',
    name: 'Pacific Cobalt',
    primary: '#2563EB',
    accent: '#F59E0B',
    trim: '#F8FAFC',
  },
  {
    id: 'berry-cream',
    name: 'Berry Sunset',
    primary: '#FFFBEB',
    accent: '#E11D48',
    trim: '#312E81',
  },
];

export type ChallengeStampId =
  | 'silent_soar_60'
  | 'cloud_climber_200'
  | 'runway_touchdown'
  | 'full_battery_endurance'
  | 'thermal_hunter';

export interface ChallengeStampDef {
  id: ChallengeStampId;
  title: string;
  description: string;
  badgeColor: string;
}

export type PilotChatterType =
  | 'battery_low'
  | 'battery_critical'
  | 'thermal_hit'
  | 'ridge_lift'
  | 'nice_landing'
  | 'sink_sink'
  | 'stall_warning'
  | 'altitude_high'
  | 'dogfight_hit'
  | 'dogfight_splash'
  | 'crash_warning';

export interface PilotChatterMessage {
  id: string;
  playerId: PlayerId;
  callsign: string;
  type: PilotChatterType;
  phrase: string;
  timestamp: number;
}

export type DetachablePart = 'leftWing' | 'rightWing' | 'tail' | 'prop';

export interface ControlInputs {
  roll: number;     // -1 .. +1
  pitch: number;    // -1 .. +1
  yaw: number;      // -1 .. +1
  throttle: number; //  0 .. +1
  auxMode: number;  // -1 .. +1
  fire?: boolean;
}

export interface GliderTelemetry {
  playerId: PlayerId;
  team: TeamId;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  altitudeM: number;
  aglM: number;
  airspeedMs: number;
  groundSpeedKmh: number;
  climbRateMs: number;
  aoaDeg: number;
  cl: number;
  pitchDeg: number;
  rollDeg: number;
  headingDeg: number;
  throttle: number;
  propFolded: boolean;
  batteryPct: number;
  voltageV: number;
  rssiPct: number;
  flightMode: FlightMode;
  cameraMode: CameraMode;
  motorOffSoarSec: number;
  totalSoarSec: number;
  peakAltitudeM: number;
  thermalClimbM: number;
  inThermal: boolean;
  onRunway: boolean;
  landedSafely: boolean;
  crashed: boolean;
  detachedParts: DetachablePart[];
  respawnTimerSec: number;
  score: number;
  stamps: ChallengeStampId[];
  windVectorMs: { x: number; y: number; z: number };
}

export interface RadarBlip {
  id: string;
  label: string;
  team: TeamId;
  hp: number;
  maxHp: number;
  distanceM: number;
  screenX: number; // -1..+1 relative to player viewport
  screenY: number; // -1..+1 relative to player viewport
  inFront: boolean;
  isEnemy: boolean;
  viewport: 1 | 2;
}

export interface DogfightHudState {
  blueKills: number;
  redKills: number;
  targetKills: number;
  p1Hp: number;
  p2Hp: number;
  p1Kills: number;
  p2Kills: number;
  hitMarkerSec: number;
  blips: RadarBlip[];
}

export interface PlayerRoundSummary {
  playerId: PlayerId;
  team: TeamId;
  motorOffSoarSec: number;
  peakAltitudeM: number;
  score: number;
  kills: number;
  deaths: number;
  runwayLandings: number;
  crashes: number;
  stamps: ChallengeStampId[];
}

export interface RoundResult {
  mode: GameMode;
  playerCount: PlayerCount;
  durationSec: number;
  winnerId: PlayerId | 'tie' | null;
  winningTeam?: TeamId | 'tie' | null;
  blueKills?: number;
  redKills?: number;
  players: PlayerRoundSummary[];
}

export interface LiveAxisSnapshot {
  connectedGamepads: Array<{ index: number; id: string; axesCount: number; buttonsCount: number }>;
  p1RawAxes: number[];
  p2RawAxes: number[];
  p1Mapped: ControlInputs;
  p2Mapped: ControlInputs;
}
