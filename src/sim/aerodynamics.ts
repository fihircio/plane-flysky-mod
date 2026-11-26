import * as THREE from 'three';
import {
  AeroTuningConfig,
  CameraMode,
  ChallengeStampId,
  ControlInputs,
  DetachablePart,
  GliderTelemetry,
  PlayerAssistConfig,
  PlayerId,
  TeamId,
} from './types';
import {
  isOnRunway,
  LAUNCH_POS_P1,
  LAUNCH_POS_P2,
  PILOT_BOX_POS,
  terrainHeightAt,
  terrainNormalAt,
} from './terrain';
import { WindField } from './windField';

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const PRACTICAL_CEILING_M = 350;
export const WINGSPAN_M = 2.6;

export const DEFAULT_ASSIST_P1: PlayerAssistConfig = {
  kidAssist: false,
  flightMode: 'CRUISE',
  rollPitchDamping: 1.0,
  sinkRateMultiplier: 1.0,
  expoRates: 1.0,
  batteryCapacityMah: 2200,
};

export const DEFAULT_ASSIST_P2: PlayerAssistConfig = {
  kidAssist: true,
  flightMode: 'ASSIST',
  rollPitchDamping: 1.45,
  sinkRateMultiplier: 0.82,
  expoRates: 0.78,
  batteryCapacityMah: 2600,
};

interface AeroPanel {
  name: string;
  pos: THREE.Vector3;     // local offset from CG (meters)
  normal: THREE.Vector3;  // local lift-normal direction (unit vector)
  area: number;           // m^2
  incidenceRad: number;   // built-in incidence angle
  controlAxis: 'none' | 'aileronL' | 'aileronR' | 'elevator' | 'rudder';
  controlGainRad: number;
  aspectRatio: number;
}

const AIR_DENSITY = 1.225; // kg/m^3
const GRAVITY = 9.81;      // m/s^2
const GLIDER_MASS = 1.48;  // kg (~2.6m composite e-glider)

// Moments of inertia (kg*m^2)
const I_XX = 0.24; // pitch
const I_YY = 0.42; // yaw
const I_ZZ = 0.34; // roll

function createAeroPanels(): AeroPanel[] {
  const sin7 = Math.sin((7 * Math.PI) / 180);
  const cos7 = Math.cos((7 * Math.PI) / 180);
  const sin2 = Math.sin((2 * Math.PI) / 180);
  const cos2 = Math.cos((2 * Math.PI) / 180);

  return [
    {
      name: 'leftOuterWing',
      pos: new THREE.Vector3(-0.96, 0.08, 0.02),
      normal: new THREE.Vector3(sin7, cos7, 0).normalize(),
      area: 0.11,
      incidenceRad: (2.2 * Math.PI) / 180,
      controlAxis: 'aileronL',
      controlGainRad: (13 * Math.PI) / 180,
      aspectRatio: 13.5,
    },
    {
      name: 'leftInnerWing',
      pos: new THREE.Vector3(-0.42, 0.02, 0.01),
      normal: new THREE.Vector3(sin2, cos2, 0).normalize(),
      area: 0.14,
      incidenceRad: (2.8 * Math.PI) / 180,
      controlAxis: 'none',
      controlGainRad: 0,
      aspectRatio: 13.5,
    },
    {
      name: 'rightInnerWing',
      pos: new THREE.Vector3(0.42, 0.02, 0.01),
      normal: new THREE.Vector3(-sin2, cos2, 0).normalize(),
      area: 0.14,
      incidenceRad: (2.8 * Math.PI) / 180,
      controlAxis: 'none',
      controlGainRad: 0,
      aspectRatio: 13.5,
    },
    {
      name: 'rightOuterWing',
      pos: new THREE.Vector3(0.96, 0.08, 0.02),
      normal: new THREE.Vector3(-sin7, cos7, 0).normalize(),
      area: 0.11,
      incidenceRad: (2.2 * Math.PI) / 180,
      controlAxis: 'aileronR',
      controlGainRad: (13 * Math.PI) / 180,
      aspectRatio: 13.5,
    },
    {
      name: 'horizontalStabilizer',
      pos: new THREE.Vector3(0, 0.05, 0.92),
      normal: new THREE.Vector3(0, 1, 0),
      area: 0.085,
      incidenceRad: (-1.35 * Math.PI) / 180, // positive pitch-up trim decalage
      controlAxis: 'elevator',
      controlGainRad: (16 * Math.PI) / 180,
      aspectRatio: 6.2,
    },
    {
      name: 'verticalFin',
      pos: new THREE.Vector3(0, 0.18, 0.94),
      normal: new THREE.Vector3(1, 0, 0),
      area: 0.058,
      incidenceRad: 0,
      controlAxis: 'rudder',
      controlGainRad: (18 * Math.PI) / 180,
      aspectRatio: 3.4,
    },
  ];
}

