import { RotateCcw, Home, Trophy } from 'lucide-react';
import { BIKE_PRESET_LIST } from '../game/presets';
import type { BikePresetId, PersistentStats, RunSummary } from '../game/types';

interface GameOverModalProps {
  summary: RunSummary;
  stats: PersistentStats;
  onPlayAgain: () => void;
  onMainMenu: () => void;
  onSelectBike: (id: BikePresetId) => void;
}

export function GameOverModal({
  summary,
  stats,
  onPlayAgain,
  onMainMenu,
  onSelectBike,
}: GameOverModalProps) {
  const headline = summary.reason === 'fuel' ? 'Out of Fuel' : 'Wipeout';
  const subline =
    summary.reason === 'fuel'
      ? `Coasted to a halt in ${summary.biomeReached}.`
      : `Crashed hard in ${summary.biomeReached}.`;

  const hasRecord =
    summary.newBestScore || summary.newBestAltitude || summary.newBestDistance;

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B1218]/70 p-4">
      <div className="animate-modal-in w-full max-w-md rounded-xl bg-[#16202A] p-7 text-white shadow-2xl ring-1 ring-white/15">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-4xl sm:text-5xl font-extrabold italic leading-none tracking-wide text-white">
              {headline}
            </h2>
            <p className="mt-1.5 text-sm text-slate-300">{subline}</p>
          </div>
          {hasRecord && (
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-300 whitespace-nowrap">
              <Trophy className="h-4 w-4" />
              <span>New Best</span>
            </div>
          )}
        </div>

        {/* Clean hairline-divided stats grid (no nested cards) */}
        <div className="mt-6 grid grid-cols-2 gap-y-4 gap-x-6 border-y border-white/10 py-5">
          <div>
            <div className="text-xs font-medium text-slate-400">Peak Altitude</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="font-display text-3xl font-extrabold tabular-nums text-amber-300">
                {summary.peakAltitude}m
              </span>
              {summary.newBestAltitude && (
                <span className="text-xs font-semibold text-emerald-400">Best</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Distance</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="font-display text-3xl font-extrabold tabular-nums text-white">
                {summary.distance}m
              </span>
              {summary.newBestDistance && (
                <span className="text-xs font-semibold text-emerald-400">Best</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Score</div>
            <div className="mt-0.5 font-display text-3xl font-extrabold tabular-nums text-white">
              {summary.score.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Flips · Coins</div>
            <div className="mt-0.5 font-display text-3xl font-extrabold tabular-nums text-white">
              {summary.flips} <span className="text-lg text-slate-400">·</span> {summary.coins}
            </div>
          </div>
        </div>

        {/* Quick Bike Switcher before retrying */}
        <div className="mt-5">
          <div className="mb-2 text-xs font-medium text-slate-400">Next Bike</div>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/30 p-1">
            {BIKE_PRESET_LIST.map((bike) => {
              const active = bike.id === stats.selectedBike;
              return (
                <button
                  key={bike.id}
                  type="button"
                  onClick={() => onSelectBike(bike.id)}
                  className={`min-h-[38px] rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${
                    active
                      ? 'bg-white text-[#141A1D]'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {bike.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={onPlayAgain}
            className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#E63946] px-6 py-2.5 font-display text-2xl font-extrabold italic tracking-wide text-white transition-colors hover:bg-[#F04452] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 whitespace-nowrap"
          >
            <RotateCcw className="h-5 w-5" />
            <span>Play Again</span>
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            aria-label="Title Screen"
            className="inline-flex min-h-[50px] items-center justify-center rounded-lg bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <Home className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-4 text-center text-xs text-slate-400">
          Best All-Time: {stats.bestAltitude}m alt · {stats.bestScore.toLocaleString()} pts · Press Enter to retry
        </p>
      </div>
    </div>
  );
}
