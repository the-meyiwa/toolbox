export type WallpaperKind = 'solid' | 'gradient' | 'custom';
export type WallpaperFit = 'fill' | 'fit' | 'stretch' | 'center';

export interface WallpaperPresetDef {
  id: string;
  label: string;
  kind: 'solid' | 'gradient';
  lightCss: string;
  darkCss: string;
  /** Used to ensure readable desktop icon labels over bright or dark backdrops. */
  lightTextOnLight?: boolean;
  lightTextOnDark?: boolean;
}

export const WALLPAPER_PRESETS: readonly WallpaperPresetDef[] = [
  // Curated Solids
  {
    id: 'solid-stone',
    label: 'Warm Stone',
    kind: 'solid',
    lightCss: '#e8e6e1',
    darkCss: '#18191b',
  },
  {
    id: 'solid-slate',
    label: 'Cool Slate',
    kind: 'solid',
    lightCss: '#dce3ec',
    darkCss: '#161b24',
  },
  {
    id: 'solid-sage',
    label: 'Muted Sage',
    kind: 'solid',
    lightCss: '#dde7e0',
    darkCss: '#16201b',
  },
  {
    id: 'solid-sand',
    label: 'Desert Sand',
    kind: 'solid',
    lightCss: '#ece3d5',
    darkCss: '#211c17',
  },
  {
    id: 'solid-indigo',
    label: 'Deep Indigo',
    kind: 'solid',
    lightCss: '#263452',
    darkCss: '#141a2b',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },
  {
    id: 'solid-obsidian',
    label: 'Obsidian',
    kind: 'solid',
    lightCss: '#1e2024',
    darkCss: '#111214',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },

  // Curated Gradients
  {
    id: 'gradient-mist',
    label: 'Morning Mist',
    kind: 'gradient',
    lightCss: 'linear-gradient(135deg, #e7edf5 0%, #dfe6ef 48%, #ebe7e1 100%)',
    darkCss: 'linear-gradient(135deg, #161b24 0%, #1d2430 52%, #19191d 100%)',
  },
  {
    id: 'gradient-aurora',
    label: 'Nordic Aurora',
    kind: 'gradient',
    lightCss: 'linear-gradient(135deg, #cfe0f5 0%, #d4e8e4 52%, #e6dcf0 100%)',
    darkCss: 'linear-gradient(135deg, #122134 0%, #142a2c 52%, #221a33 100%)',
  },
  {
    id: 'gradient-dusk',
    label: 'Velvet Dusk',
    kind: 'gradient',
    lightCss: 'linear-gradient(145deg, #35476e 0%, #58527d 52%, #8e6b7c 100%)',
    darkCss: 'linear-gradient(145deg, #182138 0%, #282342 52%, #3a2634 100%)',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },
  {
    id: 'gradient-ocean',
    label: 'Pacific Deep',
    kind: 'gradient',
    lightCss: 'linear-gradient(145deg, #274c6b 0%, #2e677a 55%, #4a8a8e 100%)',
    darkCss: 'linear-gradient(145deg, #102333 0%, #14323f 55%, #1c4146 100%)',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },
  {
    id: 'gradient-ember',
    label: 'Warm Horizon',
    kind: 'gradient',
    lightCss: 'linear-gradient(140deg, #efe2d4 0%, #e8cfc2 52%, #d8c8d8 100%)',
    darkCss: 'linear-gradient(140deg, #2b1f1a 0%, #312023 52%, #211d2b 100%)',
  },
  {
    id: 'gradient-forest',
    label: 'Alpine Pine',
    kind: 'gradient',
    lightCss: 'linear-gradient(145deg, #233c34 0%, #2f5547 55%, #4d6f5d 100%)',
    darkCss: 'linear-gradient(145deg, #11201b 0%, #172e26 55%, #1f392e 100%)',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },
  {
    id: 'gradient-twilight',
    label: 'Carbon Twilight',
    kind: 'gradient',
    lightCss: 'linear-gradient(150deg, #232730 0%, #303746 54%, #434d60 100%)',
    darkCss: 'linear-gradient(150deg, #121418 0%, #1a1e27 54%, #252b37 100%)',
    lightTextOnLight: true,
    lightTextOnDark: true,
  },
  {
    id: 'gradient-silk',
    label: 'Alabaster Silk',
    kind: 'gradient',
    lightCss: 'linear-gradient(160deg, #f3f2ef 0%, #e5e7eb 54%, #dde3ea 100%)',
    darkCss: 'linear-gradient(160deg, #1c1d20 0%, #23262b 54%, #1a1f27 100%)',
  },
] as const;

