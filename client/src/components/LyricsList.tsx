import { useEffect, useRef } from 'react';
import type { KaraokeProject } from '@shared/types';

type StyleFlag = 'showFurigana' | 'showKoPron' | 'showTranslation';

const FLAGS: Array<[StyleFlag, string]> = [
  ['showFurigana', '후리가나'],
  ['showKoPron', '발음'],
  ['showTranslation', '번역'],
];

interface LyricsListProps {
  project: KaraokeProject;
  currentTime: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  onToggleStyleFlag: (key: StyleFlag) => void;
}

export function LyricsList({
  project,
  currentTime,
  isPlaying,
  onSeek,
  onToggleStyleFlag,
}: LyricsListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeId = project.lines
    .filter((l) => currentTime >= l.startTime - 0.05 && currentTime <= l.endTime + 0.08)
    .at(-1)?.id;

  useEffect(() => {
    const box = scrollRef.current;
    const active = box?.querySelector<HTMLElement>('[aria-current]');
    if (!isPlaying || !box || !active) return;
    box.scrollTo({
      top: active.offsetTop - box.offsetTop - box.clientHeight * 0.28,
      behavior: 'smooth',
    });
  }, [activeId, isPlaying]);

  return (
    <div className="sing-lyrics">
      <div className="sing-flags">
        {FLAGS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={project.settings[key]}
            onClick={() => onToggleStyleFlag(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={scrollRef} className="sing-lyrics-scroll">
        {project.lines.length === 0 && <p className="sing-none">표시할 가사가 없습니다.</p>}
        {project.lines.map((line) => {
          const koPron = line.segments
            .map((s) => s.koPron)
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={line.id}
              type="button"
              className="sing-line"
              aria-current={line.id === activeId || undefined}
              onClick={() => onSeek(line.startTime)}
            >
              <b>
                {project.settings.showFurigana && line.segments.length > 0
                  ? line.segments.map((seg) =>
                      seg.ruby && seg.ruby !== seg.jp ? (
                        <ruby key={seg.id}>
                          {seg.jp}
                          <rt>{seg.ruby}</rt>
                        </ruby>
                      ) : (
                        seg.jp
                      )
                    )
                  : line.jpText}
              </b>
              {project.settings.showKoPron && koPron && <span>{koPron}</span>}
              {project.settings.showTranslation && line.koTranslation && (
                <small>{line.koTranslation}</small>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
