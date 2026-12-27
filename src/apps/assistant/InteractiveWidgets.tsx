import { Component, type ErrorInfo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon } from '@design/index';
import {
  computeBinarySearchSteps,
  computeCollatzSequence,
  type AlgorithmVisualizerWidget,
  type CalculatorWidget,
  type ComparisonTableWidget,
  type InteractiveDiagramWidget,
  type InteractiveWidgetSpec,
  type QuizWidget,
  type SequenceExplorerWidget,
} from '@runtime/assistant/presentation-engine';

interface BoundaryProps {
  title: string;
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

class InteractiveWidgetErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_err: Error, _info: ErrorInfo): void {
    /* Handled gracefully via fallback UI */
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="tb-ast-card tb-ast-widget-fallback" role="region" aria-label={this.props.title}>
          <div className="tb-ast-card-head">
            <div className="tb-ast-card-title">
              <Icon name="alert" size={13} />
              <span>{this.props.title}</span>
            </div>
          </div>
          <p className="tb-ast-widget-note">
            Interactive view could not be rendered. The explanation above remains available in text form.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function SequenceExplorerView({ spec }: { spec: SequenceExplorerWidget }) {
  const [startVal, setStartVal] = useState(spec.initialValue);
  const [draftInput, setDraftInput] = useState(String(spec.initialValue));
  const [activeStep, setActiveStep] = useState<number>(0);
  const [playing, setPlaying] = useState(false);
  const [challengeOpen, setChallengeOpen] = useState(false);

  const sequence = useMemo(() => {
    if (spec.preset === 'collatz') {
      return computeCollatzSequence(startVal, spec.maxSteps ?? 250);
    }
    const count = Math.max(4, Math.min(30, startVal));
    const steps: Array<{ step: number; value: number; operation: 'start' | 'even' | 'odd' }> = [];
    let a = 0;
    let b = 1;
    let peakValue = 0;
    let peakStep = 0;
    let evenCount = 0;
    let oddCount = 0;
    for (let i = 0; i < count; i++) {
      let val = i + 1;
      if (spec.preset === 'fibonacci') {
        val = i === 0 ? 0 : i === 1 ? 1 : a + b;
        if (i >= 2) {
          a = b;
          b = val;
        }
      } else if (spec.preset === 'powers-of-two') {
        val = Math.pow(2, i);
      } else if (spec.preset === 'triangular') {
        val = ((i + 1) * (i + 2)) / 2;
      }
      const op: 'start' | 'even' | 'odd' = i === 0 ? 'start' : val % 2 === 0 ? 'even' : 'odd';
      if (op === 'even') evenCount += 1;
      if (op === 'odd') oddCount += 1;
      if (val > peakValue) {
        peakValue = val;
        peakStep = i;
      }
      steps.push({ step: i, value: val, operation: op });
    }
    return {
      start: startVal,
      steps,
      reachedOne: false,
      peakValue,
      peakStep,
      evenCount,
      oddCount,
    };
  }, [spec.maxSteps, spec.preset, startVal]);

  useEffect(() => {
    setActiveStep(sequence.steps.length - 1);
    setPlaying(false);
  }, [sequence]);

  useEffect(() => {
    if (!playing) return;
    if (activeStep >= sequence.steps.length - 1) {
      setPlaying(false);
      return;
    }
    const delay = prefersReducedMotion() ? 450 : 220;
    const timer = window.setTimeout(() => {
      setActiveStep((s) => Math.min(sequence.steps.length - 1, s + 1));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeStep, playing, sequence.steps.length]);

  const applyStart = (val: number) => {
    const clean = Math.max(1, Math.min(100_000, Math.round(val || 1)));
    setStartVal(clean);
    setDraftInput(String(clean));
  };

  const visibleSteps = sequence.steps.slice(0, activeStep + 1);
  const current = sequence.steps[activeStep] ?? sequence.steps[0]!;
  const prev = activeStep > 0 ? sequence.steps[activeStep - 1] : null;

  // Responsive SVG trajectory chart
  const W = 560;
  const H = 190;
  const padL = 46;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxY = Math.max(1, sequence.peakValue);
  const maxX = Math.max(1, sequence.steps.length - 1);
  const xOf = (idx: number) => padL + (idx / maxX) * plotW;
  const yOf = (val: number) => padT + plotH - (val / maxY) * plotH;
  const polylinePoints = visibleSteps.map((pt) => `${xOf(pt.step).toFixed(1)},${yOf(pt.value).toFixed(1)}`).join(' ');

  const challengeSolved =
    spec.preset === 'collatz' && startVal <= 50 && sequence.steps.length - 1 > 100;

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="activity" size={13} />
          <span>{spec.title}</span>
        </div>
        <div className="tb-ast-card-actions">
          <Badge tone="neutral">{sequence.steps.length - 1} steps</Badge>
          <Badge tone="ok">Peak {sequence.peakValue.toLocaleString()}</Badge>
        </div>
      </div>

      <div className="tb-ast-widget-controls">
        <label className="tb-ast-widget-field">
          <span>{spec.preset === 'collatz' ? 'Starting number (n)' : 'Terms'}</span>
          <input
            type="number"
            min={1}
            max={spec.preset === 'collatz' ? 100000 : 30}
            aria-label={spec.preset === 'collatz' ? 'Starting number' : 'Number of terms'}
            value={draftInput}
            onChange={(e) => {
              setDraftInput(e.target.value);
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 1) {
                setStartVal(Math.min(spec.preset === 'collatz' ? 100000 : 30, Math.round(n)));
              }
            }}
          />
        </label>

        {spec.presets && spec.presets.length > 0 ? (
          <div className="tb-ast-widget-presets" role="group" aria-label="Preset starting values">
            {spec.presets.map((p) => (
              <button
                key={p}
                type="button"
                className={`tb-ast-widget-chip${startVal === p ? ' is-active' : ''}`}
                onClick={() => applyStart(p)}
              >
                {p}
              </button>
            ))}
          </div>
        ) : null}

        <div className="tb-ast-widget-playback">
          <Button
            size="sm"
            onClick={() => {
              if (activeStep >= sequence.steps.length - 1) setActiveStep(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? 'Pause' : 'Play'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={activeStep <= 0}
            onClick={() => {
              setPlaying(false);
              setActiveStep((s) => Math.max(0, s - 1));
            }}
          >
            Prev
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={activeStep >= sequence.steps.length - 1}
            onClick={() => {
              setPlaying(false);
              setActiveStep((s) => Math.min(sequence.steps.length - 1, s + 1));
            }}
          >
            Step
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setPlaying(false);
              setActiveStep(sequence.steps.length - 1);
            }}
          >
            All
          </Button>
        </div>
      </div>

      <div className="tb-ast-widget-status">
        <span>
          Step <strong>{current.step}</strong>: <strong>{current.value.toLocaleString()}</strong>
          {prev && spec.preset === 'collatz'
            ? prev.value % 2 === 0
              ? ` (${prev.value.toLocaleString()} ÷ 2 — even)`
              : ` (3 × ${prev.value.toLocaleString()} + 1 — odd)`
            : null}
        </span>
        {spec.preset === 'collatz' ? (
          <span className="tb-ast-widget-muted">
            Even: {sequence.evenCount} · Odd: {sequence.oddCount} · Max at step {sequence.peakStep}
          </span>
        ) : null}
      </div>

      <div className="tb-ast-widget-chart">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${spec.title} progression graph`}>
          <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 3" />
          <line x1={padL} y1={padT + plotH / 2} x2={W - padR} y2={padT + plotH / 2} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 3" />
          <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="currentColor" strokeOpacity="0.22" />
          <text x={padL - 6} y={padT + 4} textAnchor="end" fontSize="10" fill="currentColor" fillOpacity="0.65">
            {maxY.toLocaleString()}
          </text>
          <text x={padL - 6} y={padT + plotH + 3} textAnchor="end" fontSize="10" fill="currentColor" fillOpacity="0.65">
            0
          </text>
          <polyline
            fill="none"
            stroke="var(--tb-accent, #466b9b)"
            strokeWidth="2"
            points={polylinePoints}
          />
          {visibleSteps.length <= 120
            ? visibleSteps.map((pt) => {
                const isPeak = pt.step === sequence.peakStep;
                const isCurrent = pt.step === activeStep;
                const fill =
                  pt.operation === 'odd'
                    ? '#e07a5f'
                    : pt.operation === 'even'
                      ? '#3b82f6'
                      : 'currentColor';
                return (
                  <circle
                    key={pt.step}
                    cx={xOf(pt.step)}
                    cy={yOf(pt.value)}
                    r={isCurrent ? 4.5 : isPeak ? 4 : 2.4}
                    fill={fill}
                    stroke={isCurrent || isPeak ? 'var(--tb-surface)' : 'none'}
                    strokeWidth="1.4"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setPlaying(false);
                      setActiveStep(pt.step);
                    }}
                  >
                    <title>{`Step ${pt.step}: ${pt.value}`}</title>
                  </circle>
                );
              })
            : null}
        </svg>
      </div>

      <div className="tb-ast-widget-trail" aria-label="Sequence values">
        {visibleSteps.slice(0, 48).map((pt) => (
          <button
            key={pt.step}
            type="button"
            className={`tb-ast-step-pill is-${pt.operation}${pt.step === activeStep ? ' is-current' : ''}${pt.step === sequence.peakStep ? ' is-peak' : ''}`}
            onClick={() => {
              setPlaying(false);
              setActiveStep(pt.step);
            }}
          >
            {pt.value.toLocaleString()}
          </button>
        ))}
        {visibleSteps.length > 48 ? (
          <span className="tb-ast-widget-muted">… +{visibleSteps.length - 48} more steps</span>
        ) : null}
      </div>

      {spec.showChallenge && spec.preset === 'collatz' ? (
        <div className="tb-ast-widget-challenge">
          <button
            type="button"
            className="tb-ast-widget-chip"
            onClick={() => setChallengeOpen((v) => !v)}
          >
            {challengeOpen ? 'Hide challenge' : 'Try challenge'}
          </button>
          {challengeOpen ? (
            <span className="tb-ast-widget-note">
              {challengeSolved
                ? `Solved! Starting at ${startVal} takes ${sequence.steps.length - 1} steps and peaks at ${sequence.peakValue.toLocaleString()}.`
                : 'Challenge: Find a starting number <= 50 that takes more than 100 steps to reach 1 (hint: try 27 or 31).'}
            </span>
          ) : null}
        </div>
      ) : null}

      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

function AlgorithmVisualizerView({ spec }: { spec: AlgorithmVisualizerWidget }) {
  const [target, setTarget] = useState<number>(spec.target ?? spec.items[Math.floor(spec.items.length / 2)]!);
  const [stepIdx, setStepIdx] = useState(0);

  const binarySteps = useMemo(
    () =>
      spec.algorithm === 'binary-search'
        ? computeBinarySearchSteps(spec.items, target)
        : spec.items.map((v, idx) => ({
            step: idx + 1,
            low: 0,
            mid: idx,
            high: spec.items.length - 1,
            midValue: v,
            outcome: (v === target ? 'found' : 'go-right') as 'found' | 'go-right' | 'go-left' | 'not-found',
            explanation:
              v === target
                ? `Checked index ${idx}: ${v} matches target ${target}.`
                : `Checked index ${idx}: ${v} != ${target}; continue scanning.`,
          })),
    [spec.algorithm, spec.items, target],
  );

  const clampedStep = Math.min(stepIdx, Math.max(0, binarySteps.length - 1));
  const cur = binarySteps[clampedStep];

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="code" size={13} />
          <span>{spec.title}</span>
        </div>
        <Badge tone="neutral">
          Step {clampedStep + 1} / {binarySteps.length}
        </Badge>
      </div>

      <div className="tb-ast-widget-controls">
        <label className="tb-ast-widget-field">
          <span>Target value</span>
          <input
            type="number"
            aria-label="Target value"
            value={target}
            onChange={(e) => {
              setTarget(Number(e.target.value));
              setStepIdx(0);
            }}
          />
        </label>
        <div className="tb-ast-widget-playback">
          <Button size="sm" variant="ghost" disabled={clampedStep <= 0} onClick={() => setStepIdx((s) => Math.max(0, s - 1))}>
            Prev
          </Button>
          <Button size="sm" variant="primary" disabled={clampedStep >= binarySteps.length - 1} onClick={() => setStepIdx((s) => Math.min(binarySteps.length - 1, s + 1))}>
            Next Step
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setStepIdx(0)}>
            Reset
          </Button>
        </div>
      </div>

      <div className="tb-ast-algo-cells" role="list" aria-label="Array elements">
        {spec.items.map((val, idx) => {
          const inWindow = cur ? idx >= cur.low && idx <= cur.high : true;
          const isMid = cur?.mid === idx;
          const isFound = isMid && cur?.outcome === 'found';
          return (
            <div
              key={`${idx}-${val}`}
              role="listitem"
              className={`tb-ast-algo-cell${isFound ? ' is-found' : isMid ? ' is-mid' : !inWindow ? ' is-dim' : ''}`}
            >
              <span className="tb-ast-algo-idx">[{idx}]</span>
              <strong>{val}</strong>
              <span className="tb-ast-algo-ptr">
                {isMid ? 'mid' : cur?.low === idx ? 'low' : cur?.high === idx ? 'high' : ''}
              </span>
            </div>
          );
        })}
      </div>

      {cur ? <div className="tb-ast-widget-status">{cur.explanation}</div> : null}
      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

function CalculatorView({ spec }: { spec: CalculatorWidget }) {
  const [values, setValues] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const f of spec.fields) map[f.id] = f.value;
    return map;
  });
  const sym = spec.currency || '£';

  const summary = useMemo(() => {
    if (spec.formula === 'vat') {
      const amount = Math.max(0, values.amount ?? spec.fields[0]?.value ?? 100);
      const rate = Math.max(0, values.rate ?? spec.fields[1]?.value ?? 20);
      const vatAdded = amount * (rate / 100);
      const grossAdded = amount + vatAdded;
      const netIfGross = amount / (1 + rate / 100);
      const vatExtracted = amount - netIfGross;
      return [
        { label: `Add ${rate}% VAT`, value: `${sym}${grossAdded.toFixed(2)} (VAT: ${sym}${vatAdded.toFixed(2)})` },
        { label: `Extract ${rate}% VAT from ${sym}${amount.toFixed(2)}`, value: `Net ${sym}${netIfGross.toFixed(2)} (VAT: ${sym}${vatExtracted.toFixed(2)})` },
      ];
    }
    if (spec.formula === 'compound-interest') {
      const p = Math.max(0, values.principal ?? spec.fields[0]?.value ?? 1000);
      const r = Math.max(0, values.rate ?? spec.fields[1]?.value ?? 6) / 100;
      const t = Math.max(1, values.years ?? spec.fields[2]?.value ?? 10);
      const finalAmt = p * Math.pow(1 + r, t);
      const earned = finalAmt - p;
      return [
        { label: `Final balance after ${t} years`, value: `${sym}${finalAmt.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
        { label: 'Total interest earned', value: `${sym}${earned.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
      ];
    }
    if (spec.formula === 'loan-payment') {
      const p = Math.max(0, values.principal ?? spec.fields[0]?.value ?? 10000);
      const annual = Math.max(0, values.rate ?? spec.fields[1]?.value ?? 5) / 100;
      const months = Math.max(1, Math.round((values.years ?? spec.fields[2]?.value ?? 5) * 12));
      const mRate = annual / 12;
      const monthly = mRate === 0 ? p / months : (p * mRate) / (1 - Math.pow(1 + mRate, -months));
      return [
        { label: 'Monthly payment', value: `${sym}${monthly.toFixed(2)}` },
        { label: 'Total repaid', value: `${sym}${(monthly * months).toFixed(2)}` },
      ];
    }
    const base = values.base ?? spec.fields[0]?.value ?? 100;
    const pct = values.percent ?? spec.fields[1]?.value ?? 15;
    return [
      { label: `${pct}% of ${base}`, value: `${((base * pct) / 100).toFixed(2)}` },
      { label: `${base} + ${pct}%`, value: `${(base * (1 + pct / 100)).toFixed(2)}` },
    ];
  }, [spec.fields, spec.formula, sym, values]);

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="calculator" size={13} />
          <span>{spec.title}</span>
        </div>
      </div>
      <div className="tb-ast-widget-controls">
        {spec.fields.map((f) => (
          <label key={f.id} className="tb-ast-widget-field">
            <span>{f.label}{f.unit ? ` (${f.unit})` : ''}</span>
            <input
              type="number"
              min={f.min}
              max={f.max}
              step={f.step ?? 1}
              aria-label={f.label}
              value={values[f.id] ?? f.value}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, [f.id]: Number(e.target.value) || 0 }))
              }
            />
          </label>
        ))}
      </div>
      <div className="tb-ast-calc-results">
        {summary.map((row) => (
          <div key={row.label} className="tb-ast-calc-row">
            <span>{row.label}</span>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>
      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

function ComparisonTableView({ spec }: { spec: ComparisonTableWidget }) {
  const [highlightBest, setHighlightBest] = useState(true);

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="list" size={13} />
          <span>{spec.title}</span>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setHighlightBest((v) => !v)}>
          {highlightBest ? 'Highlights On' : 'Highlights Off'}
        </Button>
      </div>
      <div className="tb-ast-widget-table-wrap">
        <table className="tb-ast-widget-table">
          <thead>
            <tr>
              <th>Metric</th>
              {spec.columns.map((col) => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.rows.map((row) => {
              const numeric = row.values.map((v) => (typeof v === 'number' ? v : Number.NaN));
              const validNums = numeric.filter((n) => Number.isFinite(n));
              const bestVal =
                highlightBest && validNums.length >= 2
                  ? row.higherIsBetter === false
                    ? Math.min(...validNums)
                    : Math.max(...validNums)
                  : null;
              return (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  {row.values.map((val, idx) => {
                    const isBest = bestVal !== null && typeof val === 'number' && val === bestVal;
                    return (
                      <td key={idx} className={isBest ? 'is-best' : undefined}>
                        {val}
                        {row.unit ? ` ${row.unit}` : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

function InteractiveDiagramView({ spec }: { spec: InteractiveDiagramWidget }) {
  const [selectedId, setSelectedId] = useState<string>(spec.nodes[0]?.id || '');
  const selected = spec.nodes.find((n) => n.id === selectedId) ?? spec.nodes[0];
  const connectedEdges = spec.edges.filter((e) => e.from === selectedId || e.to === selectedId);

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="layers" size={13} />
          <span>{spec.title}</span>
        </div>
        <Badge tone="neutral">{spec.nodes.length} nodes</Badge>
      </div>

      <div className={`tb-ast-diagram-flow is-${spec.layout || 'horizontal'}`} role="list">
        {spec.nodes.map((node, idx) => {
          const isSelected = node.id === selectedId;
          const isConnected = connectedEdges.some((e) => e.from === node.id || e.to === node.id);
          const outgoing = spec.edges.find((e) => e.from === node.id && e.to === spec.nodes[idx + 1]?.id);
          return (
            <div key={node.id} className="tb-ast-diagram-step" role="listitem">
              <button
                type="button"
                className={`tb-ast-diagram-node${isSelected ? ' is-selected' : isConnected ? ' is-linked' : ''}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedId(node.id)}
              >
                {node.role ? <span className="tb-ast-diagram-role">{node.role}</span> : null}
                <strong>{node.label}</strong>
              </button>
              {idx < spec.nodes.length - 1 ? (
                <span className="tb-ast-diagram-arrow" aria-hidden="true">
                  {outgoing?.label ? `${outgoing.label} →` : '→'}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      {selected ? (
        <div className="tb-ast-diagram-detail">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong>{selected.label}</strong>
            {selected.role ? <Badge tone="neutral">{selected.role}</Badge> : null}
          </div>
          <p>{selected.description}</p>
          {connectedEdges.length > 0 ? (
            <div className="tb-ast-widget-muted">
              Connections:{' '}
              {connectedEdges
                .map((e) => {
                  const fromName = spec.nodes.find((n) => n.id === e.from)?.label || e.from;
                  const toName = spec.nodes.find((n) => n.id === e.to)?.label || e.to;
                  return `${fromName} -> ${toName}${e.label ? ` (${e.label})` : ''}`;
                })
                .join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}
      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

function QuizView({ spec }: { spec: QuizWidget }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const answeredCount = Object.keys(answers).length;
  const correctCount = spec.questions.filter((q, idx) => answers[idx] === q.correctIndex).length;

  return (
    <div className="tb-ast-card tb-ast-widget" role="region" aria-label={spec.title}>
      <div className="tb-ast-card-head">
        <div className="tb-ast-card-title">
          <Icon name="check" size={13} />
          <span>{spec.title}</span>
        </div>
        <div className="tb-ast-card-actions">
          <Badge tone={answeredCount === spec.questions.length ? 'ok' : 'neutral'}>
            Score: {correctCount}/{spec.questions.length}
          </Badge>
          {answeredCount > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setAnswers({})}>
              Reset
            </Button>
          ) : null}
        </div>
      </div>

      <div className="tb-ast-quiz-list">
        {spec.questions.map((q, qIdx) => {
          const picked = answers[qIdx];
          const answered = picked !== undefined;
          return (
            <div key={qIdx} className="tb-ast-quiz-item">
              <div className="tb-ast-quiz-q">
                {qIdx + 1}. {q.prompt}
              </div>
              <div className="tb-ast-quiz-opts">
                {q.options.map((opt, oIdx) => {
                  const isPicked = picked === oIdx;
                  const isRight = answered && oIdx === q.correctIndex;
                  const isWrong = answered && isPicked && oIdx !== q.correctIndex;
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      className={`tb-ast-quiz-opt${isRight ? ' is-correct' : isWrong ? ' is-wrong' : isPicked ? ' is-selected' : ''}`}
                      onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {answered ? <div className="tb-ast-quiz-exp">{q.explanation}</div> : null}
            </div>
          );
        })}
      </div>
      {spec.caption ? <div className="tb-ast-card-caption">{spec.caption}</div> : null}
    </div>
  );
}

export default function InteractiveWidgetCard({ spec }: { spec: InteractiveWidgetSpec }) {
  return (
    <InteractiveWidgetErrorBoundary title={spec.title}>
      {spec.widgetType === 'sequence-explorer' ? (
        <SequenceExplorerView spec={spec} />
      ) : spec.widgetType === 'algorithm-visualizer' ? (
        <AlgorithmVisualizerView spec={spec} />
      ) : spec.widgetType === 'calculator' ? (
        <CalculatorView spec={spec} />
      ) : spec.widgetType === 'comparison-table' ? (
        <ComparisonTableView spec={spec} />
      ) : spec.widgetType === 'interactive-diagram' ? (
        <InteractiveDiagramView spec={spec} />
      ) : (
        <QuizView spec={spec} />
      )}
    </InteractiveWidgetErrorBoundary>
  );
}
