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
  note: string;
}

const OPENER = {
  kicker: 'The short version',
  title: 'So I built my own.',
  lede: 'It started with one image that needed to become a PDF. Every site I tried had a terrible interface and was buried in ads.',
};

const BEATS: Beat[] = [
  {
    kicker: '01 — The start',
    lines: ['One image.', 'One PDF.', "That's all I wanted."],
    note: 'A single image that needed to become a PDF.',
  },
  {
    kicker: '02 — The noise',
    lines: ['Every site I tried', 'had a terrible UI', 'and was absolutely', 'engulfed in ads.'],
    note: 'Every single one. That was the whole search.',
  },
  {
    kicker: '03 — The decision',
    lines: ['Quick to open.', 'Simple to navigate.', 'Excellent to look at.'],
    note: 'So I built my own. Every tool since has been held to that bar.',
  },
];

interface BeatTiming {
  inStart: number;
  inEnd: number;
  outStart: number;
  outEnd: number;
}

/** One clock for the whole sequence: hero scroll progress, 0..1. */
const BEAT_TIMINGS: BeatTiming[] = [
  { inStart: 0.0, inEnd: 0.085, outStart: 0.255, outEnd: 0.315 },
  { inStart: 0.325, inEnd: 0.405, outStart: 0.565, outEnd: 0.625 },
  { inStart: 0.635, inEnd: 0.72, outStart: 0.94, outEnd: 1.0 },
];

const PRINCIPLE_WORDS = 'The rule never changed.'.split(' ');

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

interface Area {
  icon: IconName;
  title: string;
  body: string;
}

const AREAS: Area[] = [
  {
    icon: 'columns',
    title: 'Two workspaces',
    body: 'Standard for a focused home. Immersive for a full desktop with windows, a Dock and floating apps.',
  },
  {
    icon: 'apps',
    title: 'The Store',
    body: '135 user-facing tools and 4 developer plugins. Install one and it is simply there — no checkout.',
  },
  {
    icon: 'assistant',
    title: 'The Assistant',
    body: 'Cmd/Ctrl + K from anywhere. It knows the tool or file in front of you.',
  },
  {
    icon: 'folder',
    title: 'Files',
    body: 'One quiet place for everything you make, reachable straight from the home widgets.',
  },
  {
    icon: 'squarePen',
    title: 'Notes',
    body: 'Notes, checklists and journals, sitting beside your files.',
  },
  {
    icon: 'refresh',
    title: 'Automations',
    body: 'Recipes that run on their own: daily briefings, recurring reminders, weekly notes.',
  },
  {
    icon: 'palette',
    title: 'Settings',
    body: 'Themes, wallpapers, density, start page, notifications — all in one place.',
  },
  {
    icon: 'download',
    title: 'Install',
    body: 'Add Toolbox to your home screen or Dock, full screen, like any other app.',
  },
];

interface RailItem {
  icon: IconName;
  name: string;
  blurb: string;
  tag: string;
  origin?: boolean;
}

