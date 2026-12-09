import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

export function handleEnvironmentsHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  authenticatedUser?: (req: IncomingMessage) => Promise<{ id: string; email?: string } | null>,
): Promise<boolean>;

export function handleEnvironmentsWebSocketUpgrade(
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
): void;
