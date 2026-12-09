import { describe, expect, it } from 'vitest';
import { createKernel } from '@kernel/kernel';

describe('Quiet Technical Luxury System Utilities (Trash, Activity, Clipboard History)', () => {
  it('moves local VFS files to Trash, lists them with original paths, restores them, and empties Trash', async () => {
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();

    await kernel.vfs.writeFile('/home/Documents/report.md', '# Quarterly Report', 'text/markdown');
    const trashed = await kernel.vfs.moveToTrash('/home/Documents/report.md');
    expect(trashed.originalPath).toBe('/home/Documents/report.md');
    expect(await kernel.vfs.exists('/home/Documents/report.md')).toBe(false);

    const inTrash = await kernel.vfs.listTrash();
    expect(inTrash).toHaveLength(1);
    expect(inTrash[0]?.originalPath).toBe('/home/Documents/report.md');

    const restored = await kernel.vfs.restoreFromTrash(trashed.trashPath);
    expect(restored.path).toBe('/home/Documents/report.md');
    expect(await kernel.vfs.readText('/home/Documents/report.md')).toBe('# Quarterly Report');
    expect(await kernel.vfs.listTrash()).toHaveLength(0);

    await kernel.vfs.moveToTrash('/home/Documents/report.md');
    const removedCount = await kernel.vfs.emptyTrash();
    expect(removedCount).toBe(1);
    expect(await kernel.vfs.listTrash()).toHaveLength(0);
    kernel.dispose();
  });

  it('tracks Toolbox-authorized clipboard writes and supports copy-again, removal, and clearing', async () => {
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.clipboard.writeText('alpha snippet', 'Code Editor');
    await kernel.clipboard.writeText('beta snippet', 'File Manager');

    const history = kernel.clipboard.historyStore.getState();
    expect(history).toHaveLength(2);
    expect(history[0]?.text).toBe('beta snippet');
    expect(history[1]?.text).toBe('alpha snippet');

    const alphaId = history[1]!.id;
    expect(await kernel.clipboard.copyFromHistory(alphaId)).toBe(true);
    expect(kernel.clipboard.historyStore.getState()[0]?.text).toBe('alpha snippet');

    kernel.clipboard.removeHistoryItem(kernel.clipboard.historyStore.getState()[0]!.id);
    expect(kernel.clipboard.historyStore.getState()).toHaveLength(1);

    kernel.clipboard.clearHistory();
    expect(kernel.clipboard.historyStore.getState()).toHaveLength(0);
    kernel.dispose();
  });

  it('tracks real Toolbox background tasks in ActivityService', () => {
    const kernel = createKernel({ inMemoryVfs: true });
    const id = kernel.activity.startTask({
      title: 'Installing Study',
      appName: 'Tools Manager',
      appId: 'com.toolbox.apps',
      progress: 20,
    });
    expect(kernel.activity.list()[0]?.status).toBe('running');

    kernel.activity.completeTask(id, 'Installed v2.0.0');
    expect(kernel.activity.list()[0]?.status).toBe('completed');
    expect(kernel.activity.list()[0]?.progress).toBe(100);

    kernel.activity.clearCompleted();
    expect(kernel.activity.list()).toHaveLength(0);
    kernel.dispose();
  });
});
