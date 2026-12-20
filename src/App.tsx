import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { GameOverModal } from './components/GameOverModal';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { BikeHighEngine } from './game/engine';
import type {
  BikePresetId,
  ControlState,
  GameState,
  HudSnapshot,
  PersistentStats,
  RunSummary,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  score: 0,
  altitude: 0,
  peakAltitude: 0,
  distance: 0,
  speedKmh: 0,
  fuel: 100,
  boost: 55,
  flips: 0,
  coins: 0,
  comboCount: 0,
  airborne: false,
  currentAirTime: 0,
  biomeName: 'Golden Meadow',
  boostActive: false,
  lowFuel: false,
};

const INITIAL_STATS: PersistentStats = {
  bestScore: 0,
  bestAltitude: 0,
  bestDistance: 0,
  totalFlips: 0,
  selectedBike: 'trail',
  muted: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<BikeHighEngine | null>(null);

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [stats, setStats] = useState<PersistentStats>(INITIAL_STATS);
  const [lastSummary, setLastSummary] = useState<RunSummary | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new BikeHighEngine(canvas, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onGameOver: (summary) => {
        setLastSummary(summary);
        setGameState('GAME_OVER');
      },
      onStatsChange: (nextStats) => setStats(nextStats),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setLastSummary(null);
    setGameState('PLAYING');
    engine.startNewRun();
  }, []);

  const handlePause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setGameState('PAUSED');
    engine.setGameState('PAUSED');
  }, []);

  const handleResume = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setGameState('PLAYING');
    engine.setGameState('PLAYING');
  }, []);

  const handleMainMenu = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setLastSummary(null);
    setGameState('TITLE_MENU');
    engine.setGameState('TITLE_MENU');
  }, []);

  const handleSelectBike = useCallback((id: BikePresetId) => {
    engineRef.current?.setSelectedBike(id);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleTouchControl = useCallback((key: keyof ControlState, active: boolean) => {
    engineRef.current?.setTouchControl(key, active);
  }, []);

  // Global edge-triggered keyboard navigation (Start, Pause, Restart, Mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (e.code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (gameState === 'TITLE_MENU') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (gameState === 'PLAYING') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          handlePause();
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (gameState === 'PAUSED') {
        if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Enter') {
          e.preventDefault();
          handleResume();
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (gameState === 'GAME_OVER') {
        if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyR') {
          e.preventDefault();
          handleStart();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, handlePause, handleResume, handleStart, handleToggleMute]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#101820]">
      {/* Isolated full-viewport game canvas container */}
      <div className="absolute inset-0">
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>

      {gameState === 'TITLE_MENU' && (
        <TitleOverlay
          stats={stats}
          onStart={handleStart}
          onSelectBike={handleSelectBike}
          onToggleMute={handleToggleMute}
        />
      )}

      {gameState === 'PLAYING' && (
        <GameHud
          hud={hud}
          muted={stats.muted}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
          onRestart={handleStart}
          onTouchControl={handleTouchControl}
        />
      )}

      {gameState === 'PAUSED' && (
        <>
          <GameHud
            hud={hud}
            muted={stats.muted}
            onToggleMute={handleToggleMute}
            onPause={handleResume}
            onRestart={handleStart}
            onTouchControl={handleTouchControl}
          />
          <PauseModal
            onResume={handleResume}
            onRestart={handleStart}
            onMainMenu={handleMainMenu}
          />
        </>
      )}

      {gameState === 'GAME_OVER' && lastSummary && (
        <GameOverModal
          summary={lastSummary}
          stats={stats}
          onPlayAgain={handleStart}
          onMainMenu={handleMainMenu}
          onSelectBike={handleSelectBike}
        />
      )}
    </main>
  );
}
