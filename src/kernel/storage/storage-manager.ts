import type { IsolatedStorageService } from './isolated-storage';
import type { VfsService } from '../vfs/vfs-service';

export interface StorageHealthStatus {
  durable: boolean;
  persisted: boolean | null;
  quotaBytes: number;
  /** Exact Toolbox-accounted usage: vfsBytes + kvBytes + packageBytes */
  usageBytes: number;
  vfsBytes: number;
  kvBytes: number;
  packageBytes: number;
  /** Separate browser origin estimate when navigator.storage.estimate() is available */
  originEstimateBytes: number | null;
  vfsQuotaBytes: number;
}

export class StorageHealthService {
  private packageBytesProvider: (() => number) | null = null;

  constructor(
    private readonly vfs: VfsService,
    private readonly isolatedStorage: IsolatedStorageService,
  ) {}

  setPackageBytesProvider(provider: (() => number) | null): void {
    this.packageBytesProvider = provider;
  }

  async getStatus(): Promise<StorageHealthStatus> {
    const vfsUsage = await this.vfs.getUsage();
    const kvUsages = await this.isolatedStorage.listAllUsage();
    const kvBytes = kvUsages.reduce((sum, u) => sum + u.bytesUsed, 0);
    const packageBytes = this.packageBytesProvider
      ? Math.max(0, Math.round(this.packageBytesProvider()))
      : 0;

    let persisted: boolean | null = null;
    let quotaBytes = vfsUsage.quotaBytes;
    let originEstimateBytes: number | null = null;
    const usageBytes = vfsUsage.totalBytes + kvBytes + packageBytes;

    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        if (typeof navigator.storage.persisted === 'function') {
          persisted = await navigator.storage.persisted();
        }
        if (typeof navigator.storage.estimate === 'function') {
          const est = await navigator.storage.estimate();
          if (typeof est.quota === 'number' && est.quota > 0) quotaBytes = est.quota;
          if (typeof est.usage === 'number' && est.usage >= 0) originEstimateBytes = est.usage;
        }
      } catch {
        /* ignore browser storage estimation failures */
      }
    }

    return {
      durable: this.vfs.isDurable() && this.isolatedStorage.isDurable(),
      persisted,
      quotaBytes,
      usageBytes,
      vfsBytes: vfsUsage.totalBytes,
      kvBytes,
      packageBytes,
      originEstimateBytes,
      vfsQuotaBytes: vfsUsage.quotaBytes,
    };
  }

  async requestPersistence(): Promise<boolean> {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      try {
        return await navigator.storage.persist();
      } catch {
        return false;
      }
    }
    return false;
  }
}
