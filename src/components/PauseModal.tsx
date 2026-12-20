import { Play, RotateCcw, Home } from 'lucide-react';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
}

export function PauseModal({ onResume, onRestart, onMainMenu }: PauseModalProps) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B1218]/65 p-4">
      <div className="animate-modal-in w-full max-w-sm rounded-xl bg-[#16202A] p-7 text-white shadow-2xl ring-1 ring-white/15">
        <h2 className="font-display text-4xl font-extrabold italic tracking-wide text-white">
          Paused
        </h2>
        <p className="mt-1 text-sm text-slate-300">
          Press Escape or Resume to continue your climb.
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#E63946] px-5 py-2.5 font-display text-xl font-bold italic tracking-wide text-white transition-colors hover:bg-[#F04452] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Resume</span>
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Restart Run</span>
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-5 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <Home className="h-4 w-4" />
            <span>Title Screen</span>
          </button>
        </div>
      </div>
    </div>
  );
}
