import type { IncomingMessage, ServerResponse } from 'node:http';

export interface DeveloperAiProviderConfig {
  id: string;
  label: string;
  url: string;
  apiKey: string;
  headers?: Record<string, string>;
  models: string[];
  vision?: boolean;
}

export interface DeveloperGatewayOptions {
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
  now?: () => number;
  getProviders?: () => DeveloperAiProviderConfig[];
}

export type DeveloperGatewayHandler = (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
) => Promise<boolean>;

export function hashDeveloperApiKey(plaintextKey: string): string;
export function verifyDeveloperApiKeyHash(plaintextKey: string, storedHexHash: string): boolean;
export function extractDeveloperApiKey(request: IncomingMessage): string | null;
export function extractEndUserToken(request: IncomingMessage): string | null;
export function verifyDeveloperAiEntitlement(input: Record<string, unknown>): {
  allowed: boolean;
  httpStatus?: number;
  code?: string;
  reason?: string;
  effectiveRateLimitRpm?: number;
};
export function createDeveloperGatewayHandler(
  options?: DeveloperGatewayOptions,
): DeveloperGatewayHandler;
export const handleDeveloperGatewayRequest: DeveloperGatewayHandler;