/**
 * Soft, self-recovering lift curve CL(alpha) + drag CD(alpha).
 * Never snaps harshly into an unrecoverable stall; smoothly peaks around 13 deg
 * and transitions to gentle post-stall parachute lift.
 */
export function computeAirfoilCoeffs(
  alphaRad: number,
  aspectRatio: number,
  isSymmetrical: boolean
): { cl: number; cd: number } {
  const zeroLift = isSymmetrical ? 0 : 0.24;
  const maxCl = isSymmetrical ? 1.05 : 1.32;
  const stallAlpha = (14.5 * Math.PI) / 180;

  // Linear region slope (~2*PI * AR/(AR+2))
  const slope = (2 * Math.PI * aspectRatio) / (aspectRatio + 2.2);
  const rawCl = zeroLift + slope * alphaRad;

  let cl = rawCl;
  const absAlpha = Math.abs(alphaRad);
  if (absAlpha > stallAlpha) {
    // Soft roll-off above stall angle
    const excess = absAlpha - stallAlpha;
    const blend = Math.exp(-excess * 4.5);
    const postStallCl = Math.sin(2 * alphaRad) * 0.85;
    cl = rawCl * blend + postStallCl * (1 - blend);
  }
  cl = Math.max(-maxCl, Math.min(maxCl, cl));

  const cd0 = isSymmetrical ? 0.012 : 0.014;
  const oswaldE = 0.82;
  const cdInduced = (cl * cl) / (Math.PI * aspectRatio * oswaldE);
  const cdStall = absAlpha > stallAlpha ? 0.65 * Math.pow(Math.sin(absAlpha - stallAlpha), 2) : 0;

  return { cl, cd: cd0 + cdInduced + cdStall };
}

export interface CrashDebrisEvent {
  part: DetachablePart;
  worldPos: { x: number; y: number; z: number };
  worldVel: { x: number; y: number; z: number };
}

export class GliderPhysicsBody {
  public readonly playerId: PlayerId;
  public readonly panels: AeroPanel[] = createAeroPanels();

  public pos = new THREE.Vector3();
  public vel = new THREE.Vector3();
  public quat = new THREE.Quaternion();
  public angVel = new THREE.Vector3(); // body-space angular velocity (rad/s)

  // Persistent state
  public batteryMahRemaining = 2200;
  public cameraMode: CameraMode = 'chase';
  public throttle = 0;
  public propFolded = true;
  public propAngleRad = 0;
  public motorOffSoarSec = 0;
  public totalSoarSec = 0;
  public peakAltitudeM = 0;
  public thermalClimbM = 0;
  public inThermal = false;
  public onRunway = false;
  public landedSafely = false;
  public crashed = false;
  public detachedParts: DetachablePart[] = [];
  public respawnTimerSec = 0;
  public score = 0;
  public stamps: Set<ChallengeStampId> = new Set();
  public runwayLandings = 0;
  public crashes = 0;
  public flightDurationSec = 0;
  public team: TeamId = 'blue';
  public combatHp = 100;
  public maxCombatHp = 100;
  public combatKills = 0;
  public combatDeaths = 0;

  // Latest computed telemetry values
  public lastAirspeedMs = 14;
  public lastClimbRateMs = 0;
  public lastAoaDeg = 2.0;
  public lastCl = 0.45;
  public lastVoltageV = 16.4;
  public lastRssiPct = 100;
  public lastWind = { x: 0, y: 0, z: 0 };

  public pendingDebris: CrashDebrisEvent[] = [];
  public justCrashed = false;
  public justLandedOnRunway = false;

  // Pre-allocated scratch math objects (zero GC in 120Hz loop)
  private readonly _invQuat = new THREE.Quaternion();
  private readonly _worldForward = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3();
  private readonly _worldRight = new THREE.Vector3();
  private readonly _panelWorldPos = new THREE.Vector3();
  private readonly _rWorld = new THREE.Vector3();
  private readonly _pointVelWorld = new THREE.Vector3();
  private readonly _angVelWorld = new THREE.Vector3();
  private readonly _relWindWorld = new THREE.Vector3();
  private readonly _relWindBody = new THREE.Vector3();
  private readonly _panelNormalBody = new THREE.Vector3();
  private readonly _liftDirBody = new THREE.Vector3();
  private readonly _dragDirBody = new THREE.Vector3();
  private readonly _panelForceBody = new THREE.Vector3();
  private readonly _panelTorqueBody = new THREE.Vector3();
  private readonly _totalForceBody = new THREE.Vector3();
  private readonly _totalTorqueBody = new THREE.Vector3();
  private readonly _totalForceWorld = new THREE.Vector3();
  private readonly _gravityBody = new THREE.Vector3();
  private readonly _deltaQuat = new THREE.Quaternion();
  private readonly _angStep = new THREE.Vector3();

