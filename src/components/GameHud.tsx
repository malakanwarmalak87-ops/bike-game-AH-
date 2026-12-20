import { Flame, Fuel, Mountain, Pause, RotateCcw, Volume2, VolumeX, Zap } from 'lucide-react';
import type { ControlState, HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onTouchControl: (key: keyof ControlState, active: boolean) => void;
}

export function GameHud({
  hud,
  muted,
  onToggleMute,
  onPause,
  onRestart,
  onTouchControl,
}: GameHudProps) {
  const fuelPct = Math.max(0, Math.min(100, Math.round(hud.fuel)));
  const boostPct = Math.max(0, Math.min(100, Math.round(hud.boost)));

  const bindTouch = (key: keyof ControlState) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      onTouchControl(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onTouchControl(key, false);
    },
    onPointerCancel: () => onTouchControl(key, false),
  });

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Perimeter Status Row — no backdrop-filter over active canvas */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Primary Telemetry Readouts */}
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline gap-4">
            <div className="flex items-baseline gap-1 text-white hud-text-shadow-strong">
              <Mountain className="h-4 w-4 self-center text-amber-300" />
              <span className="font-display text-3xl sm:text-4xl font-extrabold leading-none tabular-nums">
                {hud.altitude}
              </span>
              <span className="font-display text-lg font-bold text-white/85">m</span>
            </div>
            <div className="flex items-baseline gap-1 text-white/95 hud-text-shadow">
              <span className="font-display text-2xl sm:text-3xl font-bold leading-none tabular-nums">
                {hud.distance}
              </span>
              <span className="text-xs font-semibold text-white/80">m dist</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-white/90 hud-text-shadow">
            <span className="tabular-nums">Score {hud.score.toLocaleString()}</span>
            <span aria-hidden="true" className="text-white/50">·</span>
            <span className="tabular-nums">Flips {hud.flips}</span>
            <span aria-hidden="true" className="text-white/50">·</span>
            <span className="tabular-nums">{hud.speedKmh} km/h</span>
          </div>
        </div>

        {/* Top-Center: Compact Fuel & Nitro Gauges */}
        <div className="hidden sm:flex flex-col gap-2 min-w-[200px] pt-1">
          <div className="flex items-center gap-2">
            <Fuel
              className={`h-4 w-4 shrink-0 ${hud.lowFuel ? 'text-red-400' : 'text-white'}`}
            />
            <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-[#141A1D]/65 ring-1 ring-white/25">
              <div
                className={`h-full transition-transform duration-75 origin-left ${
                  hud.lowFuel ? 'bg-red-500' : 'bg-amber-400'
                }`}
                style={{ transform: `scaleX(${fuelPct / 100})` }}
              />
            </div>
            <span
              className={`w-10 text-right font-display text-sm font-bold tabular-nums hud-text-shadow ${
                hud.lowFuel ? 'text-red-300' : 'text-white'
              }`}
            >
              {hud.lowFuel ? `LOW` : `${fuelPct}%`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Flame
              className={`h-4 w-4 shrink-0 ${hud.boostActive ? 'text-amber-300' : 'text-sky-300'}`}
            />
            <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-[#141A1D]/65 ring-1 ring-white/25">
              <div
                className={`h-full transition-transform duration-75 origin-left ${
                  hud.boostActive ? 'bg-amber-300' : 'bg-sky-400'
                }`}
                style={{ transform: `scaleX(${boostPct / 100})` }}
              />
            </div>
            <span className="w-10 text-right font-display text-sm font-bold text-white tabular-nums hud-text-shadow">
              {boostPct}%
            </span>
          </div>
        </div>

        {/* Top-Right: Actions (Mute, Quick Restart, Pause) */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#141A1D]/55 text-white transition-colors hover:bg-[#141A1D]/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart run"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#141A1D]/55 text-white transition-colors hover:bg-[#141A1D]/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <RotateCcw className="h-4.5 w-4.5" />
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#141A1D]/55 text-white transition-colors hover:bg-[#141A1D]/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <Pause className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Mobile Compact Fuel & Nitro Row */}
      <div className="sm:hidden -mt-auto mb-auto pt-2 flex items-center gap-3 max-w-[260px]">
        <div className="flex flex-1 items-center gap-1.5">
          <Fuel className={`h-3.5 w-3.5 ${hud.lowFuel ? 'text-red-400' : 'text-amber-300'}`} />
          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-[#141A1D]/65">
            <div
              className={`h-full origin-left ${hud.lowFuel ? 'bg-red-500' : 'bg-amber-400'}`}
              style={{ transform: `scaleX(${fuelPct / 100})` }}
            />
          </div>
        </div>
        <div className="flex flex-1 items-center gap-1.5">
          <Zap className="h-3.5 w-3.5 text-sky-300" />
          <div className="h-2 flex-1 overflow-hidden rounded-sm bg-[#141A1D]/65">
            <div
              className={`h-full origin-left ${hud.boostActive ? 'bg-amber-300' : 'bg-sky-400'}`}
              style={{ transform: `scaleX(${boostPct / 100})` }}
            />
          </div>
        </div>
      </div>

      {/* Bottom Corner Touch Controls (visible on touch/small screens, unobtrusive on desktop) */}
      <div className="flex items-end justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
          <button
            type="button"
            aria-label="Brake"
            className="flex h-14 w-16 items-center justify-center rounded-lg bg-[#141A1D]/65 text-xs font-bold text-white ring-1 ring-white/25 active:bg-white/25"
            {...bindTouch('brake')}
          >
            Brake
          </button>
          <button
            type="button"
            aria-label="Lean Back"
            className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#141A1D]/65 text-xs font-bold text-white ring-1 ring-white/25 active:bg-white/25"
            {...bindTouch('leanBack')}
          >
            Flip ↺
          </button>
        </div>

        {/* Quiet biome label in bottom center */}
        <div className="hidden sm:flex flex-1 items-center justify-center">
          <span className="text-xs font-semibold tracking-wide text-white/80 hud-text-shadow">
            {hud.biomeName} · Peak {hud.peakAltitude}m
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
          <button
            type="button"
            aria-label="Lean Forward"
            className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#141A1D]/65 text-xs font-bold text-white ring-1 ring-white/25 active:bg-white/25"
            {...bindTouch('leanForward')}
          >
            Flip ↻
          </button>
          <button
            type="button"
            aria-label="Nitro Boost"
            className="flex h-14 w-14 items-center justify-center rounded-lg bg-sky-600/85 text-xs font-bold text-white ring-1 ring-white/30 active:bg-sky-400"
            {...bindTouch('boost')}
          >
            Boost
          </button>
          <button
            type="button"
            aria-label="Gas"
            className="flex h-14 w-16 items-center justify-center rounded-lg bg-[#E63946]/90 text-xs font-bold text-white ring-1 ring-white/30 active:bg-[#FF5461]"
            {...bindTouch('gas')}
          >
            Gas
          </button>
        </div>
      </div>
    </div>
  );
}
