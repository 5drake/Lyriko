import type { LyricLine } from '@shared/types';

export const MIN_LINE_SEC = 0.3;
const NEW_LINE_SEC = 3.5;
const MIN_WORD_SEC = 0.05;
const TOUCHING_SEC = 0.001;
// Retiming rounds every word to a millisecond.
const ROUNDING_SEC = 0.004;

const round = (sec: number) => Number(sec.toFixed(3));

// False once the words themselves are edited; moving or stretching their line does not count.
export function sameWords(a: LyricLine, b: LyricLine): boolean {
  if (a.jpText !== b.jpText || a.segments.length !== b.segments.length) return false;
  const spanA = Math.max(TOUCHING_SEC, a.endTime - a.startTime);
  const spanB = Math.max(TOUCHING_SEC, b.endTime - b.startTime);
  const sameTime = (secA: number, secB: number) =>
    Math.abs((secA - a.startTime) / spanA - (secB - b.startTime) / spanB) * Math.min(spanA, spanB) <
    ROUNDING_SEC;
  return a.segments.every((s, index) => {
    const t = b.segments[index];
    return (
      s.jp === t.jp &&
      s.ruby === t.ruby &&
      s.koPron === t.koPron &&
      sameTime(s.startTime, t.startTime) &&
      sameTime(s.endTime, t.endTime)
    );
  });
}

export function sortLines(lines: LyricLine[]): LyricLine[] {
  return [...lines].sort((a, b) => a.startTime - b.startTime);
}

// Lines may touch or overlap, so the one that started last is the one being sung.
export function findActiveLine(lines: LyricLine[], time: number): LyricLine | undefined {
  let active: LyricLine | undefined;
  for (const line of lines) {
    if (time < line.startTime || time > line.endTime) continue;
    if (!active || line.startTime >= active.startTime) active = line;
  }
  return active;
}

// Stretches the words with the line, so their relative timing survives.
export function retimeLine(line: LyricLine, start: number, end: number): LyricLine {
  const nextStart = round(Math.max(0, start));
  const nextEnd = round(Math.max(nextStart + 0.1, end));
  const scale = (nextEnd - nextStart) / Math.max(TOUCHING_SEC, line.endTime - line.startTime);
  const place = (sec: number) =>
    round(Math.min(nextEnd, Math.max(nextStart, nextStart + (sec - line.startTime) * scale)));
  return {
    ...line,
    startTime: nextStart,
    endTime: nextEnd,
    segments: line.segments.map((seg) => {
      const segStart = place(seg.startTime);
      return {
        ...seg,
        startTime: segStart,
        endTime: Math.max(round(segStart + MIN_WORD_SEC), place(seg.endTime)),
      };
    }),
  };
}

// Cuts the tail without moving the words before it, unless a word would vanish.
function trimLineEnd(line: LyricLine, end: number): LyricLine {
  const last = line.segments[line.segments.length - 1];
  if (last && last.startTime > end - MIN_WORD_SEC) return retimeLine(line, line.startTime, end);
  return {
    ...line,
    endTime: round(end),
    segments: line.segments.map((seg) => ({ ...seg, endTime: Math.min(seg.endTime, round(end)) })),
  };
}

export function setLineTime(
  lines: LyricLine[],
  lineId: string,
  start: number,
  end: number,
  { allowOverlap = false }: { allowOverlap?: boolean } = {}
): LyricLine[] {
  const sorted = sortLines(lines);
  const index = sorted.findIndex((l) => l.id === lineId);
  if (index < 0) return lines;
  const line = sorted[index];
  const prev = sorted[index - 1];
  const next = sorted[index + 1];

  let nextEnd = Math.max(start + MIN_LINE_SEC, end);
  const clearOfNext = next && line.endTime <= next.startTime + TOUCHING_SEC;
  if (!allowOverlap && clearOfNext && start <= next.startTime - MIN_LINE_SEC) {
    nextEnd = Math.min(nextEnd, next.startTime);
  }
  sorted[index] = retimeLine(line, start, nextEnd);

  // Overlaps that were already there are deliberate (duets); new ones are not.
  const clearOfPrev = prev && prev.endTime <= line.startTime + TOUCHING_SEC;
  if (clearOfPrev && start < prev.endTime && start >= prev.startTime + MIN_LINE_SEC) {
    sorted[index - 1] = trimLineEnd(prev, start);
  }
  return sortLines(sorted);
}

