import { searchYoutubeTracksApi, type YoutubeSearchCandidate } from '../api';

const STORAGE_KEY = 'lyriko_yt_alternates_v1';
const MAX_ENTRIES = 200;

export type YoutubeSlot = 'original' | 'mr' | 'karaoke';

export interface YoutubeAlternate {
  videoId: string;
  title: string;
  offsetSec: number;
}

export type YoutubeAlternateMap = Record<string, YoutubeAlternate>;

export function loadYoutubeAlternates(): YoutubeAlternateMap {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as YoutubeAlternateMap) : {};
  } catch {
    return {};
  }
}

export function saveYoutubeAlternates(map: YoutubeAlternateMap): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(Object.entries(map).slice(-MAX_ENTRIES)))
    );
  } catch {
    // ignore storage errors
  }
}

const BACKING_TRACK_RE =
  /off\s*vocal|instrumental|\binst\b|\bmr\b|반주|노래방|karaoke|カラオケ|ニコカラ|minus\s*one/i;
const OTHER_VERSION_RE =
  /on\s*vocal|オン・?ボーカル|ボーカル入り|歌付き|歌ってみた|歌いました|cover|커버|\blive\b|라이브|acoustic|slowed|nightcore|sped\s*up|remix|piano|ピアノ|피아노|guitar|ギター|기타|drum|ドラム|[+＋−－-]\d{1,2}(?=\s*(?:key|キー|키|半音|[】\])）]|$))|キー変更/i;

export function normalizeTitle(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function isSameVersion(
  candidate: YoutubeSearchCandidate,
  slot: YoutubeSlot,
  songTitle: string
): boolean {
  const title = normalizeTitle(songTitle.replace(/[(（\[【].*?[)）\]】]/g, ''));
  if (!title || !normalizeTitle(candidate.title).includes(title)) return false;
  if (OTHER_VERSION_RE.test(candidate.title)) return false;
  return BACKING_TRACK_RE.test(candidate.title) === (slot !== 'original');
}

// The shared duration is usually the music video's, which can run well past the backing track.
const MAX_DURATION_DIFF_SEC: Record<YoutubeSlot, number> = {
  original: 4,
  mr: 60,
  karaoke: 60,
};

export async function findYoutubeAlternates(song: {
  slot: YoutubeSlot;
  blockedVideoId: string;
  title: string;
  artist: string;
  duration: number;
}): Promise<YoutubeSearchCandidate[]> {
  const { candidates } = await searchYoutubeTracksApi(`${song.title} ${song.artist}`.trim(), {
    title: song.title,
    artist: song.artist,
    duration: Math.round(song.duration),
  });
  const pool =
    song.slot === 'original'
      ? candidates.original
      : [...candidates[song.slot], ...candidates[song.slot === 'mr' ? 'karaoke' : 'mr']];
  const targetDuration =
    pool.find((c) => c.videoId === song.blockedVideoId)?.duration ?? song.duration;
  const distance = (c: YoutubeSearchCandidate) => Math.abs(c.duration - targetDuration);
  return pool
    .filter(
      (c, idx) =>
        c.videoId !== song.blockedVideoId &&
        pool.findIndex((other) => other.videoId === c.videoId) === idx &&
        distance(c) <= MAX_DURATION_DIFF_SEC[song.slot] &&
        isSameVersion(c, song.slot, song.title)
    )
    .sort((a, b) => distance(a) - distance(b));
}
