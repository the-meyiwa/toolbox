import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Icon } from '@design/index';
import { AboutScene } from './AboutScene';
import './about.css';

export interface AboutPageProps {
  /** True while the page is finishing its exit animation. */
  closing?: boolean;
  onClose: () => void;
  onInstall?: () => void;
  onOpenStore?: () => void;
}

interface Principle {
  num: string;
  name: string;
  body: string;
}

interface Chapter {
  num: string;
  kicker: string;
  shortLabel: string;
  lines: string[];
  accentLastLine?: boolean;
  copy: string;
  domains?: string[];
  principles?: Principle[];
  isClosing?: boolean;
}

const CHAPTERS: Chapter[] = [
  {
    num: '01',
    kicker: '01 — The start',
    shortLabel: 'The start',
    lines: ['One image.', 'One PDF.', 'That’s all I wanted.'],
    copy: 'A single image that needed to become a PDF.',
  },
  {
    num: '02',
    kicker: '02 — The noise',
    shortLabel: 'The noise',
    lines: ['Every site I tried', 'made a simple task', 'unnecessarily difficult.'],
    copy: 'Advertisements, clutter and interfaces that made simple things feel complicated.',
  },
  {
    num: '03',
    kicker: '03 — The decision',
    shortLabel: 'The decision',
    lines: ['Quick to open.', 'Simple to navigate.', 'Excellent to look at.'],
    accentLastLine: true,
    copy: 'So I built my own. Every tool since has been held to that standard.',
  },
  {
    num: '04',
    kicker: '04 — The evolution',
    shortLabel: 'The evolution',
    lines: ['One tool became many.', 'The standard stayed the same.'],
    copy: 'What started with a single utility grew into a collection of tools designed to solve different problems, without losing sight of the experience.',
    domains: [
      'Productivity',
      'Development',
      'Networking',
      'Education',
      'Documents',
      'Intelligence',
    ],
  },
  {
    num: '05',
    kicker: '05 — The philosophy',
    shortLabel: 'The philosophy',
    lines: ['Useful software should', 'respect your time.'],
    copy: 'We believe the best tools don’t get in your way. They help you get things done.',
    principles: [
      { num: '01', name: 'Purposeful', body: 'Every tool should solve a meaningful problem.' },
      { num: '02', name: 'Intuitive', body: 'Functionality should be easy to understand and use.' },
      { num: '03', name: 'Considered', body: 'Design is part of the experience, not an afterthought.' },
      { num: '04', name: 'Accessible', body: 'Useful capabilities should not be unnecessarily difficult to reach.' },
      { num: '05', name: 'Consistent', body: 'Every part of the ecosystem should feel like it belongs.' },
    ],
  },
  {
    num: '06',
    kicker: '06 — The closing',
    shortLabel: 'The closing',
    lines: ['There’s a tool for that.'],
    accentLastLine: true,
    copy: 'An evolving collection of useful software, built around a simple idea: make things easier.',
    isClosing: true,
  },
];

interface ChapterTiming {
  inStart: number;
  inEnd: number;
  dwell: number;
  outStart: number;
  outEnd: number;
}

/**
 * Scroll timeline (0..1) across all six chapters.
 * Each chapter's dwell point aligns cleanly with its corresponding stage in AboutScene
 * (0.0, 0.2, 0.4, 0.6, 0.8, 1.0).
 */
