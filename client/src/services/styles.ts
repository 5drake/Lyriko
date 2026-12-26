import {
  DEFAULT_RENDER_SETTINGS,
  THEME_PRESETS,
  type RenderSettings,
} from '@shared/types';

export interface StageStyle {
  id: string;
  name: string;
  settings: Partial<RenderSettings>;
}

const MY_STYLES_KEY = 'lyriko_my_styles_v1';
const START_STYLE_KEY = 'lyriko_start_style_v1';

// Which lyric layers are shown stays with the user, and files stay with the song.
const STYLE_KEYS = [
  'layoutMode',
  'lyricAlign',
  'leadInSeconds',
  'wipeStyle',
  'koPronPosition',
  'showCountdown',
  'showVisualizer',
  'visualizerStyle',
  'showParticles',
  'showProgressBar',
  'lyricBackdrop',
  'bgType',
  'bgLoopStyle',
  'bgDim',
  'bgBlur',
  'gradientStops',
  'baseTextColor',
  'baseStrokeColor',
  'highlightTextColor',
  'highlightStrokeColor',
  'koPronBaseColor',
  'koPronHighlightColor',
  'translationColor',
  'fontScale',
] as const satisfies ReadonlyArray<keyof RenderSettings>;

// Built-in themes leave these to the user, so picking one does not reset them.
const PERSONAL_KEYS: ReadonlyArray<keyof RenderSettings> = [
  'layoutMode',
  'leadInSeconds',
  'koPronPosition',
  'showCountdown',
  'fontScale',
];

function defaultsFor(keys: ReadonlyArray<keyof RenderSettings>): Partial<RenderSettings> {
  return Object.fromEntries(keys.map((key) => [key, DEFAULT_RENDER_SETTINGS[key]]));
}

const LOOK_DEFAULTS = defaultsFor(
  STYLE_KEYS.filter((key) => key !== 'bgType' && !PERSONAL_KEYS.includes(key))
);

export const BASE_STYLES: StageStyle[] = THEME_PRESETS.map(({ id, name, patch }) => ({
  id,
  name,
  settings: { ...LOOK_DEFAULTS, ...patch },
}));

export function untouchedSettings(style: StageStyle): Partial<RenderSettings> {
  return { ...defaultsFor(PERSONAL_KEYS), ...style.settings, presetId: style.id };
}

export function usesBackgroundFile(settings: RenderSettings): boolean {
  return settings.bgType !== 'gradient' && Boolean(settings.bgFileId);
}

export function pickStyleSettings(settings: RenderSettings): Partial<RenderSettings> {
  const keys = STYLE_KEYS.filter((key) => key !== 'bgType' || !usesBackgroundFile(settings));
  return Object.fromEntries(keys.map((key) => [key, settings[key] ?? DEFAULT_RENDER_SETTINGS[key]]));
}

// Colour inputs write lowercase hex, the built-in themes are uppercase.
export function styleSignature(settings: Partial<RenderSettings>): string {
  return JSON.stringify(
    STYLE_KEYS.map((key) => settings[key] ?? DEFAULT_RENDER_SETTINGS[key])
  ).toLowerCase();
}

export function matchesStyle(settings: RenderSettings, style: StageStyle): boolean {
  // A style without a background type accepts whichever one the song uses.
  const { bgType = settings.bgType } = style.settings;
  return styleSignature(settings) === styleSignature({ ...untouchedSettings(style), bgType });
}

// True when picking `next` overwrites something changed by hand since `current` was picked.
export function discardsEdits(
  settings: RenderSettings,
  current: StageStyle | undefined,
  next: StageStyle
): boolean {
  const base: Partial<RenderSettings> = current ? untouchedSettings(current) : {};
  const same = (key: keyof RenderSettings, value: unknown) =>
    JSON.stringify(settings[key] ?? DEFAULT_RENDER_SETTINGS[key]).toLowerCase() ===
    JSON.stringify(value).toLowerCase();
  return STYLE_KEYS.some(
    (key) =>
      key in next.settings &&
      !same(key, next.settings[key]) &&
      !(key in base && same(key, base[key]))
  );
}

export function isVideoFileName(name = ''): boolean {
  return /\.(mp4|webm|mov|m4v|mkv)$/i.test(name);
}

export function loadMyStyles(): StageStyle[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(MY_STYLES_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((s) => typeof s?.id === 'string' && typeof s.name === 'string' && s.settings)
      : [];
  } catch {
    return [];
  }
}

export function saveMyStyles(styles: StageStyle[]): boolean {
  try {
    window.localStorage.setItem(MY_STYLES_KEY, JSON.stringify(styles));
    return true;
  } catch {
    return false;
  }
}

// Empty means a new song keeps whatever look the previous one had.
export function loadStartStyleId(): string {
  try {
    return window.localStorage.getItem(START_STYLE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStartStyleId(id: string): void {
  try {
    window.localStorage.setItem(START_STYLE_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function newSongSettings(previous: RenderSettings): RenderSettings {
  const id = loadStartStyleId();
  const style = id && [...BASE_STYLES, ...loadMyStyles()].find((s) => s.id === id);
  if (!style) return previous;
  return {
    ...DEFAULT_RENDER_SETTINGS,
    ...style.settings,
    presetId: style.id,
    showFurigana: previous.showFurigana,
    showKoPron: previous.showKoPron,
    showTranslation: previous.showTranslation,
  };
}
