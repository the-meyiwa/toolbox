/// <reference types="vite/client" />

declare const __TOOLBOX_BUILD__: string;

declare module '*legacy-toolbox/js/lib/app-update.js' {
  export function installAppUpdate(): void;
}
declare module '*legacy-toolbox/js/lib/glass-contrast.js' {
  export function installGlassContrast(): void;
}
declare module '*legacy-toolbox/js/lib/music/popup.js' {
  export function installMusicShortcut(): void;
  export function openMusicPopup(opts?: { item?: unknown }): Promise<void>;
  export function closeMusicPopup(): void;
  export function isMusicPopupOpen(): boolean;
  export function openMusic(): void;
}
declare module '*legacy-toolbox/js/lib/quickstart/guide.js' {
  export function installQuickStart(): void;
  export function showQuickStartAtLaunch(): boolean;
  export function openQuickStart(opts?: { tool?: string | null; chapter?: number; fromLaunch?: boolean }): Promise<unknown>;
  export function showsAtStartup(): boolean;
  export function setShowAtStartup(on: boolean): void;
}
declare module '*legacy-toolbox/js/lib/calendar-dates.js' {
  export function isToolboxBirthday(now?: Date): boolean;
}
declare module '*legacy-toolbox/js/lib/install-app.js' {
  export function mountInstallBanner(wrap: HTMLElement | null): void;
  export function openInstallGuide(opts?: { family?: string; flow?: string }): void;
}
declare module '*legacy-toolbox/js/lib/web-app.js' {
  export function installWebAppMode(): void;
  export function isWebApp(win?: unknown): boolean;
}

declare module '*legacy-toolbox/js/lib/file-icons.js' {
  export function detectFileCategory(filename?: string, kind?: string | boolean): string;
  export function getFileTypeColor(filename?: string, kind?: string | boolean): string;
  export function getFileTypeIcon(
    filename?: string,
    kind?: string | boolean,
    size?: number,
  ): string;
}

declare module '*legacy-toolbox/js/registry/tools.js' {
  export interface LegacyToolMeta {
    id: string;
    name: string;
    description: string;
    category: string;
    secondary?: string[];
    keywords?: string[];
    accepts?: string[];
    produces?: string[];
    standalone?: boolean;
    hidden?: boolean;
    offline?: boolean;
    admin?: boolean;
    account?: boolean;
    hideSignedOut?: boolean;
    related?: string[];
    icon?: string;
    weight?: number;
  }
  export const TOOLS: LegacyToolMeta[];
}

declare module '*legacy-toolbox/js/tools/*.js' {
  const tool: {
    render: (container: HTMLElement) => void | Promise<void>;
    destroy?: () => void;
  };
  export default tool;
}

declare module '*legacy-toolbox/css/*.css' {}
declare module 'maplibre-gl/dist/maplibre-gl.css' {}

declare module '*legacy-toolbox/js/lib/assistant/markdown.js' {
  export function ensureKatex(): Promise<boolean>;
  export function katexReady(): boolean;
  export function cleanReplyText(text: string): string;
  export function renderMarkdown(
    text: string,
    opts?: { streaming?: boolean },
  ): { html: string; hasMath: boolean };
  export function patchHtml(el: HTMLElement, html: string): void;
  export function stableBoundary(text: string, from?: number): number;
  export function renderStreamingInto(el: HTMLElement, text: string): boolean;
  export function resetStreaming(el: HTMLElement | null): void;
  export function handleMarkdownClick(event: Event): void;
}

declare module '*legacy-toolbox/js/lib/svg-sanitize.js' {
  export function sanitizeSvg(svg: string): string;
}

declare module '*legacy-toolbox/js/lib/chess/engine.js' {
  export const WHITE: number;
  export const BLACK: number;
  export const PAWN: number;
  export const KNIGHT: number;
  export const BISHOP: number;
  export const ROOK: number;
  export const QUEEN: number;
  export const KING: number;
  export const EMPTY: number;
  export const F_CAPTURE: number;
  export const F_EP: number;
  export const F_CASTLE: number;
  export const F_DOUBLE: number;
  export const F_PROMO: number;
  export const START_FEN: string;
  export function typeOf(p: number): number;
  export function colorOf(p: number): number;
  export function moveFrom(m: number): number;
  export function moveTo(m: number): number;
  export function movePromo(m: number): number;
  export function moveFlags(m: number): number;
  export function sqName(s: number): string;
  export function sqFromName(n: string): number;
  export class Position {
    board: Int8Array;
    kings: number[];
    turn: number;
    castling: number;
    ep: number;
    halfmove: number;
    fullmove: number;
    constructor(fen?: string);
    clone(): Position;
    load(fen: string): void;
    fen(): string;
    inCheck(color?: number): boolean;
    legalMoves(): number[];
    make(m: number): void;
    unmake(): void;
    status(): {
      over: boolean;
      result?: string;
      reason?: string;
      check: boolean;
      moves: number[];
      claimable?: string | null;
    };
    toSan(m: number, legal?: number[]): string;
    fromSan(text: string): number;
    toUci(m: number): string;
    pieceAt(sq: number): number;
  }
  export function toPgn(opts: {
    sans: string[];
    result?: string;
    white?: string;
    black?: string;
    startFen?: string;
    date?: Date;
  }): string;
}

declare module '*legacy-toolbox/js/lib/chess/pieces.js' {
  export function pieceSvg(color: 'w' | 'b', type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'): string;
  export const PIECE_NAMES: Record<string, string>;
}

declare module '*legacy-toolbox/js/lib/chess/search.js' {
  import type { Position } from '*legacy-toolbox/js/lib/chess/engine.js';
  export class Searcher {
    search(
      pos: Position,
      opts?: { maxDepth?: number; timeMs?: number },
    ): { move: number; score: number; depth: number; nodes: number; mate: number; pv: number[] };
  }
  export function winChance(cp: number): number;
}

declare module '*legacy-toolbox/js/lib/chess/stockfish-bridge.js' {
  export class StockfishBridge {
    start(): Promise<void>;
    ask(message: {
      type: 'play' | 'analyse' | 'review';
      startFen: string;
      moves?: string[];
      level?: number;
      timeMs?: number;
      played?: string;
    }): Promise<{
      move: string;
      san: string;
      score: number;
      mate: number;
      depth: number;
      nodes: number;
      pv: string[];
      pvSan: string[];
    }>;
    cancel(): void;
  }
}
