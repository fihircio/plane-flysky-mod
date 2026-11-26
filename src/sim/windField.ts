import { AeroTuningConfig } from './types';
import { terrainHeightAt } from './terrain';

export interface ThermalColumn {
  id: number;
  x: number;
  z: number;
  radius: number;
  strengthMs: number;
  topAltM: number;
  phase: number;
}

export interface WindSample {
  x: number;
  y: number;
  z: number;
  ridgeLiftMs: number;
  thermalLiftMs: number;
}

// Deterministic hash-based 2D/3D gradient-like value noise (zero external deps)
function fract(n: number): number {
  return n - Math.floor(n);
}

function hash2(ix: number, iz: number): number {
  return fract(Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123);
}

function hash3(ix: number, iy: number, iz: number): number {
  return fract(Math.sin(ix * 127.1 + iy * 269.5 + iz * 311.7) * 43758.5453123);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz) * 2 - 1;
}

export function noise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);

  return lerp(nxy0, nxy1, fz) * 2 - 1;
}

export const DEFAULT_AERO_TUNING: AeroTuningConfig = {
  windSpeedMs: 8.5,
  windDirectionDeg: 205, // SSW wind hitting both the E-W ridge face and W spur cleanly
  thermalStrength: 1.0,
  gravitySinkScale: 1.0,
};

const INITIAL_THERMALS: ThermalColumn[] = [
  { id: 0, x: -45, z: 18, radius: 44, strengthMs: 3.6, topAltM: 310, phase: 0.2 },
  { id: 1, x: 75, z: -12, radius: 48, strengthMs: 4.1, topAltM: 330, phase: 1.7 },
  { id: 2, x: -10, z: -55, radius: 42, strengthMs: 3.4, topAltM: 295, phase: 3.1 },
  { id: 3, x: 135, z: 58, radius: 52, strengthMs: 3.8, topAltM: 320, phase: 4.4 },
  { id: 4, x: -105, z: 75, radius: 46, strengthMs: 3.2, topAltM: 290, phase: 5.2 },
];

export class WindField {
  public thermals: ThermalColumn[];
  public timeSec = 0;

  constructor() {
    this.thermals = INITIAL_THERMALS.map((t) => ({ ...t }));
  }

  public reset(): void {
    this.timeSec = 0;
    this.thermals = INITIAL_THERMALS.map((t) => ({ ...t }));
  }

  /**
   * Convert meteorological windDirectionDeg (direction wind comes FROM, 0 = North/-Z, 90 = East/+X)
   * into horizontal wind velocity vector (direction wind blows TOWARD).
   */
  public getBaseWindVector(tuning: AeroTuningConfig): { x: number; z: number } {
    const rad = (tuning.windDirectionDeg * Math.PI) / 180;
    // Meteorological FROM North (0 deg) blows South (+Z). FROM East (90 deg) blows West (-X).
    // FROM South (180 deg) blows North (-Z). FROM West (270 deg) blows East (+X).
    const vx = -Math.sin(rad) * tuning.windSpeedMs;
    const vz = Math.cos(rad) * tuning.windSpeedMs;
    return { x: vx, z: vz };
  }

  public step(dt: number, tuning: AeroTuningConfig): void {
    this.timeSec += dt;
    const base = this.getBaseWindVector(tuning);
    const driftFactor = 0.28; // thermals drift slowly with boundary layer wind
    const boundX = 280;
    const boundZ = 220;

    for (const thermal of this.thermals) {
      thermal.x += base.x * driftFactor * dt;
      thermal.z += base.z * driftFactor * dt;

      if (thermal.x > boundX) thermal.x -= boundX * 2;
      if (thermal.x < -boundX) thermal.x += boundX * 2;
      if (thermal.z > boundZ) thermal.z -= boundZ * 2;
      if (thermal.z < -boundZ) thermal.z += boundZ * 2;
    }
  }

