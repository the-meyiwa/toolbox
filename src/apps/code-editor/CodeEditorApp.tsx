import '../store-tools/legacy-tool-foundation.css';
import '../../../legacy-toolbox/css/kit.css';
import '../store-tools/rebirth-bridge.css';
import '../../../legacy-toolbox/css/code-playground.css';
import './code-editor.css';
import { useEffect, useRef } from 'react';
import type { ToolboxSDK } from '@sdk/types';

type CodeEditorController = {
  render: (
    container: HTMLElement,
    opts?: {
      initialFile?: { path: string; name: string; content: string };
      theme?: 'light' | 'dark';
      onSaveExternal?: (payload: { activePath: string; content: string }) => Promise<void> | void;
      onThemeChange?: (mode: 'light' | 'dark') => void;
    },
  ) => Promise<void>;
  setTheme: (mode: 'light' | 'dark') => void;
  destroy: () => void;
};

/**
 * Code Editor (`com.toolbox.code`) powered by Toolbox's full browser IDE
 * (formerly Code Playground). Loads directly into the blank default workspace
 * without any workspace selection screen, and integrates with Toolbox VFS /
 * Linux workspaces when launched with a `filePath`.
 */
export default function CodeEditorApp({ sdk }: { sdk: ToolboxSDK }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let controller: CodeEditorController | null = null;

    const initialSource = sdk.app.launchArgs?.source === 'linux' ? 'linux' : 'local';
    const initialPath =
      typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
        ? sdk.app.launchArgs.filePath
        : null;
    const linux = sdk.system?.execution?.linux;

    const unsubTheme = sdk.theme.onChange((next) => {
      controller?.setTheme(next);
    });

    void (async () => {
      let initialFile: { path: string; name: string; content: string } | undefined;
      let etag: string | null = null;

      if (initialPath) {
        const name = initialPath.split('/').pop() || initialPath;
        let content = '';
        if (initialSource === 'linux' && linux) {
          try {
            const meta = await linux.readRemoteFileWithMeta(initialPath);
            if (meta.encoding !== 'base64') {
              content = meta.content;
              etag = meta.etag;
            }
          } catch {
            content = '';
          }
        } else {
          try {
            content = await sdk.fs.readText(initialPath);
          } catch {
            content = '';
          }
        }
        initialFile = { path: initialPath, name, content };
        void sdk.window.setTitle(`Code Editor — ${name}`).catch(() => {});
      }

      // @ts-expect-error -- legacy-toolbox/js/tools/code-playground.js is an untyped ESM module
      const mod = (await import('../../../legacy-toolbox/js/tools/code-playground.js')) as {
        createCodeEditorController: () => CodeEditorController;
      };
      if (cancelled) return;

      const ctrl = mod.createCodeEditorController();
      controller = ctrl;

      await ctrl.render(host, {
        initialFile,
        theme: sdk.theme.get(),
        onSaveExternal: initialPath
          ? async ({ content }) => {
              if (initialSource === 'linux' && linux) {
                const saved = await linux.writeRemoteFile(initialPath, content, 'file', {
                  ifMatch: etag ?? undefined,
                });
                etag = saved.etag;
              } else {
                await sdk.fs.writeFile(initialPath, content, 'text/plain; charset=utf-8');
              }
            }
          : undefined,
      });
    })();

    return () => {
      cancelled = true;
      unsubTheme();
      try {
        controller?.destroy();
      } catch {
        /* ignore cleanup error */
      }
      controller = null;
    };
  }, [sdk]);

  return (
    <div
      ref={hostRef}
      className="tb-code-editor-host"
      aria-label="Code Editor workspace"
    />
  );
}
