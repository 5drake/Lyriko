import type { LyricLine, LyricSegment } from './types.js';
import { redistributeSegmentTimings } from './timing.js';

export function extractJsonPayload(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    const firstArr = candidate.indexOf('[');
    const lastArr = candidate.lastIndexOf(']');
    if (firstArr !== -1 && lastArr > firstArr) {
      return JSON.parse(candidate.slice(firstArr, lastArr + 1));
    }
    throw new Error('유효한 JSON 형식을 찾을 수 없습니다.');
  }
}

interface AiReturnedLine {
  index?: number;
  jpText?: string;
  koTranslation?: string;
  segments?: Array<{ jp?: string; ruby?: string; koPron?: string }>;
}

export function mergeAiOutputIntoLines(existingLines: LyricLine[], parsedJson: unknown): LyricLine[] {
  const rawArr: AiReturnedLine[] = Array.isArray(parsedJson)
    ? (parsedJson as AiReturnedLine[])
    : Array.isArray((parsedJson as { lines?: unknown })?.lines)
    ? ((parsedJson as { lines: AiReturnedLine[] }).lines)
    : [];

  if (rawArr.length === 0) {
    throw new Error('AI 응답에 lines 배열이 비어 있습니다.');
  }

  const byIndex = new Map<number, AiReturnedLine>();
  rawArr.forEach((item, pos) => {
    const idx = typeof item.index === 'number' ? item.index : pos;
    byIndex.set(idx, item);
  });

  return existingLines.map((line, idx) => {
    const patch = byIndex.get(idx);
    if (!patch) return line;

    const nextTranslation =
      typeof patch.koTranslation === 'string' && patch.koTranslation.trim().length > 0
        ? patch.koTranslation.trim()
        : line.koTranslation;

    if (!Array.isArray(patch.segments) || patch.segments.length === 0) {
      return {
        ...line,
        koTranslation: nextTranslation,
      };
    }

    const sameStructure =
      patch.segments.length === line.segments.length &&
      patch.segments.every((s, sIdx) => (s.jp ?? '').trim() === line.segments[sIdx].jp.trim());

    const mergedSegments: LyricSegment[] = patch.segments
      .filter((s) => typeof s.jp === 'string' && s.jp.length > 0)
      .map((s, sIdx) => {
        const prevSeg = line.segments[sIdx];
        return {
          id: sameStructure && prevSeg ? prevSeg.id : `seg_${Date.now().toString(36)}_${idx}_${sIdx}`,
          jp: String(s.jp),
          ruby: typeof s.ruby === 'string' ? s.ruby : '',
          koPron: typeof s.koPron === 'string' ? s.koPron : '',
          startTime: sameStructure && prevSeg ? prevSeg.startTime : line.startTime,
          endTime: sameStructure && prevSeg ? prevSeg.endTime : line.endTime,
        };
      });

    if (mergedSegments.length === 0) {
      return { ...line, koTranslation: nextTranslation };
    }

    const updatedLine: LyricLine = {
      ...line,
      koTranslation: nextTranslation,
      jpText: mergedSegments.map((s) => s.jp).join('') || line.jpText,
      segments: mergedSegments,
    };

    return sameStructure ? updatedLine : redistributeSegmentTimings(updatedLine);
  });
}
