import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Loader2, Plus, SlidersHorizontal, X } from 'lucide-react';
import type { KaraokeProject, LyricLine } from '@shared/types';
import { formatTime, redistributeSegmentTimings } from '@shared/timing';
import { applyWebFurigana, convertJapaneseLyrics } from '../api';
import {
  findActiveLine,
  insertLineAt,
  moveLine,
  retimeLine,
  setLineTime,
  sortLines,
  sameWords,
} from '../services/lyricEdit';
import { LyricLineEditor } from './LyricLineEditor';
import { LyricsTranslationCard } from './LyricsTranslationCard';
import '../lyric-panel.css';

interface LyricInspectorProps {
  project: KaraokeProject;
  currentTime: number;
  selectedLineId: string | null;
  isPlaying: boolean;
  aiAligning: boolean;
  aiAlignStatus: string;
  aiAvailable: boolean;
  changedIds: ReadonlySet<string>;
  following: boolean;
  onChangeFollowing: (following: boolean) => void;
  onFollowLine: (id: string) => void;
  onSelectLine: (id: string) => void;
  onSeek: (time: number) => void;
  onPlayFrom: (time: number) => void;
  onTogglePlay: () => void;
  onUpdateProject: (updater: (prev: KaraokeProject) => KaraokeProject) => void;
  workerConnected: boolean;
  lyricsLoading: boolean;
  onOpenLyricsInput: () => void;
  onRunAiLyricsAlign: () => Promise<void>;
  onShiftAllLyrics: (deltaSec: number) => void;
  onLineDeleted: () => void;
}

interface DragState {
  id: string;
  gap: number;
  x: number;
  y: number;
}

const isSameSong = (a: KaraokeProject, b: KaraokeProject) =>
  a.id === b.id || Boolean(a.youtubeVideoId && a.youtubeVideoId === b.youtubeVideoId);

const DRAG_START_PX = 6;
const SCROLL_EDGE_PX = 44;