const RAIL: RailItem[] = [
  { icon: 'image', name: 'Image to PDF', blurb: 'The one that started it all.', tag: 'Images', origin: true },
  { icon: 'image', name: 'Image Converter', blurb: 'PNG, JPEG, WebP, AVIF — no upload.', tag: 'Images' },
  { icon: 'image', name: 'Image Compressor', blurb: 'Shrink files with a live quality preview.', tag: 'Images' },
  { icon: 'image', name: 'Image Resizer', blurb: 'By pixels or percent, ratio locked.', tag: 'Images' },
  { icon: 'eye', name: 'Image Metadata', blurb: 'Read EXIF and GPS — and strip it.', tag: 'Images' },
  { icon: 'file', name: 'PDF Merge', blurb: 'Combine PDFs and reorder the pages.', tag: 'PDF' },
  { icon: 'file', name: 'PDF Split', blurb: 'Ranges, every N pages, or a ZIP.', tag: 'PDF' },
  { icon: 'file', name: 'PDF Editor', blurb: 'Annotate, sign, redact, watermark.', tag: 'PDF' },
  { icon: 'text', name: 'Scribe', blurb: 'Documents to .docx, .odt and .md.', tag: 'Text' },
  { icon: 'text', name: 'Markdown Preview', blurb: 'Write Markdown, see HTML live.', tag: 'Text' },
  { icon: 'text', name: 'Word Counter', blurb: 'Words, reading time and limits.', tag: 'Text' },
  { icon: 'grid', name: 'Ledger', blurb: 'Spreadsheets with formulas and sheets.', tag: 'Numbers' },
  { icon: 'calculator', name: 'Calculator', blurb: 'Standard to graphing and RPN.', tag: 'Numbers' },
  { icon: 'activity', name: 'Math Utility', blurb: 'Exact CAS, calculus, statistics.', tag: 'Numbers' },
  { icon: 'refresh', name: 'Unit Converter', blurb: 'Length, weight, temperature, storage.', tag: 'Numbers' },
  { icon: 'code', name: 'Code Playground', blurb: 'JS, TypeScript, Python, SQL.', tag: 'Developer' },
  { icon: 'code', name: 'JSON Formatter', blurb: 'Beautify, minify and validate.', tag: 'Developer' },
  { icon: 'code', name: 'Regex Tester', blurb: 'Live match highlighting.', tag: 'Developer' },
  { icon: 'columns', name: 'Podium', blurb: 'Slide decks that save as .pptx.', tag: 'Business' },
  { icon: 'barChart', name: 'Invoice Generator', blurb: 'Line items, tax, save as PDF.', tag: 'Business' },
  { icon: 'barChart', name: 'Amortization Schedule', blurb: 'Loans, extra payments, interest saved.', tag: 'Business' },
  { icon: 'barChart', name: 'Runway & Burn Rate', blurb: 'Months of cash left, growth included.', tag: 'Business' },
  { icon: 'shield', name: 'Password Generator', blurb: 'Strong passwords, strength meter.', tag: 'Security' },
  { icon: 'shield', name: 'Contrast Checker', blurb: 'WCAG contrast and passing shades.', tag: 'Design' },
  { icon: 'palette', name: 'Color Converter', blurb: 'HEX, RGB and HSL in a blink.', tag: 'Design' },
  { icon: 'grid', name: 'QR Generator', blurb: 'Custom QR codes, PNG download.', tag: 'Design' },
  { icon: 'server', name: 'DNS Lookup', blurb: 'A, MX, TXT, CNAME for any domain.', tag: 'Networking' },
  { icon: 'activity', name: 'Timer & Stopwatch', blurb: 'Countdown, laps and a chime.', tag: 'Everyday' },
  { icon: 'squarePen', name: 'Notebook', blurb: 'Notes, checklists and journals.', tag: 'Everyday' },
  { icon: 'folder', name: 'Files', blurb: 'Everything, one quiet place.', tag: 'Everyday' },
  { icon: 'terminal', name: 'Terminal', blurb: 'A shell that opens in a blink.', tag: 'Everyday' },
  { icon: 'assistant', name: 'Assistant', blurb: 'Ask anything, from anywhere.', tag: 'Everyday' },
  { icon: 'globe', name: 'Maps', blurb: 'Places, directions and travel times.', tag: 'Everyday' },
  { icon: 'volume', name: 'Music', blurb: 'Your playlists and albums, in one place.', tag: 'Music' },
  { icon: 'layers', name: '3D Lab', blurb: 'Build 3D scenes, export GLB, OBJ, STL.', tag: 'Modeling' },
  { icon: 'eye', name: 'Anatomy Explorer', blurb: '927 anatomical structures in 3D.', tag: 'Modeling' },
  { icon: 'apps', name: 'Store', blurb: '135 tools, one install away.', tag: 'Everyday' },
  { icon: 'layers', name: 'Workspaces', blurb: 'Standard or Immersive. Your call.', tag: 'Everyday' },
  { icon: 'shield', name: 'Private by default', blurb: 'Sandboxed, offline-ready tools.', tag: 'Everywhere' },
];

