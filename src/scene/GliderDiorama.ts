import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AeroTuningConfig,
  CameraMode,
  ChallengeStampId,
  ControlInputs,
  DetachablePart,
  DogfightHudState,
  GameMode,
  GLIDER_COLOR_SWATCHES,
  GliderColorScheme,
  GliderTelemetry,
  PlayerAssistConfig,
  PlayerCount,
  PlayerId,
  PlayerRoundSummary,
  RadarBlip,
  RoundResult,
  ScreenState,
  TeamId,
  WeatherPresetId,
} from '../sim/types';
import { cycleWeatherPreset, getWeatherPreset } from '../sim/weather';
import {
  DEFAULT_ASSIST_P1,
  DEFAULT_ASSIST_P2,
  GliderPhysicsBody,
} from '../sim/aerodynamics';
import { computeDogfightAiInputs, computeWingmanInputs, NPC_ASSIST_CONFIG } from '../sim/npcAi';
import { DEFAULT_AERO_TUNING, WindField } from '../sim/windField';
import { InputManager } from '../sim/input';
import { SoarAudioEngine } from '../sim/audio';
import { evaluateStamps, loadPersistedStamps, savePersistedStamps } from '../sim/stamps';
import { LAUNCH_POS_P1, PILOT_BOX_POS, terrainHeightAt } from '../sim/terrain';
import { buildEnvironment, EnvironmentRig } from './EnvironmentBuilder';
import { createGliderVisualRig, GliderVisualRig } from './GliderModel';

interface DebrisPiece {
  active: boolean;
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  life: number;
}

interface PuffParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
}

interface ProjectileBolt {
  active: boolean;
  team: TeamId;
  shooterId: 'p1' | 'p2' | 'wingman' | 'red1' | 'red2';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

export interface DioramaCallbacks {
  onTelemetry: (
    p1: GliderTelemetry,
    p2: GliderTelemetry | null,
    roundTimeRemainingSec: number,
    dogfightState: DogfightHudState | null
  ) => void;
  onStampEarned: (playerId: PlayerId, stampId: ChallengeStampId) => void;
  onRoundComplete: (result: RoundResult) => void;
  onCameraChanged: (playerId: PlayerId, mode: CameraMode) => void;
  onPauseRequested: () => void;
  onMuteChanged: (muted: boolean) => void;
  onWeatherChanged?: (weatherId: WeatherPresetId) => void;
  onWingmanChanged?: (enabled: boolean) => void;
}

const ROUND_DURATION_SEC = 180;
const DOGFIGHT_TARGET_KILLS = 10;

const BLUE_LEADER_SCHEME: GliderColorScheme = {
  id: 'blue-leader',
  name: 'Blue Leader',
  primary: '#EFF6FF',
  accent: '#2563EB',
  trim: '#1E3A5F',
};

const BLUE_WINGMAN_SCHEME: GliderColorScheme = {
  id: 'blue-wingman',
  name: 'Sky Wingman',
  primary: '#F0F9FF',
  accent: '#0EA5E9',
  trim: '#0F172A',
};

const RED_BANDIT_SCHEME: GliderColorScheme = {
  id: 'red-bandit',
  name: 'Red Squadron',
  primary: '#FFF1F2',
  accent: '#E11D48',
  trim: '#1E293B',
};

export class GliderDiorama {
  private container: HTMLElement;
  private callbacks: DioramaCallbacks;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private envRig!: EnvironmentRig;
  private isSoftwareGl = false;

  private p1Cam!: THREE.PerspectiveCamera;
  private p2Cam!: THREE.PerspectiveCamera;
  private titleCam!: THREE.PerspectiveCamera;

  private p1Physics = new GliderPhysicsBody(1);
  private p2Physics = new GliderPhysicsBody(2);
  private wingmanPhysics = new GliderPhysicsBody(2);
  private red1Physics = new GliderPhysicsBody(2);
  private red2Physics = new GliderPhysicsBody(2);

  private p1Visual!: GliderVisualRig;
  private p2Visual!: GliderVisualRig;
  private wingmanVisual!: GliderVisualRig;
  private red1Visual!: GliderVisualRig;
  private red2Visual!: GliderVisualRig;

  private p1ShadowDisc!: THREE.Mesh;
  private p2ShadowDisc!: THREE.Mesh;
  private wingmanShadowDisc!: THREE.Mesh;
  private red1ShadowDisc!: THREE.Mesh;
  private red2ShadowDisc!: THREE.Mesh;

  private windField = new WindField();
  public inputManager: InputManager;
  public audioEngine = new SoarAudioEngine();

  // Simulation config
  public screenState: ScreenState = 'title';
  public gameMode: GameMode = 'free';
  public playerCount: PlayerCount = 1;
  public aeroTuning: AeroTuningConfig = { ...DEFAULT_AERO_TUNING };
  public p1Assist: PlayerAssistConfig = { ...DEFAULT_ASSIST_P1 };
  public p2Assist: PlayerAssistConfig = { ...DEFAULT_ASSIST_P2 };
  public p1Scheme: GliderColorScheme = GLIDER_COLOR_SWATCHES[0];
  public p2Scheme: GliderColorScheme = GLIDER_COLOR_SWATCHES[1];
  public weatherId: WeatherPresetId = 'clear';
  public wingmanEnabled = true;
  public persistedStamps: Set<ChallengeStampId> = new Set(loadPersistedStamps());

  private roundElapsedSec = 0;
  private roundEnded = false;
  private blueKills = 0;
  private redKills = 0;
  private hitMarkerSec = 0;
  private fireCooldowns: Record<'p1' | 'p2' | 'wingman' | 'red1' | 'red2', number> = {
    p1: 0,
    p2: 0,
    wingman: 0,
    red1: 0,
    red2: 0,
  };

  // Camera smoothing state
  private cam1Pos = new THREE.Vector3();
  private cam1Target = new THREE.Vector3();
  private cam2Pos = new THREE.Vector3();
  private cam2Target = new THREE.Vector3();

  // Pooled debris, puffs & combat tracer bolts
  private debrisPool: DebrisPiece[] = [];
  private puffPool: PuffParticle[] = [];
  private puffInstances!: THREE.InstancedMesh;
  private puffCursor = 0;
  private projectilePool: ProjectileBolt[] = [];
  private projectileInstances!: THREE.InstancedMesh;
  private projectileCursor = 0;

  // Pre-allocated scratch helpers (zero GC in loop)
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _projVec = new THREE.Vector3();
  private readonly _boltQuat = new THREE.Quaternion();
  private readonly _zForward = new THREE.Vector3(0, 0, -1);
  private readonly _boltColorBlue = new THREE.Color('#38BDF8');
  private readonly _boltColorRed = new THREE.Color('#FB7185');
  private readonly _dummy = new THREE.Object3D();
  private readonly _headQuat = new THREE.Quaternion();
  private readonly _lookDir = new THREE.Vector3();
  private readonly _headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _targetColor = new THREE.Color();
  private readonly _skyColor = new THREE.Color('#7AC5F0');
  private readonly _fogColor = new THREE.Color('#9AD4F2');
  private readonly _hemiSkyColor = new THREE.Color('#9CE0FF');
  private readonly _hemiGroundColor = new THREE.Color('#5C8244');
  private readonly _sunColor = new THREE.Color('#FFF5E0');
  private readonly _sunOffset = new THREE.Vector3(120, 210, 100);
  private readonly _targetSunOffset = new THREE.Vector3(120, 210, 100);

  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private simClockSec = 0;
  private telemetryAccumSec = 0;
  private detachInputs?: () => void;
  private resizeObserver?: ResizeObserver;

