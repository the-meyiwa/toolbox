import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Bell,
  Briefcase,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Code2,
  Columns3,
  Copy,
  Download,
  Eye,
  File,
  FileText,
  Folder,
  Globe,
  Hand,
  HardDrive,
  HelpCircle,
  Image,
  Info,
  Layers,
  LayoutGrid,
  List,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Moon,
  MoreHorizontal,
  Move,
  Palette,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Server,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Sun,
  Terminal,
  Trash2,
  Upload,
  User,
  Volume2,
  Wrench,
  X,
  ExternalLink,
} from 'lucide-react';

export type IconName =
  | 'toolbox'
  | 'folder'
  | 'file'
  | 'terminal'
  | 'code'
  | 'text'
  | 'calculator'
  | 'settings'
  | 'apps'
  | 'studio'
  | 'monitor'
  | 'assistant'
  | 'search'
  | 'plus'
  | 'close'
  | 'minimize'
  | 'maximize'
  | 'restore'
  | 'bell'
  | 'sun'
  | 'moon'
  | 'user'
  | 'grid'
  | 'layers'
  | 'pin'
  | 'trash'
  | 'chevronRight'
  | 'check'
  | 'alert'
  | 'shield'
  | 'hardDrive'
  | 'power'
  | 'columns'
  | 'refresh'
  | 'externalLink'
  | 'download'
  | 'upload'
  | 'move'
  | 'edit'
  | 'copy'
  | 'info'
  | 'list'
  | 'image'
  | 'archive'
  | 'arrowLeft'
  | 'arrowRight'
  | 'arrowUp'
  | 'save'
  | 'play'
  | 'sidebar'
  | 'eye'
  | 'send'
  | 'stop'
  | 'activity'
  | 'clipboard'
  | 'help'
  | 'server'
  | 'rotateCcw'
  | 'mic'
  | 'micOff'
  | 'volume'
  | 'paperclip'
  | 'chevronDown'
  | 'barChart'
  | 'palette'
  | 'moreHorizontal'
  | 'squarePen'
  | 'globe'
  | 'hand'
  | 'sliders';

const LUCIDE_MAP: Record<IconName, LucideIcon> = {
  toolbox: Briefcase,
  folder: Folder,
  file: File,
  terminal: Terminal,
  code: Code2,
  text: FileText,
  calculator: Calculator,
  settings: Settings,
  apps: LayoutGrid,
  studio: Wrench,
  monitor: Activity,
  assistant: Sparkles,
  search: Search,
  plus: Plus,
  close: X,
  minimize: Minus,
  maximize: Maximize2,
  restore: Minimize2,
  bell: Bell,
  sun: Sun,
  moon: Moon,
  user: User,
  grid: LayoutGrid,
  layers: Layers,
  pin: Pin,
  trash: Trash2,
  chevronRight: ChevronRight,
  check: Check,
  alert: AlertTriangle,
  shield: Shield,
  hardDrive: HardDrive,
  power: Power,
  columns: Columns3,
  refresh: RefreshCw,
  externalLink: ExternalLink,
  download: Download,
  upload: Upload,
  move: Move,
  edit: Pencil,
  copy: Copy,
  info: Info,
  list: List,
  image: Image,
  archive: Archive,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  arrowUp: ArrowUp,
  save: Save,
  play: Play,
  sidebar: PanelLeft,
  eye: Eye,
  send: Send,
  stop: Square,
  activity: Activity,
  clipboard: ClipboardList,
  help: HelpCircle,
  server: Server,
  rotateCcw: RotateCcw,
  mic: Mic,
  micOff: MicOff,
  volume: Volume2,
  paperclip: Paperclip,
  chevronDown: ChevronDown,
  barChart: BarChart3,
  palette: Palette,
  moreHorizontal: MoreHorizontal,
  squarePen: SquarePen,
  globe: Globe,
  hand: Hand,
  sliders: SlidersHorizontal,
};

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
  title?: string;
}

export function Icon({
  name,
  size = 16,
  className,
  strokeWidth = 1.65,
  title,
}: IconProps) {
  const Component = LUCIDE_MAP[name] || File;
  return (
    <Component
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
    />
  );
}

export function getFileIconName(
  name: string,
  kind: 'file' | 'directory' = 'file',
): IconName {
  if (kind === 'directory') return 'folder';
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() || '' : '';
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'ico'].includes(ext)) return 'image';
  if (['zip', 'tar', 'gz', 'bz2', '7z', 'rar', 'tbapp'].includes(ext)) return 'archive';
  if (
    ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rs', 'go', 'java', 'c', 'cpp', 'h', 'css', 'html', 'json', 'yaml', 'yml', 'toml', 'sh', 'sql'].includes(
      ext,
    )
  ) {
    return 'code';
  }
  if (['md', 'txt', 'csv', 'log', 'pdf', 'doc', 'docx', 'rtf'].includes(ext)) return 'text';
  return 'file';
}
