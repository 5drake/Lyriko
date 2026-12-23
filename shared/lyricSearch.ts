import type { LrcSearchResult } from './types.js';

const VARIANT_KEYWORDS = [
  'instrumental',
  'off vocal',
  'karaoke',
  'tv size',
  'short ver',
  'live',
  'cover',
  'remix',
  'nightcore',
  'sped up',
  'slowed',
  'acoustic',
  'piano ver',
];

function countSyncedLines(syncedLyrics: string): number {
  let count = 0;
  for (const line of syncedLyrics.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^\[\d+:\d+(?:\.\d+)?\]\s*\S+/.test(trimmed)) {
      count += 1;
    }
  }
  return count;
}

function scoreLrcResult(
  item: LrcSearchResult,
  query: string,
  targetDuration: number
): number {
  let score = 0;
  if (item.hasSynced) score += 50;

  const qLower = query.toLowerCase();
  const title = item.trackName || '';
  const album = item.albumName || '';
  const combinedMeta = `${title} ${album}`.toLowerCase();

  if (/\s-\s/.test(title)) {
    score -= 28;
  }

  for (const kw of VARIANT_KEYWORDS) {
    if (combinedMeta.includes(kw) && !qLower.includes(kw)) {
      score -= 35;
      break;
    }
  }

  if (/\(full\)|\bfull ver\b/i.test(title) && !qLower.includes('full')) {
    score -= 6;
  }

  if (targetDuration > 15 && item.duration > 15) {
    const diff = Math.abs(item.duration - targetDuration);
    if (diff <= 3.5) score += 22;
    else if (diff <= 7.5) score += 14;
    else if (diff <= 15) score += 5;
    else if (diff > 30) score -= 25;
  }

  const qTokens = qLower
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (qTokens.length > 0) {
    const targetNorm = `${item.trackName} ${item.artistName}`.toLowerCase();
    let hits = 0;
    for (const tok of qTokens) {
      if (targetNorm.includes(tok)) hits += 1;
    }
    score += Math.round((hits / qTokens.length) * 15);
  }

  if (item.hasSynced) {
    const lineCount = countSyncedLines(item.syncedLyrics);
    if (lineCount >= 12 && lineCount <= 140) score += 8;
    else if (lineCount < 8) score -= 15;
  }

  return score;
}

export async function searchLrclib(
  query: string,
  targetDuration = 0,
  headers: Record<string, string> = {}
): Promise<LrcSearchResult[]> {
  const response = await fetch(
    `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
    { headers, signal: AbortSignal.timeout(12000) }
  );
  if (!response.ok) {
    throw new Error(`가사 검색 API 오류 (${response.status})`);
  }

  const raw = (await response.json()) as Array<{
    id: number;
    trackName?: string;
    artistName?: string;
    albumName?: string;
    duration?: number;
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
  }>;

  return raw
    .map((item) => ({
      id: item.id,
      trackName: item.trackName ?? '',
      artistName: item.artistName ?? '',
      albumName: item.albumName ?? '',
      duration: Number(item.duration ?? 0),
      hasSynced: Boolean(item.syncedLyrics && item.syncedLyrics.trim().length > 0),
      syncedLyrics: item.syncedLyrics ?? '',
      plainLyrics: item.plainLyrics ?? '',
    }))
    .filter((r) => r.syncedLyrics || r.plainLyrics)
    .map((item) => ({
      item,
      score: scoreLrcResult(item, query, targetDuration),
      durDiff:
        targetDuration > 15 && item.duration > 15
          ? Math.abs(item.duration - targetDuration)
          : 9999,
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.item.hasSynced !== b.item.hasSynced) {
        return Number(b.item.hasSynced) - Number(a.item.hasSynced);
      }
      return a.durDiff - b.durDiff;
    })
    .map((entry) => entry.item)
    .slice(0, 20);
}
