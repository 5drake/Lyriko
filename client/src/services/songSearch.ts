import { searchItunesSongs, suggestSongsApi, type SongSuggestTrack } from '../api';
import { readTitlesInBrowser } from '../engine/jpConvert';
import {
  hasHangul,
  scoreSong,
  setLearnedReadings,
  soundKey,
  titlesWithoutReading,
  toKanaQuery,
  type SongNames,
} from './songMatch';

const READINGS_KEY = 'lyriko_title_readings_v1';
// Apple allows about 20 searches a minute per address.
const LIMIT_COOLDOWN_MS = 60_000;
const MAX_CACHED_TERMS = 200;

const termCache = new Map<string, SongSuggestTrack[]>();
let itunesBlockedUntil = 0;

async function searchStore(term: string): Promise<SongSuggestTrack[]> {
  const cached = termCache.get(term);
  if (cached) return cached;
  let tracks: SongSuggestTrack[] | null = null;
  if (Date.now() >= itunesBlockedUntil) {
    tracks = await searchItunesSongs(term, 25).catch(() => null);
    if (!tracks) itunesBlockedUntil = Date.now() + LIMIT_COOLDOWN_MS;
  }
  if (!tracks) {
    tracks = (await suggestSongsApi(term)).tracks;
    // This route asks the same store and reports a refusal as an empty list.
    if (tracks.length === 0) throw new Error('store unavailable');
  }
  if (tracks.length > 0) {
    if (termCache.size >= MAX_CACHED_TERMS) termCache.delete(termCache.keys().next().value!);
    termCache.set(term, tracks);
  }
  return tracks;
}

export interface StoreSearchResult {
  tracks: SongSuggestTrack[];
  // The store refused to answer, which is different from having no such song.
  unavailable: boolean;
}

export async function searchStoreSongs(query: string): Promise<StoreSearchResult> {
  const kana = toKanaQuery(query);
  // Hangul may also be the Korean reading of the kanji (잔향산가), which only works as typed.
  const terms = !kana ? [query] : hasHangul(query) ? [query, kana] : [kana, query];
  const lists = await Promise.all(terms.map((term) => searchStore(term).catch(() => null)));
  const found = lists.filter((l): l is SongSuggestTrack[] => l !== null);
  // Which spelling worked cannot be told from kanji titles, so both keep their best at the top.
  const tracks: SongSuggestTrack[] = [];
  for (let i = 0; i < Math.max(0, ...found.map((l) => l.length)); i += 1) {
    for (const list of found) if (list[i]) tracks.push(list[i]);
  }
  if (kana) {
    const soundsDifferent = ({ trackName, artistName }: SongSuggestTrack) =>
      soundKey(trackName) !== null &&
      scoreSong({ title: trackName, artist: artistName }, query) === 0;
    tracks.sort((a, b) => Number(soundsDifferent(a)) - Number(soundsDifferent(b)));
  }
  return { tracks, unavailable: tracks.length === 0 && found.length < lists.length };
}

let readings: Record<string, string> = {};
try {
  readings = JSON.parse(window.localStorage.getItem(READINGS_KEY) || '{}') ?? {};
} catch {
  // start without saved readings
}
setLearnedReadings(readings);

let learning: Promise<boolean> | null = null;

// Songs shared after the alias list was written get their reading from the dictionary, once.
export function learnTitleReadings(songs: SongNames[]): Promise<boolean> {
  if (learning) return learning;
  const titles = titlesWithoutReading(songs);
  if (titles.length === 0) return Promise.resolve(false);
  const job = readTitlesInBrowser(titles).then((kana) => {
    readings = { ...readings, ...Object.fromEntries(titles.map((t, i) => [t, kana[i]])) };
    setLearnedReadings(readings);
    learning = null;
    try {
      window.localStorage.setItem(READINGS_KEY, JSON.stringify(readings));
    } catch {
      // ignore storage errors
    }
    return true;
  });
  // A failed download stays failed until reload instead of retrying on every keystroke.
  learning = job.catch(() => false);
  return learning;
}