const TIMINGS: ChapterTiming[] = [
  { inStart: -0.06, inEnd: -0.005, dwell: 0.0, outStart: 0.115, outEnd: 0.155 },
  { inStart: 0.155, inEnd: 0.20, dwell: 0.20, outStart: 0.31, outEnd: 0.355 },
  { inStart: 0.355, inEnd: 0.40, dwell: 0.40, outStart: 0.51, outEnd: 0.555 },
  { inStart: 0.555, inEnd: 0.60, dwell: 0.60, outStart: 0.71, outEnd: 0.755 },
  { inStart: 0.755, inEnd: 0.80, dwell: 0.80, outStart: 0.905, outEnd: 0.945 },
  { inStart: 0.94, inEnd: 0.985, dwell: 1.0, outStart: 2.0, outEnd: 3.0 },
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

interface BeatRefs {
  root: HTMLDivElement | null;
  kicker: HTMLSpanElement | null;
  lines: Array<HTMLSpanElement | null>;
  copy: HTMLParagraphElement | null;
  extra: HTMLDivElement | null;
  rule: HTMLSpanElement | null;
}

const STACKED_QUERY = '(max-width: 960px), (max-aspect-ratio: 11/10), (max-height: 620px)';

export function AboutPage({ closing = false, onClose, onOpenStore }: AboutPageProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const runwayRef = useRef<HTMLElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const scrollHintRef = useRef<HTMLDivElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const progressRef = useRef(0);
  const beatRefs = useRef<BeatRefs[]>(
    CHAPTERS.map(() => ({ root: null, kicker: null, lines: [], copy: null, extra: null, rule: null })),
  );
  const stackedChapterRefs = useRef<Array<HTMLElement | null>>([]);

  const [activeChapter, setActiveChapter] = useState(0);
  const activeChapterRef = useRef(0);

  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const [isStacked, setIsStacked] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(STACKED_QUERY).matches,
  );

  // React to viewport & reduced-motion media query changes cleanly.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqStacked = window.matchMedia(STACKED_QUERY);
    const onReduced = () => setReducedMotion(mqReduced.matches);
    const onStacked = () => setIsStacked(mqStacked.matches);
    mqReduced.addEventListener?.('change', onReduced);
    mqStacked.addEventListener?.('change', onStacked);
    return () => {
      mqReduced.removeEventListener?.('change', onReduced);
      mqStacked.removeEventListener?.('change', onStacked);
    };
  }, []);

  // Move focus into the dialog on open without jumping scroll.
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

  const jumpToChapter = useCallback(
    (index: number) => {
      const scroller = scrollRef.current;
      if (!scroller) return;

      if (reducedMotion || isStacked) {
        const el = stackedChapterRefs.current[index];
        if (el) {
          el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
        }
        return;
      }

      const runway = runwayRef.current;
      if (!runway) return;
      const timing = TIMINGS[index];
      if (!timing) return;
      const span = Math.max(1, runway.offsetHeight - scroller.clientHeight);
      const targetTop = Math.round(timing.dwell * span);
      scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
    },
    [isStacked, reducedMotion],
  );

  // Scroll-driven narrative controller (supports both desktop sticky stage and mobile stacked flow).
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    let raf = 0;
    let lastTime = 0;
    let targetProgress = 0;
    let smoothProgress = 0;
    let primed = false;

    const updateActiveChapter = (p: number) => {
      const next = Math.min(CHAPTERS.length - 1, Math.max(0, Math.round(p * (CHAPTERS.length - 1))));
      if (next !== activeChapterRef.current) {
        activeChapterRef.current = next;
        setActiveChapter(next);
      }
    };

    const paintDesktopBeats = (p: number) => {
      CHAPTERS.forEach((_chapter, index) => {
        const refs = beatRefs.current[index];
        const root = refs?.root;
        if (!refs || !root) return;

        const t = TIMINGS[index]!;
        const enter = smoothstep(t.inStart, t.inEnd, p);
        const leave = smoothstep(t.outStart, t.outEnd, p);
        const visible = enter > 0.001 && leave < 0.999;

        root.style.visibility = visible ? 'visible' : 'hidden';
        root.style.pointerEvents = visible && enter > 0.6 && leave < 0.3 ? 'auto' : 'none';
        root.setAttribute('aria-hidden', visible ? 'false' : 'true');
        if (!visible) return;

        if (refs.kicker) {
          refs.kicker.style.opacity = (enter * (1 - leave)).toFixed(3);
          refs.kicker.style.transform =
            `translate3d(0, ${((1 - enter) * 8 - leave * 8).toFixed(2)}px, 0)`;
        }

        const count = refs.lines.length;
        const lineSpan = 0.56;
        const step = count > 1 ? (1 - lineSpan) / (count - 1) : 0;
        for (let i = 0; i < count; i += 1) {
          const line = refs.lines[i];
          if (!line) continue;
          const tin = easeOutCubic(clamp01((enter - i * step) / lineSpan));
          const tout = easeOutCubic(clamp01((leave - i * step) / lineSpan));
          const y = (1 - tin) * 112 - tout * 112;
          line.style.transform = `translate3d(0, ${y.toFixed(2)}%, 0)`;
        }

        if (refs.copy) {
          const copyIn = smoothstep(0.35, 1, enter);
          refs.copy.style.opacity = (copyIn * (1 - leave)).toFixed(3);
          refs.copy.style.transform =
            `translate3d(0, ${((1 - copyIn) * 14 - leave * 10).toFixed(2)}px, 0)`;
        }

        if (refs.extra) {
          const extraIn = smoothstep(0.5, 1, enter);
          refs.extra.style.opacity = (extraIn * (1 - leave)).toFixed(3);
          refs.extra.style.transform =
            `translate3d(0, ${((1 - extraIn) * 16 - leave * 12).toFixed(2)}px, 0)`;
        }

        if (refs.rule) {
          const denom = Math.max(0.0001, (t.outStart > 1 ? 1 : t.outStart) - Math.max(0, t.inEnd));
          const read = clamp01((p - Math.max(0, t.inEnd)) / denom);
          refs.rule.style.transform = `scaleX(${read.toFixed(4)})`;
        }
      });
    };

    const read = () => {
      const vh = scroller.clientHeight;
      const scrollTop = scroller.scrollTop;
      const maxScroll = Math.max(1, scroller.scrollHeight - vh);
      const overall = clamp01(scrollTop / maxScroll);

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${overall.toFixed(4)})`;
      }

      if (reducedMotion) {
        progressRef.current = overall;
        updateActiveChapter(overall);
        return;
      }

      if (isStacked) {
        // Compute continuous chapter progress from each chapter article's position
        // relative to the reading band just below the sticky mobile visual header.
        const scrollerRect = scroller.getBoundingClientRect();
        const anchorY = scrollerRect.top + vh * 0.46;
        const centers: number[] = [];
        for (let i = 0; i < CHAPTERS.length; i += 1) {
          const el = stackedChapterRefs.current[i];
          if (!el) continue;
          const r = el.getBoundingClientRect();
          centers.push(r.top + Math.min(r.height * 0.35, 110));
        }

        let p = overall;
        if (centers.length === CHAPTERS.length) {
          if (anchorY <= centers[0]!) {
            p = 0;
          } else if (anchorY >= centers[centers.length - 1]!) {
            p = 1;
          } else {
            for (let i = 0; i < centers.length - 1; i += 1) {
              const c0 = centers[i]!;
              const c1 = centers[i + 1]!;
              if (anchorY >= c0 && anchorY <= c1) {
                const seg = (anchorY - c0) / Math.max(1, c1 - c0);
                p = (i + seg) / (CHAPTERS.length - 1);
                break;
              }
            }
          }
        }

        progressRef.current = clamp01(p);
        updateActiveChapter(p);
        return;
      }

      const runway = runwayRef.current;
      if (runway) {
        const rect = runway.getBoundingClientRect();
        const scrollerTop = scroller.getBoundingClientRect().top;
        const span = Math.max(1, rect.height - vh);
        targetProgress = clamp01((scrollerTop - rect.top) / span);
        progressRef.current = targetProgress;
        updateActiveChapter(targetProgress);

        if (scrollHintRef.current) {
          scrollHintRef.current.style.opacity = (1 - smoothstep(0.0, 0.045, targetProgress)).toFixed(3);
        }

        if (!primed) {
          // Prime slightly below zero so Chapter 01 plays its quiet entrance on open.
          smoothProgress = -0.06;
          primed = true;
        }
        if (!raf) {
          lastTime = performance.now();
          raf = requestAnimationFrame(frame);
        }
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const k = 1 - Math.pow(0.0012, dt);
      smoothProgress += (targetProgress - smoothProgress) * k;
      if (Math.abs(targetProgress - smoothProgress) < 0.00035) {
        smoothProgress = targetProgress;
      }
      paintDesktopBeats(smoothProgress);
      if (smoothProgress !== targetProgress) {
        raf = requestAnimationFrame(frame);
      }
    };

    scroller.addEventListener('scroll', read, { passive: true });
    const resizeObserver = new ResizeObserver(read);
    resizeObserver.observe(scroller);
    read();

    return () => {
      scroller.removeEventListener('scroll', read);
      resizeObserver.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [isStacked, reducedMotion]);

  const renderChapterExtras = (chapter: Chapter) => {
    if (chapter.domains) {
      return (
        <ul className="tb-about-domains" aria-label="Areas of Toolbox">
          {chapter.domains.map((domain) => (
            <li key={domain} className="tb-about-domain">
              {domain}
            </li>
          ))}
        </ul>
      );
    }

    if (chapter.principles) {
      return (
        <ol className="tb-about-principles">
          {chapter.principles.map((p) => (
            <li key={p.num} className="tb-about-principle-row">
              <span className="tb-about-principle-num">{p.num}</span>
              <span className="tb-about-principle-text">
                <strong>{p.name}</strong> — {p.body}
              </span>
            </li>
          ))}
        </ol>
      );
    }

    if (chapter.isClosing) {
      return (
        <div className="tb-about-closing-block">
          <div className="tb-about-actions">
            <button type="button" className="tb-about-btn is-primary" onClick={onClose}>
              Return to Toolbox
            </button>
            {onOpenStore ? (
              <button type="button" className="tb-about-btn" onClick={onOpenStore}>
                Browse the Store
              </button>
            ) : null}
          </div>
          <p className="tb-about-colophon">
            <span>Toolbox</span>
            <span aria-hidden="true">·</span>
            <span>© 2026</span>
          </p>
        </div>
      );
    }

    return null;
  };

  const rootClassName = [
    'tb-about',
    closing ? 'is-closing' : '',
    reducedMotion ? 'is-reduced' : '',
    isStacked ? 'is-stacked' : '',
  ]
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
        <span className="tb-about-mark">
          Toolbox — {CHAPTERS[activeChapter]?.num ?? '01'} / 06
        </span>
      </header>
      <h1 className="tb-about-sr-only">About Toolbox</h1>

      <div className="tb-about-scroll" ref={scrollRef}>
        {reducedMotion ? (
          /* Reduced-motion editorial fallback: all six chapters paired with static visual states */
          <main className="tb-about-reduced-flow">
            {CHAPTERS.map((chapter, index) => (
              <article
                key={chapter.num}
                className="tb-about-reduced-chapter"
                ref={(el) => {
                  stackedChapterRefs.current[index] = el;
                }}
              >
                <div className="tb-about-reduced-copy">
                  <span className="tb-about-kicker">{chapter.kicker}</span>
                  <h2 className="tb-about-beat-title">
                    {chapter.lines.map((line, lineIndex) => (
                      <span
                        key={line}
                        className={
                          'tb-about-static-line' +
                          (chapter.accentLastLine && lineIndex === chapter.lines.length - 1
                            ? ' is-accent'
                            : '')
                        }
                      >
                        {line}
                      </span>
                    ))}
                  </h2>
                  <p className="tb-about-beat-copy">{chapter.copy}</p>
                  {renderChapterExtras(chapter)}
                </div>
                <div className="tb-about-reduced-visual">
                  <AboutScene progressRef={progressRef} staticStage={index} reducedMotion />
                </div>
              </article>
            ))}
          </main>
        ) : isStacked ? (
          /* Dedicated mobile / portrait editorial composition */
          <main className="tb-about-mobile">
            <div className="tb-about-mobile-stage">
              <div className="tb-about-mobile-visual">
                <AboutScene progressRef={progressRef} />
              </div>
              <nav className="tb-about-mobile-rail" aria-label="Chapters">
                {CHAPTERS.map((chapter, index) => (
                  <button
                    key={chapter.num}
                    type="button"
                    className={
                      'tb-about-mobile-pill' + (activeChapter === index ? ' is-current' : '')
                    }
                    aria-current={activeChapter === index ? 'step' : undefined}
                    onClick={() => jumpToChapter(index)}
                  >
                    <span className="tb-about-rail-num">{chapter.num}</span>
                    {activeChapter === index ? (
                      <span className="tb-about-mobile-pill-label">{chapter.shortLabel}</span>
                    ) : null}
                  </button>
                ))}
              </nav>
            </div>
            <div className="tb-about-mobile-stream">
              {CHAPTERS.map((chapter, index) => (
                <article
                  key={chapter.num}
                  className={
                    'tb-about-mobile-chapter' + (activeChapter === index ? ' is-active' : '')
                  }
                  ref={(el) => {
                    stackedChapterRefs.current[index] = el;
                  }}
                >
                  <span className="tb-about-kicker">{chapter.kicker}</span>
                  <h2 className="tb-about-beat-title">
                    {chapter.lines.map((line, lineIndex) => (
                      <span
                        key={line}
                        className={
                          'tb-about-static-line' +
                          (chapter.accentLastLine && lineIndex === chapter.lines.length - 1
                            ? ' is-accent'
                            : '')
                        }
                      >
                        {line}
                      </span>
                    ))}
                  </h2>
                  <p className="tb-about-beat-copy">{chapter.copy}</p>
                  {renderChapterExtras(chapter)}
                </article>
              ))}
            </div>
          </main>
        ) : (
          /* Desktop editorial experience: single unified sticky stage across all six chapters */
          <section className="tb-about-runway" ref={runwayRef} aria-label="The story of Toolbox">
            <div className="tb-about-stage">
              <div className="tb-about-stage-grid">
                <div className="tb-about-copy-col">
                  <div className="tb-about-beats">
                    {CHAPTERS.map((chapter, index) => (
                      <div
                        key={chapter.num}
                        className="tb-about-beat"
                        ref={(el) => {
                          beatRefs.current[index]!.root = el;
                        }}
                      >
                        <span
                          className="tb-about-kicker"
                          ref={(el) => {
                            beatRefs.current[index]!.kicker = el;
                          }}
                        >
                          {chapter.kicker}
                        </span>
                        <h2 className="tb-about-beat-title">
                          {chapter.lines.map((line, lineIndex) => (
                            <span key={line + '-' + lineIndex} className="tb-about-line">
                              <span
                                className={
                                  'tb-about-line-inner' +
                                  (chapter.accentLastLine && lineIndex === chapter.lines.length - 1
                                    ? ' is-accent'
                                    : '')
                                }
                                ref={(el) => {
                                  beatRefs.current[index]!.lines[lineIndex] = el;
                                }}
                              >
                                {line}
                              </span>
                            </span>
                          ))}
                        </h2>
                        <p
                          className="tb-about-beat-copy"
                          ref={(el) => {
                            beatRefs.current[index]!.copy = el;
                          }}
                        >
                          {chapter.copy}
                        </p>
                        {chapter.domains || chapter.principles || chapter.isClosing ? (
                          <div
                            className="tb-about-beat-extra"
                            ref={(el) => {
                              beatRefs.current[index]!.extra = el;
                            }}
                          >
                            {renderChapterExtras(chapter)}
                          </div>
                        ) : null}
                        {!chapter.isClosing ? (
                          <span className="tb-about-beat-rule" aria-hidden="true">
                            <span
                              className="tb-about-beat-rule-fill"
                              ref={(el) => {
                                beatRefs.current[index]!.rule = el;
                              }}
                            />
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="tb-about-visual-col">
                  <AboutScene progressRef={progressRef} />
                </div>
              </div>

              {/* Quiet clickable chapter index rail */}
              <nav className="tb-about-rail-nav" aria-label="Chapters">
                {CHAPTERS.map((chapter, index) => (
                  <button
                    key={chapter.num}
                    type="button"
                    className={
                      'tb-about-rail-item' + (activeChapter === index ? ' is-current' : '')
                    }
                    aria-current={activeChapter === index ? 'step' : undefined}
                    onClick={() => jumpToChapter(index)}
                  >
                    <span className="tb-about-rail-num">{chapter.num}</span>
                    <span className="tb-about-rail-label">{chapter.shortLabel}</span>
                  </button>
                ))}
              </nav>

              <div className="tb-about-hint" ref={scrollHintRef} aria-hidden="true">
                <span>Scroll to read</span>
                <span className="tb-about-hint-line" />
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default AboutPage;