// The song's timing stays put: the lyrics between the two places shift by one, each taking over the
// time of the place it lands in. Word times are scaled without a minimum length, so passing through
// a short place on the way does not lose them.
export function moveLine(lines: LyricLine[], lineId: string, to: number): LyricLine[] {
  const sorted = sortLines(lines);
  const from = sorted.findIndex((l) => l.id === lineId);
  if (from < 0 || to === from || to < 0 || to >= sorted.length) return lines;
  const places = sorted.map(({ startTime, endTime, slot }) => ({ startTime, endTime, slot }));
  sorted.splice(to, 0, ...sorted.splice(from, 1));
  return sorted.map((line, index) => {
    if (index < Math.min(from, to) || index > Math.max(from, to)) return line;
    const { startTime, endTime, slot } = places[index];
    const scale = (endTime - startTime) / Math.max(TOUCHING_SEC, line.endTime - line.startTime);
    const place = (sec: number) => Number((startTime + (sec - line.startTime) * scale).toFixed(6));
    return {
      ...line,
      startTime,
      endTime,
      slot,
      segments: line.segments.map((seg) => ({
        ...seg,
        startTime: place(seg.startTime),
        endTime: place(seg.endTime),
      })),
    };
  });
}

// Puts a line next to the anchor in time as well as in the list: in the silence between its new
// neighbours if there is any, otherwise by taking the end of the line before it.
export function insertLineAt(
  lines: LyricLine[],
  anchor: { id: string; side: 'before' | 'after' } | null,
  { playhead, duration }: { playhead: number; duration: number },
  createLine: (start: number, end: number) => LyricLine
): { lines: LyricLine[]; line: LyricLine } {
  const sorted = sortLines(lines);
  const anchorIndex = anchor ? sorted.findIndex((l) => l.id === anchor.id) : -1;
  const index = anchorIndex < 0 ? sorted.length : anchorIndex + (anchor?.side === 'after' ? 1 : 0);
  const prev = sorted[index - 1];
  const next = sorted[index];

  // Two voices already overlap here, so there is nothing to cut: the line joins in between.
  if (prev && next && prev.endTime > next.startTime + TOUCHING_SEC) {
    const between = playhead >= prev.startTime && playhead <= next.startTime;
    const joinAt = round(between ? playhead : (prev.startTime + next.startTime) / 2);
    const line = createLine(joinAt, round(Math.max(next.startTime, joinAt + 1)));
    sorted.splice(index, 0, line);
    return { lines: sorted, line };
  }

  let limit = next ? next.startTime : Math.max(duration, (prev?.endTime ?? 0) + NEW_LINE_SEC);
  const gapStart = Math.min(prev?.endTime ?? 0, limit);
  const lastStart = limit - MIN_LINE_SEC;

  let start: number;
  if (playhead >= gapStart && playhead <= lastStart) {
    start = playhead;
  } else if (limit - gapStart >= MIN_LINE_SEC * 2) {
    start = prev ? gapStart : Math.max(gapStart, limit - NEW_LINE_SEC);
  } else if (prev) {
    const inPrev = playhead >= prev.startTime + MIN_LINE_SEC && playhead <= lastStart;
    start = inPrev ? playhead : (prev.startTime + limit) / 2;
  } else {
    start = next.startTime;
    limit = (next.startTime + next.endTime) / 2;
    sorted[index] = retimeLine(next, limit, next.endTime);
  }
  start = round(start);
  if (prev && prev.endTime > start) sorted[index - 1] = trimLineEnd(prev, start);

  const end = Math.max(start + MIN_LINE_SEC, Math.min(start + NEW_LINE_SEC, limit));
  const line = createLine(start, round(end));
  sorted.splice(index, 0, line);
  return { lines: sorted, line };
}