export type WallpaperPreset = (typeof WALLPAPER_PRESETS)[number]['id'] | 'custom';

export const WALLPAPER_PRESET_MAP = new Map<string, WallpaperPresetDef>(
  WALLPAPER_PRESETS.map((p) => [p.id, p]),
);

export function isValidWallpaperPreset(value: unknown): value is WallpaperPreset {
  return value === 'custom' || (typeof value === 'string' && WALLPAPER_PRESET_MAP.has(value));
}

export function pickRandomWallpaper(excludeId?: string): Exclude<WallpaperPreset, 'custom'> {
  const pool = excludeId
    ? WALLPAPER_PRESETS.filter((p) => p.id !== excludeId)
    : WALLPAPER_PRESETS;
  const list = pool.length > 0 ? pool : WALLPAPER_PRESETS;
  const idx = Math.floor(Math.random() * list.length);
  return list[idx]!.id;
}

export function resolveWallpaperStyle(
  preset: WallpaperPreset,
  resolvedTheme: 'light' | 'dark',
  customImageUrl?: string | null,
  fit: WallpaperFit = 'fill',
): {
  background: string;
  usesLightDesktopLabels: boolean;
} {
  if (preset === 'custom' && customImageUrl) {
    const sizeSpec =
      fit === 'fit'
        ? 'contain'
        : fit === 'stretch'
          ? '100% 100%'
          : fit === 'center'
            ? 'auto'
            : 'cover';
    return {
      background: `url("${customImageUrl}") center / ${sizeSpec} no-repeat, var(--tb-desktop-bg)`,
      usesLightDesktopLabels: true,
    };
  }
  const def = WALLPAPER_PRESET_MAP.get(preset) || WALLPAPER_PRESETS[0]!;
  const isDark = resolvedTheme === 'dark';
  return {
    background: isDark ? def.darkCss : def.lightCss,
    usesLightDesktopLabels: isDark ? true : Boolean(def.lightTextOnLight),
  };
}

export function preloadWallpaperImage(url: string): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

/* ---------------- Persistent Custom Wallpaper Image Store (IndexedDB) ---------------- */

const WALLPAPER_DB_NAME = 'toolbox_wallpaper_v2';
const WALLPAPER_STORE_NAME = 'images';
const CUSTOM_KEY = 'desktop_custom_wallpaper';
const MAX_CUSTOM_WALLPAPER_BYTES = 16 * 1024 * 1024; // 16 MiB

let memoryFallbackDataUrl: string | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openWallpaperDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(WALLPAPER_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(WALLPAPER_STORE_NAME)) {
            db.createObjectStore(WALLPAPER_STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

export async function loadCustomWallpaperDataUrl(): Promise<string | null> {
  const db = await openWallpaperDb();
  if (!db) return memoryFallbackDataUrl;
  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(WALLPAPER_STORE_NAME, 'readonly');
      const req = tx.objectStore(WALLPAPER_STORE_NAME).get(CUSTOM_KEY);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        memoryFallbackDataUrl = val;
        resolve(val);
      };
      req.onerror = () => resolve(memoryFallbackDataUrl);
    } catch {
      resolve(memoryFallbackDataUrl);
    }
  });
}

export async function saveCustomWallpaperDataUrl(dataUrl: string | null): Promise<void> {
  memoryFallbackDataUrl = dataUrl;
  const db = await openWallpaperDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
      const store = tx.objectStore(WALLPAPER_STORE_NAME);
      if (dataUrl) store.put(dataUrl, CUSTOM_KEY);
      else store.delete(CUSTOM_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readImageFileAsDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPEG, WebP, AVIF, or GIF).');
  }
  if (file.size > MAX_CUSTOM_WALLPAPER_BYTES) {
    throw new Error('Wallpaper image must be 16 MB or smaller.');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read wallpaper image.'));
    };
    reader.onerror = () => reject(new Error('Could not read wallpaper image.'));
    reader.readAsDataURL(file);
  });
}
