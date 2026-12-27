import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, FileTypeIcon, Icon } from '@design/index';

const LazyInteractiveWidgetCard = lazy(() => import('./InteractiveWidgets'));
import { resolveEnvironmentsApiBase } from '@kernel/execution/environments-client';
import {
  closeAssistantBrowserSession,
  getActiveAssistantBrowserSessionId,
  type AssistantInlineCard,
} from '@runtime/assistant/assistant-tools';
import { getLoomDevelopmentEnvironment } from '@runtime/assistant/loom-dev-env';
import type { HostBridge } from '@runtime/bridge/host-bridge';
import { SandboxFrame } from '@runtime/hosts/iframe-host';
import type { ToolboxSDK } from '@sdk/types';
import {
  handleMarkdownClick,
  renderMarkdown,
  renderStreamingInto,
  resetStreaming,
} from '../../../legacy-toolbox/js/lib/assistant/markdown.js';
import { sanitizeSvg } from '../../../legacy-toolbox/js/lib/svg-sanitize.js';
import { mountLegacyToolResult } from '@runtime/legacy-bridge/assistant-bridge';

const CHART_PALETTE = [
  '#3b82f6',
  '#ec4899',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ef4444',
  '#84cc16',
];

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadSvgAsPng(svgMarkup: string, filename: string): void {
  const safe = sanitizeSvg(svgMarkup) || svgMarkup;
  const parser = new DOMParser();
  const doc = parser.parseFromString(safe, 'image/svg+xml');
  const svgEl = doc.documentElement;
  const vb = svgEl.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  const vbW = vb && vb.length === 4 ? (vb[2] ?? 0) : 0;
  const vbH = vb && vb.length === 4 ? (vb[3] ?? 0) : 0;
  const width = (vbW > 0 ? vbW : Number(svgEl.getAttribute('width')) || 720) * 2;
  const height = (vbH > 0 ? vbH : Number(svgEl.getAttribute('height')) || 420) * 2;

  const svgBlob = new Blob([safe], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(3200, Math.max(320, Math.round(width)));
    canvas.height = Math.min(2400, Math.max(240, Math.round(height)));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((png) => {
        if (png) downloadBlob(png, filename);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

function safeSlug(title: string): string {
  return (title || 'asset')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'asset';
}

/**
 * Extracts inline ```svg ... ``` fences from completed markdown so models that
 * draw SVG directly in text still get rendered as crisp visual drawings.
 */
function splitInlineSvgFences(text: string, streaming: boolean): Array<{ kind: 'md' | 'svg'; content: string }> {
  if (streaming || !text.includes('```svg')) {
    return [{ kind: 'md', content: text }];
  }
  const segments: Array<{ kind: 'md' | 'svg'; content: string }> = [];
  const re = /```svg\s*\n([\s\S]*?)```/gi;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ kind: 'md', content: text.slice(last, match.index) });
    }
    const body = (match[1] || '').trim();
    if (body.includes('<svg')) {
      segments.push({ kind: 'svg', content: body });
    } else {
      segments.push({ kind: 'md', content: match[0] });
    }
    last = re.lastIndex;
  }
  if (last < text.length) {
    segments.push({ kind: 'md', content: text.slice(last) });
  }
  return segments;
}

const MarkdownChunk = memo(function MarkdownChunk({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [katexTick, setKatexTick] = useState(0);

  useEffect(() => {
    const onReady = () => setKatexTick((n) => n + 1);
    window.addEventListener('toolbox:katex-ready', onReady);
    return () => window.removeEventListener('toolbox:katex-ready', onReady);
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (!text) {
      resetStreaming(el);
      el.innerHTML = '';
      return;
    }
    if (streaming) {
      const hasMath = renderStreamingInto(el, text);
      if (hasMath) el.dataset.math = '1';
      return;
    }
    resetStreaming(el);
    const { html, hasMath } = renderMarkdown(text, { streaming: false });
    el.innerHTML = html;
    if (hasMath) {
      el.dataset.math = '1';
    } else {
      delete el.dataset.math;
    }
  }, [text, streaming, katexTick]);

  const onClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    handleMarkdownClick(e.nativeEvent);
  }, []);

  return <div ref={hostRef} className="tb-ast-md" onClick={onClick} />;
});

export const AssistantMarkdown = memo(function AssistantMarkdown({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const segments = useMemo(() => splitInlineSvgFences(text, streaming), [text, streaming]);

  return (
    <div className="tb-ast-md-wrap">
      {segments.map((seg, i) =>
        seg.kind === 'svg' ? (
          <SvgIllustrationCard
            key={`inline-svg-${i}`}
            title="Illustration"
            svg={seg.content}
          />
        ) : (
          <MarkdownChunk key={`md-${i}`} text={seg.content} streaming={streaming} />
        ),
      )}
    </div>
  );
});

function SvgIllustrationCard({
  title,
  caption,
  svg,
}: {
  title: string;
  caption?: string;
  svg: string;
}) {
  const safeSvg = useMemo(() => sanitizeSvg(svg), [svg]);
  const slug = safeSlug(title);

  return (
    <div className="tb-ast-card tb-ast-card-svg">
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="palette" size={13} />
          <span>{title}</span>
        </div>
        <div className="tb-ast-card-actions">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => downloadBlob(new Blob([safeSvg], { type: 'image/svg+xml' }), `${slug}.svg`)}
          >
            <Icon name="download" size={12} /> SVG
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => downloadSvgAsPng(safeSvg, `${slug}.png`)}
          >
            <Icon name="image" size={12} /> PNG
          </Button>
        </div>
      </div>
      <div
        className="tb-ast-svg-stage"
        dangerouslySetInnerHTML={{ __html: safeSvg }}
      />
      {caption ? <div className="tb-ast-card-caption">{caption}</div> : null}
    </div>
  );
}