const ALL_TOOLS: string[] = [
  '3D Lab', 'AI Watermark Remover', 'Algorithm Lab', 'Amortization Schedule', 'Anatomy Explorer',
  'Architecture Editor', 'Aspect Ratio', 'Assistant', 'Audio Analysis', 'Audio Tag & MP3 Editor',
  'Automations', 'Base64 Codec', 'Beam Calculator', 'Beat Maker', 'Bible', 'Books Library',
  'Break-Even Analysis', 'Browser', 'Business Days Calculator', 'Calculator', 'Calendar',
  'Cap Table & Dilution', 'Case Comparator', 'Case Converter', 'Case Digest', 'Chemical Compound Database',
  'Chemical Equation Balancer', 'Chess', 'Chord & Scale Finder', 'Clean Text', 'Code Playground', 'Code Tutor',
  'Color Converter', 'Color Palette', 'Composition Studio', 'Compound Interest', 'Construction Estimator',
  'Container Builder', 'Contrast Checker', 'Cosmetics Database', 'Cost Analyzer', 'Cron Parser', 'CSV to JSON',
  'Currency Exchange', 'Data Bot', 'Depreciation Schedule', 'Dictionary', 'Diseases & Pathology Database',
  'DNS Lookup', 'Document Analyzer', 'Domain Availability', 'Ear Training', 'Email Signature Builder',
  'Employee Cost Calculator', 'File Checksum', 'File Compressor', 'File Decompressor', 'Financial Analyzer',
  'Find & Replace', 'Flowchart to Code', 'Hash Generator', 'HTML Entity Codec', 'Image Compressor',
  'Image Converter', 'Image Cropper', 'Image Metadata', 'Image Resizer', 'Image to PDF', 'Instrument Tuner',
  'Invoice Generator', 'IP Lookup', 'JSON Formatter', 'JWT Decoder', 'Ledger', 'Legal Document Analyzer',
  'Legal PDF Bundle & Stamping', 'Legal Research Planner', 'Local File Drop', 'Logic Lab', 'Lorem Ipsum',
  'MAC Address Lookup', 'Mail Client', 'Maps', 'Margin & Markup', 'Markdown Preview', 'Math Utility',
  'Meeting Cost Calculator', 'Messaging', 'Metronome', 'Mind', 'Music', 'Music Theory Library', 'Notebook',
  'NPV, IRR & Payback', 'Number Base', 'Ohms Law & Power', 'Password Generator', 'PDF Editor', 'PDF Merge',
  'PDF Split', 'Percentage Calculator', 'Periodic Table of Elements', 'Piano & Instruments', 'Podium',
  'PTO & Leave Tracker', 'QR Generator', 'Quran', 'Random Number', 'Regex Tester', 'Remove Duplicates',
  'Resistor Colour Code', 'Reverse DNS Lookup', 'Runway & Burn Rate', 'Salary Converter', 'Scribe',
  'Sitemap & Robots Viewer', 'Slug Generator', 'Sort Lines', 'Sound Effects', 'Speaker Cleaner', 'Speed Test',
  'SSL Certificate Viewer', 'Stoichiometry & Reaction Yields', 'Study', 'Subnet Calculator', 'Sudoku',
  'Tech Device comparisons', 'Tempo & Delay Times', 'Text Diff', 'Timer & Stopwatch', 'Timesheet & Billables',
  'Timestamp Converter', 'Toolbox Admin', 'UML Diagram', 'Unit Converter', 'Unit Economics', 'URL Analyzer',
  'URL Codec', 'UUID Generator', 'VAT & Sales Tax', 'Vehicle Guide', 'Video Editor', 'Video Player',
  'Voltage Drop & Cable Size', 'Weather Forecast', 'WHOIS Lookup', 'Wiki', 'Word Counter',
];

const WALL_ROWS: string[][] = (() => {
  const rows: string[][] = [[], [], [], [], [], []];
  ALL_TOOLS.forEach((name, index) => {
    rows[index % 6]?.push(name);
  });
  return rows;
})();

interface CraftRow {
  k: string;
  v: string;
}

