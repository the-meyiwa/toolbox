export class ProviderError extends Error {
  code: string;
  constructor(message: string, code?: string, cause?: unknown);
}
export class UnsupportedOperationError extends ProviderError {}
export class NotConfiguredError extends ProviderError {}
export function normalizeRelPath(raw?: string): string;
export function shellQuote(value: string): string;
export function toEpochMs(value: unknown): number;
export function assertExecutionProvider<T>(provider: T): T;