  constructor(container: HTMLElement, callbacks: DioramaCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.inputManager = new InputManager({
      onP1Reset: () => {
        if (this.screenState === 'playing') this.respawnPlayer(1);
      },
      onP2Reset: () => {
        if (this.screenState === 'playing' && this.playerCount === 2) this.respawnPlayer(2);
      },
      onP1Camera: () => {
        if (this.screenState === 'playing') this.cycleCamera(1);
      },
      onP2Camera: () => {
        if (this.screenState === 'playing' && this.playerCount === 2) this.cycleCamera(2);
      },
      onPauseToggle: () => {
        this.callbacks.onPauseRequested();
      },
      onMuteToggle: () => {
        this.toggleMute();
      },
      onWeatherCycle: () => {
        this.cycleWeather();
      },
      onWingmanToggle: () => {
        if (this.screenState === 'playing' && this.gameMode !== 'dogfight') {
          this.toggleWingman();
        }
      },
    });

    this.initRendererAndScene();
    this.detachInputs = this.inputManager.attach();
    this.startLoop();
  }

  private detectSoftwareWebGL(): boolean {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  }

  private initRendererAndScene(): void {
    this.isSoftwareGl = this.detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const initialWeather = getWeatherPreset(this.weatherId);
    this._skyColor.set(initialWeather.skyColor);
    this._fogColor.set(initialWeather.fogColor);
    this._hemiSkyColor.set(initialWeather.hemiSkyColor);
    this._hemiGroundColor.set(initialWeather.hemiGroundColor);
    this._sunColor.set(initialWeather.sunColor);
    this._sunOffset.set(initialWeather.sunOffset.x, initialWeather.sunOffset.y, initialWeather.sunOffset.z);

    this.scene.background = this._skyColor.clone();
    this.scene.fog = new THREE.FogExp2(initialWeather.fogColor, initialWeather.fogDensity);

    // Procedural RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Warm/cool directional sunlight + sky/ground hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(
      initialWeather.hemiSkyColor,
      initialWeather.hemiGroundColor,
      initialWeather.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(initialWeather.sunColor, initialWeather.sunIntensity);
    this.sunLight.position.copy(this._sunOffset);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 480;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Environment diorama
    this.envRig = buildEnvironment(this.renderer);
    this.scene.add(this.envRig.group);

    // Gliders (Players + NPC Wingman + Red Squadron AI)
    this.p1Visual = createGliderVisualRig(this.p1Scheme);
    this.p2Visual = createGliderVisualRig(this.p2Scheme);
    this.wingmanVisual = createGliderVisualRig(BLUE_WINGMAN_SCHEME);
    this.red1Visual = createGliderVisualRig(RED_BANDIT_SCHEME);
    this.red2Visual = createGliderVisualRig(RED_BANDIT_SCHEME);
    this.scene.add(
      this.p1Visual.root,
      this.p2Visual.root,
      this.wingmanVisual.root,
      this.red1Visual.root,
      this.red2Visual.root
    );

    // Soft radial contact shadows directly beneath gliders on terrain
    const shadowGeo = new THREE.CircleGeometry(1.4, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#0F172A',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.p1ShadowDisc = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.p2ShadowDisc = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.wingmanShadowDisc = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.red1ShadowDisc = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.red2ShadowDisc = new THREE.Mesh(shadowGeo, shadowMat.clone());
    this.scene.add(
      this.p1ShadowDisc,
      this.p2ShadowDisc,
      this.wingmanShadowDisc,
      this.red1ShadowDisc,
      this.red2ShadowDisc
    );

    // Pooled debris pieces
    const debrisGeo = new THREE.BoxGeometry(0.55, 0.04, 0.2);
    const debrisMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.45 });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(debrisGeo, debrisMat.clone());
      m.visible = false;
      m.castShadow = true;
      this.scene.add(m);
      this.debrisPool.push({
        active: false,
        mesh: m,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        life: 0,
      });
    }

