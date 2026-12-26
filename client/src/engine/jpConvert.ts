import type { LyricLine } from '@shared/types';

export interface JpConvertInputLine {
  id?: string;
  startTime: number;
  endTime: number;
  jpText: string;
  koTranslation?: string;
  slot?: 0 | 1 | 2;
}

export interface JpConvertRequest {
  id: number;
  dicPath: string;
  rawText?: string;
  duration: number;
  longVowelMode: 'vowel' | 'dash';
  lines?: JpConvertInputLine[];
  titles?: string[];
}

export interface JpConvertResponse {
  id: number;
  lines?: LyricLine[];
  readings?: string[];
  error?: string;
}

let converter: Worker | null = null;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (res: JpConvertResponse) => void; reject: (err: Error) => void }
>();

function getConverter(): Worker {
  if (converter) return converter;
  const created = new Worker(new URL('./jpConvert.worker.ts', import.meta.url), {
    type: 'module',
  });
  created.onmessage = (event: MessageEvent<JpConvertResponse>) => {
    const { id, error } = event.data;
    const job = pending.get(id);
    pending.delete(id);
    if (error) job?.reject(new Error(error));
    else job?.resolve(event.data);
  };
  created.onerror = () => {
    created.terminate();
    converter = null;
    for (const job of pending.values()) {
      job.reject(new Error('일본어 변환기를 실행하지 못했습니다. 새로고침 후 다시 시도해 주세요.'));
    }
    pending.clear();
  };
  converter = created;
  return created;
}

function request(payload: Omit<JpConvertRequest, 'id' | 'dicPath'>): Promise<JpConvertResponse> {
  // kuromoji joins this with path.join(), which would collapse the "//" of an absolute URL
  const dicPath = new URL(`${import.meta.env.BASE_URL}kuromoji-dict/`, window.location.href)
    .pathname;
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getConverter().postMessage({ ...payload, id, dicPath } satisfies JpConvertRequest);
  });
}

export async function convertLyricsInBrowser(payload: {
  rawText?: string;
  duration?: number;
  longVowelMode?: 'vowel' | 'dash';
  lines?: JpConvertInputLine[];
}): Promise<LyricLine[]> {
  const { lines } = await request({
    rawText: payload.rawText,
    duration: Number(payload.duration) > 0 ? Number(payload.duration) : 240,
    longVowelMode: payload.longVowelMode === 'dash' ? 'dash' : 'vowel',
    lines: payload.lines,
  });
  if (!lines) throw new Error('일본어 가사 변환에 실패했습니다.');
  return lines;
}

export async function readTitlesInBrowser(titles: string[]): Promise<string[]> {
  const { readings } = await request({ titles, duration: 0, longVowelMode: 'vowel' });
  if (!readings) throw new Error('곡 제목의 발음을 읽지 못했습니다.');
  return readings;
}
