import * as THREE from 'three';
import { DetachablePart, GliderColorScheme } from '../sim/types';
import { CockpitInteriorRig, createCockpitInteriorRig } from './CockpitModel';

function createAirfoilShape(chord: number, thicknessRatio: number): THREE.Shape {
  const shape = new THREE.Shape();
  // Cambered glider airfoil centered at quarter-chord
  const le = -chord * 0.28;
  const te = chord * 0.72;
  const t = chord * thicknessRatio;

  shape.moveTo(le, 0);
  shape.bezierCurveTo(le + chord * 0.04, t * 0.95, le + chord * 0.28, t * 1.1, le + chord * 0.55, t * 0.48);
  shape.lineTo(te, t * 0.06);
  shape.lineTo(te, -t * 0.05);
  shape.bezierCurveTo(le + chord * 0.45, -t * 0.14, le + chord * 0.12, -t * 0.25, le, 0);
  return shape;
}

export interface GliderVisualRig {
  root: THREE.Group;
  fuselageGroup: THREE.Group;
  cockpit: CockpitInteriorRig;
  leftOuterWing: THREE.Group;
  rightOuterWing: THREE.Group;
  tailGroup: THREE.Group;
  propGroup: THREE.Group;
  bladeLeft: THREE.Mesh;
  bladeRight: THREE.Mesh;
  leftAileron: THREE.Mesh;
  rightAileron: THREE.Mesh;
  elevator: THREE.Mesh;
  rudder: THREE.Mesh;
  canopyMesh: THREE.Mesh;
  setColorScheme: (scheme: GliderColorScheme) => void;
  setDetachedParts: (parts: DetachablePart[]) => void;
  setFpvMode: (isFpv: boolean) => void;
  updateAnimation: (
    propFolded: boolean,
    propAngleRad: number,
    roll: number,
    pitch: number,
    yaw: number,
    dt: number,
    angVelBody?: { x: number; y: number; z: number },
    gLoad?: number
  ) => void;
  dispose: () => void;
}

