import type { IsolatedStorageService } from './isolated-storage';
import type { VfsService } from '../vfs/vfs-service';

export interface StorageHealthStatus {
  durable: boolean;
  persisted: boolean | null;
  quotaBytes: number;
  usageBytes: number;
  vfsBytes: number;
  kvBytes: number;
  vfsQuotaBytes: number;
}

export class StorageHealthService {
  constructor(
    private readonly vfs: VfsService,
    private readonly isolatedStorage: IsolatedStorageService,
  ) {}

  async getStatus(): Promise<StorageHealthStatus> {
    const vfsUsage = await this.vfs.getUsage();
    const kvUsages = await this.isolatedStorage.listAllUsage();
    const kvBytes = kvUsages.reduce((sum, u) => sum + u.bytesUsed, 0);

    let persisted: boolean | null = null;
    let quotaBytes = vfsUsage.quotaBytes;
    let usageBytes = vfsUsage.totalBytes + kvBytes;

    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        if (typeof navigator.storage.persisted === 'function') {
          persisted = await navigator.storage.persisted();
        }
        if (typeof navigator.storage.estimate === 'function') {
          const est = await navigator.storage.estimate();
          if (typeof est.quota === 'number' && est.quota > 0) quotaBytes = est.quota;
          if (typeof est.usage === 'number' && est.usage >= 0) usageBytes = est.usage;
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