function buildChartSvg(card: Extract<AssistantInlineCard, { kind: 'chart' }>): string {
  const W = 620;
  const H = 280;
  const padL = 54;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const unit = card.unit || '';

  const esc = (s: string) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  if (card.chartType === 'pie') {
    const values = card.series[0]?.values ?? [];
    const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = 190;
    const cy = H / 2;
    const r = 98;
    let angle = -Math.PI / 2;
    const slices: string[] = [];
    const legend: string[] = [];
    values.forEach((v, idx) => {
      const frac = Math.max(0, v) / total;
      const next = angle + frac * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(next);
      const y2 = cy + r * Math.sin(next);
      const large = frac > 0.5 ? 1 : 0;
      const color = CHART_PALETTE[idx % CHART_PALETTE.length];
      if (frac >= 0.999) {
        slices.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" />`);
      } else if (frac > 0) {
        slices.push(
          `<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" stroke="#ffffff" stroke-width="1.5" />`,
        );
      }
      const label = card.labels[idx] || `Item ${idx + 1}`;
      const pct = Math.round(frac * 100);
      const ly = 44 + idx * 24;
      if (ly < H - 16) {
        legend.push(
          `<rect x="330" y="${ly - 10}" width="11" height="11" rx="3" fill="${color}" />` +
            `<text x="348" y="${ly}" font-size="12" fill="currentColor">${esc(label)}: ${v}${esc(unit)} (${pct}%)</text>`,
        );
      }
      angle = next;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${slices.join('')}${legend.join('')}</svg>`;
  }

  const allVals = card.series.flatMap((s) => s.values);
  const rawMax = Math.max(0, ...allVals);
  const rawMin = Math.min(0, ...allVals);
  const span = rawMax - rawMin || 1;
  const maxVal = rawMax + span * 0.08;
  const minVal = rawMin < 0 ? rawMin - span * 0.08 : 0;
  const range = maxVal - minVal || 1;
  const yOf = (v: number) => padT + plotH - ((v - minVal) / range) * plotH;

  const gridLines: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const v = minVal + (range * i) / 4;
    const y = yOf(v);
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="3 3" />`,
      `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="currentColor" fill-opacity="0.65">${Number(v.toFixed(1))}${esc(unit)}</text>`,
    );
  }

  const count = Math.max(card.labels.length, ...card.series.map((s) => s.values.length), 1);
  const xLabels: string[] = [];
  const step = Math.max(1, Math.ceil(count / 8));
  for (let i = 0; i < count; i += step) {
    const x =
      card.chartType === 'bar'
        ? padL + ((i + 0.5) / count) * plotW
        : padL + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW);
    const lbl = (card.labels[i] ?? String(i + 1)).slice(0, 14);
    xLabels.push(
      `<text x="${x.toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">${esc(lbl)}</text>`,
    );
  }

  const shapes: string[] = [];
  if (card.chartType === 'bar') {
    const groupW = plotW / count;
    const sCount = card.series.length;
    const barW = Math.max(6, Math.min(34, (groupW * 0.74) / sCount));
    const baseY = yOf(0);
    card.series.forEach((s, si) => {
      const color = s.color || CHART_PALETTE[si % CHART_PALETTE.length];
      s.values.forEach((v, i) => {
        const cx = padL + (i + 0.5) * groupW;
        const x = cx - (barW * sCount) / 2 + si * barW;
        const y = yOf(v);
        const top = Math.min(y, baseY);
        const h = Math.max(2, Math.abs(baseY - y));
        shapes.push(
          `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${(barW - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}" />`,
        );
      });
    });
  } else {
    card.series.forEach((s, si) => {
      const color = s.color || CHART_PALETTE[si % CHART_PALETTE.length];
      const pts = s.values.map((v, i) => ({
        x: padL + (count === 1 ? plotW / 2 : (i / (count - 1)) * plotW),
        y: yOf(v),
      }));
      if (card.chartType === 'line' || card.chartType === 'area') {
        const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        if (card.chartType === 'area' && pts.length > 1) {
          const baseY = yOf(minVal);
          const areaD = `${d} L ${pts[pts.length - 1]!.x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0]!.x.toFixed(1)} ${baseY.toFixed(1)} Z`;
          shapes.push(`<path d="${areaD}" fill="${color}" fill-opacity="0.18" />`);
        }
        shapes.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`);
      }
      pts.forEach((p) => {
        shapes.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="${color}" stroke="#ffffff" stroke-width="1.2" />`);
      });
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${gridLines.join('')}${shapes.join('')}${xLabels.join('')}</svg>`;
}

function ChartCard({ card }: { card: Extract<AssistantInlineCard, { kind: 'chart' }> }) {
  const svgMarkup = useMemo(() => buildChartSvg(card), [card]);
  const slug = safeSlug(card.title);

  return (
    <div className="tb-ast-card">
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="barChart" size={13} />
          <span>{card.title}</span>
          <Badge>{card.chartType}</Badge>
        </div>
        <div className="tb-ast-card-actions">
          <Button size="sm" variant="ghost" onClick={() => downloadSvgAsPng(svgMarkup, `${slug}.png`)}>
            <Icon name="download" size={12} /> PNG
          </Button>
        </div>
      </div>
      <div className="tb-ast-chart-stage" dangerouslySetInnerHTML={{ __html: svgMarkup }} />
      {card.chartType !== 'pie' && card.series.length > 1 ? (
        <div className="tb-ast-chart-legend">
          {card.series.map((s, idx) => (
            <span key={`${s.name}-${idx}`} className="tb-ast-legend-item">
              <span
                className="tb-ast-legend-dot"
                style={{ background: s.color || CHART_PALETTE[idx % CHART_PALETTE.length] }}
              />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      {card.caption ? <div className="tb-ast-card-caption">{card.caption}</div> : null}
    </div>
  );
}

function HtmlPreviewCard({
  card,
  sdk,
}: {
  card: Extract<AssistantInlineCard, { kind: 'html-preview' }>;
  sdk: ToolboxSDK;
}) {
  const [expanded, setExpanded] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const srcDoc = useMemo(() => {
    const safeCss = (card.css || '').replace(/<\/style/gi, '<\\/style');
    const safeJs = (card.js || '').replace(/<\/script/gi, '<\\/script');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 12px; font-family: system-ui, -apple-system, sans-serif; background: #ffffff; color: #111827; }
  ${safeCss}
</style>
</head>
<body>
${card.html}
${safeJs ? `<script>\n${safeJs}\n</script>` : ''}
</body>
</html>`;
  }, [card.html, card.css, card.js]);

  return (
    <div className={`tb-ast-card tb-ast-card-preview${expanded ? ' is-expanded' : ''}`}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="code" size={13} />
          <span>{card.title}</span>
          <Badge>Live Preview</Badge>
        </div>
        <div className="tb-ast-card-actions">
          <Button size="sm" variant="ghost" onClick={() => setReloadNonce((n) => n + 1)} title="Reload preview">
            <Icon name="refresh" size={12} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setExpanded((e) => !e)}
            title={expanded ? 'Collapse preview' : 'Expand preview'}
          >
            <Icon name={expanded ? 'restore' : 'maximize'} size={12} />
          </Button>
          {sdk.system?.entitlements?.can('dev.studio.local') ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void sdk.system?.launchApp?.('com.toolbox.studio');
              }}
              title="Open Developer Studio"
            >
              <Icon name="studio" size={12} /> Studio
            </Button>
          ) : null}
        </div>
      </div>
      <iframe
        key={reloadNonce}
        title={card.title}
        className="tb-ast-preview-frame"
        style={{ height: expanded ? 480 : card.height || 320 }}
        sandbox="allow-scripts allow-forms allow-modals"
        srcDoc={srcDoc}
      />
      {card.caption ? <div className="tb-ast-card-caption">{card.caption}</div> : null}
    </div>
  );
}