  private accumulator = 0;
  private smoothThrottle = 0;

  constructor(playerId: PlayerId) {
    this.playerId = playerId;
    this.reset(playerId === 1 ? DEFAULT_ASSIST_P1 : DEFAULT_ASSIST_P2);
  }

  public reset(assist: PlayerAssistConfig): void {
    const spawn = this.playerId === 1 ? LAUNCH_POS_P1 : LAUNCH_POS_P2;
    this.pos.set(spawn.x, spawn.y, spawn.z);

    // Face West-Southwest (-X, slight +Z) parallel to coastal ridge with open vista over cliffs, bay & airfield
    const headingYaw = (72 * Math.PI) / 180; // nose points -X/-Z ridge-line
    this.quat.setFromEuler(new THREE.Euler(-0.02, headingYaw, 0, 'YXZ'));

    // Launch velocity along nose (-Z rotated by quat) at 14.5 m/s
    this._worldForward.set(0, 0, -1).applyQuaternion(this.quat);
    this.vel.copy(this._worldForward).multiplyScalar(14.5);
    this.angVel.set(0, 0, 0);

    this.batteryMahRemaining = assist.batteryCapacityMah;
    this.throttle = 0;
    this.smoothThrottle = 0;
    this.propFolded = true;
    this.motorOffSoarSec = 0;
    this.landedSafely = false;
    this.crashed = false;
    this.detachedParts = [];
    this.respawnTimerSec = 0;
    this.flightDurationSec = 0;
    this.thermalClimbM = 0;
    this.pendingDebris = [];
    this.justCrashed = false;
    this.justLandedOnRunway = false;
    this.combatHp = this.maxCombatHp;
    this.lastAirspeedMs = 14.5;
    this.lastClimbRateMs = 0;
    this.lastAoaDeg = 2.0;
    this.lastCl = 0.45;
    this.lastVoltageV = 16.4;
    this.lastRssiPct = 100;
    this.accumulator = 0;
  }

  public spawnAt(
    pos: { x: number; y: number; z: number },
    headingYawRad: number,
    assist: PlayerAssistConfig,
    initialSpeedMs = 15.0
  ): void {
    this.pos.set(pos.x, pos.y, pos.z);
    this.quat.setFromEuler(new THREE.Euler(-0.02, headingYawRad, 0, 'YXZ'));
    this._worldForward.set(0, 0, -1).applyQuaternion(this.quat);
    this.vel.copy(this._worldForward).multiplyScalar(initialSpeedMs);
    this.angVel.set(0, 0, 0);

    this.batteryMahRemaining = assist.batteryCapacityMah;
    this.throttle = 0;
    this.smoothThrottle = 0;
    this.propFolded = true;
    this.motorOffSoarSec = 0;
    this.landedSafely = false;
    this.crashed = false;
    this.detachedParts = [];
    this.respawnTimerSec = 0;
    this.flightDurationSec = 0;
    this.thermalClimbM = 0;
    this.pendingDebris = [];
    this.justCrashed = false;
    this.justLandedOnRunway = false;
    this.combatHp = this.maxCombatHp;
    this.lastAirspeedMs = initialSpeedMs;
    this.lastClimbRateMs = 0;
    this.lastAoaDeg = 2.0;
    this.lastCl = 0.45;
    this.lastVoltageV = 16.4;
    this.lastRssiPct = 100;
    this.accumulator = 0;
  }

  public fullRoundReset(assist: PlayerAssistConfig): void {
    this.reset(assist);
    this.combatHp = this.maxCombatHp;
    this.combatKills = 0;
    this.combatDeaths = 0;
    this.totalSoarSec = 0;
    this.peakAltitudeM = this.pos.y;
    this.score = 0;
    this.runwayLandings = 0;
    this.crashes = 0;
    this.stamps.clear();
  }

  public stepFrame(
    rawDt: number,
    inputs: ControlInputs,
    windField: WindField,
    tuning: AeroTuningConfig,
    assist: PlayerAssistConfig
  ): void {
    const dt = Math.min(rawDt, 0.05);
    this.accumulator += dt;
    while (this.accumulator >= PHYSICS_DT) {
      this.stepSubstep(PHYSICS_DT, inputs, windField, tuning, assist);
      this.accumulator -= PHYSICS_DT;
    }
  }