  public sample(x: number, y: number, z: number, tuning: AeroTuningConfig): WindSample {
    const groundY = terrainHeightAt(x, z);
    const agl = Math.max(0, y - groundY);

    // 1. Altitude wind gradient (surface friction reduces wind near ground)
    const altGradient = Math.min(1.22, 0.58 + 0.42 * Math.pow(Math.max(1, agl) / 25, 0.16));
    const base = this.getBaseWindVector(tuning);
    let wx = base.x * altGradient;
    let wz = base.z * altGradient;

    // 2. Layered Perlin/simplex gusts
    const t = this.timeSec * 0.25;
    const gustX =
      noise3D(x * 0.015 + t, y * 0.02, z * 0.015) * 1.4 +
      noise3D(x * 0.045 - t * 1.3, y * 0.04, z * 0.045) * 0.55;
    const gustZ =
      noise3D(x * 0.015 - t * 0.9, y * 0.02 + 12, z * 0.015 + 7) * 1.4 +
      noise3D(x * 0.045 + t * 1.1, y * 0.04 + 5, z * 0.045 - 3) * 0.55;
    const gustY = noise3D(x * 0.025 + t * 0.7, y * 0.025, z * 0.025 - t) * 0.38;

    const gustScale = Math.min(1.4, tuning.windSpeedMs / 8.5);
    wx += gustX * gustScale;
    wz += gustZ * gustScale;

    // 3. Terrain-slope ridge lift
    // Compute directional slope along horizontal wind vector:
    // If terrain rises ahead in wind direction (hAhead > hBehind), wind is forced upward -> positive ridge lift!
    const eps = 6.0;
    const windSpeed = Math.hypot(wx, wz);
    let ridgeLiftMs = 0;

    if (windSpeed > 0.3 && groundY > 0.5) {
      const dirX = wx / windSpeed;
      const dirZ = wz / windSpeed;
      const hBehind = terrainHeightAt(x - dirX * eps, z - dirZ * eps);
      const hAhead = terrainHeightAt(x + dirX * eps, z + dirZ * eps);
      const slopeAlongWind = (hAhead - hBehind) / (2 * eps);

      // Height decay above local terrain
      const heightEnvelope = Math.exp(-agl / 62) * Math.min(1, (agl + 4) / 10);

      if (slopeAlongWind >= 0) {
        // Strong windward ridge lift
        ridgeLiftMs = Math.min(6.2, slopeAlongWind * windSpeed * 1.08 * heightEnvelope);
      } else {
        // Gentle leeward sink (forgiving for kids)
        ridgeLiftMs = Math.max(-2.2, slopeAlongWind * windSpeed * 0.42 * heightEnvelope);
      }
    }

    // 4. Drifting thermal columns
    let thermalLiftMs = 0;
    if (tuning.thermalStrength > 0.01) {
      for (const th of this.thermals) {
        const dx = x - th.x;
        const dz = z - th.z;
        const rSq = dx * dx + dz * dz;
        const outerR = th.radius * 1.7;
        if (rSq < outerR * outerR && y < th.topAltM + 20) {
          const rNorm = Math.sqrt(rSq) / th.radius;
          // Core updraft + gentle outer sink ring
          const radialProfile =
            rNorm < 1.0
              ? Math.cos(rNorm * Math.PI * 0.5)
              : -0.22 * Math.exp(-Math.pow((rNorm - 1.25) / 0.35, 2));
          const altFade =
            Math.min(1, Math.max(0, agl / 18)) *
            (1 - Math.max(0, (y - (th.topAltM - 40)) / 60));
          const pulse = 0.88 + 0.12 * Math.sin(this.timeSec * 0.7 + th.phase);
          thermalLiftMs += th.strengthMs * radialProfile * altFade * pulse * tuning.thermalStrength;
        }
      }
    }

    const wy = ridgeLiftMs + thermalLiftMs + gustY * gustScale;

    return {
      x: wx,
      y: wy,
      z: wz,
      ridgeLiftMs,
      thermalLiftMs,
    };
  }
}