const CRAFT: CraftRow[] = [
  {
    k: 'Motion',
    v: 'Menus slide, they never pop. Every animation eases in and ends where it was headed — nothing stops halfway.',
  },
  {
    k: 'Depth',
    v: 'Floating white cards, a hairline border, a soft shadow. Enough to tell layers apart, never enough to shout.',
  },
  {
    k: 'Type',
    v: 'One family, tuned by size and tracking: headlines tight, labels small and spaced.',
  },
  {
    k: 'Keys',
    v: 'Search up front, and the Assistant on Cmd/Ctrl + K from any workspace.',
  },
  {
    k: 'Privacy',
    v: 'Sandboxed, offline-ready tools. Converters run in the tab — nothing is uploaded.',
  },
  {
    k: 'Focus',
    v: 'No splash screens, no cookie walls, no ads. Toolbox opens like a light switch.',
  },
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

interface BeatRefs {
  root: HTMLDivElement | null;
  kicker: HTMLSpanElement | null;
  lines: Array<HTMLSpanElement | null>;
  note: HTMLParagraphElement | null;
  rule: HTMLSpanElement | null;
}

export function AboutPage({ closing = false, onClose, onInstall, onOpenStore }: AboutPageProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openerInnerRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  const railTrackRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const scrollHintRef = useRef<HTMLDivElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
      const beatRefs = useRef<BeatRefs[]>(
        BEATS.map(() => ({ root: null, kicker: null, lines: [], note: null, rule: null })),
      );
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

  // Scroll-driven stage: opener handoff, hero beats, rail travel, progress bar.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    let raf = 0;
    let lastTime = 0;
    let heroTarget = 0;
    let heroSmooth = 0;
    let heroPrimed = false;

    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    // The beats run on one damped clock (hero progress 0..1): the kicker fades
    // in, the headline lines rise out of a mask one after another, the note
    // follows and a hairline fills while the beat is being read. Leaving
    // reverses the same motion, top line first.
    const paintBeats = (p: number) => {
      BEATS.forEach((_beat, index) => {
        const refs = beatRefs.current[index];
        const root = refs?.root;
        if (!refs || !root) return;

        const t = BEAT_TIMINGS[index] ?? { inStart: 0, inEnd: 0.1, outStart: 2, outEnd: 3 };
        const enter = smoothstep(t.inStart, t.inEnd, p);
        const leave = smoothstep(t.outStart, t.outEnd, p);
        const visible = enter > 0.001 && leave < 0.999;

        root.style.visibility = visible ? 'visible' : 'hidden';
        if (!visible) return;

        if (refs.kicker) {
          refs.kicker.style.opacity = (enter * (1 - leave)).toFixed(3);
          refs.kicker.style.transform = 'translate3d(0, ' + ((1 - enter) * 8 - leave * 8).toFixed(2) + 'px, 0)';
        }

        const count = refs.lines.length;
        const lineSpan = 0.55;
        const step = count > 1 ? (1 - lineSpan) / (count - 1) : 0;

        for (let i = 0; i < count; i += 1) {
          const line = refs.lines[i];
          if (!line) continue;
          const tin = easeOutCubic(clamp01((enter - i * step) / lineSpan));
          const tout = easeOutCubic(clamp01((leave - i * step) / lineSpan));
          const y = (1 - tin) * 112 - tout * 112;
          line.style.transform = 'translate3d(0, ' + y.toFixed(2) + '%, 0)';
        }

        if (refs.note) {
          const noteIn = smoothstep(0.45, 1, enter);
          refs.note.style.opacity = (noteIn * (1 - leave)).toFixed(3);
          refs.note.style.transform =
            'translate3d(0, ' + ((1 - noteIn) * 14 - leave * 10).toFixed(2) + 'px, 0)';
        }

        if (refs.rule) {
          const read = clamp01((p - t.inEnd) / Math.max(0.0001, t.outStart - t.inEnd));
          refs.rule.style.transform = 'scaleX(' + read.toFixed(4) + ')';
        }
      });
    };

    const read = () => {
      const vh = scroller.clientHeight;
      const scrollTop = scroller.scrollTop;
      const scrollerTop = scroller.getBoundingClientRect().top;

      const maxScroll = Math.max(1, scroller.scrollHeight - vh);
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = 'scaleX(' + clamp01(scrollTop / maxScroll).toFixed(4) + ')';
      }

      const opener = openerRef.current;
      const openerInner = openerInnerRef.current;
      if (opener && openerInner && !reducedMotion) {
        const rect = opener.getBoundingClientRect();
        const p = clamp01((scrollerTop - rect.top) / Math.max(1, rect.height));
        openerInner.style.transform = 'translate3d(0, ' + (-p * 64).toFixed(2) + 'px, 0)';
        openerInner.style.opacity = (1 - smoothstep(0.45, 1, p)).toFixed(3);
      }

      const hero = heroRef.current;
      if (hero) {
        const rect = hero.getBoundingClientRect();
        const span = Math.max(1, rect.height - vh);
        heroTarget = clamp01((scrollerTop - rect.top) / span);
        heroProgressRef.current = heroTarget;

        if (scrollHintRef.current) {
          scrollHintRef.current.style.opacity = (1 - smoothstep(0.0, 0.06, heroTarget)).toFixed(3);
        }

        if (!reducedMotion) {
          if (!heroPrimed) {
            heroSmooth = heroTarget;
            heroPrimed = true;
          }
          if (!raf) {
            lastTime = performance.now();
            raf = requestAnimationFrame(frame);
          }
        }
      }

      const rail = railRef.current;
      const track = railTrackRef.current;
      if (rail && track && !reducedMotion) {
        const rect = rail.getBoundingClientRect();
        const span = Math.max(1, rect.height - vh);
        const p = clamp01((scrollerTop - rect.top) / span);
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const maxShift = Math.max(0, track.scrollWidth - scroller.clientWidth + 56);
        track.style.transform = 'translate3d(' + (-maxShift * eased).toFixed(2) + 'px, 0, 0)';
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const k = 1 - Math.pow(0.0012, dt);
      heroSmooth += (heroTarget - heroSmooth) * k;
      if (Math.abs(heroTarget - heroSmooth) < 0.0004) heroSmooth = heroTarget;
      paintBeats(heroSmooth);
      if (heroSmooth !== heroTarget) raf = requestAnimationFrame(frame);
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
        <section className="tb-about-opener" ref={openerRef} aria-label="So I built my own">
          <div className="tb-about-opener-inner" ref={openerInnerRef}>
            <span className="tb-about-kicker" data-reveal>
              {OPENER.kicker}
            </span>
            <h1 className="tb-about-opener-title">
              {OPENER.title.split(' ').map((word, index) => (
                <span
                  key={word}
                  className="tb-about-word"
                  data-reveal
                  style={{ '--i': index } as CSSProperties}
                >
                  <span className="tb-about-word-inner">{word}</span>{' '}
                </span>
              ))}
            </h1>
            <p className="tb-about-opener-lede" data-reveal style={{ '--i': 4 } as CSSProperties}>
              {OPENER.lede}
            </p>
            <div className="tb-about-opener-cue" aria-hidden="true">
              <span>Scroll — it starts with one image</span>
              <span className="tb-about-hint-line" />
            </div>
          </div>
        </section>

        <section className="tb-about-hero" ref={heroRef} aria-label="The story">
          <div className="tb-about-stage" ref={stageRef}>
            <AboutScene stageRef={stageRef} progressRef={heroProgressRef} reducedMotion={reducedMotion} />
                <div className="tb-about-beats">
                  {BEATS.map((beat, index) => (
                    <div
                      key={beat.kicker}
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
                        {beat.kicker}
                      </span>
                      <h2 className="tb-about-beat-title">
                        {beat.lines.map((line, lineIndex) => (
                          <span key={line + '-' + lineIndex} className="tb-about-line">
                            <span
                              className={
                                'tb-about-line-inner' +
                                (index === BEATS.length - 1 && lineIndex === beat.lines.length - 1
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
                        className="tb-about-beat-note"
                        ref={(el) => {
                          beatRefs.current[index]!.note = el;
                        }}
                      >
                        {beat.note}
                      </p>
                      <span className="tb-about-beat-rule" aria-hidden="true">
                        <span
                          className="tb-about-beat-rule-fill"
                          ref={(el) => {
                            beatRefs.current[index]!.rule = el;
                          }}
                        />
                      </span>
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
            04 — The principle
          </span>
          <h2 className="tb-about-headline">
            {PRINCIPLE_WORDS.map((word, index) => (
              <span
                key={word + '-' + index}
                className="tb-about-word"
                data-reveal
                style={{ '--i': index } as CSSProperties}
              >
                <span className="tb-about-word-inner">{word}</span>{' '}
              </span>
            ))}
          </h2>
          <p className="tb-about-lede" data-reveal style={{ '--i': 3 } as CSSProperties}>
                Toolbox started as one small converter. Everything since has been held to the same three
                things.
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
              05 — The system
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

        <section className="tb-about-section tb-about-areas" aria-label="What lives in the window">
          <div className="tb-about-areas-head">
            <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
              What lives in the window.
            </h2>
            <span className="tb-about-areas-count" data-reveal>
              Eight parts, one place
            </span>
          </div>
          <div className="tb-about-areas-grid">
            {AREAS.map((area, index) => (
              <article
                key={area.title}
                className="tb-about-area"
                data-reveal
                style={{ '--i': index } as CSSProperties}
              >
                <span className="tb-about-area-icon">
                  <Icon name={area.icon} size={17} />
                </span>
                <h3>{area.title}</h3>
                <p>{area.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="tb-about-rail-section" ref={railRef} aria-label="The tools">
          <div className="tb-about-rail-sticky">
            <div className="tb-about-rail-head">
              <div className="tb-about-rail-copy">
                <span className="tb-about-kicker">06 — The tools</span>
                <h2 className="tb-about-headline tb-about-headline-sm">It kept growing from there.</h2>
                <p className="tb-about-lede">
                  A few of the 135 — converters, editors, calculators and the everyday utilities that ended up
                  living beside the first one.
                </p>
              </div>
              <span className="tb-about-rail-hint">Keep scrolling</span>
            </div>
            <div className="tb-about-rail-viewport">
              <div className="tb-about-rail-track" ref={railTrackRef}>
                {RAIL.map((item) => (
                  <div
                    key={item.name}
                    className={'tb-about-rail-card' + (item.origin ? ' is-origin' : '')}
                  >
                    <div className="tb-about-rail-top">
                      <span className="tb-about-rail-icon">
                        <Icon name={item.icon} size={18} />
                      </span>
                      <span className="tb-about-rail-tag">{item.tag}</span>
                    </div>
                    <span className="tb-about-rail-name">{item.name}</span>
                    <span className="tb-about-rail-blurb">{item.blurb}</span>
                    {item.origin ? <span className="tb-about-rail-first">The first tool</span> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="tb-about-wall" aria-label="Every tool on one wall">
          <div className="tb-about-wall-head">
            <span className="tb-about-kicker" data-reveal>
              07 — The wall
            </span>
            <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
              Everything, on one wall.
            </h2>
            <p className="tb-about-lede" data-reveal style={{ '--i': 2 } as CSSProperties}>
              Every tool in the Store — converters and editors, calculators and dashboards, a chemistry set and
              a law library — sharing one place and one design language.
            </p>
          </div>
          <div className="tb-about-marquee" aria-hidden="true">
            {WALL_ROWS.map((row, rowIndex) => (
              <div
                key={rowIndex}
                className={'tb-about-marquee-row' + (rowIndex % 2 === 1 ? ' is-reverse' : '')}
                style={{ animationDuration: row.length * 2.2 + 's' }}
              >
                {[0, 1].map((copyIndex) => (
                  <span key={copyIndex} className="tb-about-marquee-set">
                    {row.map((name) => (
                      <span key={copyIndex + '-' + name} className="tb-about-marquee-chip">
                        {name}
                      </span>
                    ))}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </section>

        <section className="tb-about-section tb-about-craft" aria-label="The details">
          <span className="tb-about-kicker" data-reveal>
            08 — The details
          </span>
          <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
            Excellent to look at, in practice.
          </h2>
          <p className="tb-about-lede" data-reveal style={{ '--i': 2 } as CSSProperties}>
            The standard starts at the setup screen and carries straight through every panel in the app.
          </p>
          <div className="tb-about-craft-list">
            {CRAFT.map((row, index) => (
              <div
                key={row.k}
                className="tb-about-craft-row"
                data-reveal
                style={{ '--i': index } as CSSProperties}
              >
                <span className="tb-about-craft-key">{row.k}</span>
                <p className="tb-about-craft-val">{row.v}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="tb-about-section tb-about-maker" aria-label="The maker">
          <span className="tb-about-kicker" data-reveal>
            09 — The maker
          </span>
          <h2 className="tb-about-headline tb-about-headline-sm" data-reveal>
            Designed and built by one person.
          </h2>
          <p className="tb-about-lede" data-reveal style={{ '--i': 2 } as CSSProperties}>
            Toolbox is designed, built and maintained by madselkie. Every tool is chosen and refined against
            the same rule — quick to open, simple to navigate, excellent to look at — so the whole Store feels
            like one product, not 135 of them.
          </p>
          <div className="tb-about-maker-sig" data-reveal style={{ '--i': 3 } as CSSProperties}>
            <span className="tb-about-maker-mark">M</span>
            <span className="tb-about-maker-name">
              <strong>Meyiwa-Meyigbene Nifemi Edun</strong>
              <span>madselkie — maker of Toolbox</span>
            </span>
          </div>
        </section>

        <section className="tb-about-section tb-about-invite" aria-label="The invitation">
          <span className="tb-about-kicker" data-reveal>
            10 — The invitation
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
