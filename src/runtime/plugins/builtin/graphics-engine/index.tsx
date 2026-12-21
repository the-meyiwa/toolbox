import { useState } from 'react';
import { Badge, Icon } from '@design/index';
import type { PluginInlineCardProps, ToolboxPlugin } from '../../types';

const GRAPHICS_PLUGIN_ID = 'plugin.toolbox.graphics-engine';

const GRAPHICS_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="15.5" r="2.5"/><circle cx="8.5" cy="15.5" r="2.5"/><path d="M12 2a10 10 0 1 0 10 10c0-1.6-1.3-3-3-3h-1.8a2 2 0 0 1-1.9-2.6L16 4"/></svg>';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [59, 130, 246];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return rgbToHex(v, v, v);
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return rgbToHex(hue2rgb(hn + 1 / 3) * 255, hue2rgb(hn) * 255, hue2rgb(hn - 1 / 3) * 255);
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const c = [r, g, b].map((v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function buildPalette(baseHex: string, harmony: string) {
  const [r, g, b] = hexToRgb(baseHex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const offsets: Record<string, Array<{ name: string; h: number; s: number; l: number }>> = {
    monochrome: [
      { name: 'Surface', h, s: Math.max(8, s - 35), l: 94 },
      { name: 'Tint', h, s: Math.max(12, s - 12), l: Math.min(82, l + 20) },
      { name: 'Base', h, s, l },
      { name: 'Shade', h, s: Math.min(95, s + 6), l: Math.max(20, l - 18) },
      { name: 'Deep', h, s: Math.min(90, s + 4), l: 12 },
    ],
    complementary: [
      { name: 'Primary', h, s, l },
      { name: 'Soft', h, s: Math.max(15, s - 20), l: Math.min(86, l + 22) },
      { name: 'Complement', h: h + 180, s, l },
      { name: 'Comp Deep', h: h + 180, s, l: Math.max(18, l - 20) },
      { name: 'Neutral', h, s: 8, l: 16 },
    ],
    analogous: [
      { name: 'Cooler', h: h - 30, s, l },
      { name: 'Primary', h, s, l },
      { name: 'Warmer', h: h + 30, s, l },
      { name: 'Accent', h: h + 60, s: Math.min(92, s + 8), l: Math.max(36, l - 6) },
      { name: 'Canvas', h, s: 10, l: 95 },
    ],
    triadic: [
      { name: 'Primary', h, s, l },
      { name: 'Triad B', h: h + 120, s, l },
      { name: 'Triad C', h: h + 240, s, l },
      { name: 'Light', h, s: 12, l: 94 },
      { name: 'Ink', h, s: 14, l: 14 },
    ],
  };
  const chosen = offsets[harmony] || offsets.analogous!;
  return chosen.map((c) => {
    const hex = hslToHex(c.h, c.s, c.l);
    const onWhite = contrastRatio(hex, '#FFFFFF');
    const onBlack = contrastRatio(hex, '#111111');
    return {
      name: c.name,
      hex,
      bestInk: onWhite >= onBlack ? '#FFFFFF' : '#111111',
      bestContrast: Math.max(onWhite, onBlack),
    };
  });
}

function GraphicsPaletteCard({ payload }: PluginInlineCardProps) {
  const baseHex = typeof payload.baseHex === 'string' ? payload.baseHex : '#2563EB';
  const harmony = typeof payload.harmony === 'string' ? payload.harmony : 'analogous';
  const swatches = buildPalette(baseHex, harmony);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  return (
    <div className="tb-ast-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="tb-ast-card-head" style={{ padding: 0, borderBottom: 'none' }}>
        <div className="tb-ast-card-title">
          <Icon name="palette" size={13} />
          <span>Graphics Palette · {harmony}</span>
          <Badge>{baseHex.toUpperCase()}</Badge>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))', gap: 8 }}>
        {swatches.map((sw) => (
          <button
            key={`${sw.name}-${sw.hex}`}
            type="button"
            className="tb-choice-card"
            onClick={() => {
              void navigator.clipboard?.writeText(sw.hex);
              setCopiedHex(sw.hex);
              setTimeout(() => setCopiedHex(null), 1200);
            }}
            style={{
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 12,
              background: sw.hex,
              color: sw.bestInk,
              padding: '18px 10px 10px',
            }}
          >
            <strong style={{ fontSize: 12 }}>{sw.name}</strong>
            <span style={{ fontSize: 11, fontFamily: 'var(--tb-font-mono)', opacity: 0.9 }}>
              {copiedHex === sw.hex ? 'Copied' : sw.hex}
            </span>
            <span style={{ fontSize: 10, opacity: 0.8 }}>
              {sw.bestContrast}:1 {sw.bestContrast >= 7 ? 'AAA' : sw.bestContrast >= 4.5 ? 'AA' : 'Large'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export const graphicsEnginePlugin: ToolboxPlugin = {
  manifest: {
    id: GRAPHICS_PLUGIN_ID,
    name: 'Graphics Engine',
    shortName: 'Graphics Engine',
    version: '1.0.0',
    description:
      'Modular graphics processing and visual operations engine providing color harmony generation, WCAG contrast checks, and extensible vector/shader hooks.',
    category: 'graphics',
    author: { id: 'toolbox', name: 'Toolbox Core', verified: true },
    icon: { kind: 'svg', svg: GRAPHICS_ICON_SVG },
    capabilities: [
      {
        id: 'graphics.palette',
        name: 'Color Harmony & WCAG Contrast',
        description: 'Generate balanced palettes from any base color with live AA/AAA contrast ratings.',
        status: 'active',
      },
      {
        id: 'graphics.filters',
        name: 'Raster & Vector Pipeline',
        description: 'Extensible surface for future image filtering, SVG transforms, and GPU shaders.',
        status: 'extensible',
      },
    ],
    permissions: ['assistant:tools', 'assistant:ui', 'canvas:draw'],
    dependencies: [],
    assistantSummary:
      'Use graphics_generate_palette when the user asks to build a color palette, check color contrast, or explore visual color harmonies.',
    defaultInstalled: false,
  },

  inlineCards: {
    'graphics-palette': GraphicsPaletteCard,
  },

  assistantTools: [
    {
      definition: {
        type: 'function',
        function: {
          name: 'graphics_generate_palette',
          description:
            'Generate a harmonious color palette with WCAG contrast ratios from a base hex color and render interactive swatches.',
          parameters: {
            type: 'object',
            properties: {
              baseHex: { type: 'string', description: 'Base hex color (e.g. "#2563EB").' },
              harmony: {
                type: 'string',
                enum: ['analogous', 'complementary', 'triadic', 'monochrome'],
                description: 'Color harmony rule.',
              },
            },
          },
        },
      },
      async execute(args) {
        const baseHex = typeof args.baseHex === 'string' && /^#?[0-9a-f]{3,6}$/i.test(args.baseHex.trim())
          ? (args.baseHex.trim().startsWith('#') ? args.baseHex.trim() : `#${args.baseHex.trim()}`)
          : '#2563EB';
        const harmony = typeof args.harmony === 'string' ? args.harmony : 'analogous';
        const swatches = buildPalette(baseHex, harmony);
        return {
          ok: true,
          summary: `Generated ${harmony} palette from ${baseHex.toUpperCase()}`,
          data: { baseHex, harmony, swatches },
          card: {
            kind: 'plugin-card',
            pluginId: GRAPHICS_PLUGIN_ID,
            cardType: 'graphics-palette',
            title: `Graphics Palette (${harmony})`,
            payload: { baseHex, harmony },
          },
        };
      },
    },
  ],
};
