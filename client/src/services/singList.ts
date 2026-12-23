import type { WebSongPick } from '../components/YoutubeSongSearchPanel';
import { normalizeTitle } from './youtubeAlternates';

export type SingTrack = 'original' | 'mr' | 'karaoke';

export interface SingSong {
  key: string;
  title: string;
  artist: string;
  duration: number;
  libraryId?: string;
  videoId?: string;
  projectId?: string;
  pick?: WebSongPick;
}

const QUEUE_KEY = 'lyriko_sing_queue_v1';
const RECENT_KEY = 'lyriko_sing_recent_v1';
const TRACK_KEY = 'lyriko_sing_track_v1';
const SYNC_KEY = 'lyriko_sing_sync_v1';
const MAX_RECENT = 8;
const MAX_SYNC_ENTRIES = 300;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function songKey(title: string, artist: string): string {
  return `${normalizeTitle(title)}|${normalizeTitle(artist)}`;
}

export const loadQueue = () => read<SingSong[]>(QUEUE_KEY, []);
export const saveQueue = (queue: SingSong[]) => write(QUEUE_KEY, queue);

export const loadRecent = () => read<SingSong[]>(RECENT_KEY, []);
export const saveRecent = (recent: SingSong[]) => write(RECENT_KEY, recent);
export function addRecent(recent: SingSong[], song: SingSong): SingSong[] {
  return [song, ...recent.filter((s) => s.key !== song.key)].slice(0, MAX_RECENT);
}

export const loadSingTrack = () => read<SingTrack>(TRACK_KEY, 'mr');
export const saveSingTrack = (track: SingTrack) => write(TRACK_KEY, track);

// Seconds the lyrics run ahead of the track, per video and track.
export const loadSingSync = () => read<Record<string, number>>(SYNC_KEY, {});
export const saveSingSync = (map: Record<string, number>) =>
  write(SYNC_KEY, Object.fromEntries(Object.entries(map).slice(-MAX_SYNC_ENTRIES)));
