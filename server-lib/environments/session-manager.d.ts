export class EnvironmentManager {
  constructor(opts: { provider: any; store: any; limits?: any });
  getConfig(): any;
  listEnvironments(userId: string): Promise<any[]>;
  getEnvironment(userId: string, envId: string, opts?: any): Promise<any>;
  createEnvironment(userId: string, body?: any, opts?: any): Promise<any>;
  startEnvironment(userId: string, envId: string, opts?: any): Promise<any>;
  stopEnvironment(userId: string, envId: string, opts?: any): Promise<any>;
  deleteEnvironment(userId: string, envId: string, opts?: any): Promise<void>;
  listTerminals(userId: string, envId: string): Promise<any[]>;
  createTerminal(userId: string, envId: string, opts?: any): Promise<any>;
  deleteTerminal(userId: string, envId: string, sessionId: string): Promise<void>;
  issueWsTicket(userId: string, envId: string, sessionId: string): Promise<{ ticket: string; expiresAt: number }>;
  consumeWsTicket(ticket: string): any;
  executeCommand(userId: string, envId: string, opts: any): Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number; cwd: string }>;
  listFiles(userId: string, envId: string, relPath?: string): Promise<any[]>;
  readFile(userId: string, envId: string, relPath: string): Promise<{ path: string; content: string; etag: string }>;
  writeFile(userId: string, envId: string, opts: any): Promise<{ etag: string | null }>;
  createPreview(userId: string, envId: string, port: number): Promise<{ port: number; url: string; expiresAt: number }>;
  listPreviews(userId: string, envId: string): Promise<{ previews: any[]; detectedPorts: number[] }>;
  getUsage(userId: string, envId: string): Promise<any>;
}