export function LyricInspector({
  project,
  currentTime,
  selectedLineId,
  isPlaying,
  aiAligning,
  aiAlignStatus,
  aiAvailable,
  changedIds,
  following,
  onChangeFollowing,
  onFollowLine,
  onSelectLine,
  onSeek,
  onPlayFrom,
  onTogglePlay,
  onUpdateProject,
  workerConnected,
  lyricsLoading,
  onOpenLyricsInput,
  onRunAiLyricsAlign,
  onShiftAllLyrics,
  onLineDeleted,
}: LyricInspectorProps) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [translationOpen, setTranslationOpen] = useState(false);
  const [reconverting, setReconverting] = useState(false);
  const [reconvertError, setReconvertError] = useState({ lineId: '', text: '' });
  const [webFuriganaBusy, setWebFuriganaBusy] = useState(false);
  const [webFuriganaStatus, setWebFuriganaStatus] = useState('');
  const [addedLineId, setAddedLineId] = useState('');
  const [drag, setDrag] = useState<DragState | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const listRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const pinRef = useRef<{ id: string; top: number } | null>(null);
  const gripFocusRef = useRef('');
  const skipClickRef = useRef(false);
  const cancelDragRef = useRef<(() => void) | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    setWebFuriganaStatus('');
  }, [project.id]);

  const activeLine = findActiveLine(project.lines, currentTime);
  const activeLineId = activeLine?.id;
  const selectedIndex = Math.max(
    0,
    project.lines.findIndex((l) => l.id === selectedLineId)
  );
  const selectedLine = project.lines[selectedIndex] ?? null;

  // The editor opens inside the list, so the row under the pointer would jump when the one above closes.
  useLayoutEffect(() => {
    const pin = pinRef.current;
    pinRef.current = null;
    const row = pin && pin.id === selectedLineId ? rowRefs.current.get(pin.id) : null;
    if (pin && row && listRef.current) {
      listRef.current.scrollTop += row.getBoundingClientRect().top - pin.top;
    }
  }, [selectedLineId]);

  useLayoutEffect(() => {
    if (!gripFocusRef.current) return;
    rowRefs.current.get(gripFocusRef.current)?.querySelector<HTMLElement>('.lyr-grip')?.focus();
    gripFocusRef.current = '';
  }, [project.lines]);

  useEffect(() => () => cancelDragRef.current?.(), []);

  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) setToolsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setToolsOpen(false);
      toolsRef.current?.querySelector('button')?.focus();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [toolsOpen]);

  useEffect(() => {
    if (!following || !activeLineId) return;
    rowRefs.current.get(activeLineId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (isPlaying) onFollowLine(activeLineId);
  }, [activeLineId, following, isPlaying, onFollowLine]);

  useEffect(() => {
    if (following || !selectedLineId) return;
    rowRefs.current.get(selectedLineId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedLineId, selectedIndex, following]);


  const updateLine = (lineId: string, fn: (line: LyricLine) => LyricLine) => {
    onUpdateProject((prev) => {
      const line = prev.lines.find((l) => l.id === lineId);
      const next = line && fn(line);
      if (!next || next === line) return prev;
      return { ...prev, lines: sortLines(prev.lines.map((l) => (l === line ? next : l))) };
    });
  };

  const changeLineTime = (
    line: LyricLine,
    start: number,
    end: number,
    opts?: { allowOverlap?: boolean }
  ) =>
    onUpdateProject((prev) => ({
      ...prev,
      lines: setLineTime(prev.lines, line.id, Math.max(0, start), end, opts),
    }));

  const handleAddLine = (anchorId?: string, side: 'before' | 'after' = 'after') => {
    const stamp = Date.now().toString(36);
    const id = `line_${stamp}`;
    onUpdateProject((prev) => ({
      ...prev,
      lines: insertLineAt(
        prev.lines,
        anchorId ? { id: anchorId, side } : null,
        { playhead: currentTime, duration: prev.duration },
        (startTime, endTime) =>
          redistributeSegmentTimings({
            id,
            startTime,
            endTime,
            jpText: '新しい歌詞',
            koTranslation: '',
            segments: [
              { id: `seg_${stamp}_1`, jp: '新しい', ruby: 'あたら', koPron: '아타라시이', startTime, endTime },
              { id: `seg_${stamp}_2`, jp: '歌詞', ruby: 'かし', koPron: '카시', startTime, endTime },
            ],
          })
      ).lines,
    }));
    onSelectLine(id);
    setAddedLineId(id);
  };

  const handleDeleteLine = (lineId: string) => {
    const index = project.lines.findIndex((l) => l.id === lineId);
    const neighbour = project.lines[index + 1] ?? project.lines[index - 1];
    if (neighbour) onSelectLine(neighbour.id);
    onUpdateProject((prev) => ({
      ...prev,
      lines: prev.lines.filter((l) => l.id !== lineId),
    }));
    onLineDeleted();
  };

  const handleReconvertLine = async (line: LyricLine) => {
    setReconverting(true);
    setReconvertError({ lineId: '', text: '' });
    try {
      const converted = await convertJapaneseLyrics({
        title: project.title,
        artist: project.artist,
        lines: [
          {
            id: line.id,
            startTime: line.startTime,
            endTime: line.endTime,
            jpText: line.jpText,
            koTranslation: line.koTranslation,
            slot: line.slot,
          },
        ],
      });
      if (converted[0] && isSameSong(projectRef.current, project)) {
        updateLine(line.id, (cur) => {
          // Words corrected by hand while the reading was looked up win over the lookup.
          if (!sameWords(cur, line)) {
            setReconvertError({
              lineId: line.id,
              text: '그사이 고친 내용을 지키려고 발음을 바꾸지 않았습니다. 바꾸려면 소절 메뉴에서 발음 다시 만들기를 눌러 주세요.',
            });
            return cur;
          }
          return {
            ...retimeLine(converted[0], cur.startTime, cur.endTime),
            id: cur.id,
            koTranslation: cur.koTranslation,
            slot: cur.slot,
          };
        });
      }
    } catch (err) {
      setReconvertError({
        lineId: line.id,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setReconverting(false);
    }
  };

  const handleApplyWebFurigana = async () => {
    if (project.lines.length === 0) return;
    const sent = new Map(project.lines.map((l) => [l.id, l]));
    setWebFuriganaBusy(true);
    setWebFuriganaStatus('UtaTen에서 찾는 중입니다.');
    try {
      const { lines, furiganaSource } = await applyWebFurigana({
        lines: project.lines,
        title: project.title,
        artist: project.artist,
        longVowelMode: 'vowel',
      });
      if (!isSameSong(projectRef.current, project)) return;
      if (furiganaSource.matched) {
        const found = new Map(lines.map((l) => [l.id, l]));
        onUpdateProject((prev) => {
          const nextLines = prev.lines.map((cur) => {
            const line = found.get(cur.id);
            // Lines added, edited or loaded since the search started keep their own words.
            const before = sent.get(cur.id);
            if (!line || !before || !sameWords(cur, before)) return cur;
            return { ...cur, segments: retimeLine(line, cur.startTime, cur.endTime).segments };
          });
          return nextLines.every((l, i) => l === prev.lines[i])
            ? prev
            : { ...prev, lines: nextLines };
        });
        const detail =
          furiganaSource.overriddenSegments > 0
            ? `후리가나 ${furiganaSource.overriddenSegments}개를 고쳤습니다.`
            : '고칠 곳이 없었습니다.';
        setWebFuriganaStatus(
          `${furiganaSource.totalLines}소절 중 ${furiganaSource.matchedLines}소절을 확인했습니다. ${detail}`
        );
      } else {
        setWebFuriganaStatus('UtaTen에서 이 곡을 찾지 못했습니다.');
      }
    } catch (err) {
      if (!isSameSong(projectRef.current, project)) return;
      setWebFuriganaStatus(
        `후리가나를 확인하지 못했습니다: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setWebFuriganaBusy(false);
    }
  };

  const handleMoveLine = (id: string, to: number) =>
    onUpdateProject((prev) => {
      const lines = moveLine(prev.lines, id, to);
      return lines === prev.lines ? prev : { ...prev, lines };
    });

  const handleDragStart = (e: React.PointerEvent, line: LyricLine) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let x = startX;
    let y = startY;
    let gap = -1;
    let scrollTimer = 0;
    const rows = () =>
      Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-line-id]') ?? []);

    // The click that ends a drag must not also open the line it ends on.
    const skipNextClick = () => {
      skipClickRef.current = true;
      window.setTimeout(() => {
        skipClickRef.current = false;
      });
    };
    const place = () => {
      const els = rows();
      const below = els.findIndex((el) => {
        const box = el.getBoundingClientRect();
        return y < box.top + box.height / 2;
      });
      gap = below < 0 ? els.length : below;
      setDrag({ id: line.id, gap, x, y });
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      window.clearInterval(scrollTimer);
      cancelDragRef.current = null;
      if (gap < 0) return;
      setDrag(null);
      const from = rows().findIndex((el) => el.dataset.lineId === line.id);
      if (drop && from >= 0) handleMoveLine(line.id, gap > from ? gap - 1 : gap);
    };
    const onMove = (ev: PointerEvent) => {
      x = ev.clientX;
      y = ev.clientY;
      if (gap < 0) {
        if (Math.hypot(x - startX, y - startY) < DRAG_START_PX) return;
        onChangeFollowing(false);
        scrollTimer = window.setInterval(() => {
          const box = listRef.current?.getBoundingClientRect();
          if (!listRef.current || !box) return;
          const step = y < box.top + SCROLL_EDGE_PX ? -9 : y > box.bottom - SCROLL_EDGE_PX ? 9 : 0;
          if (!step) return;
          listRef.current.scrollTop += step;
          place();
        }, 16);
      }
      place();
    };
    const onUp = () => {
      if (gap >= 0) skipNextClick();
      finish(true);
    };
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (gap >= 0) window.addEventListener('pointerup', skipNextClick, { once: true });
      finish(false);
    };
    cancelDragRef.current?.();
    cancelDragRef.current = onCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
  };

  const clearAddedLine = useCallback(() => setAddedLineId(''), []);

  const renderGrip = (line: LyricLine, idx: number) => (
    <button
      type="button"
      className="lyr-grip"
      aria-label={`${idx + 1}번째 소절 순서 바꾸기, 위아래 화살표 키`}
      title="끌어서 순서 바꾸기"
      onPointerDown={(e) => handleDragStart(e, line)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const to = idx + step;
        if (!step || to < 0 || to >= project.lines.length) return;
        e.preventDefault();
        onChangeFollowing(false);
        gripFocusRef.current = line.id;
        handleMoveLine(line.id, to);
      }}
    >
      <GripVertical />
    </button>
  );

  const pickTool = (action: () => void) => () => {
    setToolsOpen(false);
    action();
  };
  const hasLines = project.lines.length > 0;
  const draggedFrom = drag ? project.lines.findIndex((l) => l.id === drag.id) : -1;
  const draggedLine = project.lines[draggedFrom];
  const dropGap = drag && drag.gap !== draggedFrom && drag.gap !== draggedFrom + 1 ? drag.gap : -1;

  return (
    <aside
      className={`lyr w-[356px] xl:w-[396px]${drag ? ' lyr-dragging' : ''}`}
      aria-label="가사 편집"
      data-tour="lyric-inspector"
    >
      <div className="lyr-head">
        <h2>
          가사<span>{project.lines.length}소절</span>
        </h2>
        <button
          type="button"
          className="lyr-flat"
          aria-pressed={following}
          onClick={() => onChangeFollowing(!following)}
          title="켜면 재생 중인 소절이 저절로 펼쳐집니다. 소절을 고르면 꺼집니다."
        >
          따라가기
        </button>
        <div ref={toolsRef} className="lyr-tools">
          <button
            type="button"
            className="lyr-flat"
            aria-expanded={toolsOpen}
            onClick={() => setToolsOpen((v) => !v)}
          >
            {aiAligning || webFuriganaBusy ? (
              <Loader2 className="animate-spin" />
            ) : (
              <SlidersHorizontal />
            )}
            도구
          </button>
          {toolsOpen && (
            <div className="lyr-menu">
              <button type="button" onClick={pickTool(onOpenLyricsInput)}>
                가사 찾기, 붙여넣기
              </button>
              <button type="button" onClick={pickTool(() => setTranslationOpen(true))}>
                번역 넣기
              </button>
              <button
                type="button"
                disabled={!workerConnected || webFuriganaBusy || aiAligning || !hasLines}
                onClick={pickTool(() => void handleApplyWebFurigana())}
                title="일본 가사 사이트 UtaTen의 후리가나와 비교해 틀린 발음을 고칩니다"
              >
                후리가나 확인
                {!workerConnected && <small>로컬 워커 필요</small>}
              </button>
              {aiAvailable && (
                <button
                  type="button"
                  disabled={aiAligning || !project.audioFileId || !hasLines}
                  onClick={pickTool(() => void onRunAiLyricsAlign())}
                  title="음원을 듣고 소절과 단어 시간을 자동으로 맞춥니다"
                >
                  AI 싱크 맞추기
                  {!project.audioFileId && <small>음원 연결 필요</small>}
                </button>
              )}
              <hr />
              <div className="lyr-menu-row">
                모든 소절
                <div>
                  {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      disabled={!hasLines}
                      onClick={() => onShiftAllLyrics(delta)}
                      aria-label={`모든 소절 ${Math.abs(delta)}초 ${delta < 0 ? '당기기' : '미루기'}`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>
              {aiAlignStatus && <p>{aiAlignStatus}</p>}
            </div>
          )}
        </div>
      </div>

      {webFuriganaStatus && (
        <div className="lyr-note" role="status">
          {webFuriganaStatus}
          {!webFuriganaBusy && (
            <button
              type="button"
              className="lyr-icon"
              aria-label="닫기"
              onClick={() => setWebFuriganaStatus('')}
            >
              <X />
            </button>
          )}
        </div>
      )}

      {translationOpen && (
        <div className="lyr-translation text-xs">
          <div>
            <b>번역 넣기</b>
            <button
              type="button"
              className="lyr-icon"
              aria-label="번역 넣기 닫기"
              onClick={() => setTranslationOpen(false)}
            >
              <X />
            </button>
          </div>
          <LyricsTranslationCard
            project={project}
            workerConnected={workerConnected}
            onUpdateProject={onUpdateProject}
          />
        </div>
      )}

      <div ref={listRef} className="lyr-list">
        {!hasLines ? (
          <div className="lyr-empty">
            {lyricsLoading ? (
              <>
                <Loader2 className="animate-spin" />
                <p>{aiAlignStatus}</p>
              </>
            ) : (
              <>
                <b>가사가 없습니다</b>
                <p>검색하거나 붙여넣으면 한국어 발음이 함께 들어갑니다.</p>
                <div className="lyr-row">
                  <button type="button" className="lyr-go" onClick={onOpenLyricsInput}>
                    가사 넣기
                  </button>
                  <button type="button" className="lyr-btn" onClick={() => handleAddLine()}>
                    한 소절씩 쓰기
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          project.lines.map((line, idx) => {
            const isSelected = idx === selectedIndex;
            const classes = [
              'lyr-line',
              (isSelected || idx === selectedIndex - 1) && 'near',
              activeLineId === line.id && !isSelected && 'now',
              drag?.id === line.id && 'held',
              dropGap === idx && 'before',
              dropGap === idx + 1 && idx === project.lines.length - 1 && 'after',
            ];
            return (
              <div
                key={line.id}
                data-line-id={line.id}
                className={classes.filter(Boolean).join(' ')}
                ref={(el) => {
                  if (el) rowRefs.current.set(line.id, el);
                  else rowRefs.current.delete(line.id);
                }}
              >
                {isSelected ? (
                  <LyricLineEditor
                    line={line}
                    index={idx}
                    changed={changedIds.has(line.id)}
                    grip={renderGrip(line, idx)}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    focusText={addedLineId === line.id}
                    onTextFocused={clearAddedLine}
                    reconverting={reconverting}
                    reconvertError={reconvertError.lineId === line.id ? reconvertError.text : ''}
                    onTogglePlay={onTogglePlay}
                    onPlayFrom={onPlayFrom}
                    onTouch={() => onChangeFollowing(false)}
                    onUpdateLine={updateLine}
                    onChangeTime={changeLineTime}
                    onReconvert={(target) => void handleReconvertLine(target)}
                    onAddLine={(side) => handleAddLine(line.id, side)}
                    onDelete={() => handleDeleteLine(line.id)}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      className="lyr-pick"
                      onPointerDown={(e) => {
                        if (e.pointerType === 'mouse') handleDragStart(e, line);
                      }}
                      onClick={(e) => {
                        if (skipClickRef.current) return;
                        pinRef.current = {
                          id: line.id,
                          top: e.currentTarget.getBoundingClientRect().top,
                        };
                        onSelectLine(line.id);
                        onSeek(line.startTime);
                      }}
                    >
                      <time>{formatTime(line.startTime)}</time>
                      <span>
                        <b>{line.jpText || '빈 소절'}</b>
                        <small>
                          {line.segments.map((s) => s.koPron).filter(Boolean).join(' ')}
                        </small>
                      </span>
                      {changedIds.has(line.id) && <span className="lyr-fixed">고침</span>}
                    </button>
                    {renderGrip(line, idx)}
                  </>
                )}
                <button
                  type="button"
                  className="lyr-ins"
                  title="여기에 소절 추가"
                  onClick={() => handleAddLine(line.id)}
                >
                  <Plus />
                  추가
                </button>
              </div>
            );
          })
        )}
      </div>

      {drag && draggedLine && (
        <div className="lyr-ghost" style={{ left: drag.x + 14, top: drag.y + 10 }}>
          <b>{draggedLine.jpText || '빈 소절'}</b>
          <small>{draggedLine.segments.map((s) => s.koPron).filter(Boolean).join(' ')}</small>
        </div>
      )}
    </aside>
  );
}
