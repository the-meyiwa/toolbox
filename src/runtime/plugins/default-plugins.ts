import type { ToolboxPlugin } from './types';
import { chessEnginePlugin } from './builtin/chess-engine';
import { graphicsEnginePlugin } from './builtin/graphics-engine';
import { musicEnginePlugin } from './builtin/music-engine';
import { sketchEnginePlugin } from './builtin/sketch-engine';

export const DEFAULT_DEVELOPER_PLUGINS: ToolboxPlugin[] = [
  chessEnginePlugin,
  musicEnginePlugin,
  graphicsEnginePlugin,
  sketchEnginePlugin,
];