    // Pooled puff particles (InstancedMesh)
    const puffGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const puffMat = new THREE.MeshStandardMaterial({
      color: '#F1F5F9',
      roughness: 0.85,
      transparent: true,
      opacity: 0.8,
    });
    this.puffInstances = new THREE.InstancedMesh(puffGeo, puffMat, 48);
    this.puffInstances.frustumCulled = false;
    this.scene.add(this.puffInstances);
    for (let i = 0; i < 48; i++) {
      this.puffPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.9,
        scale: 1,
      });
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.puffInstances.setMatrixAt(i, this._dummy.matrix);
    }

    // Pooled combat tracer bolts (InstancedMesh)
    const boltGeo = new THREE.BoxGeometry(0.16, 0.16, 1.85);
    const boltMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
    this.projectileInstances = new THREE.InstancedMesh(boltGeo, boltMat, 64);
    this.projectileInstances.frustumCulled = false;
    this.scene.add(this.projectileInstances);
    for (let i = 0; i < 64; i++) {
      this.projectilePool.push({
        active: false,
        team: 'blue',
        shooterId: 'p1',
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 2.1,
      });
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.projectileInstances.setMatrixAt(i, this._dummy.matrix);
      this.projectileInstances.setColorAt(i, this._boltColorBlue);
    }
    this.projectileInstances.instanceMatrix.needsUpdate = true;
    if (this.projectileInstances.instanceColor) {
      this.projectileInstances.instanceColor.needsUpdate = true;
    }

    // Cameras
    const aspect = w / h;
    this.p1Cam = new THREE.PerspectiveCamera(56, aspect, 0.12, 2200);
    this.p2Cam = new THREE.PerspectiveCamera(56, aspect, 0.12, 2200);
    this.titleCam = new THREE.PerspectiveCamera(50, aspect, 0.5, 2200);

    this.snapCamerasToGliders();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.titleCam);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  public handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.titleCam.aspect = w / h;
    this.titleCam.updateProjectionMatrix();
  }

  public startSession(mode: GameMode, players: PlayerCount): void {
    this.gameMode = mode;
    this.playerCount = players;
    this.screenState = 'playing';
    this.roundElapsedSec = 0;
    this.roundEnded = false;
    this.blueKills = 0;
    this.redKills = 0;
    this.hitMarkerSec = 0;
    this.fireCooldowns = { p1: 0, p2: 0, wingman: 0, red1: 0, red2: 0 };

    this.windField.reset();
    this.p1Physics.team = 'blue';
    this.p2Physics.team = mode === 'dogfight' ? 'red' : 'blue';
    this.wingmanPhysics.team = 'blue';
    this.red1Physics.team = 'red';
    this.red2Physics.team = 'red';

    this.p1Physics.fullRoundReset(this.p1Assist);
    this.p2Physics.fullRoundReset(this.p2Assist);
    this.wingmanPhysics.fullRoundReset(NPC_ASSIST_CONFIG);
    this.red1Physics.fullRoundReset(NPC_ASSIST_CONFIG);
    this.red2Physics.fullRoundReset(NPC_ASSIST_CONFIG);

    // Apply team liveries in Dogfight, or pilot color choices in soaring modes
    if (mode === 'dogfight') {
      this.p1Visual.setColorScheme(BLUE_LEADER_SCHEME);
      this.p2Visual.setColorScheme(RED_BANDIT_SCHEME);
      this.wingmanVisual.setColorScheme(BLUE_WINGMAN_SCHEME);
      this.red1Visual.setColorScheme(RED_BANDIT_SCHEME);
      this.red2Visual.setColorScheme(RED_BANDIT_SCHEME);
    } else {
      this.p1Visual.setColorScheme(this.p1Scheme);
      this.p2Visual.setColorScheme(this.p2Scheme);
      this.wingmanVisual.setColorScheme(BLUE_WINGMAN_SCHEME);
    }

    this.p1Visual.setDetachedParts([]);
    this.p2Visual.setDetachedParts([]);
    this.wingmanVisual.setDetachedParts([]);
    this.red1Visual.setDetachedParts([]);
    this.red2Visual.setDetachedParts([]);
    this.clearDebris();
    this.clearProjectiles();

    // Position NPC Wingman alongside P1 in visible echelon formation
    this.spawnWingmanNearP1();

    // Position Red Squadron in dogfight airspace over ridge & coastal bay
    if (mode === 'dogfight') {
      this.spawnDogfightFighter(this.red1Physics, 'red', 1);
      this.spawnDogfightFighter(this.red2Physics, 'red', 2);
      if (players === 2) {
        this.spawnDogfightFighter(this.p2Physics, 'red', 1);
      }
    }

    this.syncGliderVisibilities();

    this.inputManager.p1KeyThrottle = 0;
    this.inputManager.p2KeyThrottle = 0;
    this.inputManager.clearHeld();
    this.snapCamerasToGliders();

    this.audioEngine.ensureStarted();
    this.audioEngine.setPaused(false);
    this.emitTelemetryNow();
  }

  private spawnWingmanNearP1(): void {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.p1Physics.quat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.p1Physics.quat);
    const spawnPos = this.p1Physics.pos
      .clone()
      .addScaledVector(right, 5.4)
      .addScaledVector(forward, 2.2);
    spawnPos.y += 1.0;
    const euler = new THREE.Euler().setFromQuaternion(this.p1Physics.quat, 'YXZ');
    this.wingmanPhysics.spawnAt(
      spawnPos,
      euler.y,
      NPC_ASSIST_CONFIG,
      Math.max(13, this.p1Physics.vel.length())
    );
    this.wingmanVisual.setDetachedParts([]);
  }

  private spawnDogfightFighter(body: GliderPhysicsBody, team: TeamId, slot: number): void {
    if (team === 'blue') {
      const heading = (72 * Math.PI) / 180;
      const pos =
        slot === 1
          ? { x: LAUNCH_POS_P1.x, y: LAUNCH_POS_P1.y + 4, z: LAUNCH_POS_P1.z }
          : { x: LAUNCH_POS_P1.x + 10, y: LAUNCH_POS_P1.y + 8, z: LAUNCH_POS_P1.z + 8 };
      body.spawnAt(pos, heading, body === this.p1Physics ? this.p1Assist : NPC_ASSIST_CONFIG, 15.5);
    } else {
      // Red squadron spawns across the coastal ridge facing toward Blue Valley
      const heading = (-108 * Math.PI) / 180;
      const pos =
        slot === 1
          ? { x: -42, y: 88, z: -85 }
          : { x: 18, y: 92, z: -102 };
      body.spawnAt(pos, heading, body === this.p2Physics ? this.p2Assist : NPC_ASSIST_CONFIG, 16.0);
    }
  }

  private syncGliderVisibilities(): void {
    const isDogfight = this.gameMode === 'dogfight';
    const showWingman = isDogfight || this.wingmanEnabled;
    this.p1Visual.root.visible = true;
    this.p1ShadowDisc.visible = true;
    this.p2Visual.root.visible = this.playerCount === 2;
    this.p2ShadowDisc.visible = this.playerCount === 2;
    this.wingmanVisual.root.visible = showWingman;
    this.wingmanShadowDisc.visible = showWingman;
    this.red1Visual.root.visible = isDogfight && this.playerCount === 1;
    this.red1ShadowDisc.visible = isDogfight && this.playerCount === 1;
    this.red2Visual.root.visible = isDogfight;
    this.red2ShadowDisc.visible = isDogfight;
  }

  public setScreenState(state: ScreenState): void {
    this.screenState = state;
    const isPlaying = state === 'playing';
    this.audioEngine.setPaused(!isPlaying);
    if (!isPlaying) {
      this.inputManager.clearHeld();
    }
  }

  public toggleWingman(): boolean {
    this.wingmanEnabled = !this.wingmanEnabled;
    if (this.wingmanEnabled && this.screenState === 'playing') {
      this.spawnWingmanNearP1();
    }
    this.syncGliderVisibilities();
    this.callbacks.onWingmanChanged?.(this.wingmanEnabled);
    return this.wingmanEnabled;
  }

  public respawnPlayer(playerId: PlayerId): void {
    if (playerId === 1) {
      if (this.gameMode === 'dogfight') {
        this.spawnDogfightFighter(this.p1Physics, 'blue', 1);
      } else {
        this.p1Physics.reset(this.p1Assist);
      }
      this.p1Visual.setDetachedParts([]);
      this.inputManager.p1KeyThrottle = 0;
      if (this.wingmanEnabled && this.gameMode !== 'dogfight') {
        this.spawnWingmanNearP1();
      }
    } else {
      if (this.gameMode === 'dogfight') {
        this.spawnDogfightFighter(this.p2Physics, 'red', 1);
      } else {
        this.p2Physics.reset(this.p2Assist);
      }
      this.p2Visual.setDetachedParts([]);
      this.inputManager.p2KeyThrottle = 0;
    }
    this.snapCamerasToGliders();
    this.emitTelemetryNow();
  }

  public cycleCamera(playerId: PlayerId): void {
    const body = playerId === 1 ? this.p1Physics : this.p2Physics;
    const order: CameraMode[] = ['chase', 'pilot', 'fpv'];
    const next = order[(order.indexOf(body.cameraMode) + 1) % order.length];
    body.cameraMode = next;
    this.callbacks.onCameraChanged(playerId, next);
    this.emitTelemetryNow();
  }

  public setCameraMode(playerId: PlayerId, mode: CameraMode): void {
    const body = playerId === 1 ? this.p1Physics : this.p2Physics;
    body.cameraMode = mode;
    this.callbacks.onCameraChanged(playerId, mode);
    this.emitTelemetryNow();
  }

  public setColorScheme(playerId: PlayerId, scheme: GliderColorScheme): void {
    if (playerId === 1) {
      this.p1Scheme = scheme;
      this.p1Visual.setColorScheme(scheme);
    } else {
      this.p2Scheme = scheme;
      this.p2Visual.setColorScheme(scheme);
    }
  }

  public toggleMute(): boolean {
    const next = !this.audioEngine.isMuted();
    this.audioEngine.setMuted(next);
    this.callbacks.onMuteChanged(next);
    return next;
  }

  public setWeather(weatherId: WeatherPresetId): void {
    this.weatherId = weatherId;
    this.callbacks.onWeatherChanged?.(weatherId);
  }

  public cycleWeather(): WeatherPresetId {
    const next = cycleWeatherPreset(this.weatherId);
    this.setWeather(next);
    return next;
  }

  public finishRoundEarly(): void {
    if ((this.gameMode !== 'round' && this.gameMode !== 'dogfight') || this.roundEnded) return;
    this.completeRound();
  }

  private completeRound(): void {
    this.roundEnded = true;
    this.screenState = 'gameover';
    this.audioEngine.setPaused(true);

    const p1T = this.p1Physics.toTelemetry(this.p1Assist);
    const p2T = this.playerCount === 2 ? this.p2Physics.toTelemetry(this.p2Assist) : null;

    const p1Summary: PlayerRoundSummary = {
      playerId: 1 as const,
      team: this.p1Physics.team,
      motorOffSoarSec: this.p1Physics.totalSoarSec,
      peakAltitudeM: this.p1Physics.peakAltitudeM,
      score: Math.round(this.p1Physics.score),
      kills: this.p1Physics.combatKills,
      deaths: this.p1Physics.combatDeaths,
      runwayLandings: this.p1Physics.runwayLandings,
      crashes: this.p1Physics.crashes,
      stamps: p1T.stamps,
    };

    const players: PlayerRoundSummary[] = [p1Summary];
    let winnerId: PlayerId | 'tie' | null = null;

    if (p2T) {
      const p2Summary: PlayerRoundSummary = {
        playerId: 2 as const,
        team: this.p2Physics.team,
        motorOffSoarSec: this.p2Physics.totalSoarSec,
        peakAltitudeM: this.p2Physics.peakAltitudeM,
        score: Math.round(this.p2Physics.score),
        kills: this.p2Physics.combatKills,
        deaths: this.p2Physics.combatDeaths,
        runwayLandings: this.p2Physics.runwayLandings,
        crashes: this.p2Physics.crashes,
        stamps: p2T.stamps,
      };
      players.push(p2Summary);
      if (p1Summary.score > p2Summary.score) winnerId = 1;
      else if (p2Summary.score > p1Summary.score) winnerId = 2;
      else winnerId = 'tie';
    }

    let winningTeam: TeamId | 'tie' | null = null;
    if (this.gameMode === 'dogfight') {
      if (this.blueKills > this.redKills) winningTeam = 'blue';
      else if (this.redKills > this.blueKills) winningTeam = 'red';
      else winningTeam = 'tie';
    }

    this.callbacks.onRoundComplete({
      mode: this.gameMode,
      playerCount: this.playerCount,
      durationSec: this.roundElapsedSec,
      winnerId,
      winningTeam,
      blueKills: this.blueKills,
      redKills: this.redKills,
      players,
    });
  }

  private clearProjectiles(): void {
    for (let i = 0; i < this.projectilePool.length; i++) {
      this.projectilePool[i].active = false;
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.projectileInstances.setMatrixAt(i, this._dummy.matrix);
    }
    this.projectileInstances.instanceMatrix.needsUpdate = true;
  }

  private spawnProjectile(
    shooter: GliderPhysicsBody,
    shooterId: 'p1' | 'p2' | 'wingman' | 'red1' | 'red2',
    isPlayer: boolean
  ): void {
    if (this.fireCooldowns[shooterId] > 0 || shooter.crashed) return;
    this.fireCooldowns[shooterId] = isPlayer ? 0.2 : 0.44;

    const bolt = this.projectilePool[this.projectileCursor];
    this.projectileCursor = (this.projectileCursor + 1) % this.projectilePool.length;

    this._v1.set(0, 0, -1).applyQuaternion(shooter.quat);
    bolt.active = true;
    bolt.team = shooter.team;
    bolt.shooterId = shooterId;
    bolt.age = 0;
    bolt.maxAge = 2.0;
    bolt.pos.copy(shooter.pos).addScaledVector(this._v1, 1.35);
    bolt.vel.copy(this._v1).multiplyScalar(108).add(shooter.vel);

    if (isPlayer) {
      this.audioEngine.playBlasterPew(shooter.team === 'red');
    }
  }

  private spawnImpactSparks(pos: THREE.Vector3, count: number): void {
    for (let k = 0; k < count; k++) {
      const p = this.puffPool[this.puffCursor];
      this.puffCursor = (this.puffCursor + 1) % this.puffPool.length;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.45 + Math.random() * 0.25;
      p.scale = 0.45 + Math.random() * 0.55;
      p.pos.copy(pos);
      p.vel.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6 + 2, (Math.random() - 0.5) * 8);
    }
  }

  private updateProjectiles(dt: number): void {
    const targets: Array<{
      id: 'p1' | 'p2' | 'wingman' | 'red1' | 'red2';
      body: GliderPhysicsBody;
      visual: GliderVisualRig;
      scheme: GliderColorScheme;
    }> = [
      { id: 'p1', body: this.p1Physics, visual: this.p1Visual, scheme: BLUE_LEADER_SCHEME },
      { id: 'wingman', body: this.wingmanPhysics, visual: this.wingmanVisual, scheme: BLUE_WINGMAN_SCHEME },
      { id: 'red2', body: this.red2Physics, visual: this.red2Visual, scheme: RED_BANDIT_SCHEME },
    ];
    if (this.playerCount === 2) {
      targets.push({ id: 'p2', body: this.p2Physics, visual: this.p2Visual, scheme: RED_BANDIT_SCHEME });
    } else {
      targets.push({ id: 'red1', body: this.red1Physics, visual: this.red1Visual, scheme: RED_BANDIT_SCHEME });
    }

    const shooterLookup: Record<'p1' | 'p2' | 'wingman' | 'red1' | 'red2', GliderPhysicsBody> = {
      p1: this.p1Physics,
      p2: this.p2Physics,
      wingman: this.wingmanPhysics,
      red1: this.red1Physics,
      red2: this.red2Physics,
    };

    let anyMatrixChange = false;
    for (let i = 0; i < this.projectilePool.length; i++) {
      const b = this.projectilePool[i];
      if (!b.active) continue;
      anyMatrixChange = true;
      b.age += dt;
      if (b.age >= b.maxAge) {
        b.active = false;
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.projectileInstances.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      // Advance bolt
      this._v1.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);

      // Terrain collision
      if (b.pos.y <= terrainHeightAt(b.pos.x, b.pos.z)) {
        b.active = false;
        this.spawnImpactSparks(b.pos, 4);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.projectileInstances.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      // Check opposing team hit
      let hitTarget: (typeof targets)[number] | null = null;
      for (const t of targets) {
        if (t.body.team === b.team || t.body.crashed) continue;
        // Midpoint + endpoint check along step
        const dEnd = b.pos.distanceToSquared(t.body.pos);
        this._v2.copy(this._v1).lerp(b.pos, 0.5);
        const dMid = this._v2.distanceToSquared(t.body.pos);
        if (Math.min(dEnd, dMid) <= 2.8 * 2.8) {
          hitTarget = t;
          break;
        }
      }

      if (hitTarget) {
        b.active = false;
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.projectileInstances.setMatrixAt(i, this._dummy.matrix);

        hitTarget.body.combatHp = Math.max(0, hitTarget.body.combatHp - 25);
        this.spawnImpactSparks(hitTarget.body.pos, 7);

        const shooterBody = shooterLookup[b.shooterId];
        const shooterIsPlayer = b.shooterId === 'p1' || b.shooterId === 'p2';
        if (shooterIsPlayer) {
          this.hitMarkerSec = 0.25;
          shooterBody.score += 25;
        }

        const downed = hitTarget.body.combatHp <= 0;
        if (shooterIsPlayer || hitTarget.id === 'p1' || hitTarget.id === 'p2') {
          this.audioEngine.playHitPop(downed);
        }

        if (downed) {
          hitTarget.body.triggerCombatDown(2.5);
          hitTarget.visual.setDetachedParts(hitTarget.body.detachedParts);
          this.spawnCrashEffects(hitTarget.body, hitTarget.scheme);
          shooterBody.combatKills += 1;
          shooterBody.score += 150;
          if (b.team === 'blue') this.blueKills += 1;
          else this.redKills += 1;

          if (this.blueKills >= DOGFIGHT_TARGET_KILLS || this.redKills >= DOGFIGHT_TARGET_KILLS) {
            this.completeRound();
            return;
          }
        }
        continue;
      }

      // Update instance transform + team color
      this._v2.copy(b.vel).normalize();
      this._boltQuat.setFromUnitVectors(this._zForward, this._v2);
      this._dummy.position.copy(b.pos);
      this._dummy.quaternion.copy(this._boltQuat);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this.projectileInstances.setMatrixAt(i, this._dummy.matrix);
      this.projectileInstances.setColorAt(i, b.team === 'blue' ? this._boltColorBlue : this._boltColorRed);
    }

    if (anyMatrixChange) {
      this.projectileInstances.instanceMatrix.needsUpdate = true;
      if (this.projectileInstances.instanceColor) {
        this.projectileInstances.instanceColor.needsUpdate = true;
      }
    }
  }

  private snapCamerasToGliders(): void {
    this._v1.set(0, 0, -1).applyQuaternion(this.p1Physics.quat);
    this.cam1Pos.copy(this.p1Physics.pos).addScaledVector(this._v1, -4.6).add(new THREE.Vector3(0, 1.35, 0));
    this.cam1Target.copy(this.p1Physics.pos).addScaledVector(this._v1, 5.0);

    this._v1.set(0, 0, -1).applyQuaternion(this.p2Physics.quat);
    this.cam2Pos.copy(this.p2Physics.pos).addScaledVector(this._v1, -4.6).add(new THREE.Vector3(0, 1.35, 0));
    this.cam2Target.copy(this.p2Physics.pos).addScaledVector(this._v1, 5.0);
  }

  private clearDebris(): void {
    for (const d of this.debrisPool) {
      d.active = false;
      d.mesh.visible = false;
    }
    for (let i = 0; i < this.puffPool.length; i++) {
      this.puffPool[i].active = false;
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.puffInstances.setMatrixAt(i, this._dummy.matrix);
    }
    this.puffInstances.instanceMatrix.needsUpdate = true;
  }

  private spawnCrashEffects(body: GliderPhysicsBody, scheme: GliderColorScheme): void {
    this.audioEngine.playImpactCrunch();

    for (const ev of body.pendingDebris) {
      const slot = this.debrisPool.find((d) => !d.active);
      if (slot) {
        slot.active = true;
        slot.life = 4.5;
        slot.mesh.visible = true;
        slot.mesh.position.set(ev.worldPos.x, ev.worldPos.y, ev.worldPos.z);
        slot.vel.set(ev.worldVel.x, ev.worldVel.y, ev.worldVel.z);
        slot.angVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
        const mat = slot.mesh.material as THREE.MeshStandardMaterial;
        mat.color.set(ev.part === 'prop' ? '#1E293B' : ev.part === 'tail' ? scheme.accent : scheme.primary);
        if (ev.part === 'prop') slot.mesh.scale.set(0.35, 0.5, 0.3);
        else if (ev.part === 'tail') slot.mesh.scale.set(0.7, 0.8, 0.8);
        else slot.mesh.scale.set(1.15, 0.9, 1.0);
      }
    }
    body.pendingDebris = [];

    // Burst 14 puff particles
    for (let k = 0; k < 14; k++) {
      const p = this.puffPool[this.puffCursor];
      this.puffCursor = (this.puffCursor + 1) % this.puffPool.length;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.65 + Math.random() * 0.45;
      p.scale = 0.6 + Math.random() * 0.8;
      p.pos.copy(body.pos).add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.3, (Math.random() - 0.5) * 1.4));
      p.vel.set((Math.random() - 0.5) * 4.5, 1.5 + Math.random() * 3.5, (Math.random() - 0.5) * 4.5);
    }
  }

  private updateDebrisAndPuffs(dt: number): void {
    for (const d of this.debrisPool) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vel.y -= 9.81 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;
      const gy = terrainHeightAt(d.mesh.position.x, d.mesh.position.z) + 0.08;
      if (d.mesh.position.y <= gy) {
        d.mesh.position.y = gy;
        d.vel.multiplyScalar(0.5);
        d.vel.y = Math.abs(d.vel.y) * 0.25;
        d.angVel.multiplyScalar(0.6);
      }
    }

    let anyPuff = false;
    for (let i = 0; i < this.puffPool.length; i++) {
      const p = this.puffPool[i];
      if (!p.active) continue;
      anyPuff = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.puffInstances.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.95);
      const t = p.age / p.maxAge;
      const s = p.scale * (1 + t * 1.6) * (1 - t);
      this._dummy.position.copy(p.pos);
      this._dummy.scale.setScalar(Math.max(0.001, s));
      this._dummy.updateMatrix();
      this.puffInstances.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyPuff) {
      this.puffInstances.instanceMatrix.needsUpdate = true;
    }
  }

  private evaluatePlayerStamps(body: GliderPhysicsBody, assist: PlayerAssistConfig): void {
    const t = body.toTelemetry(assist);
    const newlyMatched = evaluateStamps(t, body.flightDurationSec);
    for (const stampId of newlyMatched) {
      if (!body.stamps.has(stampId)) {
        body.stamps.add(stampId);
        this.persistedStamps.add(stampId);
        savePersistedStamps(Array.from(this.persistedStamps));
        this.audioEngine.playStampChime();
        this.callbacks.onStampEarned(body.playerId, stampId);
      }
    }
  }

  private updateCameraForPlayer(
    cam: THREE.PerspectiveCamera,
    camPosState: THREE.Vector3,
    camTargetState: THREE.Vector3,
    body: GliderPhysicsBody,
    aspect: number,
    dt: number,
    playerOffsetX: number
  ): void {
    cam.aspect = aspect;

    if (body.cameraMode === 'fpv') {
      const visual = body.playerId === 1 ? this.p1Visual : this.p2Visual;
      const headRot = visual.cockpit.headRotation;

      if (cam.near !== 0.04) {
        cam.near = 0.04;
        cam.fov = 74;
        cam.updateProjectionMatrix();
      }

      // Pilot eye-level position inside the cockpit tub
      // Fuselage center at body.pos. Pilot seat at z = -0.21, eye at y = 0.106, z = -0.205
      this._v1.set(0, 0.106, -0.205).applyQuaternion(body.quat).add(body.pos);

      // Anticipatory look direction incorporating head-tracking yaw, pitch, and roll
      this._headEuler.set(
        headRot.pitch * 0.42,
        headRot.yaw * 0.65,
        headRot.roll * 0.35,
        'YXZ'
      );
      this._headQuat.setFromEuler(this._headEuler);
      this._lookDir.set(0, 0.02, -28).applyQuaternion(this._headQuat).applyQuaternion(body.quat);
      this._v2.copy(this._v1).add(this._lookDir);

      this._v3.set(0, 1, 0).applyQuaternion(this._headQuat).applyQuaternion(body.quat);

      cam.position.copy(this._v1);
      cam.up.copy(this._v3);
      cam.lookAt(this._v2);
      return;
    }

    if (cam.near !== 0.12) {
      cam.near = 0.12;
      cam.updateProjectionMatrix();
    }

    cam.up.set(0, 1, 0);

    if (body.cameraMode === 'pilot') {
      // Ground-level Pilot-Eye cam from Pilot Box with auto-zoom tracking
      cam.position.set(PILOT_BOX_POS.x + playerOffsetX, PILOT_BOX_POS.y + 1.8, PILOT_BOX_POS.z);
      const dist = cam.position.distanceTo(body.pos);
      const targetFov = THREE.MathUtils.clamp(2100 / Math.max(25, dist), 13, 54);
      cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-8 * dt));
      cam.updateProjectionMatrix();
      camTargetState.lerp(body.pos, 1 - Math.exp(-14 * dt));
      cam.lookAt(camTargetState);
      return;
    }

    // Default: Chase Cam
    cam.fov = 56;
    cam.updateProjectionMatrix();

    // Forward vector projected slightly gently so chase cam doesn't whip upside-down on steep banks
    this._v1.set(0, 0, -1).applyQuaternion(body.quat);
    const desiredPos = this._v2
      .copy(body.pos)
      .addScaledVector(this._v1, -4.6)
      .add(this._v3.set(0, 1.35, 0));

    // Keep chase camera clear of terrain
    const groundAtCam = terrainHeightAt(desiredPos.x, desiredPos.z) + 1.0;
    if (desiredPos.y < groundAtCam) desiredPos.y = groundAtCam;

    const posAlpha = 1 - Math.exp(-9.5 * dt);
    const targetAlpha = 1 - Math.exp(-14 * dt);
    camPosState.lerp(desiredPos, posAlpha);

    this._v3.copy(body.pos).addScaledVector(this._v1, 5.5);
    camTargetState.lerp(this._v3, targetAlpha);

    cam.position.copy(camPosState);
    cam.lookAt(camTargetState);
  }

  private updateShadowDisc(disc: THREE.Mesh, body: GliderPhysicsBody): void {
    const gy = terrainHeightAt(body.pos.x, body.pos.z);
    const agl = Math.max(0, body.pos.y - gy);
    disc.position.set(body.pos.x, gy + 0.06, body.pos.z);
    const scale = 0.8 + Math.min(2.4, agl * 0.035);
    disc.scale.setScalar(scale);
    const mat = disc.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.max(0.05, 0.34 * Math.exp(-agl / 32));
  }

  private projectTargetBlip(
    id: string,
    label: string,
    body: GliderPhysicsBody,
    cam: THREE.PerspectiveCamera,
    observerPos: THREE.Vector3,
    isEnemy: boolean,
    viewport: 1 | 2
  ): RadarBlip {
    this._projVec.copy(body.pos).project(cam);
    const inFront = this._projVec.z < 1;
    let sx = inFront ? this._projVec.x : -this._projVec.x;
    let sy = inFront ? this._projVec.y : -this._projVec.y;
    sx = Math.max(-0.91, Math.min(0.91, sx));
    sy = Math.max(-0.86, Math.min(0.86, sy));
    return {
      id,
      label,
      team: body.team,
      hp: Math.round(body.combatHp),
      maxHp: body.maxCombatHp,
      distanceM: Math.round(observerPos.distanceTo(body.pos)),
      screenX: sx,
      screenY: sy,
      inFront,
      isEnemy,
      viewport,
    };
  }

  private buildDogfightState(): DogfightHudState | null {
    if (this.gameMode !== 'dogfight') return null;

    const blips: RadarBlip[] = [];
    // P1 viewport blips
    if (!this.wingmanPhysics.crashed) {
      blips.push(
        this.projectTargetBlip('blue2', 'Blue Wingman', this.wingmanPhysics, this.p1Cam, this.p1Physics.pos, false, 1)
      );
    }
    if (this.playerCount === 1 && !this.red1Physics.crashed) {
      blips.push(
        this.projectTargetBlip('red1', 'Red 1', this.red1Physics, this.p1Cam, this.p1Physics.pos, true, 1)
      );
    }
    if (this.playerCount === 2 && !this.p2Physics.crashed) {
      blips.push(
        this.projectTargetBlip('p2red', 'Red Leader (P2)', this.p2Physics, this.p1Cam, this.p1Physics.pos, true, 1)
      );
    }
    if (!this.red2Physics.crashed) {
      blips.push(
        this.projectTargetBlip('red2', 'Red 2', this.red2Physics, this.p1Cam, this.p1Physics.pos, true, 1)
      );
    }

    // P2 viewport blips in 2P Dogfight (P2 is Red Leader)
    if (this.playerCount === 2) {
      if (!this.p1Physics.crashed) {
        blips.push(
          this.projectTargetBlip('p1blue', 'Blue Leader (P1)', this.p1Physics, this.p2Cam, this.p2Physics.pos, true, 2)
        );
      }
      if (!this.wingmanPhysics.crashed) {
        blips.push(
          this.projectTargetBlip('blue2-p2', 'Blue 2', this.wingmanPhysics, this.p2Cam, this.p2Physics.pos, true, 2)
        );
      }
      if (!this.red2Physics.crashed) {
        blips.push(
          this.projectTargetBlip('red2-p2', 'Red Wingman', this.red2Physics, this.p2Cam, this.p2Physics.pos, false, 2)
        );
      }
    }

    return {
      blueKills: this.blueKills,
      redKills: this.redKills,
      targetKills: DOGFIGHT_TARGET_KILLS,
      p1Hp: Math.round(this.p1Physics.combatHp),
      p2Hp: Math.round(this.p2Physics.combatHp),
      p1Kills: this.p1Physics.combatKills,
      p2Kills: this.p2Physics.combatKills,
      hitMarkerSec: this.hitMarkerSec,
      blips,
    };
  }

  private emitTelemetryNow(): void {
    const p1T = this.p1Physics.toTelemetry(this.p1Assist);
    const p2T = this.playerCount === 2 ? this.p2Physics.toTelemetry(this.p2Assist) : null;
    const remaining =
      this.gameMode === 'round' || this.gameMode === 'dogfight'
        ? Math.max(0, ROUND_DURATION_SEC - this.roundElapsedSec)
        : 0;
    this.callbacks.onTelemetry(p1T, p2T, remaining, this.buildDogfightState());
  }

  private updateAtmosphere(dt: number) {
    const weather = getWeatherPreset(this.weatherId);
    const alpha = Math.min(1, 1 - Math.exp(-5.0 * dt));

    this._targetColor.set(weather.skyColor);
    this._skyColor.lerp(this._targetColor, alpha);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this._skyColor);
    }

    if (this.scene.fog instanceof THREE.FogExp2) {
      this._targetColor.set(weather.fogColor);
      this._fogColor.lerp(this._targetColor, alpha);
      this.scene.fog.color.copy(this._fogColor);
      this.scene.fog.density += (weather.fogDensity - this.scene.fog.density) * alpha;
    }

    this._targetColor.set(weather.hemiSkyColor);
    this._hemiSkyColor.lerp(this._targetColor, alpha);
    this.hemiLight.color.copy(this._hemiSkyColor);

    this._targetColor.set(weather.hemiGroundColor);
    this._hemiGroundColor.lerp(this._targetColor, alpha);
    this.hemiLight.groundColor.copy(this._hemiGroundColor);
    this.hemiLight.intensity += (weather.hemiIntensity - this.hemiLight.intensity) * alpha;

    this._targetColor.set(weather.sunColor);
    this._sunColor.lerp(this._targetColor, alpha);
    this.sunLight.color.copy(this._sunColor);
    this.sunLight.intensity += (weather.sunIntensity - this.sunLight.intensity) * alpha;

    this._targetSunOffset.set(weather.sunOffset.x, weather.sunOffset.y, weather.sunOffset.z);
    this._sunOffset.lerp(this._targetSunOffset, alpha);

    this.renderer.toneMappingExposure +=
      (weather.exposure - this.renderer.toneMappingExposure) * alpha;

    return weather;
  }

  private stepSimulation(dt: number): void {
    this.simClockSec += dt;
    const weather = this.updateAtmosphere(dt);
    const effectiveTuning: AeroTuningConfig = {
      ...this.aeroTuning,
      thermalStrength: this.aeroTuning.thermalStrength * weather.thermalMultiplier,
    };

    this.windField.step(dt, effectiveTuning);
    this.envRig.update(dt, this.simClockSec, this.windField, effectiveTuning, weather);

    if (this.screenState === 'title') {
      this.wingmanVisual.root.visible = false;
      this.wingmanShadowDisc.visible = false;
      this.red1Visual.root.visible = false;
      this.red1ShadowDisc.visible = false;
      this.red2Visual.root.visible = false;
      this.red2ShadowDisc.visible = false;

      this.sunLight.target.position.set(-12, 20, -18);
      this.sunLight.position.set(
        -12 + this._sunOffset.x,
        20 + this._sunOffset.y,
        -18 + this._sunOffset.z
      );
      // Scenic diorama hero vista framing both soaring gliders, coastal ridge, runway, hangars & ocean bay
      const t = this.simClockSec * 0.14;
      const tourX = 52 + Math.sin(t) * 28;
      const tourZ = 98 + Math.cos(t) * 22;
      const tourY = Math.max(terrainHeightAt(tourX, tourZ) + 26, 62 + Math.sin(t * 1.4) * 5);
      this.titleCam.position.set(tourX, tourY, tourZ);
      this.titleCam.lookAt(-12, 32, -18);

      // Show both gliders gliding in graceful soaring arcs over the ridge crest in the right/center sky
      const r1 = this.simClockSec * 0.36 + 0.4;
      this.p1Visual.root.position.set(Math.cos(r1) * 26 - 4, 62 + Math.sin(r1 * 2) * 3, -18 + Math.sin(r1) * 14);
      this.p1Visual.root.rotation.set(0.03, -r1, 0.28);
      this.p1Visual.updateAnimation(true, 0, 0.1, 0, 0, dt);
      this.updateShadowDisc(this.p1ShadowDisc, this.p1Physics);
      this.p1ShadowDisc.visible = false;

      this.p2Visual.root.visible = true;
      const r2 = r1 + 2.5;
      this.p2Visual.root.position.set(Math.cos(r2) * 32 + 6, 66 + Math.sin(r2 * 2) * 3, -14 + Math.sin(r2) * 16);
      this.p2Visual.root.rotation.set(0.03, -r2, 0.25);
      this.p2Visual.updateAnimation(true, 0, 0.1, 0, 0, dt);
      this.p2ShadowDisc.visible = false;
      return;
    }

    if (this.screenState !== 'playing') {
      return;
    }

    // Cooldowns
    this.hitMarkerSec = Math.max(0, this.hitMarkerSec - dt);
    (Object.keys(this.fireCooldowns) as Array<keyof typeof this.fireCooldowns>).forEach((k) => {
      this.fireCooldowns[k] = Math.max(0, this.fireCooldowns[k] - dt);
    });

    const sampled = this.inputManager.sampleInputs(dt, this.playerCount);

    // P1 physics
    this.p1Physics.stepFrame(dt, sampled.p1, this.windField, effectiveTuning, this.p1Assist);
    if (this.p1Physics.justCrashed) {
      this.p1Physics.justCrashed = false;
      this.p1Visual.setDetachedParts(this.p1Physics.detachedParts);
      this.spawnCrashEffects(this.p1Physics, this.gameMode === 'dogfight' ? BLUE_LEADER_SCHEME : this.p1Scheme);
    }

    if (this.gameMode === 'dogfight' && sampled.p1.fire) {
      this.spawnProjectile(this.p1Physics, 'p1', true);
    }

    // Auto-respawn P1 in Round & Dogfight modes
    if (this.gameMode === 'round' || this.gameMode === 'dogfight') {
      if (this.p1Physics.crashed && this.p1Physics.respawnTimerSec <= 0) {
        this.respawnPlayer(1);
      } else if (this.gameMode === 'round' && this.p1Physics.landedSafely && this.p1Physics.batteryMahRemaining <= 10) {
        this.respawnPlayer(1);
      }
    }

    this.evaluatePlayerStamps(this.p1Physics, this.p1Assist);
    this.p1Visual.root.position.copy(this.p1Physics.pos);
    this.p1Visual.root.quaternion.copy(this.p1Physics.quat);
    const p1G = Math.max(0.3, Math.min(3.5, 1.0 - (this.p1Physics.angVel.x * this.p1Physics.lastAirspeedMs) / 12.0));
    this.p1Visual.updateAnimation(
      this.p1Physics.propFolded,
      this.p1Physics.propAngleRad,
      sampled.p1.roll,
      sampled.p1.pitch,
      sampled.p1.yaw,
      dt,
      this.p1Physics.angVel,
      p1G
    );
    this.updateShadowDisc(this.p1ShadowDisc, this.p1Physics);

    // P2 physics (2P split-screen)
    let p2AudioState: { climbMs: number; airspeedMs: number; throttle: number; crashed: boolean } | undefined;
    if (this.playerCount === 2) {
      this.p2Physics.stepFrame(dt, sampled.p2, this.windField, effectiveTuning, this.p2Assist);
      if (this.p2Physics.justCrashed) {
        this.p2Physics.justCrashed = false;
        this.p2Visual.setDetachedParts(this.p2Physics.detachedParts);
        this.spawnCrashEffects(this.p2Physics, this.gameMode === 'dogfight' ? RED_BANDIT_SCHEME : this.p2Scheme);
      }
      if (this.gameMode === 'dogfight' && sampled.p2.fire) {
        this.spawnProjectile(this.p2Physics, 'p2', true);
      }
      if (this.gameMode === 'round' || this.gameMode === 'dogfight') {
        if (this.p2Physics.crashed && this.p2Physics.respawnTimerSec <= 0) {
          this.respawnPlayer(2);
        } else if (this.gameMode === 'round' && this.p2Physics.landedSafely && this.p2Physics.batteryMahRemaining <= 10) {
          this.respawnPlayer(2);
        }
      }

      this.evaluatePlayerStamps(this.p2Physics, this.p2Assist);
      this.p2Visual.root.position.copy(this.p2Physics.pos);
      this.p2Visual.root.quaternion.copy(this.p2Physics.quat);
      const p2G = Math.max(0.3, Math.min(3.5, 1.0 - (this.p2Physics.angVel.x * this.p2Physics.lastAirspeedMs) / 12.0));
      this.p2Visual.updateAnimation(
        this.p2Physics.propFolded,
        this.p2Physics.propAngleRad,
        sampled.p2.roll,
        sampled.p2.pitch,
        sampled.p2.yaw,
        dt,
        this.p2Physics.angVel,
        p2G
      );
      this.updateShadowDisc(this.p2ShadowDisc, this.p2Physics);

      p2AudioState = {
        climbMs: this.p2Physics.lastClimbRateMs,
        airspeedMs: this.p2Physics.lastAirspeedMs,
        throttle: this.p2Physics.throttle,
        crashed: this.p2Physics.crashed,
      };
    }

    // NPC Wingman & Dogfight Red Squadron AI
    const isDogfight = this.gameMode === 'dogfight';
    if (isDogfight || this.wingmanEnabled) {
      let wingInputs: ControlInputs;
      if (isDogfight) {
        const enemyA = this.playerCount === 2 ? this.p2Physics : this.red1Physics;
        const enemyB = this.red2Physics;
        const target =
          !enemyA.crashed &&
          (enemyB.crashed || this.wingmanPhysics.pos.distanceToSquared(enemyA.pos) <= this.wingmanPhysics.pos.distanceToSquared(enemyB.pos))
            ? enemyA
            : !enemyB.crashed
              ? enemyB
              : null;
        wingInputs = computeDogfightAiInputs(
          this.wingmanPhysics,
          target,
          { x: -10, y: 40, z: -30 },
          this.simClockSec,
          0
        );
      } else {
        wingInputs = computeWingmanInputs(this.wingmanPhysics, this.p1Physics, {
          right: 5.4,
          up: 1.0,
          forward: 2.2,
        });
      }

      this.wingmanPhysics.stepFrame(dt, wingInputs, this.windField, effectiveTuning, NPC_ASSIST_CONFIG);
      if (this.wingmanPhysics.justCrashed) {
        this.wingmanPhysics.justCrashed = false;
        this.wingmanVisual.setDetachedParts(this.wingmanPhysics.detachedParts);
        this.spawnCrashEffects(this.wingmanPhysics, BLUE_WINGMAN_SCHEME);
      }
      if (isDogfight && wingInputs.fire) {
        this.spawnProjectile(this.wingmanPhysics, 'wingman', false);
      }
      if (this.wingmanPhysics.crashed && this.wingmanPhysics.respawnTimerSec <= 0) {
        if (isDogfight) {
          this.spawnDogfightFighter(this.wingmanPhysics, 'blue', 2);
          this.wingmanVisual.setDetachedParts([]);
        } else {
          this.spawnWingmanNearP1();
        }
      } else if (!isDogfight && this.wingmanPhysics.pos.distanceTo(this.p1Physics.pos) > 220) {
        this.spawnWingmanNearP1();
      }

      this.wingmanVisual.root.position.copy(this.wingmanPhysics.pos);
      this.wingmanVisual.root.quaternion.copy(this.wingmanPhysics.quat);
      const wingG = Math.max(0.3, Math.min(3.5, 1.0 - (this.wingmanPhysics.angVel.x * this.wingmanPhysics.lastAirspeedMs) / 12.0));
      this.wingmanVisual.updateAnimation(
        this.wingmanPhysics.propFolded,
        this.wingmanPhysics.propAngleRad,
        wingInputs.roll,
        wingInputs.pitch,
        wingInputs.yaw,
        dt,
        this.wingmanPhysics.angVel,
        wingG
      );
      this.updateShadowDisc(this.wingmanShadowDisc, this.wingmanPhysics);
    }

    if (isDogfight) {
      const pickBlueTarget = (seeker: GliderPhysicsBody): GliderPhysicsBody | null => {
        const a = this.p1Physics;
        const b = this.wingmanPhysics;
        if (a.crashed && b.crashed) return null;
        if (a.crashed) return b;
        if (b.crashed) return a;
        return seeker.pos.distanceToSquared(a.pos) <= seeker.pos.distanceToSquared(b.pos) ? a : b;
      };

      if (this.playerCount === 1) {
        const r1Target = pickBlueTarget(this.red1Physics);
        const r1In = computeDogfightAiInputs(
          this.red1Physics,
          r1Target,
          { x: -12, y: 45, z: -45 },
          this.simClockSec,
          1.3
        );
        this.red1Physics.stepFrame(dt, r1In, this.windField, effectiveTuning, NPC_ASSIST_CONFIG);
        if (this.red1Physics.justCrashed) {
          this.red1Physics.justCrashed = false;
          this.red1Visual.setDetachedParts(this.red1Physics.detachedParts);
          this.spawnCrashEffects(this.red1Physics, RED_BANDIT_SCHEME);
        }
        if (r1In.fire) this.spawnProjectile(this.red1Physics, 'red1', false);
        if (this.red1Physics.crashed && this.red1Physics.respawnTimerSec <= 0) {
          this.spawnDogfightFighter(this.red1Physics, 'red', 1);
          this.red1Visual.setDetachedParts([]);
        }
        this.red1Visual.root.position.copy(this.red1Physics.pos);
        this.red1Visual.root.quaternion.copy(this.red1Physics.quat);
        const r1G = Math.max(0.3, Math.min(3.5, 1.0 - (this.red1Physics.angVel.x * this.red1Physics.lastAirspeedMs) / 12.0));
        this.red1Visual.updateAnimation(
          this.red1Physics.propFolded,
          this.red1Physics.propAngleRad,
          r1In.roll,
          r1In.pitch,
          r1In.yaw,
          dt,
          this.red1Physics.angVel,
          r1G
        );
        this.updateShadowDisc(this.red1ShadowDisc, this.red1Physics);
      }

      const r2Target = pickBlueTarget(this.red2Physics);
      const r2In = computeDogfightAiInputs(
        this.red2Physics,
        r2Target,
        { x: -12, y: 45, z: -45 },
        this.simClockSec,
        2.7
      );
      this.red2Physics.stepFrame(dt, r2In, this.windField, effectiveTuning, NPC_ASSIST_CONFIG);
      if (this.red2Physics.justCrashed) {
        this.red2Physics.justCrashed = false;
        this.red2Visual.setDetachedParts(this.red2Physics.detachedParts);
        this.spawnCrashEffects(this.red2Physics, RED_BANDIT_SCHEME);
      }
      if (r2In.fire) this.spawnProjectile(this.red2Physics, 'red2', false);
      if (this.red2Physics.crashed && this.red2Physics.respawnTimerSec <= 0) {
        this.spawnDogfightFighter(this.red2Physics, 'red', 2);
        this.red2Visual.setDetachedParts([]);
      }
      this.red2Visual.root.position.copy(this.red2Physics.pos);
      this.red2Visual.root.quaternion.copy(this.red2Physics.quat);
      const r2G = Math.max(0.3, Math.min(3.5, 1.0 - (this.red2Physics.angVel.x * this.red2Physics.lastAirspeedMs) / 12.0));
      this.red2Visual.updateAnimation(
        this.red2Physics.propFolded,
        this.red2Physics.propAngleRad,
        r2In.roll,
        r2In.pitch,
        r2In.yaw,
        dt,
        this.red2Physics.angVel,
        r2G
      );
      this.updateShadowDisc(this.red2ShadowDisc, this.red2Physics);

      this.updateProjectiles(dt);
    }

    this.updateDebrisAndPuffs(dt);

    // Update Web Audio variometer
    this.audioEngine.update(
      dt,
      this.playerCount,
      {
        climbMs: this.p1Physics.lastClimbRateMs,
        airspeedMs: this.p1Physics.lastAirspeedMs,
        throttle: this.p1Physics.throttle,
        crashed: this.p1Physics.crashed,
      },
      p2AudioState
    );

    // Keep sun direction & shadow frustum anchored around active glider(s)
    this.sunLight.target.position.set(this.p1Physics.pos.x, 20, this.p1Physics.pos.z);
    this.sunLight.position.set(
      this.p1Physics.pos.x + this._sunOffset.x,
      20 + this._sunOffset.y,
      this.p1Physics.pos.z + this._sunOffset.z
    );

    // Round & Dogfight Mode timer
    if ((this.gameMode === 'round' || this.gameMode === 'dogfight') && !this.roundEnded) {
      this.roundElapsedSec += dt;
      if (this.roundElapsedSec >= ROUND_DURATION_SEC) {
        this.completeRound();
      }
    }

    // Throttled HUD telemetry (~12 Hz)
    this.telemetryAccumSec += dt;
    if (this.telemetryAccumSec >= 0.08) {
      this.telemetryAccumSec = 0;
      this.emitTelemetryNow();
    }
  }

  private renderScene(dt: number): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    if (this.screenState === 'title') {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, this.titleCam);
      return;
    }

    if (this.playerCount === 1) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.updateCameraForPlayer(this.p1Cam, this.cam1Pos, this.cam1Target, this.p1Physics, w / h, dt, 0);
      const isFpv = this.p1Physics.cameraMode === 'fpv';
      this.p1Visual.setFpvMode(isFpv);
      this.p1Visual.root.visible = true;
      this.renderer.render(this.scene, this.p1Cam);
      this.p1Visual.setFpvMode(false);
    } else {
      // Side-by-side 2P split-screen
      const halfW = Math.floor(w / 2);
      const rightW = w - halfW;
      this.renderer.setScissorTest(true);

      // Left viewport: Player 1
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.updateCameraForPlayer(this.p1Cam, this.cam1Pos, this.cam1Target, this.p1Physics, halfW / h, dt, -1.2);
      this.p1Visual.setFpvMode(this.p1Physics.cameraMode === 'fpv');
      this.p2Visual.setFpvMode(false);
      this.p1Visual.root.visible = true;
      this.p2Visual.root.visible = true;
      this.renderer.render(this.scene, this.p1Cam);

      // Right viewport: Player 2
      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      this.updateCameraForPlayer(this.p2Cam, this.cam2Pos, this.cam2Target, this.p2Physics, rightW / h, dt, 1.2);
      this.p1Visual.setFpvMode(false);
      this.p2Visual.setFpvMode(this.p2Physics.cameraMode === 'fpv');
      this.p1Visual.root.visible = true;
      this.p2Visual.root.visible = true;
      this.renderer.render(this.scene, this.p2Cam);

      this.p1Visual.setFpvMode(false);
      this.p2Visual.setFpvMode(false);
      this.p1Visual.root.visible = true;
      this.p2Visual.root.visible = true;
      this.renderer.setScissorTest(false);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    this.lastTimeMs = performance.now();
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = Math.min((now - this.lastTimeMs) / 1000, 0.05);
      this.lastTimeMs = now;

      this.stepSimulation(rawDt);
      this.renderScene(rawDt);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.detachInputs?.();
    this.resizeObserver?.disconnect();
    this.audioEngine.dispose();
    this.envRig.dispose();
    this.p1Visual.dispose();
    this.p2Visual.dispose();
    this.wingmanVisual.dispose();
    this.red1Visual.dispose();
    this.red2Visual.dispose();
    this.projectileInstances.geometry.dispose();
    (this.projectileInstances.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
