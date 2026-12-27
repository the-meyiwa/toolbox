import type { ReactElement } from 'react';

export type MobileTabId = 'home' | 'explore' | 'my-tools' | 'you';

export interface MobileBottomNavProps {
  activeTab: MobileTabId;
  onSelect: (tab: MobileTabId) => void;
  onPreloadTab?: (tab: MobileTabId) => void;
}

export function MobileBottomNav({ activeTab, onSelect, onPreloadTab }: MobileBottomNavProps) {
  const items: Array<{ id: MobileTabId; label: string; icon: ReactElement }> = [
    {
      id: 'home',
      label: 'Home',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1z" />
        </svg>
      ),
    },
    {
      id: 'explore',
      label: 'Explore',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5" />
        </svg>
      ),
    },
    {
      id: 'my-tools',
      label: 'My Tools',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
          <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
          <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
        </svg>
      ),
    },
    {
      id: 'you',
      label: 'You',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
      ),
    },
  ];

  return (
    <nav className="tb-mob-nav" aria-label="Mobile navigation">
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`tb-mob-nav-btn ${active ? 'is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onPointerDown={() => onPreloadTab?.(item.id)}
            onClick={() => onSelect(item.id)}
          >
            <span className="tb-mob-nav-icon">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
