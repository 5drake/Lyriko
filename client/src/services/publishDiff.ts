import type { CommunitySongAnalysis, KaraokeProject, LyricLine } from '@shared/types';

// What the shared library holds for a video. `record` is null when the song is not in it yet.
export type PublishedSong =
  | { videoId: string; status: 'ready'; record: CommunitySongAnalysis | null }
  | { videoId: string; status: 'unknown' };

export interface PublishDiff {
  changedIds: ReadonlySet<string>;
  removedCount: number;
  infoChanged: boolean;
}

export const NO_DIFF: PublishDiff = {
  changedIds: new Set<string>(),
  removedCount: 0,
  infoChanged: false,
};

const hundredths = (sec: number | undefined) => Math.round((sec ?? 0) * 100);

// Compared by content, because line ids are regenerated whenever lyrics are converted again.
function lineKey(line: LyricLine): string {
  return JSON.stringify([
    line.jpText,
    line.koTranslation ?? '',
    line.slot ?? null,
    hundredths(line.startTime),
    hundredths(line.endTime),
    line.segments.map((s) => [
      s.jp,
      s.ruby ?? '',
      s.koPron ?? '',
      hundredths(s.startTime),
      hundredths(s.endTime),
    ]),
  ]);
}

export function diffFromPublished(
  project: KaraokeProject,
  record: CommunitySongAnalysis
): PublishDiff {
  const published = new Set(record.lines.map(lineKey));
  return {
    changedIds: new Set(project.lines.filter((l) => !published.has(lineKey(l))).map((l) => l.id)),
    removedCount: Math.max(0, record.lines.length - project.lines.length),
    infoChanged:
      project.title !== (record.title || project.title) ||
      project.artist !== (record.artist || project.artist) ||
      (project.mrYoutubeId ?? '') !== (record.mrYoutubeId ?? '') ||
      (project.karaokeYoutubeId ?? '') !== (record.karaokeYoutubeId ?? '') ||
      hundredths(project.mrSyncOffset) !== hundredths(record.mrSyncOffset) ||
      hundredths(project.karaokeSyncOffset) !== hundredths(record.karaokeSyncOffset),
  };
}