  public stepSubstep(
    dt: number,
    inputs: ControlInputs,
    windField: WindField,
    tuning: AeroTuningConfig,
    assist: PlayerAssistConfig
  ): void {
    if (this.crashed) {
      if (this.respawnTimerSec > 0) {
        this.respawnTimerSec = Math.max(0, this.respawnTimerSec - dt);
      }
      // Ballistic tumble of remaining fuselage until stopped
      this.vel.y -= GRAVITY * dt;
      this.pos.addScaledVector(this.vel, dt);
      const groundY = terrainHeightAt(this.pos.x, this.pos.z) + 0.16;
      if (this.pos.y <= groundY) {
        this.pos.y = groundY;
        this.vel.multiplyScalar(0.86);
        this.vel.y = 0;
        this.angVel.multiplyScalar(0.85);
      }
      return;
    }

    this.flightDurationSec += dt;

    // 1. Throttle & Battery
    const hasProp = !this.detachedParts.includes('prop');
    const batteryPct = Math.max(0, Math.min(100, (this.batteryMahRemaining / assist.batteryCapacityMah) * 100));
    const requestedThrottle = batteryPct > 0.5 && hasProp ? Math.max(0, Math.min(1, inputs.throttle)) : 0;
    this.smoothThrottle += (requestedThrottle - this.smoothThrottle) * Math.min(1, dt * 10);
    this.throttle = this.smoothThrottle;
    this.propFolded = this.throttle < 0.03;

    if (!this.propFolded) {
      // Max draw ~22A at full throttle -> mAh drain
      const amps = 2.0 + 20.0 * Math.pow(this.throttle, 1.35);
      this.batteryMahRemaining = Math.max(0, this.batteryMahRemaining - (amps * 1000 * dt) / 3600);
      this.propAngleRad = (this.propAngleRad + dt * (28 + this.throttle * 115)) % (Math.PI * 2);
    }

    // 4S LiPo voltage curve (16.8V full -> 13.6V empty) minus load sag
    const soc = this.batteryMahRemaining / assist.batteryCapacityMah;
    const restingV = 13.6 + 3.2 * Math.pow(Math.max(0, soc), 0.72);
    const loadSag = this.throttle * (1.25 - 0.35 * soc);
    this.lastVoltageV = Math.max(12.2, restingV - loadSag);

    // 2. Orientation helpers
    this._invQuat.copy(this.quat).invert();
    this._angVelWorld.copy(this.angVel).applyQuaternion(this.quat);

    this._totalForceBody.set(0, 0, 0);
    this._totalTorqueBody.set(0, 0, 0);

    // 3. Control rates & mode shaping
    const rateScale = assist.expoRates * (assist.flightMode === 'ASSIST' ? 0.85 : assist.flightMode === 'ACRO' ? 1.25 : 1.0);
    const rollInput = Math.max(-1, Math.min(1, inputs.roll)) * rateScale;
    const pitchInput = Math.max(-1, Math.min(1, inputs.pitch)) * rateScale;
    const yawInput = Math.max(-1, Math.min(1, inputs.yaw)) * rateScale;

    // Auto-coordinate rudder subtly in ASSIST/Kid Assist mode when rolling
    const effectiveYaw = assist.kidAssist ? Math.max(-1, Math.min(1, yawInput + rollInput * 0.35)) : yawInput;

    // 4. Sample wind at CG for telemetry & thermal tracking
    const cgWind = windField.sample(this.pos.x, this.pos.y, this.pos.z, tuning);
    this.lastWind.x = cgWind.x;
    this.lastWind.y = cgWind.y;
    this.lastWind.z = cgWind.z;
    this.inThermal = cgWind.thermalLiftMs > 0.75;

    // 5. Aerodynamic lifting panels (6 panels)
    let wingClSum = 0;
    let wingCount = 0;
    let mainAoaSum = 0;

    for (const panel of this.panels) {
      if (panel.name === 'leftOuterWing' && this.detachedParts.includes('leftWing')) continue;
      if (panel.name === 'rightOuterWing' && this.detachedParts.includes('rightWing')) continue;
      if ((panel.name === 'horizontalStabilizer' || panel.name === 'verticalFin') && this.detachedParts.includes('tail')) continue;

      this._rWorld.copy(panel.pos).applyQuaternion(this.quat);
      this._panelWorldPos.copy(this.pos).add(this._rWorld);

      // Point velocity = v_cg + omega x r
      this._pointVelWorld.crossVectors(this._angVelWorld, this._rWorld).add(this.vel);

      // Sample wind at panel
      const w = windField.sample(this._panelWorldPos.x, this._panelWorldPos.y, this._panelWorldPos.z, tuning);
      // Relative airflow vector (air moving past panel)
      this._relWindWorld.set(w.x - this._pointVelWorld.x, w.y - this._pointVelWorld.y, w.z - this._pointVelWorld.z);
      this._relWindBody.copy(this._relWindWorld).applyQuaternion(this._invQuat);

      const speedSq = this._relWindBody.lengthSq();
      if (speedSq < 0.05) continue;
      const speed = Math.sqrt(speedSq);

      // Control surface deflection
      let defl = 0;
      if (panel.controlAxis === 'aileronL') defl = -rollInput * panel.controlGainRad;
      else if (panel.controlAxis === 'aileronR') defl = rollInput * panel.controlGainRad;
      else if (panel.controlAxis === 'elevator') defl = -pitchInput * panel.controlGainRad;
      else if (panel.controlAxis === 'rudder') defl = -effectiveYaw * panel.controlGainRad;

      // Local panel normal (tilted slightly by incidence + deflection)
      this._panelNormalBody.copy(panel.normal);
      const totalIncidence = panel.incidenceRad + defl;

      // Project airflow onto panel plane to determine AoA
      const flowDotNormal = this._relWindBody.dot(this._panelNormalBody);
      // Airflow moves from front (-Z) toward tail (+Z), so oncoming forward air has relWindBody.z > 0!
      // When glider pitches nose UP, nose -Z goes up, velocity is forward (-Z), so oncoming air hits underside (+Z and +Y) -> flowDotNormal > 0 -> POSITIVE AoA!
      const isFin = panel.name === 'verticalFin';
      const inPlaneForward = isFin ? Math.max(0.5, this._relWindBody.z) : Math.max(0.5, Math.hypot(this._relWindBody.z, this._relWindBody.x * 0.25));

      let alphaRad = Math.atan2(flowDotNormal, inPlaneForward) + totalIncidence;

      // Invisible AoA limiter for main wing panels (prevents unrecoverable spins for kids)
      if (!isFin && panel.name !== 'horizontalStabilizer') {
        const aoaLimit = (13.2 * Math.PI) / 180;
        if (alphaRad > aoaLimit) {
          alphaRad = aoaLimit + (alphaRad - aoaLimit) * 0.25;
        } else if (alphaRad < -aoaLimit) {
          alphaRad = -aoaLimit + (alphaRad + aoaLimit) * 0.25;
        }
      }

      const { cl, cd } = computeAirfoilCoeffs(alphaRad, panel.aspectRatio, isFin);
      const q = 0.5 * AIR_DENSITY * speedSq;

      // Lift acts perpendicular to relative airflow along panel normal
      this._dragDirBody.copy(this._relWindBody).divideScalar(speed);
      // Lift direction: panelNormal minus its component along dragDir
      this._liftDirBody
        .copy(this._panelNormalBody)
        .addScaledVector(this._dragDirBody, -this._panelNormalBody.dot(this._dragDirBody));
      const liftLen = this._liftDirBody.length();
      if (liftLen > 1e-4) {
        this._liftDirBody.divideScalar(liftLen);
      }

      const liftMag = q * panel.area * cl;
      // Scale parasitic/induced drag by sinkRateMultiplier & gravitySinkScale so Kid Assist glides flatter
      const sinkScale = assist.sinkRateMultiplier * tuning.gravitySinkScale;
      const dragMag = q * panel.area * cd * sinkScale;

      this._panelForceBody
        .copy(this._liftDirBody)
        .multiplyScalar(liftMag)
        .addScaledVector(this._dragDirBody, dragMag);

      this._totalForceBody.add(this._panelForceBody);
      this._panelTorqueBody.crossVectors(panel.pos, this._panelForceBody);
      this._totalTorqueBody.add(this._panelTorqueBody);

      if (!isFin && panel.name !== 'horizontalStabilizer') {
        wingClSum += cl;
        mainAoaSum += alphaRad;
        wingCount++;
      }
    }

    if (wingCount > 0) {
      this.lastCl = wingClSum / wingCount;
      this.lastAoaDeg = ((mainAoaSum / wingCount) * 180) / Math.PI;
    }

    // 6. Fuselage parasitic drag + folding prop drag
    this._relWindWorld.set(cgWind.x - this.vel.x, cgWind.y - this.vel.y, cgWind.z - this.vel.z);
    this._relWindBody.copy(this._relWindWorld).applyQuaternion(this._invQuat);
    const airspeed = this._relWindBody.length();
    this.lastAirspeedMs = airspeed;

    if (airspeed > 0.1) {
      const qCG = 0.5 * AIR_DENSITY * airspeed * airspeed;
      // Folding prop eliminates prop drag when folded!
      const propDragArea = this.propFolded ? 0 : 0.0045;
      const fuseDragArea = 0.011 + propDragArea;
      const fuseDrag = qCG * fuseDragArea * assist.sinkRateMultiplier * tuning.gravitySinkScale;
      this._totalForceBody.addScaledVector(this._relWindBody, fuseDrag / airspeed);
    }

    // 7. Electric motor thrust (max ~15.5 N static thrust, healthy ~1.05 thrust/weight climb)
    if (!this.propFolded && hasProp) {
      const maxThrustN = 15.8;
      // Slight thrust drop-off with high airspeed
      const speedFactor = Math.max(0.45, 1 - airspeed / 42);
      const thrustN = maxThrustN * this.throttle * speedFactor;
      this._totalForceBody.z -= thrustN; // forward is -Z
    }

    // 8. Gravity in body frame
    this._gravityBody.set(0, -GLIDER_MASS * GRAVITY, 0).applyQuaternion(this._invQuat);
    this._totalForceBody.add(this._gravityBody);

    // 9. Aerodynamic damping & Assist auto-leveling + AoA stall recovery
    const dampMult = assist.rollPitchDamping;
    this._totalTorqueBody.x -= this.angVel.x * 0.24 * dampMult; // pitch damping
    this._totalTorqueBody.y -= this.angVel.y * 0.28 * dampMult; // yaw damping
    this._totalTorqueBody.z -= this.angVel.z * 0.32 * dampMult; // roll damping

    // Soft AoA nose-drop recovery above 12 deg so kids never flat-spin
    if (this.lastAoaDeg > 12.0) {
      this._totalTorqueBody.x -= (this.lastAoaDeg - 12.0) * 0.055;
    }

    // Gentle auto-leveling in ASSIST / Kid Assist mode when stick is near neutral
    if (assist.flightMode === 'ASSIST' || assist.kidAssist) {
      const euler = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
      const stickActiveRoll = Math.abs(inputs.roll) > 0.08;
      const stickActivePitch = Math.abs(inputs.pitch) > 0.08;
      if (!stickActiveRoll) {
        // Gentle roll return to wings-level (euler.z -> 0)
        this._totalTorqueBody.z -= euler.z * (assist.kidAssist ? 0.55 : 0.35);
      } else {
        // Bank angle limiter at +/- 52 deg in Kid Assist
        const maxBank = (52 * Math.PI) / 180;
        if (Math.abs(euler.z) > maxBank) {
          this._totalTorqueBody.z -= (euler.z - Math.sign(euler.z) * maxBank) * 1.8;
        }
      }
      if (!stickActivePitch) {
        // Return gently to shallow glide pitch (-2.5 deg)
        const targetPitch = (-2.5 * Math.PI) / 180;
        this._totalTorqueBody.x -= (euler.x - targetPitch) * (assist.kidAssist ? 0.35 : 0.22);
      }
    }

    // 10. Practical ceiling soft pushback (350m)
    if (this.pos.y > PRACTICAL_CEILING_M - 15) {
      const excess = this.pos.y - (PRACTICAL_CEILING_M - 15);
      this._totalForceWorld.set(0, -excess * 2.2, 0);
      this._totalForceWorld.applyQuaternion(this._invQuat);
      this._totalForceBody.add(this._totalForceWorld);
    }

    // 11. Integrate linear & angular velocity
    this._totalForceWorld.copy(this._totalForceBody).applyQuaternion(this.quat);
    this.vel.addScaledVector(this._totalForceWorld, dt / GLIDER_MASS);
    this.pos.addScaledVector(this.vel, dt);

    // Keep inside broad play perimeter (1100m radius) with gentle inward turnback
    const distFromOrigin = Math.hypot(this.pos.x, this.pos.z);
    if (distFromOrigin > 950) {
      const push = (distFromOrigin - 950) * 0.08;
      this.vel.x -= (this.pos.x / distFromOrigin) * push * dt;
      this.vel.z -= (this.pos.z / distFromOrigin) * push * dt;
    }

    this.angVel.x += (this._totalTorqueBody.x / I_XX) * dt;
    this.angVel.y += (this._totalTorqueBody.y / I_YY) * dt;
    this.angVel.z += (this._totalTorqueBody.z / I_ZZ) * dt;

    // Clamp extreme angular rates
    this.angVel.clampScalar(-4.2, 4.2);

    this._angStep.copy(this.angVel).multiplyScalar(dt);
    const angle = this._angStep.length();
    if (angle > 1e-6) {
      this._angStep.divideScalar(angle);
      this._deltaQuat.setFromAxisAngle(this._angStep, angle);
      this.quat.multiply(this._deltaQuat).normalize();
    }

    // 12. Soaring & Altitude metrics
    this.lastClimbRateMs = this.vel.y;
    if (this.pos.y > this.peakAltitudeM) {
      this.peakAltitudeM = this.pos.y;
    }

    if (this.propFolded && !this.landedSafely) {
      this.motorOffSoarSec += dt;
      this.totalSoarSec += dt;
      if (this.inThermal && this.vel.y > 0.15) {
        this.thermalClimbM += this.vel.y * dt;
      }
      // Award continuous soaring points
      this.score += dt * (10 + Math.max(0, this.vel.y) * 4);
    } else if (!this.landedSafely) {
      this.motorOffSoarSec = 0;
    }

    // 13. Simulated RSSI signal (drops near max range ~1000m or terrain occlusion)
    const dxPilot = this.pos.x - PILOT_BOX_POS.x;
    const dyPilot = this.pos.y - (PILOT_BOX_POS.y + 1.5);
    const dzPilot = this.pos.z - PILOT_BOX_POS.z;
    const rangeM = Math.hypot(dxPilot, dyPilot, dzPilot);
    let rssi = 100 - Math.pow(Math.min(1, rangeM / 950), 1.6) * 58;
    // Check midpoint terrain occlusion
    const midX = (this.pos.x + PILOT_BOX_POS.x) * 0.5;
    const midZ = (this.pos.z + PILOT_BOX_POS.z) * 0.5;
    const midY = (this.pos.y + PILOT_BOX_POS.y + 1.5) * 0.5;
    if (terrainHeightAt(midX, midZ) > midY) {
      rssi -= 28;
    }
    this.lastRssiPct = Math.max(12, Math.min(100, rssi));

    // 14. Terrain & Water Collision / Landing / Simplified Crash Detachment
    this.checkGroundCollision(dt);
  }