export function createGliderVisualRig(initialScheme: GliderColorScheme): GliderVisualRig {
  const root = new THREE.Group();

  const primaryMat = new THREE.MeshStandardMaterial({
    color: initialScheme.primary,
    roughness: 0.36,
    metalness: 0.06,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: initialScheme.accent,
    roughness: 0.42,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: initialScheme.trim,
    roughness: 0.52,
    metalness: 0.12,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#0e1726',
    roughness: 0.1,
    metalness: 0.25,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const propMat = new THREE.MeshStandardMaterial({
    color: '#1f2937',
    roughness: 0.45,
    metalness: 0.25,
  });

  // 1. Fuselage Pod + Tail Boom (LatheGeometry along -Z/+Z)
  const fuselageGroup = new THREE.Group();
  const lathePoints: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.72), // nose tip
    new THREE.Vector2(0.036, -0.66),
    new THREE.Vector2(0.062, -0.50),
    new THREE.Vector2(0.072, -0.22),
    new THREE.Vector2(0.064, 0.08),
    new THREE.Vector2(0.034, 0.36),
    new THREE.Vector2(0.024, 0.72),
    new THREE.Vector2(0.018, 1.02), // tail end
    new THREE.Vector2(0.001, 1.04),
  ];
  const fuseGeo = new THREE.LatheGeometry(lathePoints, 16);
  fuseGeo.rotateX(Math.PI / 2); // align lathe Y axis along +Z/-Z
  const fuseMesh = new THREE.Mesh(fuseGeo, primaryMat);
  fuseMesh.castShadow = true;
  fuseMesh.receiveShadow = true;
  fuselageGroup.add(fuseMesh);

  // Canopy bubble (glossy tinted glass)
  const canopyGeo = new THREE.SphereGeometry(0.062, 16, 12);
  canopyGeo.scale(0.84, 0.78, 3.2);
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.position.set(0, 0.042, -0.34);
  canopyMesh.castShadow = true;
  fuselageGroup.add(canopyMesh);

  // Cockpit Interior & 3D Pilot Model
  const cockpit = createCockpitInteriorRig(initialScheme);
  fuselageGroup.add(cockpit.root);

  // Fuselage side trim stripe
  const stripeGeo = new THREE.BoxGeometry(0.132, 0.018, 0.56);
  const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
  stripeMesh.position.set(0, 0.005, -0.18);
  fuselageGroup.add(stripeMesh);

  // Wing saddle fairing
  const saddleGeo = new THREE.BoxGeometry(0.24, 0.045, 0.26);
  const saddleMesh = new THREE.Mesh(saddleGeo, trimMat);
  saddleMesh.position.set(0, 0.052, 0.01);
  fuselageGroup.add(saddleMesh);

  // 2. Inner Wing Panels (2 deg dihedral, 0.65 m each side pivoted from fuselage centerline)
  const innerShape = createAirfoilShape(0.24, 0.11);
  const innerGeo = new THREE.ExtrudeGeometry(innerShape, {
    depth: 0.66,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  innerGeo.rotateY(Math.PI / 2); // extrude from 0 to +0.66 along +X

  const innerDihedral = (2 * Math.PI) / 180;
  const bandGeo = new THREE.BoxGeometry(0.42, 0.016, 0.065);

  const leftInnerGroup = new THREE.Group();
  leftInnerGroup.position.set(0, 0.052, 0.01);
  leftInnerGroup.rotation.z = -innerDihedral;
  const leftInner = new THREE.Mesh(innerGeo, primaryMat);
  leftInner.position.set(-0.66, 0, 0);
  leftInner.castShadow = true;
  leftInner.receiveShadow = true;
  const leftBand = new THREE.Mesh(bandGeo, accentMat);
  leftBand.position.set(-0.36, 0.012, -0.035);
  leftInnerGroup.add(leftInner, leftBand);
  fuselageGroup.add(leftInnerGroup);

  const rightInnerGroup = new THREE.Group();
  rightInnerGroup.position.set(0, 0.052, 0.01);
  rightInnerGroup.rotation.z = innerDihedral;
  const rightInner = new THREE.Mesh(innerGeo, primaryMat);
  rightInner.position.set(0, 0, 0);
  rightInner.castShadow = true;
  rightInner.receiveShadow = true;
  const rightBand = new THREE.Mesh(bandGeo, accentMat);
  rightBand.position.set(0.36, 0.012, -0.035);
  rightInnerGroup.add(rightInner, rightBand);
  fuselageGroup.add(rightInnerGroup);

  // 3. Outer Wing Panels (7.5 deg polyhedral dihedral, pivoted at exact inner wingtip)
  const outerShape = createAirfoilShape(0.18, 0.1);
  const outerGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  outerGeo.rotateY(Math.PI / 2);

  const tipCapGeo = new THREE.BoxGeometry(0.06, 0.045, 0.14);
  const innerTipY = 0.052 + 0.65 * Math.sin(innerDihedral);
  const innerTipX = 0.65 * Math.cos(innerDihedral);

  const leftOuterWing = new THREE.Group();
  leftOuterWing.position.set(-innerTipX, innerTipY, 0.01);
  leftOuterWing.rotation.z = (-7.5 * Math.PI) / 180;

  const leftOuterMesh = new THREE.Mesh(outerGeo, primaryMat);
  leftOuterMesh.position.set(-0.62, 0, 0.01);
  leftOuterMesh.castShadow = true;
  leftOuterWing.add(leftOuterMesh);

  const leftTipAccent = new THREE.Mesh(tipCapGeo, accentMat);
  leftTipAccent.position.set(-0.62, 0.02, 0.03);
  leftTipAccent.rotation.z = (-24 * Math.PI) / 180;
  leftOuterWing.add(leftTipAccent);

  const aileronGeo = new THREE.BoxGeometry(0.42, 0.009, 0.045);
  const leftAileron = new THREE.Mesh(aileronGeo, trimMat);
  leftAileron.position.set(-0.34, 0.004, 0.115);
  leftOuterWing.add(leftAileron);

  const rightOuterWing = new THREE.Group();
  rightOuterWing.position.set(innerTipX, innerTipY, 0.01);
  rightOuterWing.rotation.z = (7.5 * Math.PI) / 180;

  const rightOuterMesh = new THREE.Mesh(outerGeo, primaryMat);
  rightOuterMesh.position.set(0, 0, 0.01);
  rightOuterMesh.castShadow = true;
  rightOuterWing.add(rightOuterMesh);

  const rightTipAccent = new THREE.Mesh(tipCapGeo, accentMat);
  rightTipAccent.position.set(0.62, 0.02, 0.03);
  rightTipAccent.rotation.z = (24 * Math.PI) / 180;
  rightOuterWing.add(rightTipAccent);

  const rightAileron = new THREE.Mesh(aileronGeo, trimMat);
  rightAileron.position.set(0.34, 0.004, 0.115);
  rightOuterWing.add(rightAileron);

  // 4. Tail Group (Horizontal Stabilizer + Vertical Fin)
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.01, 0.94);

  const finGeo = new THREE.BoxGeometry(0.018, 0.25, 0.18);
  const finMesh = new THREE.Mesh(finGeo, accentMat);
  finMesh.position.set(0, 0.125, -0.02);
  finMesh.rotation.x = -0.22; // swept fin
  finMesh.castShadow = true;
  tailGroup.add(finMesh);

  const rudderGeo = new THREE.BoxGeometry(0.012, 0.21, 0.055);
  const rudder = new THREE.Mesh(rudderGeo, trimMat);
  rudder.position.set(0, 0.12, 0.085);
  tailGroup.add(rudder);

  const hStabGeo = new THREE.BoxGeometry(0.62, 0.014, 0.12);
  const hStabMesh = new THREE.Mesh(hStabGeo, primaryMat);
  hStabMesh.position.set(0, 0.24, 0.01);
  hStabMesh.castShadow = true;
  tailGroup.add(hStabMesh);

  const elevatorGeo = new THREE.BoxGeometry(0.58, 0.01, 0.042);
  const elevator = new THREE.Mesh(elevatorGeo, trimMat);
  elevator.position.set(0, 0.24, 0.082);
  tailGroup.add(elevator);

  // 5. Folding Nose Propeller + Spinner
  const propGroup = new THREE.Group();
  propGroup.position.set(0, 0, -0.71);

  const spinnerGeo = new THREE.ConeGeometry(0.036, 0.08, 14);
  spinnerGeo.rotateX(-Math.PI / 2);
  const spinnerMesh = new THREE.Mesh(spinnerGeo, accentMat);
  spinnerMesh.position.set(0, 0, -0.03);
  propGroup.add(spinnerMesh);

  const bladeGeo = new THREE.BoxGeometry(0.15, 0.022, 0.008);
  bladeGeo.translate(0.075, 0, 0); // pivot at hub root

  const bladeLeft = new THREE.Mesh(bladeGeo, propMat);
  bladeLeft.rotation.z = Math.PI;
  const bladeRight = new THREE.Mesh(bladeGeo, propMat);

  propGroup.add(bladeLeft, bladeRight);

  root.add(fuselageGroup, leftOuterWing, rightOuterWing, tailGroup, propGroup);

  let foldLerp = 1; // 1 = folded back, 0 = deployed spinning

  return {
    root,
    fuselageGroup,
    cockpit,
    leftOuterWing,
    rightOuterWing,
    tailGroup,
    propGroup,
    bladeLeft,
    bladeRight,
    leftAileron,
    rightAileron,
    elevator,
    rudder,
    canopyMesh,
    setColorScheme(scheme: GliderColorScheme) {
      primaryMat.color.set(scheme.primary);
      accentMat.color.set(scheme.accent);
      trimMat.color.set(scheme.trim);
      cockpit.setColorScheme(scheme);
    },
    setDetachedParts(parts: DetachablePart[]) {
      leftOuterWing.visible = !parts.includes('leftWing');
      rightOuterWing.visible = !parts.includes('rightWing');
      tailGroup.visible = !parts.includes('tail');
      propGroup.visible = !parts.includes('prop');
    },
    setFpvMode(isFpv: boolean) {
      canopyMesh.visible = !isFpv;
      cockpit.setFpvMode(isFpv);
    },
    updateAnimation(
      propFolded: boolean,
      propAngleRad: number,
      roll: number,
      pitch: number,
      yaw: number,
      dt: number,
      angVelBody?: { x: number; y: number; z: number },
      gLoad?: number
    ) {
      const targetFold = propFolded ? 1 : 0;
      foldLerp += (targetFold - foldLerp) * Math.min(1, dt * 14);

      propGroup.rotation.z = propAngleRad;
      // Fold blades backward (+Z) cleanly along fuselage cheeks when off
      const foldAngle = foldLerp * 1.42;
      bladeRight.rotation.y = -foldAngle;
      bladeLeft.rotation.y = foldAngle;

      // Animate control surfaces
      leftAileron.rotation.x = -roll * 0.35;
      rightAileron.rotation.x = roll * 0.35;
      elevator.rotation.x = -pitch * 0.38;
      rudder.rotation.y = -yaw * 0.38;

      // Animate cockpit stick, arms, and pilot head
      cockpit.updateAnimation(
        roll,
        pitch,
        angVelBody ?? { x: 0, y: 0, z: 0 },
        gLoad ?? 1.0,
        dt
      );
    },
    dispose() {
      cockpit.dispose();
      fuseGeo.dispose();
      canopyGeo.dispose();
      stripeGeo.dispose();
      saddleGeo.dispose();
      innerGeo.dispose();
      bandGeo.dispose();
      outerGeo.dispose();
      tipCapGeo.dispose();
      aileronGeo.dispose();
      finGeo.dispose();
      rudderGeo.dispose();
      hStabGeo.dispose();
      elevatorGeo.dispose();
      spinnerGeo.dispose();
      bladeGeo.dispose();
      primaryMat.dispose();
      accentMat.dispose();
      trimMat.dispose();
      canopyMat.dispose();
      propMat.dispose();
    },
  };
}
