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
}

export interface JpConvertResponse {
  id: number;
  lines?: LyricLine[];
  error?: string;
}

let converter: Worker | null = null;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (lines: LyricLine[]) => void; reject: (err: Error) => void }
>();

function getConverter(): Worker {
  if (converter) return converter;
  const created = new Worker(new URL('./jpConvert.worker.ts', import.meta.url), {
    type: 'module',
  });
  created.onmessage = (event: MessageEvent<JpConvertResponse>) => {
    const { id, lines, error } = event.data;
    const job = pending.get(id);
    pending.delete(id);
    if (lines) job?.resolve(lines);
    else job?.reject(new Error(error || '일본어 가사 변환에 실패했습니다.'));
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

export function convertLyricsInBrowser(payload: {
  rawText?: string;
  duration?: number;
  longVowelMode?: 'vowel' | 'dash';
  lines?: JpConvertInputLine[];
}): Promise<LyricLine[]> {
  // kuromoji joins this with path.join(), which would collapse the "//" of an absolute URL
  const dicPath = new URL(`${import.meta.env.BASE_URL}kuromoji-dict/`, window.location.href)
    .pathname;
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getConverter().postMessage({
      id,
      dicPath,
      rawText: payload.rawText,
      duration: Number(payload.duration) > 0 ? Number(payload.duration) : 240,
      longVowelMode: payload.longVowelMode === 'dash' ? 'dash' : 'vowel',
      lines: payload.lines,
    } satisfies JpConvertRequest);
  });
}
