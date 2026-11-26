import * as THREE from 'three';
import {
  AIRFIELD_ELEVATION,
  PILOT_BOX_POS,
  RUNWAY_CENTER_X,
  RUNWAY_CENTER_Z,
  terrainHeightAt,
  terrainSurfaceTypeAt,
} from '../sim/terrain';
import { WindField } from '../sim/windField';
import { AeroTuningConfig } from '../sim/types';
import { WeatherPreset } from '../sim/weather';

export interface WindsockRig {
  x: number;
  z: number;
  swivelGroup: THREE.Group;
  coneGroup: THREE.Group;
}

export interface EnvironmentRig {
  group: THREE.Group;
  windsocks: WindsockRig[];
  update: (
    dt: number,
    timeSec: number,
    windField: WindField,
    tuning: AeroTuningConfig,
    weather: WeatherPreset
  ) => void;
  dispose: () => void;
}

function createRunwayTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Matte slate-asphalt base
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle surface grain
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.05)';
    ctx.fillRect(x, y, 3, 2);
  }

  // Crisp edge lines
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(16, 14, canvas.width - 32, 6);
  ctx.fillRect(16, canvas.height - 20, canvas.width - 32, 6);

  // Threshold piano keys both ends
  for (let i = 0; i < 6; i++) {
    const y = 32 + i * 34;
    ctx.fillRect(28, y, 48, 18);
    ctx.fillRect(canvas.width - 76, y, 48, 18);
  }

  // Centerline dashes
  for (let x = 130; x < canvas.width - 140; x += 68) {
    ctx.fillRect(x, canvas.height / 2 - 4, 38, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildHangarShed(roofColor: string, trimColor: string): THREE.Group {
  const g = new THREE.Group();

  const wallMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.78, metalness: 0.05 });
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.52, metalness: 0.15 });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.85, metalness: 0.1 });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.45, metalness: 0.08 });

  // Main shell (10m wide x 4m tall x 8m deep)
  const body = new THREE.Mesh(new THREE.BoxGeometry(10, 4.0, 8), wallMat);
  body.position.y = 2.0;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Gable pitched roof (two angled slabs)
  const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.22, 4.5), roofMat);
  roofLeft.position.set(0, 4.55, -2.0);
  roofLeft.rotation.x = 0.28;
  roofLeft.castShadow = true;
  g.add(roofLeft);

  const roofRight = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.22, 4.5), roofMat);
  roofRight.position.set(0, 4.55, 2.0);
  roofRight.rotation.x = -0.28;
  roofRight.castShadow = true;
  g.add(roofRight);

  // Open bay doorway recess facing the runway (-Z)
  const doorway = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.0, 0.3), doorMat);
  doorway.position.set(0, 1.5, -3.92);
  g.add(doorway);

  // Accent stripe fascia above door
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.45, 0.2), trimMat);
  fascia.position.set(0, 3.55, -4.02);
  g.add(fascia);

  return g;
}

function buildWindsock(x: number, z: number): WindsockRig {
  const baseY = terrainHeightAt(x, z);
  const root = new THREE.Group();
  root.position.set(x, baseY, z);

  const poleMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.35, metalness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.8, 8), poleMat);
  pole.position.y = 2.4;
  pole.castShadow = true;
  root.add(pole);

  const swivelGroup = new THREE.Group();
  swivelGroup.position.y = 4.75;
  root.add(swivelGroup);

  const coneGroup = new THREE.Group();
  swivelGroup.add(coneGroup);

  // Alternating orange & white rings along +Z (pointing downwind)
  const orangeMat = new THREE.MeshStandardMaterial({ color: '#F97316', roughness: 0.65, side: THREE.DoubleSide });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.65, side: THREE.DoubleSide });

  const segRadii = [0.26, 0.22, 0.18, 0.14, 0.10];
  for (let i = 0; i < 4; i++) {
    const r1 = segRadii[i];
    const r2 = segRadii[i + 1];
    const segGeo = new THREE.CylinderGeometry(r2, r1, 0.48, 12, 1, true);
    segGeo.rotateX(Math.PI / 2);
    const seg = new THREE.Mesh(segGeo, i % 2 === 0 ? orangeMat : whiteMat);
    seg.position.z = 0.32 + i * 0.46;
    seg.castShadow = true;
    coneGroup.add(seg);
  }

  return { x, z, swivelGroup, coneGroup };
}