  private checkGroundCollision(dt: number): void {
    const groundY = terrainHeightAt(this.pos.x, this.pos.z);
    const clearance = 0.22;
    this.onRunway = isOnRunway(this.pos.x, this.pos.z) && this.pos.y - groundY < 1.2;

    // Check wingtip and nose ground strikes too
    this._worldRight.set(1.25, 0, 0).applyQuaternion(this.quat);
    this._worldForward.set(0, 0, -0.75).applyQuaternion(this.quat);

    const leftTipY = this.pos.y - this._worldRight.y;
    const rightTipY = this.pos.y + this._worldRight.y;
    const noseY = this.pos.y + this._worldForward.y;

    const leftTipGround = terrainHeightAt(this.pos.x - this._worldRight.x, this.pos.z - this._worldRight.z);
    const rightTipGround = terrainHeightAt(this.pos.x + this._worldRight.x, this.pos.z + this._worldRight.z);
    const noseGround = terrainHeightAt(this.pos.x + this._worldForward.x, this.pos.z + this._worldForward.z);

    const bodyHit = this.pos.y <= groundY + clearance;
    const leftHit = !this.detachedParts.includes('leftWing') && leftTipY <= leftTipGround + 0.05;
    const rightHit = !this.detachedParts.includes('rightWing') && rightTipY <= rightTipGround + 0.05;
    const noseHit = noseY <= noseGround + 0.08;

    if (!bodyHit && !leftHit && !rightHit && !noseHit) {
      this.landedSafely = false;
      return;
    }

    // Water splashdown
    if (groundY <= 0.35) {
      this.triggerCrash(['prop', 'leftWing'], 2.0);
      return;
    }

    const impactSink = Math.abs(this.vel.y);
    const totalSpeed = this.vel.length();
    const euler = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    const levelBank = Math.abs(euler.z) < 0.42;
    const levelPitch = Math.abs(euler.x) < 0.45;

    // Hard crash threshold
    if (impactSink > 5.4 || (noseHit && totalSpeed > 13.5 && !levelPitch) || ((leftHit || rightHit) && totalSpeed > 12.5 && !levelBank)) {
      const hitParts: DetachablePart[] = [];
      if (leftHit) hitParts.push('leftWing');
      if (rightHit) hitParts.push('rightWing');
      if (noseHit) hitParts.push('prop');
      if (hitParts.length === 0) hitParts.push('leftWing', 'tail');
      this.triggerCrash(hitParts, 2.0);
      return;
    }

    // Gentle belly landing / slide on grass or runway
    const n = terrainNormalAt(this.pos.x, this.pos.z);
    this.pos.y = groundY + clearance;
    const vn = this.vel.x * n.x + this.vel.y * n.y + this.vel.z * n.z;
    if (vn < 0) {
      this.vel.x -= n.x * vn;
      this.vel.y -= n.y * vn;
      this.vel.z -= n.z * vn;
    }

    // Ground friction slows glider smoothly
    const friction = this.onRunway ? 1.8 : 3.2;
    const damp = Math.exp(-friction * dt);
    this.vel.x *= damp;
    this.vel.z *= damp;
    this.angVel.multiplyScalar(Math.exp(-8 * dt));

    // Align belly gently to terrain slope
    const targetEuler = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    targetEuler.x *= Math.exp(-6 * dt);
    targetEuler.z *= Math.exp(-6 * dt);
    this.quat.setFromEuler(targetEuler);

    if (this.vel.length() < 2.2) {
      this.landedSafely = true;
      if (this.onRunway && !this.justLandedOnRunway) {
        this.justLandedOnRunway = true;
        this.runwayLandings += 1;
        this.score += 150;
      }
    }
  }

