import { katakanaToKorean, katakanaToMmsRomaji } from '@shared/jpPronunciation';
import { toHiragana } from '@shared/timing';
import { ARTIST_ALIASES, TITLE_ALIASES } from './songAliases';

export function normalizeTitle(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const KANJI_RE = /[\u3400-\u9fff々]/;
const HANGUL_RE = /[가-힣]/;

const INITIALS = ['k', 'k', 'n', 't', 't', 'r', 'm', 'p', 'p', 's', 's', '', 'j', 'j', 'j', 'k', 't', 'p', 'h'];
const VOWELS = ['a', 'e', 'ya', 'ye', 'o', 'e', 'yo', 'ye', 'o', 'wa', 'we', 'we', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'u', 'i', 'i'];
const FINALS: Record<number, string> = { 4: 'n', 5: 'n', 6: 'n', 8: 'r', 16: 'n', 21: 'n' };

function splitSyllable(ch: string): [number, number, number] {
  const offset = ch.charCodeAt(0) - 0xac00;
  return [Math.floor(offset / 588), Math.floor((offset % 588) / 28), offset % 28];
}

function hangulToSound(ch: string): string {
  if (ch === '쓰') return 'ju'; // the official spelling of つ
  const [initial, vowel, final] = splitSyllable(ch);
  return INITIALS[initial] + VOWELS[vowel] + (FINALS[final] ?? '');
}

export interface SoundKey {
  exact: string;
  // Long vowels folded, so 군죠 / gunjou / gunjo agree.
  loose: string;
}

// Folds Hangul, kana and romaji onto one spelling. Differences Korean transcription cannot
// express (k/g, t/d, z/j/ch/ts, sh/s) are dropped on purpose. Kanji has no sound here.
export function soundKey(text: string): SoundKey | null {
  const source = text.normalize('NFKC').toLowerCase();
  if (KANJI_RE.test(source)) return null;
  const latin = source
    .replace(/[\u3041-\u3096\u30a1-\u30fa\u30fc]+/g, (kana) => katakanaToMmsRomaji(kana))
    .replace(/[^a-z0-9가-힣]/g, '')
    .replace(/tsu|tu(?=$|[^a-z])/g, 'ju')
    .replace(/tch|ch|ts|z/g, 'j')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/ph/g, 'p')
    .replace(/f(?=[aieo])/g, 'p')
    .replace(/f/g, 'h')
    .replace(/x/g, 'ks')
    .replace(/[cqg]/g, 'k')
    .replace(/[bv]/g, 'p')
    .replace(/d/g, 't')
    .replace(/l/g, 'r');
  const exact = latin
    .replace(/[가-힣]/g, hangulToSound)
    .replace(/([sj])y/g, '$1')
    .replace(/wo/g, 'o')
    .replace(/m(?=[^aiueoyw]|$)/g, 'n')
    .replace(/(.)\1+/g, '$1');
  if (!exact) return null;
  const loose = exact
    .replace(/oh(?=[^aiueoy]|$)/g, 'o')
    .replace(/ou/g, 'o')
    .replace(/ei/g, 'e')
    .replace(/(.)\1+/g, '$1');
  return { exact, loose };
}