export function buildEnvironment(renderer: THREE.WebGLRenderer): EnvironmentRig {
  const group = new THREE.Group();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // 1. Coastal Ridge & Valley Terrain Mesh (1300m x 1300m)
  const terrainSize = 1300;
  const segs = 170;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cMeadowA = new THREE.Color('#5F9D49');
  const cMeadowB = new THREE.Color('#7BBE5B');
  const cSand = new THREE.Color('#DEC291');
  const cCliff = new THREE.Color('#64707D');
  const cWaterBed = new THREE.Color('#1A7A8C');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = terrainHeightAt(x, z);
    posAttr.setY(i, h);

    const surf = terrainSurfaceTypeAt(x, z);
    const variation = Math.sin(x * 0.045) * Math.cos(z * 0.045) * 0.5 + 0.5;
    if (surf === 'water') {
      tmpColor.copy(cWaterBed);
    } else if (surf === 'sand') {
      tmpColor.copy(cSand);
    } else {
      // Base warm meadow green
      tmpColor.copy(cMeadowA).lerp(cMeadowB, variation);

      // Compute local slope steepness and seaward cliff proximity for smooth slate cliff blending
      const hR = terrainHeightAt(x + 2, z);
      const hU = terrainHeightAt(x, z + 2);
      const slope = Math.hypot(hR - h, hU - h) / 2;
      const cliffFactor = Math.max(0, Math.min(1, (slope - 0.58) / 0.45));
      const seawardMask = (z < -72 || x < -135) ? 1.0 : 0.35;
      tmpColor.lerp(cCliff, cliffFactor * seawardMask);

      // Subtle sandy shoreline transition just above water
      if (h < 5.0) {
        const shoreBlend = Math.max(0, Math.min(1, (5.0 - h) / 4.2));
        tmpColor.lerp(cSand, shoreBlend * 0.85);
      }
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 2. Teal Ocean Bay Plane (with gentle stylized sheen)
  const oceanGeo = new THREE.PlaneGeometry(3600, 3600, 36, 36);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: '#1A8B9D',
    roughness: 0.28,
    metalness: 0.14,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = 0.18;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // 3. Marked Short Runway (offset +0.05m above AIRFIELD_ELEVATION to eliminate Z-fighting)
  const runwayTex = createRunwayTexture(maxAniso);
  const runwayGeo = new THREE.PlaneGeometry(76, 11);
  runwayGeo.rotateX(-Math.PI / 2);
  const runwayMat = new THREE.MeshStandardMaterial({
    map: runwayTex,
    color: '#FFFFFF',
    roughness: 0.85,
    metalness: 0.02,
  });
  const runwayMesh = new THREE.Mesh(runwayGeo, runwayMat);
  runwayMesh.position.set(RUNWAY_CENTER_X, AIRFIELD_ELEVATION + 0.06, RUNWAY_CENTER_Z);
  runwayMesh.receiveShadow = true;
  group.add(runwayMesh);

  // 4. Two Small Hangar Sheds + Pilot Box Stand
  const hangar1 = buildHangarShed('#F05D43', '#1E3A5F');
  hangar1.position.set(-28, terrainHeightAt(-28, 67), 67);
  group.add(hangar1);

  const hangar2 = buildHangarShed('#2B6CB0', '#F4B942');
  hangar2.position.set(-14, terrainHeightAt(-14, 67), 67);
  group.add(hangar2);

  // Pilot Box Deck & Transmitter Bench
  const pilotBox = new THREE.Group();
  pilotBox.position.set(PILOT_BOX_POS.x, PILOT_BOX_POS.y, PILOT_BOX_POS.z);
  const deckMat = new THREE.MeshStandardMaterial({ color: '#A47551', roughness: 0.82 });
  const postMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.55 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.22, 2.8), deckMat);
  deck.position.y = 0.11;
  deck.receiveShadow = true;
  deck.castShadow = true;
  const rail = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.08, 0.12), postMat);
  rail.position.set(0, 1.0, -1.32);
  pilotBox.add(deck, rail);
  group.add(pilotBox);

  // 5. Two Animated Windsocks (one at runway edge, one near coastal ridge lip)
  const windsockRunway = buildWindsock(38, 56);
  const windsockRidge = buildWindsock(-22, -45);
  const windsocks: WindsockRig[] = [windsockRunway, windsockRidge];
  windsocks.forEach((w) => {
    const parent = w.swivelGroup.parent!;
    group.add(parent);
  });

  // 6. Stylized Low-Poly Coastal Pines (InstancedMesh)
  const treeCount = 140;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.8, 6);
  trunkGeo.translate(0, 0.9, 0);
  const crownGeo = new THREE.ConeGeometry(1.45, 4.4, 7);
  crownGeo.translate(0, 3.6, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#7C5438', roughness: 0.9 });
  const crownMat = new THREE.MeshStandardMaterial({ color: '#3E7B44', roughness: 0.8, flatShading: true });

  const trunkInstances = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crownInstances = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunkInstances.castShadow = true;
  crownInstances.castShadow = true;
  crownInstances.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const crownColor = new THREE.Color();
  let placed = 0;
  let seed = 17;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  while (placed < treeCount) {
    const tx = (nextRand() - 0.5) * 440;
    const tz = (nextRand() - 0.5) * 340 + 40;
    const surf = terrainSurfaceTypeAt(tx, tz);
    if (surf !== 'meadow') continue;
    // Keep airfield & runway clear
    if (Math.abs(tx) < 55 && tz > 25 && tz < 85) continue;

    const ty = terrainHeightAt(tx, tz);
    const scale = 0.85 + nextRand() * 0.45;
    dummy.position.set(tx, ty - 0.1, tz);
    dummy.rotation.set(0, nextRand() * Math.PI * 2, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunkInstances.setMatrixAt(placed, dummy.matrix);
    crownInstances.setMatrixAt(placed, dummy.matrix);

    crownColor.setHSL(0.34 + (nextRand() - 0.5) * 0.04, 0.42, 0.34 + (nextRand() - 0.5) * 0.08);
    crownInstances.setColorAt(placed, crownColor);
    placed++;
  }
  trunkInstances.computeBoundingSphere();
  crownInstances.computeBoundingSphere();
  group.add(trunkInstances, crownInstances);

  // 7. Distant Circling Birds inside Thermal Columns (InstancedMesh, 5 birds per thermal)
  const birdsPerThermal = 4;
  const totalBirds = 5 * birdsPerThermal;
  const birdGeo = new THREE.BufferGeometry();
  // Simple crisp V-wing gull silhouette
  const birdVerts = new Float32Array([
    0, 0, -0.4,  -1.1, 0.18, 0.2,  0, 0, 0.18,
    0, 0, -0.4,   0, 0, 0.18,      1.1, 0.18, 0.2,
  ]);
  birdGeo.setAttribute('position', new THREE.BufferAttribute(birdVerts, 3));
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshStandardMaterial({
    color: '#F8FAFC',
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  const birdInstances = new THREE.InstancedMesh(birdGeo, birdMat, totalBirds);
  birdInstances.frustumCulled = false;
  group.add(birdInstances);

  // 8. Subtle Transparent Helical Thermal Core Indicators + Rising Helical Dust Motes
  const thermalCount = 5;
  const helixTurns = 5.5;
  const helixHeight = 230;
  const helixPoints: THREE.Vector3[] = [];
  const helixSamples = 72;
  for (let i = 0; i <= helixSamples; i++) {
    const t = i / helixSamples;
    const angle = t * Math.PI * 2 * helixTurns;
    const r = 9.5 + Math.sin(t * Math.PI) * 3.5; // gentle taper at bottom & top
    helixPoints.push(new THREE.Vector3(Math.cos(angle) * r, t * helixHeight, Math.sin(angle) * r));
  }
  const helixCurve = new THREE.CatmullRomCurve3(helixPoints);
  const helixGeo = new THREE.TubeGeometry(helixCurve, 72, 0.32, 5, false);
  const helixMat = new THREE.MeshBasicMaterial({
    color: '#FFFBEB',
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
  });

  const thermalHelices: THREE.Mesh[] = [];
  for (let i = 0; i < thermalCount; i++) {
    const mesh = new THREE.Mesh(helixGeo, helixMat);
    mesh.renderOrder = 2;
    group.add(mesh);
    thermalHelices.push(mesh);
  }

  // Rising helical dust & leaf motes (48 per thermal = 240 total)
  const motesPerThermal = 48;
  const moteCount = thermalCount * motesPerThermal;
  const moteGeo = new THREE.OctahedronGeometry(0.45, 0);
  moteGeo.scale(1.0, 1.8, 1.0); // elongated rising wisp silhouette
  const moteMat = new THREE.MeshBasicMaterial({
    color: '#FEF3C7',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const moteInstances = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  moteInstances.frustumCulled = false;
  moteInstances.renderOrder = 3;
  group.add(moteInstances);

  const moteSeeds = Array.from({ length: moteCount }, (_, idx) => {
    const localIdx = idx % motesPerThermal;
    const strand = localIdx % 2; // two intertwined spiral strands
    return {
      thermalIdx: Math.floor(idx / motesPerThermal),
      strand,
      phase: (localIdx / motesPerThermal) * Math.PI * 2 + strand * Math.PI,
      radiusFrac: strand === 0 ? 0.24 + (localIdx % 5) * 0.04 : 0.48 + (localIdx % 6) * 0.05,
      altOffset: (localIdx / motesPerThermal) * 230,
    };
  });

  // 9. Stylized Low-Poly Drifting Clouds (InstancedMesh)
  const cloudCount = 24;
  const cloudGeo = new THREE.DodecahedronGeometry(14, 1);
  cloudGeo.scale(1.8, 0.55, 1.2);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const cloudInstances = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudInstances.frustumCulled = false;
  group.add(cloudInstances);

  const cloudSeeds = Array.from({ length: cloudCount }, (_, i) => ({
    x: ((i * 193) % 900) - 450,
    y: 255 + ((i * 29) % 75),
    z: ((i * 263) % 860) - 430,
    scale: 0.85 + ((i * 17) % 10) * 0.12,
    rotY: (i * 1.1) % (Math.PI * 2),
  }));
  const targetCloudColor = new THREE.Color('#FFFFFF');

  return {
    group,
    windsocks,
    update(
      dt: number,
      timeSec: number,
      windField: WindField,
      tuning: AeroTuningConfig,
      weather: WeatherPreset
    ) {
      // Update windsocks
      for (const sock of windsocks) {
        const w = windField.sample(sock.x, terrainHeightAt(sock.x, sock.z) + 4.8, sock.z, tuning);
        const speed = Math.hypot(w.x, w.z);
        const targetYaw = Math.atan2(w.x, w.z);
        sock.swivelGroup.rotation.y = targetYaw;
        // Droop downward when calm, inflate horizontally in strong wind
        const droop = THREE.MathUtils.clamp(1 - speed / 10, 0.05, 0.85);
        const flutter = Math.sin(timeSec * (4 + speed * 0.8) + sock.x) * 0.06;
        sock.coneGroup.rotation.x = droop * 1.15 + flutter;
      }

      // Update circling birds inside each thermal
      let bIdx = 0;
      for (let tIdx = 0; tIdx < windField.thermals.length; tIdx++) {
        const th = windField.thermals[tIdx];
        for (let k = 0; k < birdsPerThermal; k++) {
          const orbitRadius = 18 + k * 7;
          const orbitAngle = timeSec * (0.42 - k * 0.04) + k * 1.6 + th.phase;
          const bx = th.x + Math.cos(orbitAngle) * orbitRadius;
          const bz = th.z + Math.sin(orbitAngle) * orbitRadius;
          const by = 85 + k * 28 + Math.sin(timeSec * 0.5 + k) * 6;

          dummy.position.set(bx, by, bz);
          dummy.rotation.set(0, -orbitAngle, 0.32); // banked turn inside thermal
          dummy.scale.setScalar(1.0);
          dummy.updateMatrix();
          birdInstances.setMatrixAt(bIdx++, dummy.matrix);
        }
      }
      birdInstances.instanceMatrix.needsUpdate = true;

      // Update subtle transparent helical thermal core ribbons
      const activeStrength = tuning.thermalStrength;
      const showThermals = activeStrength > 0.05;
      helixMat.opacity = 0.15 * Math.min(1.5, activeStrength);
      moteMat.opacity = 0.44 * Math.min(1.5, activeStrength);

      for (let tIdx = 0; tIdx < thermalHelices.length && tIdx < windField.thermals.length; tIdx++) {
        const th = windField.thermals[tIdx];
        const helix = thermalHelices[tIdx];
        helix.visible = showThermals;
        if (showThermals) {
          const baseGround = Math.max(8, terrainHeightAt(th.x, th.z) + 4);
          helix.position.set(th.x, baseGround, th.z);
          // Rotating helical ribbon creates an upward corkscrew visual illusion
          helix.rotation.y = timeSec * (0.55 + activeStrength * 0.2) + th.phase;
        }
      }

      // Update rising helical thermal dust/wisp motes
      for (let i = 0; i < moteCount; i++) {
        const m = moteSeeds[i];
        const th = windField.thermals[m.thermalIdx];
        const baseGround = Math.max(10, terrainHeightAt(th.x, th.z) + 4);
        const spanH = Math.max(140, th.topAltM - baseGround);
        const riseSpeed = 5.8 * Math.max(0.25, activeStrength);
        const relAlt = (m.altOffset + timeSec * riseSpeed) % spanH;
        const alt = baseGround + relAlt;
        const heightFrac = relAlt / spanH;

        // Taper smoothly at bottom and top of thermal column
        const envelope = Math.sin(heightFrac * Math.PI);
        const swirl = m.phase + heightFrac * Math.PI * 7.5 + timeSec * 0.7;
        const r = th.radius * m.radiusFrac * (0.75 + 0.3 * envelope);

        dummy.position.set(th.x + Math.cos(swirl) * r, alt, th.z + Math.sin(swirl) * r);
        dummy.rotation.set(0.15, -swirl, 0.2);
        const s = showThermals ? Math.max(0.01, envelope * 1.15) : 0.0001;
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        moteInstances.setMatrixAt(i, dummy.matrix);
      }
      moteInstances.instanceMatrix.needsUpdate = true;

      // Update drifting clouds to match active weather
      targetCloudColor.set(weather.cloudColor);
      cloudMat.color.lerp(targetCloudColor, 1 - Math.exp(-3.5 * dt));
      cloudMat.opacity += (weather.cloudOpacity - cloudMat.opacity) * (1 - Math.exp(-3.5 * dt));
      const baseWind = windField.getBaseWindVector(tuning);
      for (let i = 0; i < cloudCount; i++) {
        const c = cloudSeeds[i];
        const cx = ((c.x + baseWind.x * 0.45 * timeSec + 480) % 960) - 480;
        const cz = ((c.z + baseWind.z * 0.45 * timeSec + 480) % 960) - 480;
        const overcastBoost = weather.id === 'overcast' ? 1.35 : 1.0;
        dummy.position.set(cx, c.y, cz);
        dummy.rotation.set(0, c.rotY, 0);
        dummy.scale.setScalar(c.scale * overcastBoost);
        dummy.updateMatrix();
        cloudInstances.setMatrixAt(i, dummy.matrix);
      }
      cloudInstances.instanceMatrix.needsUpdate = true;

      // Subtle ocean shimmer
      oceanMesh.position.y = 0.18 + Math.sin(timeSec * 1.1) * 0.06;
    },
    dispose() {
      terrainGeo.dispose();
      terrainMat.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      runwayGeo.dispose();
      runwayMat.dispose();
      runwayTex.dispose();
      trunkGeo.dispose();
      crownGeo.dispose();
      trunkMat.dispose();
      crownMat.dispose();
      birdGeo.dispose();
      birdMat.dispose();
      helixGeo.dispose();
      helixMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
    },
  };
}
