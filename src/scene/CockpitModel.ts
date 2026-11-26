import * as THREE from 'three';
import { GliderColorScheme } from '../sim/types';

export interface CockpitInteriorRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  stickGroup: THREE.Group;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  dashGroup: THREE.Group;
  canopyArch: THREE.Group;
  headRotation: { yaw: number; pitch: number; roll: number };
  setColorScheme: (scheme: GliderColorScheme) => void;
  setFpvMode: (isFpv: boolean) => void;
  updateAnimation: (
    rollInput: number,
    pitchInput: number,
    angVelBody: { x: number; y: number; z: number },
    gLoad: number,
    dt: number
  ) => void;
  dispose: () => void;
}

export function createCockpitInteriorRig(initialScheme: GliderColorScheme): CockpitInteriorRig {
  const root = new THREE.Group();
  root.position.set(0, 0, 0);

  // Materials
  const suitMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.68,
    metalness: 0.08,
  });

  const harnessMat = new THREE.MeshStandardMaterial({
    color: initialScheme.accent,
    roughness: 0.52,
    metalness: 0.15,
  });

  const helmetMat = new THREE.MeshStandardMaterial({
    color: initialScheme.primary,
    roughness: 0.32,
    metalness: 0.12,
  });

  const helmetStripeMat = new THREE.MeshStandardMaterial({
    color: initialScheme.accent,
    roughness: 0.35,
    metalness: 0.1,
  });

  const visorMat = new THREE.MeshStandardMaterial({
    color: '#0284C7',
    roughness: 0.12,
    metalness: 0.45,
  });

  const dashMat = new THREE.MeshStandardMaterial({
    color: '#0F172A',
    roughness: 0.75,
    metalness: 0.15,
  });

  const dialMat = new THREE.MeshStandardMaterial({
    color: '#38BDF8',
    roughness: 0.3,
    metalness: 0.2,
  });

  const stickMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    roughness: 0.4,
    metalness: 0.35,
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.6,
    metalness: 0.1,
  });

  const archMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.4,
    metalness: 0.2,
  });

  // 1. Cockpit Tub & Instrument Dashboard Coaming
  const dashGroup = new THREE.Group();
  dashGroup.position.set(0, 0.038, -0.42);

  const cowlGeo = new THREE.CylinderGeometry(0.048, 0.056, 0.12, 14, 1, false, 0, Math.PI);
  cowlGeo.rotateZ(Math.PI);
  cowlGeo.rotateX(Math.PI / 2);
  const cowlMesh = new THREE.Mesh(cowlGeo, dashMat);
  dashGroup.add(cowlMesh);

  // Instrument Panel Face
  const panelFaceGeo = new THREE.BoxGeometry(0.076, 0.042, 0.012);
  const panelFace = new THREE.Mesh(panelFaceGeo, dashMat);
  panelFace.position.set(0, 0.012, 0.05);
  dashGroup.add(panelFace);

  // 3 Mini Instrument Gauge Bezels
  const gaugeGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.004, 12);
  gaugeGeo.rotateX(Math.PI / 2);

  const horizonGauge = new THREE.Mesh(gaugeGeo, dialMat);
  horizonGauge.position.set(0, 0.018, 0.058);
  const speedGauge = new THREE.Mesh(gaugeGeo, dialMat);
  speedGauge.position.set(-0.024, 0.014, 0.058);
  const altGauge = new THREE.Mesh(gaugeGeo, dialMat);
  altGauge.position.set(0.024, 0.014, 0.058);
  dashGroup.add(horizonGauge, speedGauge, altGauge);

  // 2. Canopy Arch Frame (visible in forward cockpit periphery)
  const canopyArch = new THREE.Group();
  const archPoints = [
    new THREE.Vector3(-0.048, 0.02, -0.34),
    new THREE.Vector3(-0.038, 0.076, -0.35),
    new THREE.Vector3(0, 0.088, -0.355),
    new THREE.Vector3(0.038, 0.076, -0.35),
    new THREE.Vector3(0.048, 0.02, -0.34),
  ];
  const archCurve = new THREE.CatmullRomCurve3(archPoints);
  const archTubeGeo = new THREE.TubeGeometry(archCurve, 16, 0.0045, 6, false);
  const archMesh = new THREE.Mesh(archTubeGeo, archMat);
  canopyArch.add(archMesh);

  // 3. Pilot Torso & Harness
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.032, -0.21);

  const chestGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.085, 10);
  chestGeo.scale(1.15, 1, 0.82);
  const chestMesh = new THREE.Mesh(chestGeo, suitMat);
  chestMesh.position.set(0, 0.02, 0);
  torsoGroup.add(chestMesh);

  // Harness Straps
  const strapGeo = new THREE.BoxGeometry(0.008, 0.082, 0.03);
  const leftStrap = new THREE.Mesh(strapGeo, harnessMat);
  leftStrap.position.set(-0.015, 0.02, -0.01);
  const rightStrap = new THREE.Mesh(strapGeo, harnessMat);
  rightStrap.position.set(0.015, 0.02, -0.01);
  torsoGroup.add(leftStrap, rightStrap);

  // 4. Pilot Head & Helmet (yaws and rolls anticipatorily into turns)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.092, -0.21);

  const helmetGeo = new THREE.SphereGeometry(0.026, 14, 12);
  helmetGeo.scale(0.92, 1.05, 1.02);
  const helmetMesh = new THREE.Mesh(helmetGeo, helmetMat);
  headGroup.add(helmetMesh);

  // Helmet aero crest / team stripe
  const crestGeo = new THREE.BoxGeometry(0.007, 0.029, 0.046);
  const crestMesh = new THREE.Mesh(crestGeo, helmetStripeMat);
  crestMesh.position.set(0, 0.008, 0);
  headGroup.add(crestMesh);

  // Tinted glossy flight visor
  const visorGeo = new THREE.SphereGeometry(0.023, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  visorGeo.rotateX(Math.PI / 2);
  visorGeo.scale(0.96, 0.72, 1.08);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, 0.003, -0.011);
  headGroup.add(visorMesh);

  // 5. Articulated Flight Stick (deflects with elevator & aileron inputs)
  const stickGroup = new THREE.Group();
  stickGroup.position.set(0, 0.018, -0.32);

  const stickShaftGeo = new THREE.CylinderGeometry(0.003, 0.0035, 0.052, 8);
  stickShaftGeo.translate(0, 0.026, 0);
  const stickShaft = new THREE.Mesh(stickShaftGeo, stickMat);
  stickGroup.add(stickShaft);

  // Stick Grip Top
  const gripGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.02, 8);
  gripGeo.rotateX(0.2);
  gripGeo.translate(0, 0.048, -0.002);
  const grip = new THREE.Mesh(gripGeo, stickMat);
  stickGroup.add(grip);

  // 6. Pilot Arms & Gloved Hands gripping the stick
  const leftArmGroup = new THREE.Group();
  leftArmGroup.position.set(-0.034, 0.065, -0.22);
  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(0.034, 0.065, -0.22);

  const armGeo = new THREE.CylinderGeometry(0.0075, 0.0085, 0.11, 8);
  armGeo.rotateX(-Math.PI / 3);
  armGeo.translate(0, -0.03, -0.04);

  const leftArm = new THREE.Mesh(armGeo, suitMat);
  leftArmGroup.add(leftArm);
  const rightArm = new THREE.Mesh(armGeo, suitMat);
  rightArmGroup.add(rightArm);

  const gloveGeo = new THREE.SphereGeometry(0.009, 8, 8);
  gloveGeo.scale(0.8, 1.1, 1.3);

  const leftGlove = new THREE.Mesh(gloveGeo, gloveMat);
  leftGlove.position.set(0.024, -0.036, -0.082);
  leftArmGroup.add(leftGlove);

  const rightGlove = new THREE.Mesh(gloveGeo, gloveMat);
  rightGlove.position.set(-0.024, -0.036, -0.082);
  rightArmGroup.add(rightGlove);

  root.add(dashGroup, canopyArch, torsoGroup, headGroup, stickGroup, leftArmGroup, rightArmGroup);

  // Internal kinematic state (zero GC)
  const headAngles = { yaw: 0, pitch: 0, roll: 0 };
  let currentHeadYaw = 0;
  let currentHeadPitch = 0;
  let currentHeadRoll = 0;

  return {
    root,
    headGroup,
    stickGroup,
    leftArmGroup,
    rightArmGroup,
    dashGroup,
    canopyArch,
    headRotation: headAngles,

    setColorScheme(scheme: GliderColorScheme) {
      harnessMat.color.set(scheme.accent);
      helmetMat.color.set(scheme.primary);
      helmetStripeMat.color.set(scheme.accent);
    },

    setFpvMode(isFpv: boolean) {
      // In FPV mode, hide the pilot's own helmet from the eye-level camera so it never clips,
      // while keeping the cockpit tub, dashboard coaming, gauges, canopy arch, flight stick,
      // and gloved hands gripping the controls fully visible.
      headGroup.visible = !isFpv;
    },

    updateAnimation(rollInput, pitchInput, angVelBody, gLoad, dt) {
      // 1. Control stick deflection (elevator pitches stick forward/back, aileron tilts side to side)
      const targetStickPitch = -pitchInput * 0.32;
      const targetStickRoll = rollInput * 0.28;
      stickGroup.rotation.x += (targetStickPitch - stickGroup.rotation.x) * Math.min(1, dt * 18);
      stickGroup.rotation.z += (targetStickRoll - stickGroup.rotation.z) * Math.min(1, dt * 18);

      // Arm follow movement linked to stick
      const armFollowX = stickGroup.rotation.x * 0.55;
      const armFollowZ = stickGroup.rotation.z * 0.55;
      leftArmGroup.rotation.x = armFollowX;
      leftArmGroup.rotation.z = armFollowZ * 0.6;
      rightArmGroup.rotation.x = armFollowX;
      rightArmGroup.rotation.z = armFollowZ * 0.6;

      // 2. Anticipatory Head-Tracking kinematics:
      // - Yaw looks into the turn (based on roll rate & aileron input)
      // - Pitch nods down under positive G / dives and looks up into climbs
      // - Roll tilts subtly to stabilize horizon
      const targetHeadYaw = -rollInput * 0.36 - angVelBody.y * 0.12;
      const targetHeadPitch = -pitchInput * 0.22 - (gLoad - 1.0) * 0.08 + angVelBody.x * 0.06;
      const targetHeadRoll = -rollInput * 0.18 + angVelBody.z * 0.04;

      const smoothFactor = Math.min(1, 1 - Math.exp(-12.0 * dt));
      currentHeadYaw += (targetHeadYaw - currentHeadYaw) * smoothFactor;
      currentHeadPitch += (targetHeadPitch - currentHeadPitch) * smoothFactor;
      currentHeadRoll += (targetHeadRoll - currentHeadRoll) * smoothFactor;

      headGroup.rotation.set(currentHeadPitch, currentHeadYaw, currentHeadRoll, 'YXZ');

      headAngles.yaw = currentHeadYaw;
      headAngles.pitch = currentHeadPitch;
      headAngles.roll = currentHeadRoll;
    },

    dispose() {
      cowlGeo.dispose();
      panelFaceGeo.dispose();
      gaugeGeo.dispose();
      archTubeGeo.dispose();
      chestGeo.dispose();
      strapGeo.dispose();
      helmetGeo.dispose();
      crestGeo.dispose();
      visorGeo.dispose();
      stickShaftGeo.dispose();
      gripGeo.dispose();
      armGeo.dispose();
      gloveGeo.dispose();
      suitMat.dispose();
      harnessMat.dispose();
      helmetMat.dispose();
      helmetStripeMat.dispose();
      visorMat.dispose();
      dashMat.dispose();
      dialMat.dispose();
      stickMat.dispose();
      gloveMat.dispose();
      archMat.dispose();
    },
  };
}
