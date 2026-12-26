import { useMemo, useSyncExternalStore } from 'react';
import {
  detectFileCategory,
  getFileTypeColor,
  getFileTypeIcon,
} from '../../legacy-toolbox/js/lib/file-icons.js';
import {
  folderIconsStore,
  normalizeFolderPathKey,
  renderFolderIconSvg,
  type CustomFolderIconConfig,
  type FolderVisualState,
} from './folder-icons';

export { detectFileCategory, getFileTypeColor, getFileTypeIcon };
export {
  FOLDER_COLORS,
  FOLDER_GLYPH_OPTIONS,
  detectSystemFolderPreset,
  folderIconsStore,
  getCustomFolderIcon,
  renderFolderIconSvg,
  resetCustomFolderIcon,
  setCustomFolderIcon,
  type CustomFolderIconConfig,
  type FolderColorId,
  type FolderGlyphId,
  type FolderVisualState,
} from './folder-icons';

export interface FileTypeIconProps {
  name: string;
  path?: string;
  kind?: 'file' | 'directory' | 'folder' | string;
  size?: number;
  folderState?: FolderVisualState;
  folderOverride?: CustomFolderIconConfig;
  className?: string;
}

export function FileTypeIcon({
  name,
  path,
  kind = 'file',
  size = 18,
  folderState = 'closed',
  folderOverride,
  className,
}: FileTypeIconProps) {
  const normalizedKind = kind === 'directory' || kind === 'folder' ? 'folder' : kind;
  const isFolder = normalizedKind === 'folder';

  const customMap = useSyncExternalStore(
    folderIconsStore.subscribe,
    folderIconsStore.getState,
    folderIconsStore.getState,
  );
  const pathKey = path ? normalizeFolderPathKey(path) : '';
  const resolvedCustom = folderOverride ?? (isFolder && pathKey ? customMap[pathKey] : undefined);

  const svgMarkup = useMemo(() => {
    if (isFolder) {
      return renderFolderIconSvg({
        name,
        path,
        size,
        state: folderState,
        override: resolvedCustom,
      });
    }
    return getFileTypeIcon(name, normalizedKind, size);
  }, [isFolder, name, path, size, folderState, resolvedCustom, normalizedKind]);

  const customImg = isFolder ? resolvedCustom?.customImageDataUrl : undefined;

  return (
    <span
      className={`tb-file-type-icon ${isFolder ? `tb-folder-icon tb-folder-icon--${folderState}` : ''} ${className || ''}`.trim()}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        flexShrink: 0,
        lineHeight: 0,
        transition: 'opacity 140ms ease, filter 140ms ease',
      }}
      aria-hidden="true"
    >
      <span
        style={{ display: 'inline-flex', width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
      {customImg ? (
        <img
          src={customImg}
          alt=""
          style={{
            position: 'absolute',
            width: Math.max(10, Math.round(size * 0.44)),
            height: Math.max(10, Math.round(size * 0.44)),
            bottom: Math.max(2, Math.round(size * 0.14)),
            objectFit: 'contain',
            borderRadius: 3,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </span>
  );
}
