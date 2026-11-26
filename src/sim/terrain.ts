export type SurfaceType = 'water' | 'sand' | 'cliff' | 'meadow' | 'runway';

export const AIRFIELD_ELEVATION = 12.0;
export const RUNWAY_CENTER_X = 0;
export const RUNWAY_CENTER_Z = 48;
export const RUNWAY_HALF_LENGTH = 38; // 76 m long along X
export const RUNWAY_HALF_WIDTH = 5.5; // 11 m wide along Z

export const PILOT_BOX_POS = { x: 0, y: AIRFIELD_ELEVATION, z: 66 };

export const LAUNCH_POS_P1 = { x: 24, y: 80, z: -26 };
export const LAUNCH_POS_P2 = { x: 32, y: 82, z: -18 };

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 1:1 scale coastal ridge and valley airfield heightfield (meters).
 * - North & West edges drop via steep slate cliffs to ocean bay at y = 0.
 * - Sweeping dual-aspect coastal ridge runs along z ~ -75 (facing SSW/S)
 *   and curves south along x ~ -135 (facing ESE/SE) so both wind directions
 *   generate strong, smooth ridge lift.
 * - Flat valley meadow & runway at (0, 48) at y = 12 m.
 */
export function terrainHeightAt(x: number, z: number): number {
  // Distance from bay/ocean boundary:
  // Ocean lies north of z = -125 and west of x = -195 (with gentle curving cove)
  const coveCurve = Math.sin(x * 0.008) * 18 + Math.cos(z * 0.009) * 14;
  const northCoastZ = -122 + coveCurve * 0.4;
  const westCoastX = -190 + coveCurve * 0.5;

  // Main E-W coastal ridge centered around z = -72, x in [-160, 260]
  const ridgeZ = -72 + Math.sin(x * 0.011) * 14;
  const distNorthRidge = z - ridgeZ;
  const northRidgeProfile = Math.exp(-(distNorthRidge * distNorthRidge) / (2 * 34 * 34));
  const eastTaper = 1 - smoothstep(210, 420, x);
  const northRidgeHeight = 56 * northRidgeProfile * eastTaper;

  // Secondary curving SW-NE ridge spur centered around x = -132, z in [-90, 170]
  const spurX = -132 + Math.sin(z * 0.012) * 12;
  const distWestRidge = x - spurX;
  const westRidgeProfile = Math.exp(-(distWestRidge * distWestRidge) / (2 * 32 * 32));
  const southTaper = 1 - smoothstep(140, 320, z);
  const westRidgeHeight = 50 * westRidgeProfile * southTaper;

  // Gentle rolling inland hills to the far south/east
  const rollingHills =
    Math.sin(x * 0.013 + 0.4) * Math.cos(z * 0.012 - 0.3) * 6.5 +
    Math.sin(x * 0.028 - z * 0.021) * 2.5 +
    14.0;

  // Combine ridge crest smoothly
  const combinedRidge = Math.max(northRidgeHeight, westRidgeHeight) +
    0.22 * Math.min(northRidgeHeight, westRidgeHeight);

  let rawHeight = rollingHills + combinedRidge;

  // Flatten the valley airfield around (0, 48)
  const dxAirfield = (x - RUNWAY_CENTER_X) / 72;
  const dzAirfield = (z - (RUNWAY_CENTER_Z + 8)) / 46;
  const airfieldDist = Math.sqrt(dxAirfield * dxAirfield + dzAirfield * dzAirfield);
  const airfieldFlatten = 1 - smoothstep(0.45, 1.15, airfieldDist);
  rawHeight = rawHeight * (1 - airfieldFlatten) + AIRFIELD_ELEVATION * airfieldFlatten;

  // Drop down coastal cliffs to sea level (y = 0)
  const northSeaMask = smoothstep(northCoastZ - 26, northCoastZ + 18, z);
  const westSeaMask = smoothstep(westCoastX - 28, westCoastX + 20, x);
  const landMask = northSeaMask * westSeaMask;

  // Add subtle cliff terrace shelf near shoreline
  const height = rawHeight * landMask;
  return Math.max(0, height);
}

export function terrainNormalAt(x: number, z: number): { x: number; y: number; z: number } {
  const eps = 1.5;
  const hL = terrainHeightAt(x - eps, z);
  const hR = terrainHeightAt(x + eps, z);
  const hD = terrainHeightAt(x, z - eps);
  const hU = terrainHeightAt(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

export function isOnRunway(x: number, z: number): boolean {
  return (
    Math.abs(x - RUNWAY_CENTER_X) <= RUNWAY_HALF_LENGTH &&
    Math.abs(z - RUNWAY_CENTER_Z) <= RUNWAY_HALF_WIDTH
  );
}

export function terrainSurfaceTypeAt(x: number, z: number): SurfaceType {
  const h = terrainHeightAt(x, z);
  if (h <= 0.35) return 'water';
  if (isOnRunway(x, z)) return 'runway';

  // Sandy dirt path from pilot box to runway and hangars
  const onPathToPilot =
    Math.abs(x) <= 2.4 && z >= RUNWAY_CENTER_Z + RUNWAY_HALF_WIDTH - 1 && z <= 70;
  const onHangarApron =
    z >= 56 && z <= 73 && x >= -36 && x <= 10;
  if (onPathToPilot || onHangarApron) return 'sand';

  if (h < 3.2) return 'sand';

  const n = terrainNormalAt(x, z);
  if (n.y < 0.81) return 'cliff';
  return 'meadow';
}
