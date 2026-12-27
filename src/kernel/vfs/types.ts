export type VfsNodeKind = 'file' | 'directory';

export type VfsErrorCode =
  | 'INVALID_PATH'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'NOT_A_DIRECTORY'
  | 'NOT_A_FILE'
  | 'PERMISSION_DENIED'
  | 'NOT_EMPTY'
  | 'QUOTA_EXCEEDED';

export class VfsError extends Error {
  readonly code: VfsErrorCode;

  constructor(code: VfsErrorCode, message: string) {
    super(message);
    this.name = 'VfsError';
    this.code = code;
  }
}

export interface VfsNode {
  path: string;
  name: string;
  parent: string;
  kind: VfsNodeKind;
  mimeType: string;
  size: number;
  content?: Uint8Array;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface VfsStat {
  path: string;
  name: string;
  parent: string;
  kind: VfsNodeKind;
  mimeType: string;
  size: number;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface VfsUsage {
  totalBytes: number;
  fileCount: number;
  directoryCount: number;
  quotaBytes: number;
}

export interface VfsAccessGrants {
  storage?: boolean;
  fsRead?: boolean;
  fsWrite?: boolean;
  allowedPaths?: string[];
}

export interface ScopedVfs {
  stat(path: string): Promise<VfsStat>;
  exists(path: string): Promise<boolean>;
  readdir(path: string): Promise<VfsStat[]>;
  mkdir(path: string, opts?: { recursive?: boolean }): Promise<VfsStat>;
  readFile(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
  writeFile(path: string, data: Uint8Array | string, mimeType?: string): Promise<VfsStat>;
  delete(path: string, opts?: { recursive?: boolean }): Promise<void>;
  rename(fromPath: string, toPath: string): Promise<VfsStat>;
  copy(fromPath: string, toPath: string): Promise<VfsStat>;
}
