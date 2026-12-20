import { Volume2, VolumeX, Play } from 'lucide-react';
import { BIKE_PRESET_LIST } from '../game/presets';
import type { BikePresetId, PersistentStats } from '../game/types';

interface TitleOverlayProps {
  stats: PersistentStats;
  onStart: () => void;
  onSelectBike: (id: BikePresetId) => void;
  onToggleMute: () => void;
}

export function TitleOverlay({
  stats,
  onStart,
  onSelectBike,
  onToggleMute,
}: TitleOverlayProps) {
  const selectedPreset =
    BIKE_PRESET_LIST.find((b) => b.id === stats.selectedBike) ?? BIKE_PRESET_LIST[0];

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
      {/* Subtle top-right mute control */}
      <div className="flex items-start justify-between">
        <div className="max-w-xl pointer-events-auto">
          {/* Bespoke inline SVG Title Lockup positioned over calm alpine sky */}
          <div className="mb-3">
            <svg
              viewBox="0 0 430 132"
              className="w-[300px] sm:w-[390px] lg:w-[440px] h-auto drop-shadow-[0_6px_18px_rgba(10,18,26,0.45)]"
              role="img"
              aria-label="Bike High"
            >
              {/* Crisp altitude peak contour crest */}
              <path
                d="M12 34 L54 14 L82 28 L122 6 L160 28 L194 18 L224 34"
                fill="none"
                stroke="#FDE047"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M236 28 L398 28"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="2"
                strokeDasharray="6 6"
              />
              {/* Main italic display wordmark */}
              <text
                x="8"
                y="96"
                fill="#FFFFFF"
                fontFamily="'Barlow Condensed', system-ui, sans-serif"
                fontWeight="800"
                fontStyle="italic"
                fontSize="88"
                letterSpacing="-1"
              >
                BIKE
              </text>
              <text
                x="182"
                y="96"
                fill="#E63946"
                stroke="#141A1D"
                strokeWidth="3"
                paintOrder="stroke fill"
                fontFamily="'Barlow Condensed', system-ui, sans-serif"
                fontWeight="800"
                fontStyle="italic"
                fontSize="88"
                letterSpacing="-1"
              >
                HIGH
              </text>
              {/* Sweeping tire speedline accent */}
              <path
                d="M8 112 L370 112 L356 122 L8 122 Z"
                fill="#F59E0B"
              />
              <path
                d="M376 112 L404 112 L390 122 L362 122 Z"
                fill="#FFFFFF"
              />
            </svg>
          </div>

          {/* Unboxed personal best metadata separated by typographic middots */}
          <div className="mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium text-white/95 hud-text-shadow">
            <span className="tabular-nums">
              Best Altitude {stats.bestAltitude}m
            </span>
            <span aria-hidden="true" className="text-white/60">·</span>
            <span className="tabular-nums">
              Best Distance {stats.bestDistance}m
            </span>
            <span aria-hidden="true" className="text-white/60">·</span>
            <span className="tabular-nums">
              Best Score {stats.bestScore.toLocaleString()}
            </span>
          </div>

          {/* Functional bike selector segmented control */}
          <div className="mb-5 inline-flex flex-col gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-lg bg-[#141A1D]/65 p-1"
              role="group"
              aria-label="Choose Bike"
            >
              {BIKE_PRESET_LIST.map((bike) => {
                const active = bike.id === stats.selectedBike;
                return (
                  <button
                    key={bike.id}
                    type="button"
                    onClick={() => onSelectBike(bike.id)}
                    className={`min-h-[40px] whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${
                      active
                        ? 'bg-white text-[#141A1D]'
                        : 'text-white/85 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {bike.name}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-3 text-xs font-medium text-white/90 hud-text-shadow">
              <span>{selectedPreset.tagline}</span>
              <span aria-hidden="true" className="text-white/50">·</span>
              <span className="tabular-nums">Speed {selectedPreset.statSpeed}</span>
              <span aria-hidden="true" className="text-white/50">·</span>
              <span className="tabular-nums">Flip {selectedPreset.statFlip}</span>
              <span aria-hidden="true" className="text-white/50">·</span>
              <span className="tabular-nums">Grip {selectedPreset.statGrip}</span>
            </div>
          </div>

          {/* Single Primary CTA */}
          <div>
            <button
              type="button"
              onClick={onStart}
              className="group inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-lg bg-[#E63946] px-8 py-3 font-display text-2xl font-extrabold italic tracking-wide text-white shadow-[0_6px_0_#9B1C26,0_12px_28px_rgba(0,0,0,0.35)] transition-transform duration-150 hover:bg-[#F04452] active:translate-y-[3px] active:shadow-[0_3px_0_#9B1C26] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300 whitespace-nowrap"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>Play</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={stats.muted ? 'Unmute audio' : 'Mute audio'}
          className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#141A1D]/55 text-white transition-colors hover:bg-[#141A1D]/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
        >
          {stats.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>

      {/* Single flat control-hint line */}
      <div className="text-center sm:text-left">
        <p className="text-xs sm:text-sm font-medium text-white/95 hud-text-shadow tracking-wide">
          W / ↑ Gas · S / ↓ Brake · A / D Lean &amp; Flip · Space / Shift Boost · Esc Pause
        </p>
      </div>
    </div>
  );
}
