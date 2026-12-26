/**
 * Restrained, cross-platform terminal formatting utilities for the Loom CLI.
 * - Respects `NO_COLOR`, `FORCE_COLOR`, `--no-color`, and non-TTY streams.
 * - Never emits escape sequences when output is piped or JSON mode is active.
 */

export interface TerminalStyle {
  readonly colorEnabled: boolean;
  bold(text: string): string;
  dim(text: string): string;
  red(text: string): string;
  green(text: string): string;
  yellow(text: string): string;
  cyan(text: string): string;
}

export function shouldUseColor(opts: { noColorFlag?: boolean; json?: boolean; isTTY?: boolean } = {}): boolean {
  if (opts.noColorFlag || opts.json) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR === '0') return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0') return true;
  if (typeof opts.isTTY === 'boolean') return opts.isTTY;
  return Boolean(process.stdout?.isTTY);
}

function wrap(enabled: boolean, open: string, close: string): (text: string) => string {
  return enabled ? (text: string) => `\x1b[${open}m${text}\x1b[${close}m` : (text: string) => text;
}

export function createTerminalStyle(opts: { noColorFlag?: boolean; json?: boolean; isTTY?: boolean } = {}): TerminalStyle {
  const colorEnabled = shouldUseColor(opts);
  return {
    colorEnabled,
    bold: wrap(colorEnabled, '1', '22'),
    dim: wrap(colorEnabled, '2', '22'),
    red: wrap(colorEnabled, '31', '39'),
    green: wrap(colorEnabled, '32', '39'),
    yellow: wrap(colorEnabled, '33', '39'),
    cyan: wrap(colorEnabled, '36', '39'),
  };
}
