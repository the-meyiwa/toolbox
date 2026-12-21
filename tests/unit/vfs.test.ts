import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus, type KernelEvents } from '@kernel/event-bus';
import { IndexedDbVfsDriver } from '@kernel/vfs/idb-driver';
import { basename, dirname, extname, isSubpath, joinPath, normalizePath } from '@kernel/vfs/path';
import { VfsError } from '@kernel/vfs/types';
import { VfsService } from '@kernel/vfs/vfs-service';

describe('VFS Path Utilities', () => {
  it('normalizes slashes and computes dirname/basename/extname cleanly', () => {
    expect(normalizePath('//home//Documents///Welcome.md/')).toBe('/home/Documents/Welcome.md');
    expect(dirname('/home/Documents/Welcome.md')).toBe('/home/Documents');
    expect(basename('/home/Documents/Welcome.md')).toBe('Welcome.md');
    expect(extname('/home/Documents/Welcome.md')).toBe('.md');
    expect(joinPath('/home', 'Projects', 'demo.ts')).toBe('/home/Projects/demo.ts');
    expect(isSubpath('/apps/com.foo/data', '/apps/com.foo/data/state.json')).toBe(true);
    expect(isSubpath('/apps/com.foo/data', '/apps/com.bar/data/state.json')).toBe(false);
  });

  it('rejects traversal, relative paths, and control characters', () => {
    expect(() => normalizePath('/home/../etc/passwd')).toThrow(VfsError);
    expect(() => normalizePath('/home/./secret')).toThrow(VfsError);
    expect(() => normalizePath('home/user')).toThrow(VfsError);
    expect(() => normalizePath('/home/bad\x00name')).toThrow(VfsError);
    expect(() => normalizePath('/home\\windows')).toThrow(VfsError);
  });
});

describe('VfsService & Cross-App Isolation', () => {
  let bus: EventBus<KernelEvents>;
  let driver: IndexedDbVfsDriver;
  let vfs: VfsService;

  beforeEach(async () => {
    bus = new EventBus<KernelEvents>();
    driver = new IndexedDbVfsDriver();
    await driver.clear();
    vfs = new VfsService(bus, driver, 1024 * 1024);
    await vfs.boot();
  });

  it('boots default hierarchy and supports write/read/rename/copy/delete', async () => {
    expect(await vfs.exists('/home/Documents')).toBe(true);
    expect(await vfs.exists('/home/Documents/Welcome.md')).toBe(false);

    await vfs.mkdir('/home/Projects/app', { recursive: true });
    await vfs.writeFile('/home/Projects/app/hello.txt', 'hello toolbox');
    expect(await vfs.readText('/home/Projects/app/hello.txt')).toBe('hello toolbox');

    await vfs.copy('/home/Projects/app/hello.txt', '/home/Projects/app/copy.txt');
    expect(await vfs.readText('/home/Projects/app/copy.txt')).toBe('hello toolbox');

    await vfs.rename('/home/Projects/app', '/home/Projects/renamed');
    expect(await vfs.exists('/home/Projects/renamed/hello.txt')).toBe(true);
    expect(await vfs.exists('/home/Projects/app')).toBe(false);

    await expect(vfs.delete('/home/Projects/renamed')).rejects.toThrow(VfsError);
    await vfs.delete('/home/Projects/renamed', { recursive: true });
    expect(await vfs.exists('/home/Projects/renamed')).toBe(false);
  });

  it('enforces storage quota and protects system root directories', async () => {
    const big = new Uint8Array(1024 * 1024 + 10);
    await expect(vfs.writeFile('/tmp/huge.bin', big)).rejects.toThrow(VfsError);
    await expect(vfs.delete('/home')).rejects.toThrow(VfsError);
  });

  it('enforces per-app partition isolation across scoped VFS instances', async () => {
    await vfs.writeFile('/home/Documents/Doc.md', '# Toolbox Document');
    const appA = vfs.createScopedVfs('dev.acme.notes', { storage: true });
    const appB = vfs.createScopedVfs('dev.other.reader', { storage: true, fsRead: true });

    await appA.writeFile('/apps/dev.acme.notes/data/secret.json', '{"key":123}');
    expect(await appA.readText('/apps/dev.acme.notes/data/secret.json')).toBe('{"key":123}');

    await expect(appA.readText('/home/Documents/Doc.md')).rejects.toThrow(VfsError);
    await expect(appB.readText('/apps/dev.acme.notes/data/secret.json')).rejects.toThrow(VfsError);
    expect(await appB.readText('/home/Documents/Doc.md')).toContain('Toolbox Document');
    await expect(appB.writeFile('/home/Documents/hacked.txt', 'nope')).rejects.toThrow(VfsError);
  });
});
