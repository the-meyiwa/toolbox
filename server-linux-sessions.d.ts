import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

export interface LinuxSessionManagerOptions {
  workspacesRoot?: string;
  maxSessionsPerUser?: number;
  idleTimeoutMs?: number;
  pythonBin?: string;
  isolationMode?: 'pty' | 'bwrap';
}

export class LinuxSessionManager {
  readonly workspacesRoot: string;
  readonly maxSessionsPerUser: number;
  constructor(options?: LinuxSessionManagerOptions);
  dispose(): void;
}

export function createLinuxHttpHandler(opts: {
  manager: LinuxSessionManager;
  authenticatedUser?: (req: IncomingMessage) => Promise<{ id: string; email?: string } | null>;
  allowLocalDev?: boolean;
}): (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<boolean>;

export function createLinuxWsUpgradeHandler(opts: {
  manager: LinuxSessionManager;
}): (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

export function handleLinuxHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  authenticatedUser?: (req: IncomingMessage) => Promise<{ id: string; email?: string } | null>,
): Promise<boolean>;

export function handleLinuxWebSocketUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
): void;
