import { useEffect, useRef, useState } from 'react';

/**
 * Keeps a conditionally rendered overlay mounted long enough to finish its
 * exit animation. Panels never hard-cut to an unmount: the caller renders
 * while `mounted`, adds its closing class while `closing`, and the element is
 * removed only after the exit duration has elapsed.
 */
type PresencePhase = 'open' | 'closing' | 'closed';

export function usePresence(open: boolean, exitMs: number) {
  const [phase, setPhase] = useState<PresencePhase>(open ? 'open' : 'closed');
  const phaseRef = useRef<PresencePhase>(phase);
  phaseRef.current = phase;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }

    if (open) {
      setPhase('open');
      return;
    }

    if (phaseRef.current !== 'open') return;

    setPhase('closing');
    timer.current = setTimeout(() => {
      timer.current = null;
      setPhase('closed');
    }, exitMs);

    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [open, exitMs]);

  return { mounted: phase !== 'closed', closing: phase === 'closing' };
}