const KANA_UNITS = [
  ...'アイウエオカキクケコガギグゲゴサシスセソザジズゼゾタチツテトダデドナニヌネノハヒフヘホバビブベボパピプペポマミムメモヤユヨラリルレロワ',
  ...['キャ', 'キュ', 'キョ', 'ギャ', 'ギュ', 'ギョ', 'シャ', 'シュ', 'ショ', 'ジャ', 'ジュ', 'ジョ'],
  ...['チャ', 'チュ', 'チョ', 'ニャ', 'ニュ', 'ニョ', 'ヒャ', 'ヒュ', 'ヒョ', 'ビャ', 'ビュ', 'ビョ'],
  ...['ピャ', 'ピュ', 'ピョ', 'ミャ', 'ミュ', 'ミョ', 'リャ', 'リュ', 'リョ'],
  ...['シェ', 'ジェ', 'チェ', 'ティ', 'ディ', 'ファ', 'フィ', 'フェ', 'フォ', 'ウィ', 'ウェ', 'ウォ'],
];
const HANGUL_TO_KANA = new Map<string, string>([
  ['쓰', 'ツ'], ['쯔', 'ツ'], ['주', 'ジュ'], ['추', 'チュ'], ['초', 'チョ'], ['차', 'チャ'],
  ['슈', 'シュ'], ['까', 'カ'], ['끼', 'キ'], ['꾸', 'ク'], ['께', 'ケ'], ['꼬', 'コ'],
  ['따', 'タ'], ['떼', 'テ'], ['또', 'ト'],
]);
const ROMAJI_TO_KANA = new Map<string, string>([
  ['si', 'シ'], ['ti', 'チ'], ['tu', 'ツ'], ['hu', 'フ'], ['zi', 'ジ'], ['wo', 'ヲ'],
  ['sya', 'シャ'], ['syu', 'シュ'], ['syo', 'ショ'], ['tya', 'チャ'], ['tyu', 'チュ'], ['tyo', 'チョ'],
  ['zya', 'ジャ'], ['zyu', 'ジュ'], ['zyo', 'ジョ'], ['jya', 'ジャ'], ['jyu', 'ジュ'], ['jyo', 'ジョ'],
]);
for (const kana of KANA_UNITS) {
  const hangul = katakanaToKorean(kana);
  const romaji = katakanaToMmsRomaji(kana);
  if (!HANGUL_TO_KANA.has(hangul)) HANGUL_TO_KANA.set(hangul, kana);
  if (!ROMAJI_TO_KANA.has(romaji)) ROMAJI_TO_KANA.set(romaji, kana);
}

function hangulWordToKana(word: string): string | null {
  let out = '';
  for (let i = 0; i < word.length; i += 1) {
    const [initial, vowel, final] = splitSyllable(word[i]);
    const open = String.fromCharCode(0xac00 + initial * 588 + (vowel === 1 ? 5 : vowel) * 28);
    const kana = HANGUL_TO_KANA.get(open);
    if (!kana) return null;
    out += kana;
    if (final === 4 || final === 16 || final === 21) out += 'ン';
    else if ((final === 1 || final === 17 || final === 19) && i < word.length - 1) out += 'ッ';
    else if (final !== 0) return null;
  }
  return out;
}

function romajiWordToKana(word: string): string | null {
  let out = '';
  let rest = word.replace(/[^a-z]/g, '');
  while (rest) {
    const unit = [3, 2, 1].map((n) => rest.slice(0, n)).find((s) => ROMAJI_TO_KANA.has(s));
    if (unit) {
      out += ROMAJI_TO_KANA.get(unit);
      rest = rest.slice(unit.length);
    } else if (/^n(?![aiueoy])|^m(?=[bpm])/.test(rest)) {
      out += 'ン';
      rest = rest.slice(rest.startsWith('nn') && !/^nn[aiueoy]/.test(rest) ? 2 : 1);
    } else if (/^([kstpgdbzjc])\1|^tch/.test(rest)) {
      out += 'ッ';
      rest = rest.slice(1);
    } else {
      return null;
    }
  }
  return out || null;
}

