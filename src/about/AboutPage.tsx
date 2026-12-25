import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Icon, type IconName } from '@design/index';
import { AboutScene } from './AboutScene';
import './about.css';

export interface AboutPageProps {
  /** True while the page is finishing its exit animation. */
  closing?: boolean;
  onClose: () => void;
  onInstall: () => void;
  onOpenStore: () => void;
}

interface Beat {
  kicker: string;
  lines: string[];
}

const BEATS: Beat[] = [
  {
    kicker: '01 — The start',
    lines: ['One image.', 'One PDF.', "That's all I wanted."],
  },
  {
    kicker: '02 — The noise',
    lines: ['Every site I tried had a terrible UI', 'and was absolutely engulfed in ads.'],
  },
  {
    kicker: '03 — The decision',
    lines: ['Quick to open.', 'Simple to navigate.', 'Excellent to look at.', 'So I built my own.'],
  },
];

/** [fade-in start, fade-in end, fade-out start, fade-out end] in hero progress 0..1 */
const BEAT_WINDOWS: [number, number, number, number][] = [
  [0.02, 0.1, 0.26, 0.34],
  [0.36, 0.44, 0.58, 0.66],
  [0.7, 0.78, 1.5, 1.6],
];

const PRINCIPLE_WORDS = 'Quick to open. Simple to navigate. Excellent to look at.'.split(' ');

interface Pillar {
  icon: IconName;
  title: string;
  body: string;
}

const PILLARS: Pillar[] = [
  {
    icon: 'activity',
    title: 'Quick to open',
    body: 'No splash screens, no cookie walls. Toolbox loads like a light switch.',
  },
  {
    icon: 'search',
    title: 'Simple to navigate',
    body: 'One search bar, one command palette. Every tool is a keystroke away.',
  },
  {
    icon: 'eye',
    title: 'Excellent to look at',
    body: 'A quiet interface that never shouts, never clutters and never gets in your way.',
  },
];

interface Spec {
  value: number;
  label: string;
}

const SPECS: Spec[] = [
  { value: 135, label: 'tools in the Store' },
  { value: 4, label: 'developer plugins' },
  { value: 2, label: 'workspaces' },
  { value: 0, label: 'ads, ever' },
];

interface RailItem {
  icon: IconName;
  name: string;
  blurb: string;
  origin?: boolean;
}