  public triggerCombatDown(respawnDelaySec = 2.4): void {
    if (this.crashed) return;
    this.combatHp = 0;
    this.combatDeaths += 1;
    this.triggerCrash(['leftWing', 'tail', 'prop'], respawnDelaySec);
  }

  private triggerCrash(parts: DetachablePart[], respawnDelaySec: number): void {
    this.crashed = true;
    this.justCrashed = true;
    this.crashes += 1;
    this.respawnTimerSec = respawnDelaySec;

    for (const part of parts) {
      if (!this.detachedParts.includes(part)) {
        this.detachedParts.push(part);
        const offsetX = part === 'leftWing' ? -0.9 : part === 'rightWing' ? 0.9 : 0;
        const offsetZ = part === 'tail' ? 0.9 : part === 'prop' ? -0.65 : 0;
        this.pendingDebris.push({
          part,
          worldPos: {
            x: this.pos.x + offsetX,
            y: this.pos.y + 0.35,
            z: this.pos.z + offsetZ,
          },
          worldVel: {
            x: this.vel.x * 0.45 + offsetX * 3.5 + (Math.random() - 0.5) * 2.5,
            y: Math.max(2.5, Math.abs(this.vel.y) * 0.45 + 3.2),
            z: this.vel.z * 0.45 + offsetZ * 2.5 + (Math.random() - 0.5) * 2.5,
          },
        });
      }
    }

    this.vel.multiplyScalar(0.3);
    this.vel.y = Math.max(1.2, Math.abs(this.vel.y) * 0.3);
    this.angVel.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5);
  }

  public toTelemetry(assist: PlayerAssistConfig): GliderTelemetry {
    const groundY = terrainHeightAt(this.pos.x, this.pos.z);
    const euler = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    const headingDeg = (((-euler.y * 180) / Math.PI) % 360 + 360) % 360;
    const batteryPct = Math.max(0, Math.min(100, (this.batteryMahRemaining / assist.batteryCapacityMah) * 100));

    return {
      playerId: this.playerId,
      team: this.team,
      hp: Math.round(this.combatHp),
      maxHp: this.maxCombatHp,
      kills: this.combatKills,
      deaths: this.combatDeaths,
      altitudeM: this.pos.y,
      aglM: Math.max(0, this.pos.y - groundY),
      airspeedMs: this.lastAirspeedMs,
      groundSpeedKmh: Math.hypot(this.vel.x, this.vel.z) * 3.6,
      climbRateMs: this.lastClimbRateMs,
      aoaDeg: this.lastAoaDeg,
      cl: this.lastCl,
      pitchDeg: (euler.x * 180) / Math.PI,
      rollDeg: (euler.z * 180) / Math.PI,
      headingDeg,
      throttle: this.throttle,
      propFolded: this.propFolded,
      batteryPct,
      voltageV: this.lastVoltageV,
      rssiPct: this.lastRssiPct,
      flightMode: assist.flightMode,
      cameraMode: this.cameraMode,
      motorOffSoarSec: this.motorOffSoarSec,
      totalSoarSec: this.totalSoarSec,
      peakAltitudeM: this.peakAltitudeM,
      thermalClimbM: this.thermalClimbM,
      inThermal: this.inThermal,
      onRunway: this.onRunway,
      landedSafely: this.landedSafely,
      crashed: this.crashed,
      detachedParts: [...this.detachedParts],
      respawnTimerSec: this.respawnTimerSec,
      score: Math.round(this.score),
      stamps: Array.from(this.stamps),
      windVectorMs: { ...this.lastWind },
    };
  }
}