// Song stores index Japanese titles by their reading, so 카이부츠 and kaibutsu only find 怪物
// once they are written in kana. Null when the words cannot be Japanese sounds.
export function toKanaQuery(query: string): string | null {
  const words = query.normalize('NFC').toLowerCase().trim().split(/\s+/);
  const kana: string[] = [];
  for (const word of words) {
    const converted = /^[가-힣]+$/.test(word)
      ? hangulWordToKana(word)
      : /^[a-z'-]+$/.test(word)
      ? romajiWordToKana(word)
      : null;
    if (!converted) return null;
    kana.push(toHiragana(converted));
  }
  return kana.join(' ');
}

export function hasHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

function baseTitle(title: string): string {
  return title.replace(/[(（[【].*?[)）\]】]/g, '').trim() || title;
}

export function leadArtist(artist: string): string {
  return artist.split(/\s*(?:\bfeat\.?|\bft\.?|[,、&×：:/])\s*/i)[0] || artist;
}

export function mainArtist(artist: string): string {
  return normalizeTitle(leadArtist(artist));
}

interface Field {
  raw: string[];
  keys: SoundKey[];
}

function field(names: string[]): Field {
  return {
    raw: names.map(normalizeTitle).filter(Boolean),
    keys: names.map(soundKey).filter((k): k is SoundKey => k !== null),
  };
}

export interface SongNames {
  title: string;
  artist: string;
}

let learnedReadings: Record<string, string> = {};
const fieldCache = new Map<string, { title: Field; artist: Field }>();

export function setLearnedReadings(readings: Record<string, string>): void {
  learnedReadings = readings;
  fieldCache.clear();
}

export function titlesWithoutReading(songs: SongNames[]): string[] {
  const missing = songs
    .map((s) => baseTitle(s.title))
    .filter((t) => KANJI_RE.test(t) && !TITLE_ALIASES[normalizeTitle(t)] && !learnedReadings[t]);
  return [...new Set(missing)];
}

function songFields({ title, artist }: SongNames): { title: Field; artist: Field } {
  const cacheKey = `${title}\n${artist}`;
  const cached = fieldCache.get(cacheKey);
  if (cached) return cached;
  const base = baseTitle(title);
  const artistRaw = normalizeTitle(artist);
  const fields = {
    title: field([
      title,
      base,
      ...(TITLE_ALIASES[normalizeTitle(base)] ?? []),
      ...(learnedReadings[base] ? [learnedReadings[base]] : []),
    ]),
    artist: field([
      artist,
      ...Object.entries(ARTIST_ALIASES).flatMap(([name, aliases]) =>
        artistRaw.includes(name) ? aliases : []
      ),
    ]),
  };
  fieldCache.set(cacheKey, fields);
  return fields;
}

// 3 = the whole name, 2 = its beginning, 1 = somewhere inside, 0 = no match
function matchField(target: Field, raw: string, key: SoundKey | null): number {
  let best = 0;
  const grade = (name: string, part: string, minInside: number) => {
    if (!part) return;
    if (name === part) best = 3;
    else if (name.startsWith(part)) best = Math.max(best, 2);
    else if (part.length >= minInside && name.includes(part)) best = Math.max(best, 1);
  };
  for (const name of target.raw) grade(name, raw, 1);
  if (key) {
    for (const name of target.keys) {
      grade(name.exact, key.exact, 3);
      grade(name.loose, key.loose, 3);
    }
  }
  return best;
}

export const WHOLE_TITLE_SCORE = 60;

export function scoreSong(song: SongNames, query: string): number {
  const fields = songFields(song);
  const whole = normalizeTitle(query);
  if (!whole) return 0;
  const wholeKey = soundKey(query);
  const byTitle = matchField(fields.title, whole, wholeKey);
  const byArtist = matchField(fields.artist, whole, wholeKey);
  if (byTitle || byArtist) {
    return Math.max((byTitle * WHOLE_TITLE_SCORE) / 3, byArtist * 15);
  }

  const words = query.trim().split(/\s+/).filter((w) => normalizeTitle(w));
  if (words.length < 2) return 0;
  let total = 0;
  for (const word of words) {
    const raw = normalizeTitle(word);
    const key = soundKey(word);
    const best = Math.max(matchField(fields.title, raw, key), matchField(fields.artist, raw, key));
    if (best === 0) return 0;
    total += best;
  }
  return 10 + total / words.length;
}

export function findSongs<T extends SongNames>(songs: T[], query: string): T[] {
  return songs
    .map((song, index) => ({ song, index, score: scoreSong(song, query) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((hit) => hit.song);
}

function artistVariantNames(artist: string): string[] {
  const lead = leadArtist(artist);
  const raw = normalizeTitle(artist);
  const leadRaw = normalizeTitle(lead);
  const tokens = extractSoundTokens(`${artist} ${lead}`);
  const names = [artist, ...(lead && lead !== artist ? [lead] : [])];
  for (const [key, aliases] of Object.entries(ARTIST_ALIASES)) {
    const direct =
      raw.includes(key) ||
      leadRaw.includes(key) ||
      aliases.some((alias) => {
        const aRaw = normalizeTitle(alias);
        return Boolean(aRaw) && (raw.includes(aRaw) || leadRaw.includes(aRaw));
      });
    const phonetic =
      !direct && aliases.some((alias) => soundVariantMatches(alias, tokens, 2));
    if (direct || phonetic) {
      names.push(key, ...aliases);
    }
  }
  return [...new Set(names.filter(Boolean))];
}

function extractSoundTokens(text: string): { chunks: Set<string>; words: Set<string> } {
  const chunks = new Set<string>();
  const words = new Set<string>();
  const runs = text.normalize('NFKC').match(/[A-Za-z0-9가-힣\u3041-\u3096\u30a1-\u30fa\u30fc'& .-]+/g) ?? [];
  for (const run of runs) {
    const whole = soundKey(run);
    if (whole) {
      chunks.add(whole.exact);
      chunks.add(whole.loose);
    }
    for (const part of run.split(/[\s.&'-]+/)) {
      const k = soundKey(part);
      if (k) {
        words.add(k.exact);
        words.add(k.loose);
      }
    }
  }
  return { chunks, words };
}

function soundVariantMatches(
  variant: string,
  tokens: { chunks: Set<string>; words: Set<string> },
  minLen: number
): boolean {
  const whole = soundKey(variant);
  if (whole && whole.loose.length >= minLen) {
    if (tokens.chunks.has(whole.exact) || tokens.chunks.has(whole.loose)) return true;
    if (tokens.words.has(whole.exact) || tokens.words.has(whole.loose)) return true;
  }
  const parts = variant.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return false;
  const partKeys = parts.map((p) => soundKey(p));
  if (partKeys.some((k) => !k || k.loose.length < 2)) return false;
  return partKeys.every((k) => k !== null && (tokens.words.has(k.exact) || tokens.words.has(k.loose)));
}

export function artistsMatch(a: string, b: string): boolean {
  const aNames = artistVariantNames(a);
  const bNames = artistVariantNames(b);
  const aRaw = aNames.map(normalizeTitle).filter(Boolean);
  const bRaw = bNames.map(normalizeTitle).filter(Boolean);
  for (const x of aRaw) {
    for (const y of bRaw) {
      if (x === y) return true;
      if (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x))) return true;
    }
  }
  const bTokens = extractSoundTokens(bNames.join(' '));
  if (aNames.some((name) => soundVariantMatches(name, bTokens, 2))) return true;
  const aTokens = extractSoundTokens(aNames.join(' '));
  return bNames.some((name) => soundVariantMatches(name, aTokens, 2));
}

export interface VideoSongMatch {
  titleMatched: boolean;
  artistMatched: boolean;
  titleExact: boolean;
  titleNormLen: number;
}

export function matchSongInVideo(
  song: SongNames,
  videoTitle: string,
  cleanedTitle: string,
  videoChannel: string
): VideoSongMatch {
  const fields = songFields(song);
  const baseNorm = normalizeTitle(baseTitle(song.title));
  const titleNorm = normalizeTitle(videoTitle);
  const cleanNorm = normalizeTitle(cleanedTitle);
  const channelNorm = normalizeTitle(videoChannel);
  const titleTokens = extractSoundTokens(videoTitle);
  const artistTokens = extractSoundTokens(`${videoTitle} ${videoChannel}`);

  const titleWordSet = new Set(
    videoTitle
      .normalize('NFKC')
      .split(/[\s/\-–—|｜「」『』()（）[\]【】]+/)
      .map(normalizeTitle)
      .filter(Boolean)
  );
  const titleMatched =
    fields.title.raw.some((r) =>
      r.length >= 2 ? titleNorm.includes(r) : Boolean(r) && (titleNorm === r || titleWordSet.has(r))
    ) ||
    fields.title.keys.some(
      (k) =>
        k.loose.length >= 3 &&
        (titleTokens.chunks.has(k.exact) ||
          titleTokens.chunks.has(k.loose) ||
          titleTokens.words.has(k.exact) ||
          titleTokens.words.has(k.loose))
    );
  const titleExact =
    Boolean(cleanNorm) && fields.title.raw.some((r) => Boolean(r) && r === cleanNorm);

  const artistNames = artistVariantNames(song.artist);
  const artistMatched = artistNames.some((name) => {
    const raw = normalizeTitle(name);
    if (!raw) return false;
    if (raw.length >= 2) {
      if (titleNorm.includes(raw)) return true;
      if (channelNorm && (channelNorm.includes(raw) || (channelNorm.length >= 2 && raw.includes(channelNorm)))) {
        return true;
      }
    } else if (titleWordSet.has(raw) || channelNorm === raw) {
      return true;
    }
    return soundVariantMatches(name, artistTokens, 2);
  });

  return {
    titleMatched,
    artistMatched,
    titleExact,
    titleNormLen: baseNorm.length,
  };
}
