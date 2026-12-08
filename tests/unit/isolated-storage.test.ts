import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IsolatedStorageService, StorageQuotaError } from '@kernel/storage/isolated-storage';

describe('IsolatedStorageService', () => {
  let storage: IsolatedStorageService;

  beforeEach(async () => {
    storage = new IsolatedStorageService(5, 256);
    await storage.clear('app.alpha');
    await storage.clear('app.beta');
  });

  it('isolates data between application namespaces', async () => {
    await storage.set('app.alpha', 'token', { val: 'alpha-only' });
    await storage.set('app.beta', 'token', { val: 'beta-only' });

    expect(await storage.get('app.alpha', 'token')).toEqual({ val: 'alpha-only' });
    expect(await storage.get('app.beta', 'token')).toEqual({ val: 'beta-only' });
    expect(await storage.keys('app.alpha')).toEqual(['token']);

    await storage.clear('app.alpha');
    expect(await storage.get('app.alpha', 'token')).toBeNull();
    expect(await storage.get('app.beta', 'token')).toEqual({ val: 'beta-only' });
  });

  it('enforces per-app byte quota and key count caps', async () => {
    for (let i = 0; i < 5; i++) {
      await storage.set('app.alpha', `k${i}`, i);
    }
    await expect(storage.set('app.alpha', 'k5', 5)).rejects.toThrow(StorageQuotaError);

    await storage.clear('app.alpha');
    await expect(storage.set('app.alpha', 'big', 'x'.repeat(300))).rejects.toThrow(
      StorageQuotaError,
    );
  });

  it('rejects namespace delimiter spoofing', async () => {
    await expect(storage.set('app::alpha', 'key', 1)).rejects.toThrow();
  });
});