const RAIL: RailItem[] = [
  { icon: 'image', name: 'Image to PDF', blurb: 'The one that started it all.', origin: true },
  { icon: 'text', name: 'Text Editor', blurb: 'Clean documents and Markdown.' },
  { icon: 'calculator', name: 'Calculator', blurb: 'Precision arithmetic, instantly.' },
  { icon: 'squarePen', name: 'Notes', blurb: 'Notes, checklists and journals.' },
  { icon: 'folder', name: 'Files', blurb: 'Everything, one quiet place.' },
  { icon: 'code', name: 'Code Editor', blurb: 'A workspace for source code.' },
  { icon: 'terminal', name: 'Terminal', blurb: 'A shell that opens in a blink.' },
  { icon: 'assistant', name: 'Assistant', blurb: 'Ask anything, from anywhere.' },
  { icon: 'apps', name: 'Store', blurb: '135 tools, one install away.' },
  { icon: 'globe', name: 'Maps', blurb: 'Search places and get directions.' },
  { icon: 'layers', name: 'Workspaces', blurb: 'Standard or Immersive. Your call.' },
  { icon: 'shield', name: 'Private by default', blurb: 'Sandboxed, offline-ready tools.' },
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function AboutPage({ closing = false, onClose, onInstall, onOpenStore }: AboutPageProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const railTrackRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const scrollHintRef = useRef<HTMLDivElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const beatsRef = useRef<Array<HTMLDivElement | null>>([]);
  const heroProgressRef = useRef(0);

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  // Move focus into the page on open, without scrolling anything.
  useEffect(() => {
    backBtnRef.current?.focus({ preventScroll: true });
  }, []);

  // Escape closes.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Scroll-driven stage: hero beats, rail travel, progress bar.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    let raf = 0;

    const update = () => {
      raf = 0;
      const vh = scroller.clientHeight;
      const scrollTop = scroller.scrollTop;
      const scrollerRect = scroller.getBoundingClientRect();
      const scrollerTop = scrollerRect.top;

      const maxScroll = Math.max(1, scroller.scrollHeight - vh);
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${clamp01(scrollTop / maxScroll).toFixed(4)})`;
      }

      const hero = heroRef.current;
      if (hero) {
        const rect = hero.getBoundingClientRect();
        const span = Math.max(1, rect.height - vh);
        const p = clamp01((scrollerTop - rect.top) / span);
        heroProgressRef.current = p;

        if (!reducedMotion) {
          beatsRef.current.forEach((el, index) => {
            if (!el) return;
            const [inA, inB, outA, outB] = BEAT_WINDOWS[index] ?? [0, 0, 0, 0];
            const enter = smoothstep(inA, inB, p);
            const leave = smoothstep(outA, outB, p);
            const opacity = enter * (1 - leave);
            const y = (1 - enter) * 36 - leave * 30;
            el.style.opacity = opacity.toFixed(3);
            el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
            el.style.visibility = opacity > 0.002 ? 'visible' : 'hidden';
          });
        }

        if (scrollHintRef.current) {
          scrollHintRef.current.style.opacity = (1 - smoothstep(0.0, 0.07, p)).toFixed(3);
        }
      }

      const rail = railRef.current;
      const track = railTrackRef.current;
      if (rail && track && !reducedMotion) {
        const rect = rail.getBoundingClientRect();
        const span = Math.max(1, rect.height - vh);
        const p = clamp01((scrollerTop - rect.top) / span);
        // Cubic ease-in-out so the rail starts, travels and settles cleanly.
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const maxShift = Math.max(0, track.scrollWidth - scroller.clientWidth + 56);
        track.style.transform = `translate3d(${(-maxShift * eased).toFixed(2)}px, 0, 0)`;
      }
    };

    const requestUpdate = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    scroller.addEventListener('scroll', requestUpdate, { passive: true });
    const resizeObserver = new ResizeObserver(requestUpdate);
    resizeObserver.observe(scroller);
    update();

    return () => {
      scroller.removeEventListener('scroll', requestUpdate);
      resizeObserver.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  // Reveal-on-enter + count-up for the spec strip.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (reducedMotion) {
      scroller.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        });
      },
      { root: scroller, threshold: 0.18, rootMargin: '0px 0px -6% 0px' },
    );
    scroller.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => revealObserver.observe(el));

    const countObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target as HTMLElement;
          countObserver.unobserve(el);
          const target = Number(el.dataset.countTo || '0');
          const duration = 1100;
          const startedAt = performance.now();
          const tick = (now: number) => {
            const t = Math.min(1, (now - startedAt) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = Math.round(target * eased).toString();
            if (t < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      },
      { root: scroller, threshold: 0.5 },
    );
    scroller.querySelectorAll<HTMLElement>('[data-count-to]').forEach((el) => {
      el.textContent = '0';
      countObserver.observe(el);
    });

    return () => {
      revealObserver.disconnect();
      countObserver.disconnect();
    };
  }, [reducedMotion]);

  const rootClassName = ['tb-about', closing ? 'is-closing' : '', reducedMotion ? 'is-reduced' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClassName} role="dialog" aria-modal="true" aria-label="About Toolbox">
      <div className="tb-about-progress" aria-hidden="true">
        <div className="tb-about-progress-bar" ref={progressBarRef} />
      </div>

      <header className="tb-about-chrome">
        <button type="button" className="tb-about-back" ref={backBtnRef} onClick={onClose}>
          <Icon name="arrowLeft" size={14} />
          <span>Back to Toolbox</span>
        </button>
        <span className="tb-about-mark">Toolbox — About</span>
      </header>

      <div className="tb-about-scroll" ref={scrollRef}>
        <section className="tb-about-hero" ref={heroRef} aria-label="The story">
          <div className="tb-about-stage" ref={stageRef}>
            <AboutScene stageRef={stageRef} progressRef={heroProgressRef} reducedMotion={reducedMotion} />
            <div className="tb-about-beats">
              {BEATS.map((beat, index) => (
                <div
                  key={beat.kicker}
                  className="tb-about-beat"
                  ref={(el) => {
                    beatsRef.current[index] = el;
                  }}
                >
                  <span className="tb-about-kicker">{beat.kicker}</span>
                  <h1 className="tb-about-beat-title">
                    {beat.lines.map((line, lineIndex) => (
                      <span
                        key={line}
                        className={`tb-about-beat-line${lineIndex === beat.lines.length - 1 ? ' is-final' : ''}`}
                      >
                        {line}
                      </span>
                    ))}
                  </h1>
                </div>
              ))}
            </div>
            <div className="tb-about-hint" ref={scrollHintRef} aria-hidden="true">
              <span>Scroll — the page becomes a window</span>
              <span className="tb-about-hint-line" />
            </div>
          </div>
        </section>

        <section className="tb-about-section tb-about-principle" aria-label="The principle">
          <span className="tb-about-kicker" data-reveal>
            02 — The principle
          </span>
          <h2 className="tb-about-headline">
            {PRINCIPLE_WORDS.map((word, index) => (
              <span
                key={`${word}-${index}`}
                className="tb-about-word"
                data-reveal
                style={{ '--i': index } as CSSProperties}
              >
                <span className="tb-about-word-inner">{word}</span>{' '}
              </span>
            ))}
          </h2>
          <p className="tb-about-lede" data-reveal style={{ '--i': 3 } as CSSProperties}>
            Toolbox started as one small converter. The rule it was built on never changed.
          </p>
          <div className="tb-about-pillars">
            {PILLARS.map((pillar, index) => (
              <article
                key={pillar.title}
                className="tb-about-pillar"
                data-reveal
                style={{ '--i': index } as CSSProperties}
              >
                <span className="tb-about-pillar-icon">
                  <Icon name={pillar.icon} size={18} />
                </span>
                <h3>{pillar.title}</h3>
                <p>{pillar.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="tb-about-section tb-about-system" aria-label="The system">
          <div className="tb-about-system-copy">
            <span className="tb-about-kicker" data-reveal>
              03 — The system
            </span>
            <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
              One converter grew up into a workspace.
            </h2>
            <p className="tb-about-lede" data-reveal style={{ '--i': 2 } as CSSProperties}>
              The tool became a home: a text editor, a calculator, files, notes, a terminal, an assistant —
              all sharing one window, one set of shortcuts and the same quiet taste. No tabs to juggle, no ads
              to dodge.
            </p>
          </div>
          <div className="tb-about-specs" data-reveal style={{ '--i': 1 } as CSSProperties}>
            {SPECS.map((spec) => (
              <div key={spec.label} className="tb-about-spec">
                <span className="tb-about-spec-num" data-count-to={spec.value}>
                  {spec.value}
                </span>
                <span className="tb-about-spec-label">{spec.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="tb-about-rail-section" ref={railRef} aria-label="A few tools">
          <div className="tb-about-rail-sticky">
            <div className="tb-about-rail-head">
              <span className="tb-about-kicker">The rail — a few of the 135</span>
              <span className="tb-about-rail-hint">Keep scrolling</span>
            </div>
            <div className="tb-about-rail-viewport">
              <div className="tb-about-rail-track" ref={railTrackRef}>
                {RAIL.map((item) => (
                  <div key={item.name} className={`tb-about-rail-card${item.origin ? ' is-origin' : ''}`}>
                    <span className="tb-about-rail-icon">
                      <Icon name={item.icon} size={18} />
                    </span>
                    <span className="tb-about-rail-name">{item.name}</span>
                    <span className="tb-about-rail-blurb">{item.blurb}</span>
                    {item.origin ? <span className="tb-about-rail-tag">The first tool</span> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="tb-about-section tb-about-invite" aria-label="The invitation">
          <span className="tb-about-kicker" data-reveal>
            04 — The invitation
          </span>
          <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
            Make it yours.
          </h2>
          <p className="tb-about-lede" data-reveal style={{ '--i': 2 } as CSSProperties}>
            Install Toolbox on your home screen or dock, or open the Store and see what else is waiting.
          </p>
          <div className="tb-about-actions" data-reveal style={{ '--i': 3 } as CSSProperties}>
            <button type="button" className="tb-about-btn is-primary" onClick={onInstall}>
              Install Toolbox
            </button>
            <button type="button" className="tb-about-btn" onClick={onOpenStore}>
              Open the Store
            </button>
          </div>
          <footer className="tb-about-footer">
            <span>Toolbox v2.0.0</span>
            <span>© 2026 · built by madselkie</span>
          </footer>
        </section>
      </div>
    </div>
  );
}

export default AboutPage;