function LiveBrowserCard({
  card,
  sdk,
}: {
  card: Extract<AssistantInlineCard, { kind: 'live-browser' }>;
  sdk: ToolboxSDK;
}) {
  const [live, setLive] = useState(() => getActiveAssistantBrowserSessionId(sdk) === card.sessionId);
  const [ended, setEnded] = useState(false);
  const [control, setControl] = useState(false);
  const [url, setUrl] = useState(card.url || '');
  const [shot, setShot] = useState<string | null>(card.image || null);
  const [steps, setSteps] = useState<string[]>(card.did || []);
  const [ripple, setRipple] = useState<{ id: number; x: number; y: number } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<HTMLInputElement>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const typedRef = useRef('');
  const typeTimerRef = useRef<number | null>(null);
  const wheelAccRef = useRef(0);
  const wheelTimerRef = useRef<number | null>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const auth = sdk.system?.auth;
    if (!auth) return {};
    const token =
      typeof auth.ensureValidAccessToken === 'function'
        ? await auth.ensureValidAccessToken(false).catch(() => null)
        : auth.getAccessToken();
    return token && token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {};
  }, [sdk.system?.auth]);

  const sendInput = useCallback(
    async (body: Record<string, unknown>) => {
      const base = resolveEnvironmentsApiBase();
      const headers = await getAuthHeaders();
      const res = await fetch(`${base}/api/browser/input`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ id: card.sessionId, ...body }),
      });
      if (res.status === 410) {
        setLive(false);
        setControl(false);
        setEnded(true);
      }
    },
    [card.sessionId, getAuthHeaders],
  );

  const queueInput = useCallback(
    (body: Record<string, unknown>) => {
      chainRef.current = chainRef.current.then(() => sendInput(body)).catch(() => {});
    },
    [sendInput],
  );

  // Stream live screencast frames over SSE while this browser session is active
  useEffect(() => {
    if (!live || ended) return;
    const abort = new AbortController();
    let mounted = true;
    void (async () => {
      try {
        const base = resolveEnvironmentsApiBase();
        const headers = await getAuthHeaders();
        const res = await fetch(`${base}/api/browser/live?id=${encodeURIComponent(card.sessionId)}`, {
          headers,
          signal: abort.signal,
        });
        if (!res.ok || !res.body) {
          if (mounted) setLive(false);
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done || !mounted) break;
          buf += dec.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const line = chunk.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const ev = JSON.parse(line.slice(6)) as {
                type?: string;
                data?: string;
                url?: string;
                did?: string;
              };
              if (ev.type === 'frame' && ev.data) {
                setShot(`data:image/jpeg;base64,${ev.data}`);
              } else if (ev.type === 'nav' && ev.url) {
                setUrl(ev.url);
              } else if (ev.type === 'step' && ev.did) {
                setSteps((prev) => [...prev, ev.did!]);
              } else if (ev.type === 'closed') {
                setLive(false);
                setControl(false);
                setEnded(true);
                return;
              }
            } catch {
              /* ignore malformed chunk */
            }
          }
        }
      } catch {
        /* aborted or closed */
      }
      if (mounted) setLive(false);
    })();
    return () => {
      mounted = false;
      abort.abort();
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    };
  }, [card.sessionId, ended, getAuthHeaders, live]);

  const flushTyping = useCallback(() => {
    if (typeTimerRef.current) {
      window.clearTimeout(typeTimerRef.current);
      typeTimerRef.current = null;
    }
    if (typedRef.current) {
      const text = typedRef.current;
      typedRef.current = '';
      queueInput({ kind: 'type', text });
    }
  }, [queueInput]);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!control || !stageRef.current) return;
    e.preventDefault();
    keysRef.current?.focus({ preventScroll: true });
    flushTyping();
    const rect = stageRef.current.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    queueInput({ kind: 'click', x: rx, y: ry });
    const rid = Date.now();
    setRipple({ id: rid, x: e.clientX - rect.left, y: e.clientY - rect.top });
    window.setTimeout(() => setRipple((cur) => (cur?.id === rid ? null : cur)), 600);
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!control || !stageRef.current) return;
    e.preventDefault();
    wheelAccRef.current += e.deltaY;
    const rect = stageRef.current.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      const dy = wheelAccRef.current;
      wheelAccRef.current = 0;
      queueInput({ kind: 'scroll', dy, x: rx, y: ry });
    }, 60);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!control) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      flushTyping();
      queueInput({ kind: 'key', key: 'SelectAll' });
      return;
    }
    const special = new Set([
      'Enter',
      'Backspace',
      'Tab',
      'Escape',
      'ArrowDown',
      'ArrowUp',
      'ArrowLeft',
      'ArrowRight',
      'PageDown',
      'PageUp',
    ]);
    if (special.has(e.key)) {
      e.preventDefault();
      flushTyping();
      queueInput({ kind: 'key', key: e.key });
    }
  };

  const safeHref = /^https?:\/\//i.test(url) ? url : null;

  return (
    <div
      className={`tb-lb-card${live ? ' is-live' : ''}${control ? ' is-control' : ''}${ended ? ' is-ended' : ''}`}
    >
      <div className="tb-lb-chrome">
        <span className="tb-lb-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <div className="tb-lb-url" title={url}>
          <Icon name={/^https:/i.test(url) ? 'shield' : 'globe'} size={12} />
          <span className="tb-lb-url-text">{url || card.title}</span>
        </div>
        <span className="tb-lb-status">{ended ? 'Closed' : live ? 'Live' : 'Snapshot'}</span>
      </div>

      {shot ? (
        <div
          ref={stageRef}
          className="tb-lb-stage"
          onClick={handleStageClick}
          onWheel={handleStageWheel}
        >
          <img className="tb-lb-shot" src={shot} alt={card.title || 'Live browser viewport'} />
          {control ? (
            <span className="tb-lb-badge">
              <Icon name="hand" size={12} />
              <span>You have the controls: click, scroll, and type</span>
            </span>
          ) : null}
          {ripple ? (
            <span className="tb-lb-ripple" style={{ left: ripple.x, top: ripple.y }} aria-hidden="true" />
          ) : null}
          <input
            ref={keysRef}
            className="tb-lb-keys"
            aria-label="Type into live browser page"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onKeyDown={handleKeyDown}
            onInput={(e) => {
              const target = e.currentTarget;
              typedRef.current += target.value;
              target.value = '';
              if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
              typeTimerRef.current = window.setTimeout(flushTyping, 120);
            }}
          />
        </div>
      ) : null}

      <div className="tb-lb-foot">
        <details className="tb-lb-did" open={Boolean(card.error)}>
          <summary>
            <Icon name="list" size={13} />
            <span>
              {steps.length} step{steps.length === 1 ? '' : 's'}
            </span>
            {card.error ? <b className="tb-lb-err">· {card.error}</b> : null}
          </summary>
          {steps.length > 0 ? (
            <ol className="tb-lb-steps">
              {steps.map((s, idx) => (
                <li key={`${idx}-${s.slice(0, 16)}`}>{s}</li>
              ))}
            </ol>
          ) : null}
        </details>

        <div className="tb-lb-actions">
          {live && !ended ? (
            <>
              <button
                type="button"
                className={`tb-lb-btn${control ? ' is-control-active' : ''}`}
                onClick={() => {
                  const next = !control;
                  setControl(next);
                  if (next) {
                    window.setTimeout(() => keysRef.current?.focus({ preventScroll: true }), 20);
                  }
                }}
              >
                <Icon name="hand" size={13} />
                <span>{control ? 'Done' : 'Take control'}</span>
              </button>
              <button
                type="button"
                className="tb-lb-btn is-icon"
                title="Back"
                aria-label="Browser back"
                onClick={() => queueInput({ kind: 'back' })}
              >
                <Icon name="arrowLeft" size={13} />
              </button>
              <button
                type="button"
                className="tb-lb-btn is-icon"
                title="Close browser"
                aria-label="Close live browser"
                onClick={() => {
                  setControl(false);
                  setLive(false);
                  setEnded(true);
                  void closeAssistantBrowserSession(sdk, card.sessionId);
                }}
              >
                <Icon name="stop" size={12} />
              </button>
            </>
          ) : null}
          {safeHref ? (
            <a
              className="tb-lb-btn is-icon"
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in new tab"
              aria-label="Open page in new tab"
            >
              <Icon name="externalLink" size={13} />
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export const AssistantInlineCardView = memo(function AssistantInlineCardView({
  card,
  sdk,
  onUpdatePayload,
}: {
  card: AssistantInlineCard;
  sdk: ToolboxSDK;
  onUpdatePayload?: (nextPayload: Record<string, unknown>) => void;
}) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  switch (card.kind) {
    case 'interactive-widget':
      return (
        <Suspense
          fallback={
            <div className="tb-ast-card tb-ast-widget-loading" role="status">
              Loading {card.spec.title}…
            </div>
          }
        >
          <LazyInteractiveWidgetCard spec={card.spec} />
        </Suspense>
      );

    case 'svg-illustration':
      return <SvgIllustrationCard title={card.title} caption={card.caption} svg={card.svg} />;

    case 'chart':
      return <ChartCard card={card} />;

    case 'html-preview':
      return <HtmlPreviewCard card={card} sdk={sdk} />;

    case 'task-plan': {
      const doneCount = card.steps.filter((s) => s.status === 'done').length;
      const pct = Math.round((doneCount / Math.max(1, card.steps.length)) * 100);
      return (
        <div className="tb-ast-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="clipboard" size={13} />
              <span>{card.title}</span>
            </div>
            <Badge tone={pct === 100 ? 'ok' : 'neutral'}>
              {doneCount}/{card.steps.length} ({pct}%)
            </Badge>
          </div>
          <div className="tb-ast-plan-bar">
            <div className="tb-ast-plan-fill" style={{ width: `${pct}%` }} />
          </div>
          <ul className="tb-ast-plan-list">
            {card.steps.map((step, i) => (
              <li key={`${step.label}-${i}`} className={`tb-ast-plan-step is-${step.status}`}>
                <span className="tb-ast-plan-dot" aria-hidden="true">
                  {step.status === 'done' ? <Icon name="check" size={11} /> : i + 1}
                </span>
                <div className="tb-ast-plan-step-body">
                  <span>{step.label}</span>
                  {step.note ? <span className="tb-ast-plan-note">{step.note}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    case 'store-results':
      return (
        <div className="tb-ast-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="apps" size={13} />
              <span>Store Results</span>
              {card.query ? <Badge>{card.query}</Badge> : null}
            </div>
          </div>
          <div className="tb-ast-store-grid">
            {card.items.map((item) => (
              <div key={item.appId} className="tb-ast-store-item">
                <div className="tb-ast-store-info">
                  <strong>{item.name}</strong>
                  <span className="tb-ast-store-sub">
                    {item.developer} · {item.category} · v{item.version}
                  </span>
                  <span className="tb-ast-store-desc">{item.description}</span>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    const installed = Boolean(sdk.system?.registry?.store.getState()[item.appId]);
                    if (installed) {
                      void sdk.system?.launchApp?.(item.appId);
                    } else {
                      void sdk.intents.dispatch('open-store', { appId: item.appId }).catch(() => {
                        void sdk.system?.launchApp?.('com.toolbox.apps', { tab: 'store', storeAppId: item.appId });
                      });
                    }
                  }}
                >
                  Open
                </Button>
              </div>
            ))}
          </div>
        </div>
      );

    case 'file-results':
      return (
        <div className="tb-ast-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="folder" size={13} />
              <span>{card.scope === 'linux' ? 'Linux Files' : 'Workspace Files'}</span>
              <Badge>{card.items.length}</Badge>
            </div>
          </div>
          <div className="tb-ast-file-list">
            {card.items.map((f) => (
              <button
                key={`${card.scope}:${f.path}`}
                type="button"
                className="tb-ast-file-row"
                onClick={() => {
                  if (card.scope === 'linux') {
                    void sdk.system?.launchApp?.('com.toolbox.code', {
                      filePath: f.path,
                      source: 'linux',
                    });
                  } else if (f.kind === 'directory') {
                    void sdk.system?.launchApp?.('com.toolbox.files', { path: f.path });
                  } else {
                    void sdk.system?.openFile?.(f.path);
                  }
                }}
              >
                <FileTypeIcon name={f.name} kind={f.kind === 'directory' ? 'directory' : 'file'} size={16} />
                <span className="tb-ast-file-path">{f.path}</span>
                <span className="tb-ast-file-open">Open</span>
              </button>
            ))}
          </div>
        </div>
      );

    case 'linux-exec':
      return (
        <div className="tb-ast-card tb-ast-card-exec">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="terminal" size={13} />
              <code className="tb-ast-exec-cmd">$ {card.command}</code>
            </div>
            <div className="tb-ast-card-actions">
              <Badge tone={card.exitCode === 0 ? 'ok' : 'danger'}>exit {card.exitCode}</Badge>
              <span className="tb-ast-exec-time">{card.durationMs}ms</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const text = [card.stdout, card.stderr].filter(Boolean).join('\n');
                  void navigator.clipboard?.writeText(text);
                  setCopiedCmd(true);
                  setTimeout(() => setCopiedCmd(false), 1200);
                }}
              >
                <Icon name={copiedCmd ? 'check' : 'copy'} size={12} />
              </Button>
            </div>
          </div>
          <pre className="tb-ast-exec-out">
            {card.stdout || card.stderr || '(no output)'}
            {card.stdout && card.stderr ? `\n${card.stderr}` : ''}
          </pre>
        </div>
      );

    case 'desktop-state':
      return (
        <div className="tb-ast-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="monitor" size={13} />
              <span>Desktop Snapshot</span>
            </div>
            <div className="tb-ast-card-actions">
              <Badge>{card.workspaceName}</Badge>
              <Badge tone={card.linuxAvailable ? 'ok' : 'neutral'}>
                Linux: {card.linuxAvailable ? 'Ready' : 'Offline'}
              </Badge>
            </div>
          </div>
          <div className="tb-ast-desktop-summary">
            <span>Theme: {card.theme}</span>
            <span>Open windows: {card.openWindows.length}</span>
          </div>
        </div>
      );

    case 'live-browser':
      return <LiveBrowserCard card={card} sdk={sdk} />;

    case 'browser-preview': {
      const safeUrl = /^https?:\/\//i.test(card.url) ? card.url : null;
      return (
        <div className="tb-ast-card tb-bp-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="globe" size={13} />
              <span>{card.title || card.query || 'Web Source'}</span>
            </div>
            {safeUrl ? (
              <a
                className="tb-lb-btn is-icon"
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open source"
                aria-label="Open source in new tab"
              >
                <Icon name="externalLink" size={12} />
              </a>
            ) : null}
          </div>
          {safeUrl ? <div className="tb-bp-url">{safeUrl}</div> : null}
          {card.excerpt ? <p className="tb-bp-excerpt">{card.excerpt}</p> : null}
          {card.links && card.links.length > 0 ? (
            <div className="tb-bp-links">
              {card.links.slice(0, 5).map((link, idx) => (
                <a
                  key={`${link.href}-${idx}`}
                  className="tb-bp-link"
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="externalLink" size={11} />
                  <span>{link.text || link.href}</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>
      );
    }

    case 'image-gallery':
      return (
        <div className="tb-ast-card tb-ig-card">
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="image" size={13} />
              <span>{card.title}</span>
              <Badge>{card.images.length}</Badge>
            </div>
          </div>
          <div className="tb-ig-grid">
            {card.images.slice(0, 12).map((img, idx) => (
              <a
                key={`${img.src}-${idx}`}
                href={img.src}
                target="_blank"
                rel="noopener noreferrer"
                className="tb-ig-tile"
                title={img.alt || img.src}
              >
                <img src={img.src} alt={img.alt || ''} loading="lazy" />
              </a>
            ))}
          </div>
        </div>
      );

    case 'legacy-result':
      return <LegacyResultCard toolName={card.toolName} title={card.title} payload={card.payload} />;

    case 'loom-app-preview':
      return <LoomAppPreviewCard card={card} sdk={sdk} />;

    case 'loom-diagnostics':
      return <LoomDiagnosticsCard card={card} sdk={sdk} />;

    case 'artifact':
      return <ArtifactCard card={card} sdk={sdk} />;

    case 'plugin-card': {
      const Renderer = sdk.system?.plugins?.getInlineCardRenderer(card.pluginId, card.cardType);
      if (!Renderer) {
        return (
          <div className="tb-ast-card">
            <div className="tb-ast-card-head">
              <div className="tb-ast-card-title">
                <Icon name="apps" size={13} />
                <span>{card.title || 'Plugin Component'}</span>
                <Badge>{card.pluginId}</Badge>
              </div>
            </div>
            <div className="tb-ast-card-caption">
              Enable this plugin in the Developer Plugins Store to interact with this component.
            </div>
          </div>
        );
      }
      return (
        <Renderer
          pluginId={card.pluginId}
          cardType={card.cardType}
          title={card.title}
          payload={card.payload}
          sdk={sdk}
          onUpdatePayload={onUpdatePayload}
        />
      );
    }
  }
});

const LegacyResultCard = memo(function LegacyResultCard({
  toolName,
  title,
  payload,
}: {
  toolName: string;
  title: string;
  payload: Record<string, unknown>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let alive = true;
    let cleanup: (() => void) | null = null;
    void mountLegacyToolResult(payload, el)
      .then((fn) => {
        if (!alive) fn();
        else cleanup = fn;
      })
      .catch(() => {});
    return () => {
      alive = false;
      cleanup?.();
    };
  }, [payload]);

  return (
    <div className="tb-ast-card tb-ast-legacy-card" data-legacy-tool={toolName}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="apps" size={13} />
          <span>{title || toolName}</span>
        </div>
      </div>
      <div ref={hostRef} className="tb-ast-legacy-card-body" />
    </div>
  );
});

const LoomAppPreviewCard = memo(function LoomAppPreviewCard({
  card,
  sdk,
}: {
  card: Extract<AssistantInlineCard, { kind: 'loom-app-preview' }>;
  sdk: ToolboxSDK;
}) {
  const [reloadKey, setReloadKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'install' | 'export' | 'rebuild' | null>(null);
  const [liveBundle, setLiveBundle] = useState(() => ({
    manifest: card.manifest,
    source: card.source,
    totalBytes: card.totalBytes,
    durationMs: card.durationMs,
    inferredPermissions: card.inferredPermissions,
  }));
  const [bridgeState, setBridgeState] = useState<{ bridge: HostBridge; dispose: () => void } | null>(
    null,
  );

  useEffect(() => {
    if (!sdk.system?.createPreviewBridge) return;
    const created = sdk.system.createPreviewBridge(liveBundle.manifest, {
      source: liveBundle.source,
    });
    setBridgeState(created);
    return () => {
      created.dispose();
    };
  }, [liveBundle.manifest, liveBundle.source, reloadKey, sdk.system]);

  const handleRebuild = async () => {
    setBusyAction('rebuild');
    setStatusNote(null);
    try {
      const env = getLoomDevelopmentEnvironment(sdk);
      const rebuilt = await env.buildProject(card.projectPath, 'toolbox');
      if (rebuilt.ok && rebuilt.manifest && rebuilt.source) {
        setLiveBundle({
          manifest: rebuilt.manifest,
          source: rebuilt.source,
          totalBytes: rebuilt.totalBytes,
          durationMs: rebuilt.durationMs,
          inferredPermissions: rebuilt.inferredPermissions,
        });
        setReloadKey((k) => k + 1);
        setStatusNote(`Rebuilt in ${rebuilt.durationMs}ms`);
      } else {
        setStatusNote(`Rebuild failed (${rebuilt.diagnostics.length} issue(s))`);
      }
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Rebuild failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstall = async () => {
    setBusyAction('install');
    setStatusNote(null);
    try {
      const env = getLoomDevelopmentEnvironment(sdk);
      const res = await env.installBuiltApp(card.projectPath);
      setStatusNote(
        res.ok
          ? `${res.updated ? 'Updated' : 'Installed'} ${res.name} v${res.version}`
          : res.error || 'Install failed',
      );
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Install failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async () => {
    setBusyAction('export');
    setStatusNote(null);
    try {
      const env = getLoomDevelopmentEnvironment(sdk);
      const res = await env.exportTbapp(card.projectPath);
      setStatusNote(res.ok ? `Exported ${res.outputPath}` : res.error || 'Export failed');
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusyAction(null);
    }
  };

  const canOpenStudio = !sdk.system?.entitlements || sdk.system.entitlements.can('dev.studio.local');

  return (
    <div
      className={`tb-ast-card tb-ast-card-preview tb-ast-loom-preview${expanded ? ' is-expanded' : ''}`}
      data-loom-project={card.slug}
    >
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="code" size={13} />
          <span>{liveBundle.manifest.name}</span>
          <Badge tone="ok">Loom</Badge>
          <span className="tb-ast-exec-time">
            {(liveBundle.totalBytes / 1024).toFixed(1)} KB · {liveBundle.durationMs}ms
          </span>
        </div>
        <div className="tb-ast-card-actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={busyAction !== null}
            onClick={() => void handleRebuild()}
            title="Rebuild & reload Loom app"
          >
            <Icon name="refresh" size={12} /> Rebuild
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busyAction !== null}
            onClick={() => void handleInstall()}
            title="Install app into Toolbox Launcher"
          >
            <Icon name="download" size={12} /> Install
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busyAction !== null}
            onClick={() => void handleExport()}
            title="Export SHA-256 .tbapp package"
          >
            .tbapp
          </Button>
          {canOpenStudio ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void sdk.system?.launchApp?.('com.toolbox.studio', {
                  mode: 'loom',
                  projectSlug: card.slug,
                });
              }}
              title="Open project in Developer Studio"
            >
              <Icon name="studio" size={12} /> Open in Studio
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setExpanded((e) => !e)}
            title={expanded ? 'Collapse preview' : 'Expand preview'}
          >
            <Icon name={expanded ? 'restore' : 'maximize'} size={12} />
          </Button>
        </div>
      </div>

      {bridgeState ? (
        <div
          className="tb-ast-loom-frame-wrap"
          style={{ height: expanded ? 480 : 340 }}
        >
          <SandboxFrame
            key={`${card.slug}-${reloadKey}`}
            manifest={liveBundle.manifest}
            source={liveBundle.source}
            bridge={bridgeState.bridge}
            instanceId={`ast-loom-preview-${card.slug}-${reloadKey}`}
            reloadKey={reloadKey}
            theme={sdk.theme.get()}
          />
        </div>
      ) : (
        <div className="tb-ast-card-caption">Sandboxed preview runtime is initializing…</div>
      )}

      <div className="tb-ast-card-caption tb-ast-loom-meta-bar">
        <span>{card.projectPath}</span>
        {liveBundle.inferredPermissions.length > 0 ? (
          <span>Permissions: {liveBundle.inferredPermissions.join(', ')}</span>
        ) : (
          <span>No elevated permissions</span>
        )}
        {statusNote ? <strong className="tb-ast-loom-status">{statusNote}</strong> : null}
      </div>
    </div>
  );
});

const LoomDiagnosticsCard = memo(function LoomDiagnosticsCard({
  card,
  sdk,
}: {
  card: Extract<AssistantInlineCard, { kind: 'loom-diagnostics' }>;
  sdk: ToolboxSDK;
}) {
  const canOpenStudio = !sdk.system?.entitlements || sdk.system.entitlements.can('dev.studio.local');

  return (
    <div className="tb-ast-card tb-ast-loom-diag" data-loom-project={card.slug}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name={card.ok ? 'check' : 'alert'} size={13} />
          <span>{card.title}</span>
          <Badge tone={card.ok ? 'ok' : 'danger'}>
            {card.tests
              ? `${card.tests.passed}/${card.tests.total} passed`
              : card.ok
                ? 'Clean'
                : `${card.errorCount} error${card.errorCount === 1 ? '' : 's'}`}
          </Badge>
        </div>
        <div className="tb-ast-card-actions">
          {canOpenStudio ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void sdk.system?.launchApp?.('com.toolbox.studio', {
                  mode: 'loom',
                  projectSlug: card.slug,
                });
              }}
            >
              <Icon name="studio" size={12} /> Open in Studio
            </Button>
          ) : null}
        </div>
      </div>

      {card.diagnostics.length > 0 ? (
        <ul className="tb-ast-loom-diag-list">
          {card.diagnostics.map((d, i) => (
            <li key={`${d.code}-${d.file}-${d.startLine}-${i}`} className={`is-${d.severity}`}>
              <code>
                {d.file}:{d.startLine}:{d.startCol} [{d.code}]
              </code>{' '}
              <span>{d.message}</span>
              {d.hint ? <span className="tb-ast-plan-note"> — {d.hint}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {card.tests && card.tests.cases.length > 0 ? (
        <ul className="tb-ast-loom-diag-list">
          {card.tests.cases.map((tc, i) => (
            <li key={`${tc.file}-${tc.name}-${i}`} className={tc.passed ? 'is-pass' : 'is-error'}>
              <Icon name={tc.passed ? 'check' : 'alert'} size={11} />{' '}
              <code>{tc.name}</code>{' '}
              <span className="tb-ast-plan-note">
                ({tc.file} · {tc.durationMs}ms)
              </span>
              {tc.error ? <div className="tb-ast-loom-test-err">{tc.error}</div> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {(card.stdout && card.stdout.length > 0) || (card.stderr && card.stderr.length > 0) ? (
        <pre className="tb-ast-exec-out">
          {[...(card.stdout ?? []), ...(card.stderr ?? [])].join('\n')}
        </pre>
      ) : null}
    </div>
  );
});

const ArtifactCard = memo(function ArtifactCard({
  card,
  sdk,
}: {
  card: Extract<AssistantInlineCard, { kind: 'artifact' }>;
  sdk: ToolboxSDK;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.content);
  const [savedContent, setSavedContent] = useState(card.content);
  const [status, setStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSave = async () => {
    try {
      await sdk.fs.writeFile(card.path, draft, 'text/plain; charset=utf-8');
      setSavedContent(draft);
      setEditing(false);
      setStatus('Saved to Files');
      setTimeout(() => setStatus(null), 1800);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const filename = card.path.split('/').pop() || 'artifact.txt';

  return (
    <div className="tb-ast-card tb-ast-artifact-card" data-artifact-path={card.path}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <FileTypeIcon name={filename} kind="file" size={14} />
          <span>{card.title}</span>
          <Badge>{card.format}</Badge>
        </div>
        <div className="tb-ast-card-actions">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard?.writeText(savedContent);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
            title="Copy artifact"
          >
            <Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (editing) {
                setDraft(savedContent);
                setEditing(false);
              } else {
                setDraft(savedContent);
                setEditing(true);
              }
            }}
          >
            <Icon name="edit" size={12} /> {editing ? 'Cancel' : 'Edit'}
          </Button>
          {editing ? (
            <Button size="sm" variant="primary" onClick={() => void handleSave()}>
              Save
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              downloadBlob(
                new Blob([savedContent], { type: 'text/plain;charset=utf-8' }),
                filename,
              )
            }
            title="Download artifact"
          >
            <Icon name="download" size={12} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void sdk.system?.openFile?.(card.path);
            }}
            title="Open in Toolbox app"
          >
            Open
          </Button>
        </div>
      </div>

      {editing ? (
        <div className="tb-ast-artifact-editor-wrap">
          <textarea
            className="tb-ast-artifact-editor"
            aria-label={`Edit ${card.title}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={10}
          />
        </div>
      ) : card.format === 'markdown' ? (
        <div className="tb-ast-artifact-body">
          <AssistantMarkdown text={savedContent} streaming={false} />
        </div>
      ) : (
        <pre className="tb-ast-exec-out tb-ast-artifact-pre">{savedContent}</pre>
      )}

      <div className="tb-ast-card-caption tb-ast-loom-meta-bar">
        <span>{card.path}</span>
        <span>{(new TextEncoder().encode(savedContent).byteLength / 1024).toFixed(1)} KB</span>
        {status ? <strong className="tb-ast-loom-status">{status}</strong> : null}
      </div>
    </div>
  );
});
