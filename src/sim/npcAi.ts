import * as THREE from 'three';
import { ControlInputs, PlayerAssistConfig } from './types';
import { GliderPhysicsBody } from './aerodynamics';
import { terrainHeightAt } from './terrain';

export const NPC_ASSIST_CONFIG: PlayerAssistConfig = {
  kidAssist: true,
  flightMode: 'ASSIST',
  rollPitchDamping: 1.35,
  sinkRateMultiplier: 0.78,
  expoRates: 1.0,
  batteryCapacityMah: 4000,
};

const _invQuat = new THREE.Quaternion();
const _leaderForward = new THREE.Vector3();
const _leaderRight = new THREE.Vector3();
const _leaderUp = new THREE.Vector3();
const _slotWorld = new THREE.Vector3();
const _aimWorld = new THREE.Vector3();
const _localAim = new THREE.Vector3();
const _localSlot = new THREE.Vector3();
const _npcForward = new THREE.Vector3();

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Computes formation-flight control inputs so the friendly NPC wingman
 * smoothly flies alongside the player glider using the real aerodynamics engine.
 */
export function computeWingmanInputs(
  npc: GliderPhysicsBody,
  leader: GliderPhysicsBody,
  offsetLocal: { right: number; up: number; forward: number }
): ControlInputs {
  if (npc.crashed) {
    return { roll: 0, pitch: 0, yaw: 0, throttle: 0, auxMode: 0, fire: false };
  }

  // Leader local basis projected gently onto horizontal + vertical
  _leaderForward.set(0, 0, -1).applyQuaternion(leader.quat);
  _leaderRight.set(1, 0, 0).applyQuaternion(leader.quat);
  // Keep formation horizontal plane stable even when leader rolls sharply
  _leaderRight.y *= 0.35;
  if (_leaderRight.lengthSq() < 0.01) _leaderRight.set(1, 0, 0);
  _leaderRight.normalize();
  _leaderUp.set(0, 1, 0);

  _slotWorld
    .copy(leader.pos)
    .addScaledVector(_leaderRight, offsetLocal.right)
    .addScaledVector(_leaderUp, offsetLocal.up)
    .addScaledVector(_leaderForward, offsetLocal.forward);

  // Aim ahead of the formation slot along the leader's flight vector for smooth pursuit
  const leaderSpeed = Math.max(10, leader.vel.length());
  _aimWorld.copy(_slotWorld).addScaledVector(_leaderForward, 22);

  _invQuat.copy(npc.quat).invert();
  _localAim.copy(_aimWorld).sub(npc.pos).applyQuaternion(_invQuat);
  _localSlot.copy(_slotWorld).sub(npc.pos).applyQuaternion(_invQuat);

  // Terrain clearance check ahead of NPC
  _npcForward.set(0, 0, -1).applyQuaternion(npc.quat);
  const aheadGround = terrainHeightAt(npc.pos.x + _npcForward.x * 24, npc.pos.z + _npcForward.z * 24);
  const hereGround = terrainHeightAt(npc.pos.x, npc.pos.z);
  const minSafeY = Math.max(aheadGround, hereGround) + 15;

  // Steering toward aim point (-Z is nose forward, +X is right, +Y is up)
  const forwardDist = Math.max(4, -_localAim.z);
  const yawAngle = Math.atan2(_localAim.x, forwardDist);
  const pitchAngle = Math.atan2(_localAim.y, forwardDist);

  const roll = clamp(yawAngle * 1.9, -0.85, 0.85);
  const yaw = clamp(yawAngle * 0.9, -0.6, 0.6);

  let pitch = clamp(pitchAngle * 1.85, -0.65, 0.75);
  if (npc.pos.y < minSafeY) {
    pitch = Math.max(pitch, clamp((minSafeY - npc.pos.y) * 0.08, 0.2, 0.8));
  }

  // Throttle matches along-slot lag (-_localSlot.z > 0 means slot is ahead of NPC)
  const alongSlotErr = -_localSlot.z;
  const altErr = _slotWorld.y - npc.pos.y;
  const speedDiff = leaderSpeed - npc.vel.length();
  let throttle = clamp(0.28 + alongSlotErr * 0.045 + speedDiff * 0.06 + altErr * 0.04, 0, 0.95);
  if (npc.pos.y < minSafeY) {
    throttle = Math.max(throttle, 0.8);
  }

  return { roll, pitch, yaw, throttle, auxMode: 0, fire: false };
}

