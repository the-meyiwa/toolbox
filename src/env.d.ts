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
