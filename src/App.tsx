import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AeroTuningConfig,
  ChallengeStampId,
  DogfightHudState,
  GameMode,
  GLIDER_COLOR_SWATCHES,
  GliderColorScheme,
  GliderTelemetry,
  PlayerAssistConfig,
  PlayerCount,
  PlayerId,
  RoundResult,
  ScreenState,
  WeatherPresetId,
} from './sim/types';
import { DEFAULT_ASSIST_P1, DEFAULT_ASSIST_P2 } from './sim/aerodynamics';
import { DEFAULT_AERO_TUNING } from './sim/windField';
import { loadPersistedStamps } from './sim/stamps';
import { GliderDiorama } from './scene/GliderDiorama';
import { TitleOverlay } from './components/TitleOverlay';
import { FlightHud } from './components/FlightHud';
import { CalibrationModal } from './components/CalibrationModal';
import { PauseModal } from './components/PauseModal';
import { RoundResultsModal } from './components/RoundResultsModal';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const dioramaRef = useRef<GliderDiorama | null>(null);

  const [screenState, setScreenState] = useState<ScreenState>('title');
  const [calibrationReturnTo, setCalibrationReturnTo] = useState<'title' | 'paused'>('title');
  const [selectedMode, setSelectedMode] = useState<GameMode>('free');
  const [selectedPlayers, setSelectedPlayers] = useState<PlayerCount>(1);

  const [p1Telemetry, setP1Telemetry] = useState<GliderTelemetry | null>(null);
  const [p2Telemetry, setP2Telemetry] = useState<GliderTelemetry | null>(null);
  const [roundTimeRemainingSec, setRoundTimeRemainingSec] = useState(180);

  const [aeroTuning, setAeroTuning] = useState<AeroTuningConfig>(DEFAULT_AERO_TUNING);
  const [p1Assist, setP1Assist] = useState<PlayerAssistConfig>(DEFAULT_ASSIST_P1);
  const [p2Assist, setP2Assist] = useState<PlayerAssistConfig>(DEFAULT_ASSIST_P2);
  const [p1Scheme, setP1Scheme] = useState<GliderColorScheme>(GLIDER_COLOR_SWATCHES[0]);
  const [p2Scheme, setP2Scheme] = useState<GliderColorScheme>(GLIDER_COLOR_SWATCHES[1]);

  const [weatherId, setWeatherId] = useState<WeatherPresetId>('clear');
  const [wingmanEnabled, setWingmanEnabled] = useState<boolean>(true);
  const [dogfightState, setDogfightState] = useState<DogfightHudState | null>(null);
  const [muted, setMuted] = useState(false);
  const [allStamps, setAllStamps] = useState<ChallengeStampId[]>(() => loadPersistedStamps());
  const [activeStampToast, setActiveStampToast] = useState<{
    playerId: PlayerId;
    stampId: ChallengeStampId;
  } | null>(null);
  const [roundResult, setRoundResult] = useState<RoundResult | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const screenStateRef = useRef<ScreenState>('title');
  screenStateRef.current = screenState;

  // Sync body dataset state for testability and game shell conventions
  useEffect(() => {
    const mapped = screenState === 'calibration' ? calibrationReturnTo : screenState;
    document.body.dataset.state = mapped;
  }, [screenState, calibrationReturnTo]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const diorama = new GliderDiorama(container, {
      onTelemetry: (p1, p2, remaining, dfState) => {
        setP1Telemetry(p1);
        setP2Telemetry(p2);
        setRoundTimeRemainingSec(remaining);
        setDogfightState(dfState);
      },
      onStampEarned: (playerId, stampId) => {
        setAllStamps((prev) => (prev.includes(stampId) ? prev : [...prev, stampId]));
        setActiveStampToast({ playerId, stampId });
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setActiveStampToast(null), 3500);
      },
      onRoundComplete: (result) => {
        setRoundResult(result);
        setScreenState('gameover');
      },
      onCameraChanged: () => {},
      onPauseRequested: () => {
        const cur = screenStateRef.current;
        if (cur === 'playing') {
          dioramaRef.current?.setScreenState('paused');
          setScreenState('paused');
        } else if (cur === 'paused') {
          dioramaRef.current?.setScreenState('playing');
          setScreenState('playing');
        }
      },
      onMuteChanged: (isMuted) => {
        setMuted(isMuted);
      },
      onWeatherChanged: (nextWeatherId) => {
        setWeatherId(nextWeatherId);
      },
      onWingmanChanged: (enabled) => {
        setWingmanEnabled(enabled);
      },
    });

    dioramaRef.current = diorama;

    // Support ?autostart=1 (and optional ?players=2&mode=round|dogfight)
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const urlPlayers: PlayerCount = params.get('players') === '2' ? 2 : 1;
      const modeParam = params.get('mode');
      const urlMode: GameMode =
        modeParam === 'round' ? 'round' : modeParam === 'dogfight' ? 'dogfight' : 'free';
      setSelectedPlayers(urlPlayers);
      setSelectedMode(urlMode);
      diorama.startSession(urlMode, urlPlayers);
      setScreenState('playing');
    } else {
      document.body.dataset.state = 'title';
    }

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      diorama.dispose();
      dioramaRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setRoundResult(null);
    dioramaRef.current?.startSession(selectedMode, selectedPlayers);
    setScreenState('playing');
  }, [selectedMode, selectedPlayers]);

  const handleResume = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    dioramaRef.current?.setScreenState('playing');
    setScreenState('playing');
  }, []);

  const handlePause = useCallback(() => {
    dioramaRef.current?.setScreenState('paused');
    setScreenState('paused');
  }, []);

  const handleReset = useCallback(() => {
    dioramaRef.current?.respawnPlayer(1);
    if (selectedPlayers === 2) {
      dioramaRef.current?.respawnPlayer(2);
    }
    dioramaRef.current?.setScreenState('playing');
    setScreenState('playing');
  }, [selectedPlayers]);

  const handleQuitToTitle = useCallback(() => {
    setRoundResult(null);
    dioramaRef.current?.setScreenState('title');
    setScreenState('title');
  }, []);

  const handleOpenCalibration = useCallback((returnTo: 'title' | 'paused') => {
    setCalibrationReturnTo(returnTo);
    setScreenState('calibration');
  }, []);

  const handleCloseCalibration = useCallback(() => {
    setScreenState(calibrationReturnTo);
  }, [calibrationReturnTo]);

  const handleUpdateAeroTuning = useCallback((next: AeroTuningConfig) => {
    setAeroTuning(next);
    if (dioramaRef.current) {
      dioramaRef.current.aeroTuning = next;
    }
  }, []);

  const handleUpdateAssist = useCallback((playerId: PlayerId, next: PlayerAssistConfig) => {
    if (playerId === 1) {
      setP1Assist(next);
      if (dioramaRef.current) dioramaRef.current.p1Assist = next;
    } else {
      setP2Assist(next);
      if (dioramaRef.current) dioramaRef.current.p2Assist = next;
    }
  }, []);

  const handleSelectColor = useCallback((playerId: PlayerId, scheme: GliderColorScheme) => {
    if (playerId === 1) setP1Scheme(scheme);
    else setP2Scheme(scheme);
    dioramaRef.current?.setColorScheme(playerId, scheme);
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Isolated WebGL canvas mount */}
      <div
        ref={mountRef}
        data-testid="glider-canvas-container"
        className="fixed inset-0 z-0"
      />

      {screenState === 'title' && (
        <TitleOverlay
          selectedMode={selectedMode}
          selectedPlayers={selectedPlayers}
          onSelectSession={(mode, players) => {
            setSelectedMode(mode);
            setSelectedPlayers(players);
          }}
          onStart={handleStart}
          onOpenCalibration={() => handleOpenCalibration('title')}
          persistedStampsCount={allStamps.length}
        />
      )}

      {(screenState === 'playing' || screenState === 'paused') && (
        <FlightHud
          gameMode={selectedMode}
          playerCount={selectedPlayers}
          p1={p1Telemetry}
          p2={p2Telemetry}
          roundTimeRemainingSec={roundTimeRemainingSec}
          dogfightState={dogfightState}
          aeroTuning={aeroTuning}
          weatherId={weatherId}
          wingmanEnabled={wingmanEnabled}
          muted={muted}
          activeStampToast={activeStampToast}
          onUpdateAeroTuning={handleUpdateAeroTuning}
          onCycleCamera={(pid) => dioramaRef.current?.cycleCamera(pid)}
          onRespawn={(pid) => dioramaRef.current?.respawnPlayer(pid)}
          onCycleWeather={() => dioramaRef.current?.cycleWeather()}
          onToggleWingman={() => dioramaRef.current?.toggleWingman()}
          onToggleMute={() => dioramaRef.current?.toggleMute()}
          onOpenPause={handlePause}
          onFinishRound={() => dioramaRef.current?.finishRoundEarly()}
        />
      )}

      {screenState === 'paused' && (
        <PauseModal
          playerCount={selectedPlayers}
          p1Assist={p1Assist}
          p2Assist={p2Assist}
          p1Scheme={p1Scheme}
          p2Scheme={p2Scheme}
          onUpdateAssist={handleUpdateAssist}
          onSelectColor={handleSelectColor}
          onResume={handleResume}
          onReset={handleReset}
          onOpenCalibration={() => handleOpenCalibration('paused')}
          onQuitToTitle={handleQuitToTitle}
        />
      )}

      {screenState === 'calibration' && dioramaRef.current && (
        <CalibrationModal
          inputManager={dioramaRef.current.inputManager}
          onClose={handleCloseCalibration}
        />
      )}

      {screenState === 'gameover' && roundResult && (
        <RoundResultsModal
          result={roundResult}
          allUnlockedStamps={allStamps}
          onPlayAgain={handleStart}
          onQuitToTitle={handleQuitToTitle}
        />
      )}
    </div>
  );
}