/**
 * Computes tactical dogfight AI inputs for Red Squadron bandits & Blue combat wingman.
 */
export function computeDogfightAiInputs(
  npc: GliderPhysicsBody,
  target: GliderPhysicsBody | null,
  patrolCenter: { x: number; y: number; z: number },
  timeSec: number,
  seed: number
): ControlInputs {
  if (npc.crashed) {
    return { roll: 0, pitch: 0, yaw: 0, throttle: 0, auxMode: 0, fire: false };
  }

  const distFromCenter = Math.hypot(npc.pos.x - patrolCenter.x, npc.pos.z - patrolCenter.z);
  const hasLiveTarget = Boolean(target && !target.crashed && distFromCenter < 390);

  if (hasLiveTarget && target) {
    // Predictive lead pursuit
    const dist = npc.pos.distanceTo(target.pos);
    const leadSec = clamp(dist / 105, 0.08, 0.85);
    _aimWorld
      .copy(target.pos)
      .addScaledVector(target.vel, leadSec * 0.75);
    // Gentle weave so dogfights stay dynamic and kid-friendly
    _aimWorld.x += Math.sin(timeSec * 1.3 + seed * 2.1) * 5.5;
    _aimWorld.y = Math.max(_aimWorld.y, terrainHeightAt(_aimWorld.x, _aimWorld.z) + 26);
  } else {
    // Orbit patrol figure over coastal ridge & bay
    const ang = timeSec * 0.32 + seed * 2.09;
    const radius = 115 + (seed % 2) * 28;
    _aimWorld.set(
      patrolCenter.x + Math.cos(ang) * radius,
      patrolCenter.y + 52 + Math.sin(timeSec * 0.45 + seed) * 14,
      patrolCenter.z + Math.sin(ang) * radius
    );
  }

  _invQuat.copy(npc.quat).invert();
  _localAim.copy(_aimWorld).sub(npc.pos).applyQuaternion(_invQuat);

  _npcForward.set(0, 0, -1).applyQuaternion(npc.quat);
  const aheadGround = terrainHeightAt(npc.pos.x + _npcForward.x * 28, npc.pos.z + _npcForward.z * 28);
  const hereGround = terrainHeightAt(npc.pos.x, npc.pos.z);
  const minSafeY = Math.max(aheadGround, hereGround) + 22;

  const aimDist = Math.max(1, _localAim.length());
  // If target is behind (+Z > 0), pick strong consistent bank side to turn around cleanly
  const isBehind = _localAim.z > 0;
  const turnSign = isBehind ? (_localAim.x >= 0 ? 1 : -1) : 0;
  const yawAngle = isBehind
    ? turnSign * 1.15
    : Math.atan2(_localAim.x, Math.max(6, -_localAim.z));
  const pitchAngle = Math.atan2(_localAim.y, Math.max(8, Math.hypot(_localAim.x, -_localAim.z)));

  const roll = clamp(yawAngle * 1.85, -0.95, 0.95);
  const yaw = clamp(yawAngle * 0.75, -0.65, 0.65);

  let pitch = clamp(pitchAngle * 1.6 + (isBehind ? 0.25 : 0), -0.65, 0.8);
  if (npc.pos.y < minSafeY) {
    pitch = Math.max(pitch, clamp((minSafeY - npc.pos.y) * 0.09, 0.28, 0.9));
  } else if (npc.pos.y > 230) {
    pitch = Math.min(pitch, -0.25);
  }

  // Energetic combat airspeed (~16-20 m/s)
  const airspeed = npc.vel.length();
  let throttle = clamp(0.66 + (17.5 - airspeed) * 0.08, 0.32, 0.92);
  if (npc.pos.y < minSafeY) throttle = 0.95;

  // Fire when target is within forward cone (< 17 deg) and range < 185m
  const alignForward = -_localAim.z / aimDist;
  const fire =
    hasLiveTarget &&
    target !== null &&
    npc.pos.distanceTo(target.pos) < 185 &&
    alignForward > 0.955 &&
    npc.pos.y > minSafeY - 4;

  return { roll, pitch, yaw, throttle, auxMode: 0, fire };
}
