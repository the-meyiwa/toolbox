/// <reference types="vite/client" />

declare const __TOOLBOX_BUILD__: string;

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
