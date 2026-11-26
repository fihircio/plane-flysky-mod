import { ChallengeStampDef, ChallengeStampId, GliderTelemetry } from './types';

const STAMPS_STORAGE_KEY = 'ridgewing_stamps_v1';

export const CHALLENGE_STAMPS: ChallengeStampDef[] = [
  {
    id: 'silent_soar_60',
    title: '60s Silent Soar',
    description: 'Stay aloft for 60 continuous seconds with the propeller folded.',
    badgeColor: '#0EA5E9',
  },
  {
    id: 'cloud_climber_200',
    title: '200m Cloud Climber',
    description: 'Reach 200 meters altitude above sea level on ridge lift or thermals.',
    badgeColor: '#F59E0B',
  },
  {
    id: 'runway_touchdown',
    title: 'Runway Touchdown',
    description: 'Land smoothly on the valley airfield runway.',
    badgeColor: '#10B981',
  },
  {
    id: 'full_battery_endurance',
    title: 'Battery Endurance',
    description: 'Fly over 90 seconds while keeping more than 50% battery remaining.',
    badgeColor: '#6366F1',
  },
  {
    id: 'thermal_hunter',
    title: 'Thermal Hunter',
    description: 'Gain 30+ meters of motor-off altitude inside rising thermal columns.',
    badgeColor: '#F05D43',
  },
];

export function evaluateStamps(
  telemetry: GliderTelemetry,
  flightDurationSec: number
): ChallengeStampId[] {
  const earned: ChallengeStampId[] = [];
  if (telemetry.motorOffSoarSec >= 60) earned.push('silent_soar_60');
  if (telemetry.peakAltitudeM >= 200) earned.push('cloud_climber_200');
  if (telemetry.landedSafely && telemetry.onRunway) earned.push('runway_touchdown');
  if (flightDurationSec >= 90 && telemetry.batteryPct > 50) earned.push('full_battery_endurance');
  if (telemetry.thermalClimbM >= 30) earned.push('thermal_hunter');
  return earned;
}

export function loadPersistedStamps(): ChallengeStampId[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STAMPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePersistedStamps(stamps: ChallengeStampId[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STAMPS_STORAGE_KEY, JSON.stringify(Array.from(new Set(stamps))));
  } catch {
    // Ignore storage errors
  }
}
