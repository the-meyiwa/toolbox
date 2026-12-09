import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { ToolboxSDK } from '@sdk/types';
import { evaluateExpression, type AngleMode, type CalculatorMode } from './evaluator';

interface HistoryEntry {
  expr: string;
  result: string;
  mode: CalculatorMode;
}

const HISTORY_KEY = 'history_v1';

export default function CalculatorApp({ sdk }: { sdk: ToolboxSDK }) {
  const [mode, setMode] = useState<CalculatorMode>('standard');
  const [angleMode, setAngleMode] = useState<AngleMode>('deg');
  const [expr, setExpr] = useState('0');
  const [displayValue, setDisplayValue] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [copied, setCopied] = useState(false);

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'calc:copy') {
      void sdk.clipboard.writeText(displayValue).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      });
    } else if (actionId === 'calc:clear') {
      setExpr('0');
      setDisplayValue('0');
      setError(null);
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'edit',
          label: 'Edit',
          items: [
            { id: 'calc:copy', label: 'Copy Result' },
            { id: 'calc:clear', label: 'Clear', shortcut: 'Esc' },
          ],
        },
      ])
      .catch(() => {});
    return sdk.menus.onAction((id) => menuActionRef.current(id));
  }, [sdk]);

  const runEval = useCallback(
    (rawExpr: string, activeMode: CalculatorMode, activeAngle: AngleMode) => {
      try {
        const res = evaluateExpression(rawExpr, { mode: activeMode, angleMode: activeAngle });
        setDisplayValue(res.formatted);
        setError(null);
        setHistory((prev) => {
          const next = [{ expr: rawExpr, result: res.formatted, mode: activeMode }, ...prev].slice(
            0,
            25,
          );
          void sdk.storage.set(HISTORY_KEY, next).catch(() => {});
          return next;
        });
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid expression';
        setError(msg);
        return null;
      }
    },
    [sdk],
  );

  useEffect(() => {
    void sdk.storage
      .get<HistoryEntry[]>(HISTORY_KEY)
      .then((saved) => {
        if (Array.isArray(saved)) setHistory(saved);
      })
      .catch(() => {});

    const offIntent = sdk.intents.onHandle('calculate', (payload) => {
      const expression =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { expression?: unknown }).expression === 'string'
            ? (payload as { expression: string }).expression
            : '';
      if (!expression.trim()) {
        throw new Error('Missing expression.');
      }
      setExpr(expression);
      const res = evaluateExpression(expression, { mode, angleMode });
      setDisplayValue(res.formatted);
      setError(null);
      return res;
    });

    sdk.lifecycle.ready();
    return () => offIntent();
  }, [angleMode, mode, sdk]);

  const appendToken = (tok: string) => {
    setError(null);
    setExpr((prev) => (prev === '0' && /^[0-9(a-zA-Z]/.test(tok) ? tok : `${prev}${tok}`));
  };

  const handleEqual = () => {
    runEval(expr, mode, angleMode);
  };

  const handleCopy = async () => {
    await sdk.clipboard.writeText(displayValue);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const numericForProgrammer = (() => {
    const n = Number(displayValue);
    if (!Number.isFinite(n)) return 0;
    return Math.trunc(n);
  })();

  const standardKeys = [
    'C', '(', ')', '/',
    '7', '8', '9', '*',
    '4', '5', '6', '-',
    '1', '2', '3', '+',
    '0', '.', '%', '=',
  ];

  const scientificKeys = [
    'sin(', 'cos(', 'tan(', 'pi',
    'sqrt(', 'ln(', 'log(', '^',
    'abs(', 'pow(', 'e', 'Backspace',
  ];

  const programmerKeys = ['&', '|', '^', '~', '<<', '>>', '0x', '0b'];

  return (
    <div className="tb-app">
      <div className="tb-app-tabs" role="tablist" aria-label="Calculator modes">
        {(['standard', 'scientific', 'programmer'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={`tb-app-tab ${mode === m ? 'is-active' : ''}`.trim()}
            onClick={() => setMode(m)}
          >
            {m[0]!.toUpperCase() + m.slice(1)}
          </button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          {mode === 'scientific' ? (
            <Button
              size="sm"
              onClick={() => setAngleMode((prev) => (prev === 'deg' ? 'rad' : 'deg'))}
              aria-label="Toggle angle unit"
            >
              {angleMode.toUpperCase()}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => void handleCopy()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </div>

      <div className="tb-calc-display">
        <div className="tb-calc-expr">
          <Input
            aria-label="Expression input"
            value={expr}
            onChange={(e) => {
              setExpr(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleEqual();
              } else if (e.key === 'Escape') {
                setExpr('0');
                setDisplayValue('0');
                setError(null);
              }
            }}
            style={{ textAlign: 'right', fontFamily: 'var(--tb-font-mono)' }}
          />
        </div>
        <div className="tb-calc-value" aria-live="polite" data-testid="calc-result">
          {displayValue}
        </div>
        {error ? (
          <div style={{ fontSize: 11.5, color: 'var(--tb-danger)', marginTop: 4 }}>{error}</div>
        ) : null}
        {mode === 'programmer' ? (
          <div
            style={{
              marginTop: 8,
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 4,
              fontSize: 11,
              textAlign: 'left',
              color: 'var(--tb-text-secondary)',
            }}
          >
            <div>HEX: 0x{(numericForProgrammer >>> 0).toString(16).toUpperCase()}</div>
            <div>DEC: {numericForProgrammer}</div>
            <div>OCT: 0o{(numericForProgrammer >>> 0).toString(8)}</div>
            <div>BIN: 0b{(numericForProgrammer >>> 0).toString(2)}</div>
          </div>
        ) : null}
      </div>

      <div className="tb-app-split">
        <div className="tb-app-main" style={{ overflow: 'auto' }}>
          {mode === 'scientific' ? (
            <div className="tb-calc-grid" style={{ flex: 'none', paddingBottom: 0 }}>
              {scientificKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="tb-calc-key"
                  style={{ minHeight: 30, fontSize: 11.5 }}
                  onClick={() => {
                    if (k === 'Backspace') {
                      setExpr((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
                    } else {
                      appendToken(k);
                    }
                  }}
                >
                  {k === 'Backspace' ? 'DEL' : k}
                </button>
              ))}
            </div>
          ) : null}

          {mode === 'programmer' ? (
            <div className="tb-calc-grid" style={{ flex: 'none', paddingBottom: 0 }}>
              {programmerKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="tb-calc-key"
                  style={{ minHeight: 30, fontSize: 11.5 }}
                  onClick={() => appendToken(k)}
                >
                  {k}
                </button>
              ))}
            </div>
          ) : null}

          <div className="tb-calc-grid">
            {standardKeys.map((k) => (
              <button
                key={k}
                type="button"
                className={`tb-calc-key ${k === '=' ? 'is-accent' : ''}`.trim()}
                onClick={() => {
                  if (k === 'C') {
                    setExpr('0');
                    setDisplayValue('0');
                    setError(null);
                  } else if (k === '=') {
                    handleEqual();
                  } else {
                    appendToken(k);
                  }
                }}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        <aside
          className="tb-app-inspector"
          style={{ width: 155, padding: 8 }}
          aria-label="Calculation history"
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="tb-app-section-label" style={{ padding: 0 }}>
              History
            </span>
            {history.length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setHistory([]);
                  void sdk.storage.remove(HISTORY_KEY).catch(() => {});
                }}
              >
                <Icon name="trash" size={11} />
              </Button>
            ) : null}
          </div>
          {history.length === 0 ? (
            <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginTop: 8 }}>
              No history yet.
            </div>
          ) : (
            <div className="tb-app-list">
              {history.map((h, i) => (
                <button
                  key={`${h.expr}:${i}`}
                  type="button"
                  className="tb-app-list-item"
                  style={{ flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}
                  onClick={() => {
                    setExpr(h.expr);
                    setDisplayValue(h.result);
                  }}
                >
                  <span style={{ fontSize: 10.5, color: 'var(--tb-text-muted)' }}>{h.expr}</span>
                  <span style={{ fontFamily: 'var(--tb-font-mono)', fontWeight: 600 }}>
                    {h.result}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div style={{ marginTop: 'auto' }}>
            <Badge>{mode}</Badge>
          </div>
        </aside>
      </div>
    </div>
  );
}
