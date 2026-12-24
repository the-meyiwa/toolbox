import { useEffect, useState } from 'react';
import { isToolboxBirthday } from '../../legacy-toolbox/js/lib/calendar-dates.js';

/** Easter egg carried over from main: on 26 October, Toolbox wishes madselkie a happy birthday. */
export function BirthdayBanner() {
  const [birthday, setBirthday] = useState(() => isToolboxBirthday());

  useEffect(() => {
    const refresh = () => setBirthday(isToolboxBirthday());
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  if (!birthday) return null;

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        top: 'calc(var(--tb-space-3, 12px) + 36px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 16px',
        borderRadius: 'var(--tb-radius-lg, 14px)',
        border: '1px solid var(--tb-border, rgba(0,0,0,0.12))',
        background: 'var(--tb-glass-bg-strong, rgba(255,255,255,0.92))',
        color: 'var(--tb-text, inherit)',
        boxShadow: 'var(--tb-shadow-2, 0 8px 24px rgba(0,0,0,0.14))',
        fontSize: 13.5,
        backdropFilter: 'blur(18px) saturate(1.4)',
      }}
    >
      <span>It&apos;s madselkie&apos;s birthday</span>
    </div>
  );
}
