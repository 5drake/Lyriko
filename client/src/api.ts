import type {
  AiConfigPublic,
  AiProvider,
  AudioPlayMode,
  KaraokeProject,
  LrcSearchResult,
  LyricLine,
  PitchNote,
  SmartTranslateResult,
  WebFuriganaMatchInfo,
  WorkerHealthResponse,
} from '@shared/types';
import { extractJsonPayload, mergeAiOutputIntoLines } from '@shared/aiLyrics';
import { searchLrclib } from '@shared/lyricSearch';
import { convertLyricsInBrowser } from './engine/jpConvert';
import { getSupabaseCredentials, supabaseHeaders } from './services/communityDb';
import { saveLocalMedia } from './services/projectStore';
import { matchSongInVideo, normalizeTitle } from './services/songMatch';
import { isLocalHostOrigin, isWorkerOnline, workerUrl } from './workerClient';

function requireWorker(feature: string): void {
  if (!isWorkerOnline()) {
    throw new Error(`${feature} 기능은 로컬 워커를 켜야 사용할 수 있습니다.`);
  }
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function fetchHealth(): Promise<WorkerHealthResponse> {
  return handleJson(await fetch(workerUrl('/api/health')));
}

export async function fetchDemoProject(): Promise<KaraokeProject> {
  return handleJson(await fetch(workerUrl('/api/demo')));
}

export async function searchLyricsOnline(
  query: string,
  duration?: number
): Promise<LrcSearchResult[]> {
  try {
    return await searchLrclib(query, duration);
  } catch (err) {
    if (isNetworkFetchError(err) || (err instanceof Error && err.name === 'TimeoutError')) {
      throw new Error('가사 사이트(LRCLIB)에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw err;
  }
}

export interface ConvertJapanesePayload {
  rawText?: string;
  duration?: number;
  longVowelMode?: 'vowel' | 'dash';
  title?: string;
  artist?: string;
  useWebFurigana?: boolean;
  lines?: Array<{
    id?: string;
    startTime: number;
    endTime: number;
    jpText: string;
    koTranslation?: string;
    slot?: 0 | 1 | 2;
  }>;
}

export async function convertJapaneseLyricsWithMeta(
  payload: ConvertJapanesePayload
): Promise<{ lines: LyricLine[]; furiganaSource?: WebFuriganaMatchInfo }> {
  if (isWorkerOnline()) {
    try {
      return await handleJson<{ lines: LyricLine[]; furiganaSource?: WebFuriganaMatchInfo }>(
        await fetch(workerUrl('/api/jp/convert'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      );
    } catch (err) {
      // The worker window may have been closed since the last check.
      if (!isNetworkFetchError(err)) throw err;
    }
  }
  return { lines: await convertLyricsInBrowser(payload) };
}

export async function convertJapaneseLyrics(
  payload: ConvertJapanesePayload
): Promise<LyricLine[]> {
  const data = await convertJapaneseLyricsWithMeta(payload);
  return data.lines;
}

export async function applyWebFurigana(payload: {
  lines: LyricLine[];
  title?: string;
  artist?: string;
  longVowelMode?: 'vowel' | 'dash';
}): Promise<{ lines: LyricLine[]; furiganaSource: WebFuriganaMatchInfo }> {
  requireWorker('웹 후리가나 매칭');
  return handleJson<{ lines: LyricLine[]; furiganaSource: WebFuriganaMatchInfo }>(
    await fetch(workerUrl('/api/jp/web-furigana'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export async function uploadMediaFile(
  kind: 'audio' | 'background',
  file: File
): Promise<{
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
}> {
  const form = new FormData();
  form.append('file', file);
  const res = await handleJson<{
    id: string;
    originalName: string;
    mimeType: string;
    size: number;
    url: string;
  }>(
    await fetch(workerUrl(`/api/upload/${kind}`), {
      method: 'POST',
      body: form,
    })
  );
  return {
    ...res,
    url: workerUrl(res.url),
  };
}

export async function addBackgroundFile(
  file: File
): Promise<{ id: string; originalName: string; mimeType: string; url: string }> {
  if (isWorkerOnline()) return uploadMediaFile('background', file);
  const { id, url } = await saveLocalMedia(file);
  return { id, originalName: file.name, mimeType: file.type, url };
}

export async function getAiConfig(): Promise<AiConfigPublic> {
  return handleJson(await fetch(workerUrl('/api/ai/config')));
}

export async function saveAiConfig(cfg: {
  provider?: AiProvider;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}): Promise<AiConfigPublic> {
  requireWorker('AI API 설정 저장');
  return handleJson(
    await fetch(workerUrl('/api/ai/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    })
  );
}

export async function generateAiPrompt(payload: {
  title: string;
  artist: string;
  lines: LyricLine[];
  options: {
    fixRuby: boolean;
    naturalKoPron: boolean;
    translateKo: boolean;
    smartSegment: boolean;
  };
}): Promise<string> {
  const data = await handleJson<{ prompt: string }>(
    await fetch(workerUrl('/api/ai/prompt'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.prompt;
}

export async function applyAiJsonResponse(
  lines: LyricLine[],
  jsonText: string
): Promise<LyricLine[]> {
  return mergeAiOutputIntoLines(lines, extractJsonPayload(jsonText));
}

export async function runAiPostProcess(payload: {
  title: string;
  artist: string;
  lines: LyricLine[];
  options: {
    fixRuby: boolean;
    naturalKoPron: boolean;
    translateKo: boolean;
    smartSegment: boolean;
  };
  provider?: AiProvider;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}): Promise<LyricLine[]> {
  requireWorker('AI API 번역');
  const data = await handleJson<{ lines: LyricLine[] }>(
    await fetch(workerUrl('/api/ai/postprocess'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.lines;
}

export async function translateLyricsFree(lines: LyricLine[]): Promise<LyricLine[]> {
  requireWorker('자동 번역');
  const data = await handleJson<{ lines: LyricLine[] }>(
    await fetch(workerUrl('/api/ai/translate-free'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines }),
    })
  );
  return data.lines;
}

export async function translateLyricsSmart(payload: {
  title: string;
  artist: string;
  youtubeVideoId?: string;
  lines: LyricLine[];
}): Promise<SmartTranslateResult> {
  requireWorker('웹 번역');
  return handleJson<SmartTranslateResult>(
    await fetch(workerUrl('/api/ai/translate-smart'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export interface YoutubeImportResult {
  media: {
    id: string;
    kind: 'audio' | 'background';
    originalName: string;
    mimeType: string;
    size: number;
    url: string;
  };
  meta: {
    videoId: string;
    rawTitle: string;
    title: string;
    artist: string;
    duration: number;
    searchQuery: string;
  };
}

export interface YoutubeJobStatus {
  id: string;
  status: 'preparing' | 'downloading' | 'processing' | 'done' | 'error';
  percent: number;
  message: string;
  result?: YoutubeImportResult;
  error?: string;
}

export async function startYoutubeImport(
  url: string,
  mode: 'audio' | 'video'
): Promise<string> {
  const data = await handleJson<{ jobId: string }>(
    await fetch(workerUrl('/api/youtube/import'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, mode }),
    })
  );
  return data.jobId;
}

export async function pollYoutubeJob(jobId: string): Promise<YoutubeJobStatus> {
  const job = await handleJson<YoutubeJobStatus>(
    await fetch(workerUrl(`/api/youtube/jobs/${encodeURIComponent(jobId)}`))
  );
  if (job.result?.media?.url) {
    job.result = {
      ...job.result,
      media: {
        ...job.result.media,
        url: workerUrl(job.result.media.url),
      },
    };
  }
  return job;
}

export interface YoutubeSearchCandidate {
  videoId: string;
  url: string;
  title: string;
  channel: string;
  duration: number;
  thumbnail?: string;
  viewCount?: number;
  badges?: string[];
}

export interface ResolvedSongInfo {
  title: string;
  artist: string;
  duration: number;
  artworkUrl?: string;
  canonicalQuery: string;
}

export interface YoutubeThreeTrackSearchResult {
  query: string;
  resolvedSong?: ResolvedSongInfo;
  recommended: {
    original: YoutubeSearchCandidate | null;
    mr: YoutubeSearchCandidate | null;
    karaoke: YoutubeSearchCandidate | null;
  };
  candidates: {
    original: YoutubeSearchCandidate[];
    mr: YoutubeSearchCandidate[];
    karaoke: YoutubeSearchCandidate[];
  };
}

export interface SongSuggestTrack {
  trackName: string;
  artistName: string;
  duration: number;
  artworkUrl?: string;
  query: string;
}

export interface SongSuggestResponse {
  query: string;
  tracks: SongSuggestTrack[];
  keywords: string[];
}

function isNetworkFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed')
  );
}

async function callYoutubeSearchEdge<T>(params: URLSearchParams): Promise<T> {
  const creds = getSupabaseCredentials();
  if (!creds) {
    throw new Error('Supabase search endpoint not configured');
  }
  const res = await fetch(
    `${creds.url}/functions/v1/youtube-search?${params.toString()}`,
    {
      headers: supabaseHeaders(creds),
      signal: AbortSignal.timeout(9000),
    }
  ).catch((err: unknown) => {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error(
        'YouTube 검색이 너무 오래 걸립니다. 가수 이름을 함께 넣거나 YouTube 링크를 붙여넣어 주세요.'
      );
    }
    throw err;
  });
  return handleJson<T>(res);
}

export async function suggestSongsApi(query: string): Promise<SongSuggestResponse> {
  const params = new URLSearchParams({ action: 'suggest', q: query });
  const creds = getSupabaseCredentials();
  const preferEdge = !isLocalHostOrigin() && Boolean(creds);

  if (preferEdge) {
    try {
      return await callYoutubeSearchEdge<SongSuggestResponse>(params);
    } catch {
      return handleJson(
        await fetch(workerUrl(`/api/youtube/song-suggest?q=${encodeURIComponent(query)}`))
      );
    }
  }

  try {
    return await handleJson(
      await fetch(workerUrl(`/api/youtube/song-suggest?q=${encodeURIComponent(query)}`))
    );
  } catch (err) {
    if (creds) {
      return await callYoutubeSearchEdge<SongSuggestResponse>(params);
    }
    throw err;
  }
}

export async function searchYoutubeTracksApi(
  query: string,
  hints?: Partial<ResolvedSongInfo>
): Promise<YoutubeThreeTrackSearchResult> {
  const linkedVideoId = parseYoutubeVideoId(query);
  if (linkedVideoId) return lookupYoutubeVideo(query, linkedVideoId);

  const res = await requestYoutubeTracks(query, hints);
  const { original, mr, karaoke } = res.candidates;
  if (original.length + mr.length + karaoke.length === 0) {
    // The search server answers with empty lists while YouTube is rate-limiting it.
    throw new Error(
      'YouTube 검색 서버가 지금 결과를 주지 않습니다. 원하는 영상의 YouTube 링크를 검색창에 붙여넣으면 바로 시작할 수 있습니다.'
    );
  }
  return res;
}

function parseYoutubeVideoId(text: string): string {
  return (
    text.match(
      /(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i
    )?.[1] ?? ''
  );
}

const TIE_UP_RE =
  /(?:[-–—|/／・]\s*)?(?:(?:(?:TV|テレビ|連続|日曜|火曜|水曜|木曜|金曜|土曜|月9|NHK)?(?:アニメ|ドラマ|映画|劇場版|CM|ゲーム|드라마|애니|영화)\s*)?(?:『[^』]*』|「[^」]*」|["'“”][^"'“”]*["'“”])\s*(?:第?\d+期\s*)?(?:オープニング|エンディング|主題歌|挿入歌|イメージソング|テーマ(?:ソング|曲)?|タイアップ|주제가|삽입곡|오프닝|엔딩|\bOP\b|\bED\b|\bOST\b)[^/|\-–—]*|(?:TV|テレビ|連続|日曜|火曜|水曜|木曜|金曜|土曜|月9|NHK)?(?:アニメ|ドラマ|映画|劇場版|CM|ゲーム|드라마|애니|영화)\s*(?:第?\d+期\s*)?(?:オープニング|エンディング|主題歌|挿入歌|イメージソング|テーマ(?:ソング|曲)?|タイアップ|주제가|삽입곡|오프닝|엔딩|\bOP\b|\bED\b|\bOST\b)[^/|\-–—]*)/gi;
const VIDEO_NOISE_RE =
  /official(?:\s+music)?\s+video|music\s*video|lyric\s*video|\bofficial\b|\bmv\b|\bpv\b|カラオケ|off\s*vocal|instrumental|\binst\.?\b|歌ってみた|\bcover\b|フル歌詞付き|歌詞付き|高音質|풀버전|가사|발음|해석|자막|full\s*ver\.?/gi;
const GENERIC_CHANNEL_RE =
  /カラオケ|歌っちゃ王|生音風|karaoke|노래방|가라오케|utacchao|sing\s*king|karafun|joysound|\bdam\b|ニコカラ|가사|lyrics|playlist|플레이리스트|\bbgm\b|music\s*box|オルゴール|cover|커버/i;
const ITUNES_COVER_RE =
  /オルゴール|orgel|music\s*box|カラオケ|karaoke|instrumental|off\s*vocal|\bcover\b|カバー|ピアノ|piano|8bit|歌っちゃ王|bgm\s*lab|lullaby/i;

function stripTieUps(title: string): string {
  return title
    .replace(TIE_UP_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|/／]+|[\s\-–—|/／]+$/g, '')
    .trim();
}

function cleanVideoTitle(title: string): string {
  return title
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）|[<＜][^>＞]*[>＞]/g, ' ')
    .replace(VIDEO_NOISE_RE, ' ')
    .replace(/[『』「」]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|/／]+|[\s\-–—|/／]+$/g, '')
    .trim();
}

function cleanChannelName(author: string): string {
  if (!author || GENERIC_CHANNEL_RE.test(author)) return '';
  return author
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/ちゃんねる|チャンネル|公式|official|channel|youtube|music|vevo/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildLookupTerms(withoutTieUps: string, cleanChannel: string): string[] {
  const cleaned = cleanVideoTitle(withoutTieUps);
  const flat = cleaned
    .replace(/\s*[-–—|｜/／]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const segments = cleaned
    .split(/\s+[-–—|｜]\s+/)
    .map((s) => s.replace(/\s*[/／]\s*/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 2);

  const terms: string[] = [];
  const add = (t: string) => {
    const norm = t.replace(/\s+/g, ' ').trim();
    if (norm.length >= 2 && !terms.includes(norm)) terms.push(norm);
  };

  const firstSeg = segments[0] ?? '';
  const channelNorm = normalizeTitle(cleanChannel);
  const flatNorm = normalizeTitle(flat);
  if (cleanChannel && channelNorm.length >= 2 && !flatNorm.includes(channelNorm) && flat) {
    add(`${flat} ${cleanChannel}`);
  }
  if (segments.length >= 2 && (segments.length >= 3 || cleaned.split(/\s+[-–—|｜]\s+/)[0].includes('/'))) {
    add(firstSeg);
  }
  add(flat);
  if (segments.length >= 2) add(firstSeg);
  return terms.slice(0, 3);
}

async function lookupYoutubeVideo(
  query: string,
  videoId: string
): Promise<YoutubeThreeTrackSearchResult> {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await fetch(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error('영상을 찾을 수 없습니다. 비공개이거나 삭제된 영상인지 확인해 주세요.');
  const video = (await res.json()) as { title: string; author_name: string };
  const withoutTieUps = stripTieUps(video.title);
  const cleanTitle = cleanVideoTitle(withoutTieUps)
    .replace(/\s*[-–—|｜/／]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanChannel = cleanChannelName(video.author_name);
  const terms = buildLookupTerms(withoutTieUps, cleanChannel);
  const song = await matchItunesSong(terms, withoutTieUps, cleanTitle, cleanChannel).catch(
    () => null
  );
  const original: YoutubeSearchCandidate = {
    videoId,
    url,
    title: video.title,
    channel: video.author_name,
    duration: song?.duration || 240,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
  return {
    query,
    resolvedSong: song ?? undefined,
    recommended: { original, mr: null, karaoke: null },
    candidates: { original: [original], mr: [], karaoke: [] },
  };
}

export function isYoutubeLink(text: string): boolean {
  return Boolean(parseYoutubeVideoId(text));
}

export async function searchItunesSongs(
  term: string,
  limit: number,
  country: 'JP' | 'US' = 'JP'
): Promise<SongSuggestTrack[]> {
  const lang = country === 'JP' ? '&lang=ja_jp' : '';
  const res = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=${limit}&country=${country}${lang}`,
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { results = [] } = (await res.json()) as {
    results?: Array<{
      trackName?: string;
      artistName?: string;
      trackTimeMillis?: number;
      artworkUrl100?: string;
    }>;
  };
  return results.flatMap(({ trackName, artistName, trackTimeMillis = 0, artworkUrl100 }) =>
    trackName && artistName
      ? [
          {
            trackName,
            artistName,
            duration: Math.round(trackTimeMillis / 1000),
            artworkUrl: artworkUrl100,
            query: `${trackName} ${artistName}`,
          },
        ]
      : []
  );
}

function scoreItunesCandidate(
  track: SongSuggestTrack,
  videoTitle: string,
  cleanTitle: string,
  cleanChannel: string
): number {
  const m = matchSongInVideo(
    { title: track.trackName, artist: track.artistName },
    videoTitle,
    cleanTitle,
    cleanChannel
  );
  if (!m.titleMatched || !m.artistMatched) return -1;
  const isCover = ITUNES_COVER_RE.test(`${track.trackName} ${track.artistName}`);
  let score = 100 + Math.min(25, m.titleNormLen * 3);
  if (m.titleExact) score += 30;
  if (!/[(\[（【]/.test(track.trackName)) score += 10;
  if (isCover) score -= 80;
  return score;
}

async function matchItunesSong(
  terms: string[],
  videoTitle: string,
  cleanTitle: string,
  cleanChannel: string
): Promise<ResolvedSongInfo | null> {
  const hasJapanese = /[\u3040-\u30ff\u3400-\u9fff]/.test(`${videoTitle} ${cleanChannel}`);
  const storefronts: Array<'JP' | 'US'> = hasJapanese ? ['JP'] : ['JP', 'US'];
  let best: SongSuggestTrack | null = null;
  let bestScore = -1;
  for (const country of storefronts) {
    for (const term of terms) {
      const tracks = await searchItunesSongs(term, 10, country).catch(() => [] as SongSuggestTrack[]);
      for (const track of tracks) {
        const score = scoreItunesCandidate(track, videoTitle, cleanTitle, cleanChannel);
        if (score > bestScore) {
          bestScore = score;
          best = track;
        }
      }
      if (bestScore >= 100) break;
    }
    if (bestScore >= 100) break;
  }
  if (!best || bestScore < 50) return null;
  return {
    title: best.trackName,
    artist: best.artistName,
    duration: best.duration,
    artworkUrl: best.artworkUrl,
    canonicalQuery: best.query,
  };
}

async function requestYoutubeTracks(
  query: string,
  hints?: Partial<ResolvedSongInfo>
): Promise<YoutubeThreeTrackSearchResult> {
  const workerParams = new URLSearchParams({ q: query });
  if (hints?.title) workerParams.set('title', hints.title);
  if (hints?.artist) workerParams.set('artist', hints.artist);
  if (hints?.duration) workerParams.set('duration', String(hints.duration));
  if (hints?.artworkUrl) workerParams.set('artwork', hints.artworkUrl);

  const edgeParams = new URLSearchParams(workerParams);
  edgeParams.set('action', 'search-tracks');

  const creds = getSupabaseCredentials();
  const preferEdge = !isLocalHostOrigin() && Boolean(creds);

  if (preferEdge) {
    try {
      return await callYoutubeSearchEdge<YoutubeThreeTrackSearchResult>(edgeParams);
    } catch (edgeErr) {
      try {
        return await handleJson(
          await fetch(workerUrl(`/api/youtube/search-tracks?${workerParams.toString()}`))
        );
      } catch (workerErr) {
        if (isNetworkFetchError(workerErr) && isNetworkFetchError(edgeErr)) {
          throw new Error('곡 검색 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
        }
        throw edgeErr;
      }
    }
  }

  try {
    return await handleJson(
      await fetch(workerUrl(`/api/youtube/search-tracks?${workerParams.toString()}`))
    );
  } catch (workerErr) {
    if (creds) {
      try {
        return await callYoutubeSearchEdge<YoutubeThreeTrackSearchResult>(edgeParams);
      } catch (edgeErr) {
        if (isNetworkFetchError(edgeErr)) {
          throw new Error('곡 검색 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
        }
        throw edgeErr;
      }
    }
    if (isNetworkFetchError(workerErr)) {
      throw new Error('로컬 워커가 연결되지 않아 검색할 수 없습니다.');
    }
    throw workerErr;
  }
}

export async function importYoutubeWithProgress(
  url: string,
  mode: 'audio' | 'video',
  onProgress?: (job: YoutubeJobStatus) => void
): Promise<YoutubeImportResult> {
  const jobId = await startYoutubeImport(url, mode);
  while (true) {
    const job = await pollYoutubeJob(jobId);
    onProgress?.(job);
    if (job.status === 'done' && job.result) {
      return job.result;
    }
    if (job.status === 'error') {
      throw new Error(job.error || job.message || 'YouTube 가져오기 실패');
    }
    await new Promise((r) => setTimeout(r, 450));
  }
}

export interface AutoSyncMrResult {
  offsetSec: number;
  confidence: number;
  method: string;
  coarseZ?: number;
  fineZ?: number;
  warning?: string;
}

export async function autoSyncMrApi(
  audioFileId: string,
  mrAudioFileId: string
): Promise<AutoSyncMrResult> {
  return handleJson(
    await fetch(workerUrl('/api/audio/sync-mr'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioFileId, mrAudioFileId }),
    })
  );
}

export async function prepareProcessedAudioApi(payload: {
  audioFileId?: string;
  mrAudioFileId?: string;
  karaokeAudioFileId?: string;
  vocalFileId?: string;
  mode: AudioPlayMode;
  keyShift: number;
  mrSyncOffset?: number;
  karaokeSyncOffset?: number;
  monitorOriginal?: boolean;
}): Promise<{ url: string; cacheKey: string; usedAutoMr: boolean }> {
  const res = await handleJson<{ url: string; cacheKey: string; usedAutoMr: boolean }>(
    await fetch(workerUrl('/api/audio/prepare'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return {
    ...res,
    url: workerUrl(res.url),
  };
}

export interface AiAudioAnalysisStats {
  device: string;
  engine?: string;
  sourceStem: string;
  duration: number;
  noteCount: number;
  minMidi: number;
  maxMidi: number;
}

export interface AiAudioAnalysisResult {
  mrFileId: string;
  mrFileName: string;
  vocalFileId: string;
  vocalFileName: string;
  pitchNotes: PitchNote[];
  stats: AiAudioAnalysisStats;
}

export interface AiAlignLyricsResult {
  lines: LyricLine[];
  stats: {
    device: string;
    model: string;
    globalShiftSec?: number;
    alignedLines: number;
    alignedSegments: number;
    totalSegments: number;
    disambiguatedCount?: number;
  };
}

export interface AiAudioJobStatus {
  id: string;
  status: 'preparing' | 'separating' | 'analyzing' | 'aligning' | 'done' | 'error';
  percent: number;
  message: string;
  result?: AiAudioAnalysisResult | AiAlignLyricsResult;
  error?: string;
}

async function runAiAudioJob<T>(
  endpoint: string,
  payload: unknown,
  fallbackError: string,
  onProgress?: (job: AiAudioJobStatus) => void
): Promise<T> {
  const { jobId } = await handleJson<{ jobId: string }>(
    await fetch(workerUrl(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );

  while (true) {
    const job = await handleJson<AiAudioJobStatus>(
      await fetch(workerUrl(`/api/audio/ai-jobs/${encodeURIComponent(jobId)}`))
    );
    onProgress?.(job);
    if (job.status === 'done' && job.result) {
      return job.result as T;
    }
    if (job.status === 'error') {
      throw new Error(job.error || job.message || fallbackError);
    }
    await new Promise((r) => setTimeout(r, 450));
  }
}

export async function analyzeAudioWithAiProgress(
  payload: {
    audioFileId: string;
    lines?: LyricLine[];
    sensitivity?: number;
    force?: boolean;
  },
  onProgress?: (job: AiAudioJobStatus) => void
): Promise<AiAudioAnalysisResult> {
  return runAiAudioJob<AiAudioAnalysisResult>(
    '/api/audio/ai-analyze',
    payload,
    'AI 오디오 분석 실패',
    onProgress
  );
}

export async function alignLyricsWithAiProgress(
  payload: {
    audioFileId?: string;
    vocalFileId?: string;
    lines: LyricLine[];
    model?: string;
  },
  onProgress?: (job: AiAudioJobStatus) => void
): Promise<AiAlignLyricsResult> {
  return runAiAudioJob<AiAlignLyricsResult>(
    '/api/audio/ai-align-lyrics',
    payload,
    'AI 가사 강제 정렬 실패',
    onProgress
  );
}
