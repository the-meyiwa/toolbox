import { useMemo } from 'react';
import {
  detectFileCategory,
  getFileTypeColor,
  getFileTypeIcon,
} from '../../legacy-toolbox/js/lib/file-icons.js';

export { detectFileCategory, getFileTypeColor, getFileTypeIcon };

export interface FileTypeIconProps {
  name: string;
  kind?: 'file' | 'directory' | 'folder' | string;
  size?: number;
  className?: string;
}

export function FileTypeIcon({ name, kind = 'file', size = 18, className }: FileTypeIconProps) {
  const normalizedKind = kind === 'directory' || kind === 'folder' ? 'folder' : kind;
  const svgMarkup = useMemo(
    () => getFileTypeIcon(name, normalizedKind, size),
    [name, normalizedKind, size],
  );

  return (
    <span
      className={`tb-file-type-icon ${className || ''}`.trim()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        flexShrink: 0,
        lineHeight: 0,
      }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}
