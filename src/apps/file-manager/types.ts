import type { VfsStat } from '@kernel/vfs/types';

export type FilesViewMode = 'list' | 'grid' | 'compact';

export type VirtualSectionId = 'tools' | 'recent' | 'starred' | 'trash';

export type SortKey = 'name' | 'modified' | 'type' | 'size';
export type SortDir = 'asc' | 'desc';

export type FileTypeFilter =
  | 'all'
  | 'folders'
  | 'documents'
  | 'images'
  | 'media'
  | 'code'
  | 'archives';

export type PreviewPanelTab = 'preview' | 'info';

export interface PreviewData {
  kind:
    | 'text'
    | 'markdown'
    | 'json'
    | 'html'
    | 'image'
    | 'csv'
    | 'pdf'
    | 'audio'
    | 'video'
    | 'archive'
    | 'unsupported';
  text?: string;
  formattedText?: string;
  htmlMarkup?: string;
  mediaUrl?: string;
  csvRows?: string[][];
  archiveEntries?: Array<{ name: string; size: number; isDir: boolean }>;
  loading?: boolean;
  error?: string;
}

export interface FileClipboard {
  op: 'copy' | 'cut' | null;
  paths: string[];
}

export interface UploadProgressItem {
  id: string;
  name: string;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

export interface FilesPreferences {
  viewMode: FilesViewMode;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  showHidden: boolean;
}

export interface SidebarLocation {
  id: string;
  label: string;
  path: string;
  kind: 'virtual' | 'folder';
  virtualId?: VirtualSectionId;
  count?: number;
  draggableToDock?: boolean;
}

export interface DirectoryEntryMeta {
  stat: VfsStat;
  starred: boolean;
  kindLabel: string;
}
