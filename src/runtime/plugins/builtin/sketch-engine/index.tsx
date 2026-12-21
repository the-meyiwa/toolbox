import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Icon, SelectMenu } from '@design/index';
import type { PluginInlineCardProps, ToolboxPlugin } from '../../types';

const SKETCH_PLUGIN_ID = 'plugin.toolbox.sketch-engine';

const SKETCH_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

const SWATCHES = ['#111827', '#2563eb', '#e11d48', '#059669', '#d97706', '#ffffff'];

interface Stroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

function SketchCanvasCard({ title }: PluginInlineCardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const [color, setColor] = useState('#111827');
  const [width, setWidth] = useState(3);
  const [erasing, setErasing] = useState(false);

  const redraw = useCallback((list: Stroke[], current?: Stroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const drawOne = (st: Stroke) => {
      if (st.points.length === 0) return;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(st.points[0]!.x, st.points[0]!.y);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i]!.x, st.points[i]!.y);
      }
      if (st.points.length === 1) {
        ctx.lineTo(st.points[0]!.x + 0.1, st.points[0]!.y + 0.1);
      }
      ctx.stroke();
    };

    for (const st of list) drawOne(st);
    if (current) drawOne(current);
  }, []);

  useEffect(() => {
    redraw(strokes, null);
  }, [redraw, strokes]);

  const toCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);
    const stroke: Stroke = {
      color: erasing ? '#ffffff' : color,
      width: erasing ? Math.max(12, width * 3) : width,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    redraw(strokes, stroke);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    cur.points.push(toCanvasPoint(e));
    redraw(strokes, cur);
  };

  const onPointerUp = () => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    activeStrokeRef.current = null;
    setStrokes((prev) => [...prev, cur]);
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'toolbox-sketch.png';
    a.click();
  };

  return (
    <div className="tb-ast-card" style={{ overflow: 'hidden' }}>
      <div className="tb-ast-card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="tb-ast-card-title">
          <Icon name="edit" size={13} />
          <span>{title || 'Sketch Canvas'}</span>
        </div>
        <div className="tb-ast-card-actions" style={{ gap: 6, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {SWATCHES.map((sw) => (
              <button
                key={sw}
                type="button"
                className={`tb-swatch-dot ${!erasing && color === sw ? 'is-active' : ''}`}
                aria-label={`Ink ${sw}`}
                onClick={() => {
                  setErasing(false);
                  setColor(sw);
                }}
                style={{ background: sw }}
              />
            ))}
          </div>
          <Button size="sm" variant={erasing ? 'primary' : 'ghost'} onClick={() => setErasing((v) => !v)}>
            {erasing ? 'Eraser On' : 'Eraser'}
          </Button>
          <SelectMenu
            ariaLabel="Stroke width"
            variant="sm"
            align="right"
            value={String(width)}
            options={[
              { value: '2', label: 'Fine' },
              { value: '3', label: 'Medium' },
              { value: '6', label: 'Bold' },
            ]}
            onChange={(val) => setWidth(Number(val))}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={strokes.length === 0}
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
          >
            Undo
          </Button>
          <Button size="sm" variant="ghost" disabled={strokes.length === 0} onClick={() => setStrokes([])}>
            Clear
          </Button>
          <Button size="sm" variant="ghost" onClick={exportPng}>
            <Icon name="download" size={11} /> PNG
          </Button>
        </div>
      </div>
      <div style={{ padding: 10, background: 'color-mix(in srgb, var(--tb-text) 3%, transparent)' }}>
        <canvas
          ref={canvasRef}
          width={640}
          height={320}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{
            width: '100%',
            height: 240,
            display: 'block',
            borderRadius: 10,
            border: '1px solid var(--tb-border)',
            background: '#ffffff',
            cursor: erasing ? 'cell' : 'crosshair',
            touchAction: 'none',
          }}
        />
      </div>
    </div>
  );
}

export const sketchEnginePlugin: ToolboxPlugin = {
  manifest: {
    id: SKETCH_PLUGIN_ID,
    name: 'Sketch Engine',
    shortName: 'Sketch Engine',
    version: '1.0.0',
    description:
      'Modular freehand sketching and creative canvas engine delivering an interactive drawing surface directly inside Toolbox Assistant.',
    category: 'creative',
    author: { id: 'toolbox', name: 'Toolbox Core', verified: true },
    icon: { kind: 'svg', svg: SKETCH_ICON_SVG },
    capabilities: [
      {
        id: 'sketch.canvas',
        name: 'Interactive Freehand Sketchpad',
        description: 'Draw inline with pointer/touch input, variable stroke widths, eraser, undo, and PNG export.',
        status: 'active',
      },
      {
        id: 'sketch.vector',
        name: 'Vector Shapes & Layers',
        description: 'Extensible hook surface for future Bezier paths, pressure sensitivity, and multi-layer exports.',
        status: 'extensible',
      },
    ],
    permissions: ['assistant:tools', 'assistant:ui', 'canvas:draw'],
    dependencies: [],
    assistantSummary:
      'Use sketch_open_canvas when the user wants an interactive whiteboard, doodle pad, or freehand drawing canvas inside the conversation.',
    defaultInstalled: false,
  },

  inlineCards: {
    'sketch-canvas': SketchCanvasCard,
  },

  assistantTools: [
    {
      definition: {
        type: 'function',
        function: {
          name: 'sketch_open_canvas',
          description: 'Open an interactive freehand drawing and sketching canvas inline in the conversation.',
          parameters: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Optional canvas title.' },
            },
          },
        },
      },
      async execute(args) {
        const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Sketch Canvas';
        return {
          ok: true,
          summary: `Opened ${title}`,
          data: { title },
          card: {
            kind: 'plugin-card',
            pluginId: SKETCH_PLUGIN_ID,
            cardType: 'sketch-canvas',
            title,
            payload: {},
          },
        };
      },
    },
  ],

  async handleDirectIntent(prompt) {
    if (/\b(open|start|show|give me)\b.*\b(sketch|sketchpad|drawing canvas|whiteboard|doodle)\b/i.test(prompt)) {
      return {
        text: 'Opened an interactive **Sketch Canvas** below. Draw directly with your mouse, trackpad, or touch screen, and export to PNG anytime.',
        toolName: 'sketch_open_canvas',
        toolSummary: 'Opened Sketch Canvas',
        card: {
          kind: 'plugin-card',
          pluginId: SKETCH_PLUGIN_ID,
          cardType: 'sketch-canvas',
          title: 'Sketch Canvas',
          payload: {},
        },
      };
    }
    return null;
  },
};
