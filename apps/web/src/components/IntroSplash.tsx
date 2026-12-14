import React, { useEffect, useRef, useState } from 'react';
import { ARCHLENS_VERSION } from '@archlens/shared';
import { ArchMascot } from './ArchMascot.tsx';
import {
  getIntroDurationMs,
  getIntroStage,
  getPrefersReducedMotion,
  markIntroSeen,
} from '../utils/introState.ts';

export interface IntroSplashProps {
  capabilitiesReady: boolean;
  onComplete: () => void;
}

export const IntroSplash: React.FC<IntroSplashProps> = ({ capabilitiesReady, onComplete }) => {
  const [reducedMotion] = useState(() => getPrefersReducedMotion());
  const [elapsedMs, setElapsedMs] = useState(0);
  const startTimeRef = useRef<number>(Date.now());
  const capabilitiesReadyRef = useRef<boolean>(capabilitiesReady);
  const completedRef = useRef<boolean>(false);

  useEffect(() => {
    capabilitiesReadyRef.current = capabilitiesReady;
  }, [capabilitiesReady]);

  useEffect(() => {
    const totalDuration = getIntroDurationMs(reducedMotion);
    const interval = window.setInterval(() => {
      const nextElapsed = Date.now() - startTimeRef.current;
      setElapsedMs(nextElapsed);

      const nextStage = getIntroStage(nextElapsed, capabilitiesReadyRef.current, reducedMotion);
      if ((nextStage.isComplete || nextElapsed >= totalDuration) && !completedRef.current) {
        completedRef.current = true;
        window.clearInterval(interval);
        markIntroSeen();
        onComplete();
      }
    }, 50);

    return () => {
      window.clearInterval(interval);
    };
  }, [onComplete, reducedMotion]);

  const stage = getIntroStage(elapsedMs, capabilitiesReady, reducedMotion);
  const isFadingOut = reducedMotion
    ? elapsedMs >= 720 && stage.isReady
    : elapsedMs >= 4650 && stage.isReady;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading ArchLens workspace"
      className={`fixed inset-0 z-[60] bg-slate-950 bg-blueprint-grid flex items-center justify-center p-6 transition-opacity duration-300 ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="relative w-full max-w-md rounded-2xl bg-slate-900/90 border border-cyan-500/20 shadow-2xl shadow-cyan-950/40 p-7 sm:p-8 text-center space-y-6 backdrop-blur-md">
        {/* Blueprint corner ticks */}
        <div className="pointer-events-none absolute top-3 left-3 w-3 h-3 border-t border-l border-cyan-400/40" />
        <div className="pointer-events-none absolute top-3 right-3 w-3 h-3 border-t border-r border-cyan-400/40" />
        <div className="pointer-events-none absolute bottom-3 left-3 w-3 h-3 border-b border-l border-cyan-400/40" />
        <div className="pointer-events-none absolute bottom-3 right-3 w-3 h-3 border-b border-r border-cyan-400/40" />

        <div className="flex justify-center">
          <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800 shadow-inner">
            <ArchMascot size="lg" mood={stage.isReady ? 'idle' : 'scanning'} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-baseline gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">ArchLens</h1>
            <span className="text-[11px] uppercase font-mono px-2 py-0.5 rounded bg-slate-950 text-cyan-300 border border-cyan-500/30">
              v{ARCHLENS_VERSION}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            See the architecture before you read a single line.
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="h-1.5 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-500 via-cyan-400 to-blue-400 transition-all duration-150 ease-out"
              style={{ width: `${stage.progress}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span className="truncate pr-2 text-cyan-300/90">{stage.label}</span>
            <span className="shrink-0 text-slate-500">{stage.progress}%</span>
          </div>
        </div>
      </div>
    </div>
  );
};
