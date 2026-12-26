import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Minus, MoreHorizontal, Pause, Play, Plus } from 'lucide-react';
import type { LyricLine, LyricSegment } from '@shared/types';
import { formatTime, redistributeSegmentTimings } from '@shared/timing';
import {
  buildKoPronFromSegment,
  getReadingCandidatesForSegment,
} from '@shared/jpPronunciation';

interface LyricLineEditorProps {
  line: LyricLine;
  index: number;
  changed: boolean;
  grip: ReactNode;
  currentTime: number;
  isPlaying: boolean;
  focusText: boolean;
  onTextFocused: () => void;
  reconverting: boolean;
  reconvertError: string;
  onTogglePlay: () => void;
  onPlayFrom: (time: number) => void;
  onTouch: () => void;
  onUpdateLine: (lineId: string, fn: (line: LyricLine) => LyricLine) => void;
  onChangeTime: (
    line: LyricLine,
    start: number,
    end: number,
    opts?: { allowOverlap?: boolean }
  ) => void;
  onReconvert: (line: LyricLine) => void;
  onAddLine: (side: 'before' | 'after') => void;
  onDelete: () => void;
}

// Accepts 3:21.39 as shown, and plain seconds.
function parseTime(text: string): number | null {
  const match = /^(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)$/.exec(text.trim());
  if (!match) return null;
  const [, minutes, rest] = match;
  const seconds = Number(rest);
  if (minutes !== undefined && seconds >= 60) return null;
  return Number(minutes ?? 0) * 60 + seconds;
}

function TimeInput({
  value,
  onCommit,
  ariaLabel,
}: {
  value: number;
  onCommit: (nextVal: number) => void;
  ariaLabel: string;
}) {
  const shown = formatTime(value, true);
  const [draft, setDraft] = useState(shown);
  const [focused, setFocused] = useState(false);
  const cancelledRef = useRef(false);
  const shownAtFocusRef = useRef(shown);

  useEffect(() => {
    if (!focused) setDraft(shown);
  }, [shown, focused]);

  const commitDraft = () => {
    // The display rounds to 0.01s and the line may have moved meanwhile, so an untouched field
    // must not be written back.
    if (draft === shownAtFocusRef.current) return;
    const parsed = parseTime(draft);
    if (parsed !== null) onCommit(parsed);
  };

  return (
    <input
      type="text"
      value={draft}
      aria-label={ariaLabel}
      onFocus={() => {
        setFocused(true);
        shownAtFocusRef.current = shown;
        setDraft(shown);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        if (cancelledRef.current) cancelledRef.current = false;
        else commitDraft();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelledRef.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function TimeField({
  label,
  name,
  shortcut,
  value,
  currentTime,
  onChange,
}: {
  label: string;
  name: string;
  shortcut?: string;
  value: number;
  currentTime: number;
  onChange: (sec: number) => void;
}) {
  return (
    <div className="lyr-field">
      {label}
      <div className="lyr-num">
        <button
          type="button"
          aria-label={`${name} 0.1초 당기기`}
          title="0.1초 당기기"
          onClick={() => onChange(value - 0.1)}
        >
          <Minus />
        </button>
        <TimeInput value={value} ariaLabel={name} onCommit={onChange} />
        <button
          type="button"
          aria-label={`${name} 0.1초 미루기`}
          title="0.1초 미루기"
          onClick={() => onChange(value + 0.1)}
        >
          <Plus />
        </button>
        <button
          type="button"
          className="lyr-stamp"
          aria-label={`${name}을 지금 재생 위치로`}
          title={`지금 재생 위치로 맞추기${shortcut ? ` (단축키 ${shortcut})` : ''}`}
          onClick={() => onChange(currentTime)}
        >
          지금
        </button>
      </div>
    </div>
  );
}

function readingCandidates(seg: LyricSegment) {
  const byRuby = new Map<string, { ruby: string; koPron: string }>();
  for (const { ruby, koPron } of getReadingCandidatesForSegment(seg.jp, seg.ruby)) {
    byRuby.set(ruby, { ruby, koPron });
  }
  for (const alt of seg.altReadings || []) {
    if (alt.ruby && !byRuby.has(alt.ruby)) byRuby.set(alt.ruby, alt);
  }
  return byRuby.size >= 2 ? [...byRuby.values()] : [];
}

export function LyricLineEditor({
  line,
  index,
  changed,
  grip,
  currentTime,
  isPlaying,
  focusText,
  onTextFocused,
  reconverting,
  reconvertError,
  onTogglePlay,
  onPlayFrom,
  onTouch,
  onUpdateLine: updateLine,
  onChangeTime,
  onReconvert,
  onAddLine,
  onDelete,
}: LyricLineEditorProps) {
  const [openSegId, setOpenSegId] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const jpInputRef = useRef<HTMLInputElement | null>(null);
  const jpTextAtFocusRef = useRef('');

  useEffect(() => {
    if (!focusText) return;
    jpInputRef.current?.focus();
    jpInputRef.current?.select();
    onTextFocused();
  }, [focusText, onTextFocused]);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.scrollIntoView({ block: 'nearest' });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !menuButtonRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleUpdateSegment = (
    line: LyricLine,
    segId: string,
    patch: Partial<LyricSegment>
  ) => {
    updateLine(line.id, (cur) => {
      const nextSegs = cur.segments.map((s) => (s.id === segId ? { ...s, ...patch } : s));
      return {
        ...cur,
        jpText: nextSegs.map((s) => s.jp).join(''),
        segments: nextSegs,
      };
    });
  };

  const handleSplitSegment = (line: LyricLine, segIdx: number) => {
    const seg = line.segments[segIdx];
    const chars = Array.from(seg.jp);
    if (chars.length < 2) return;
    const mid = Math.ceil(chars.length / 2);
    const tMid = Number(((seg.startTime + seg.endTime) / 2).toFixed(3));
    const s1: LyricSegment = {
      ...seg,
      jp: chars.slice(0, mid).join(''),
      endTime: tMid,
    };
    const s2: LyricSegment = {
      id: `seg_${Date.now().toString(36)}_sp`,
      jp: chars.slice(mid).join(''),
      ruby: '',
      koPron: '',
      startTime: tMid,
      endTime: seg.endTime,
    };
    updateLine(line.id, (cur) => {
      const copy = [...cur.segments];
      copy.splice(segIdx, 1, s1, s2);
      return { ...cur, segments: copy };
    });
  };

  const handleDeleteSegment = (line: LyricLine, segIdx: number) => {
    if (line.segments.length <= 1) return;
    updateLine(line.id, (cur) => {
      const copy = cur.segments.filter((_, i) => i !== segIdx);
      return redistributeSegmentTimings({
        ...cur,
        jpText: copy.map((s) => s.jp).join(''),
        segments: copy,
      });
    });
  };

  const handleUpdateSegmentTiming = (
    line: LyricLine,
    segIdx: number,
    field: 'startTime' | 'endTime',
    rawVal: number
  ) => {
    if (!Number.isFinite(rawVal)) return;
    const val = Math.max(0, Number(rawVal.toFixed(3)));
    updateLine(line.id, (cur) => {
      const segs = cur.segments.map((s) => ({ ...s }));
      const target = segs[segIdx];
      if (!target) return cur;
      const oldStart = target.startTime;
      const oldEnd = target.endTime;

      let nextLineStart = cur.startTime;
      let nextLineEnd = cur.endTime;

      if (field === 'startTime') {
        target.startTime = val;
        if (target.endTime < val + 0.05) {
          target.endTime = Number((val + 0.05).toFixed(3));
        }
        if (segIdx > 0) {
          const prev = segs[segIdx - 1];
          if (prev.endTime > val || Math.abs(prev.endTime - oldStart) <= 0.15) {
            prev.endTime = Number(Math.max(prev.startTime + 0.05, val).toFixed(3));
          }
        }
        nextLineStart = segIdx === 0 ? val : Math.min(cur.startTime, val);
        nextLineEnd = Math.max(cur.endTime, target.endTime);
      } else {
        target.endTime = Number(Math.max(target.startTime + 0.05, val).toFixed(3));
        if (segIdx < segs.length - 1) {
          const nxt = segs[segIdx + 1];
          if (nxt.startTime < target.endTime || Math.abs(nxt.startTime - oldEnd) <= 0.15) {
            nxt.startTime = target.endTime;
            if (nxt.endTime < nxt.startTime + 0.05) {
              nxt.endTime = Number((nxt.startTime + 0.05).toFixed(3));
            }
          }
        }
        nextLineStart = Math.min(cur.startTime, target.startTime);
        nextLineEnd =
          segIdx === segs.length - 1 ? target.endTime : Math.max(cur.endTime, target.endTime);
      }

      return {
        ...cur,
        startTime: nextLineStart,
        endTime: Math.max(nextLineStart + 0.1, nextLineEnd),
        segments: segs,
      };
    });
  };

  const pick = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };
  const segIndex = line.segments.findIndex((s) => s.id === openSegId);
  const seg = line.segments[segIndex];
  const candidates = seg ? readingCandidates(seg) : [];

  return (
    <div className="lyr-edit" onPointerDownCapture={onTouch} onFocusCapture={onTouch}>
      <div className="lyr-edit-top">
        <b>{index + 1}번째 소절</b>
        {changed && <span className="lyr-fixed">고침</span>}
        <button
          type="button"
          className="lyr-btn"
          onClick={() => (isPlaying ? onTogglePlay() : onPlayFrom(line.startTime))}
          title={isPlaying ? undefined : '이 소절 처음부터 재생'}
        >
          {isPlaying ? <Pause /> : <Play />}
          {isPlaying ? '멈추기' : '듣기'}
        </button>
        <button
          ref={menuButtonRef}
          type="button"
          className="lyr-icon"
          aria-label="소절 메뉴"
          title="소절 메뉴"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <MoreHorizontal />
        </button>
        {grip}
      </div>

      {menuOpen && (
        <div ref={menuRef} className="lyr-menu lyr-line-menu">
          <div className="lyr-menu-row">
            소절 전체 옮기기
            <div>
              {[-0.1, 0.1].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  aria-label={`소절 전체 0.1초 ${delta < 0 ? '당기기' : '미루기'}`}
                  onClick={() => {
                    const shift = Math.max(delta, -line.startTime);
                    onChangeTime(line, line.startTime + shift, line.endTime + shift);
                  }}
                >
                  {delta > 0 ? '+0.1' : '-0.1'}
                </button>
              ))}
            </div>
          </div>
          <label className="lyr-menu-row">
            화면 줄 위치
            <select
              value={line.slot === undefined ? 'auto' : String(line.slot)}
              onChange={(e) => {
                const val = e.target.value;
                updateLine(line.id, (l) => ({
                  ...l,
                  slot: val === 'auto' ? undefined : (Number(val) as 0 | 1 | 2),
                }));
              }}
            >
              <option value="auto">자동</option>
              <option value="0">1번 줄</option>
              <option value="1">2번 줄</option>
              <option value="2">3번 줄</option>
            </select>
          </label>
          <hr />
          <button type="button" onClick={pick(() => onAddLine('before'))}>
            위에 소절 추가
          </button>
          <button type="button" onClick={pick(() => onAddLine('after'))}>
            아래에 소절 추가
          </button>
          <button
            type="button"
            disabled={reconverting}
            title="일본어 원문에서 후리가나와 발음을 다시 만듭니다. 고친 발음은 사라집니다."
            onClick={pick(() => onReconvert(line))}
          >
            발음 다시 만들기
          </button>
          <button
            type="button"
            onClick={pick(() => updateLine(line.id, (l) => redistributeSegmentTimings(l)))}
          >
            단어 시간 자동으로 나누기
          </button>
          <hr />
          <button type="button" className="lyr-del" onClick={pick(onDelete)}>
            소절 삭제
          </button>
        </div>
      )}

      {reconvertError && (
        <p role="alert" className="lyr-error">
          {reconvertError}
        </p>
      )}

      <div className="lyr-two">
        <TimeField
          label="시작"
          name="소절 시작"
          shortcut="["
          value={line.startTime}
          currentTime={currentTime}
          onChange={(sec) => onChangeTime(line, sec, line.endTime, { allowOverlap: true })}
        />
        <TimeField
          label="끝"
          name="소절 끝"
          shortcut="]"
          value={line.endTime}
          currentTime={currentTime}
          onChange={(sec) => onChangeTime(line, line.startTime, sec, { allowOverlap: true })}
        />
      </div>

      <input
        type="text"
        ref={jpInputRef}
        className="lyr-input lyr-jp"
        value={line.jpText}
        onFocus={() => {
          jpTextAtFocusRef.current = line.jpText;
        }}
        onBlur={() => {
          if (line.jpText.trim() && line.jpText !== jpTextAtFocusRef.current) onReconvert(line);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
        }}
        onChange={(e) => updateLine(line.id, (l) => ({ ...l, jpText: e.target.value }))}
        aria-label="일본어 원문"
        placeholder="일본어 원문"
      />

      {line.segments.length > 0 && (
        <div className="lyr-words" aria-busy={reconverting}>
          {line.segments.map((s) => (
            <button
              key={s.id}
              type="button"
              className="lyr-word"
              data-singing={currentTime >= s.startTime && currentTime <= s.endTime}
              aria-expanded={s.id === openSegId}
              onClick={() => setOpenSegId(s.id === openSegId ? '' : s.id)}
            >
              <i>{s.ruby}</i>
              <b>{s.jp}</b>
              <span>{s.koPron}</span>
            </button>
          ))}
        </div>
      )}

      {seg && (
        <div className="lyr-word-edit">
          <div className="lyr-three">
            <label className="lyr-field">
              원문
              <input
                type="text"
                className="lyr-input"
                value={seg.jp}
                onChange={(e) =>
                  handleUpdateSegment(line, seg.id, { jp: e.target.value, altReadings: undefined })
                }
              />
            </label>
            <label className="lyr-field">
              후리가나
              <input
                type="text"
                className="lyr-input"
                value={seg.ruby}
                onChange={(e) => {
                  const ruby = e.target.value;
                  handleUpdateSegment(line, seg.id, {
                    ruby,
                    koPron:
                      ruby.trim() || !/[\u4E00-\u9FFF々]/.test(seg.jp)
                        ? buildKoPronFromSegment(seg.jp, ruby)
                        : '',
                    rubySource: 'user',
                  });
                }}
              />
            </label>
            <label className="lyr-field">
              발음
              <input
                type="text"
                className="lyr-input"
                value={seg.koPron}
                onChange={(e) => handleUpdateSegment(line, seg.id, { koPron: e.target.value })}
              />
            </label>
          </div>

          {candidates.length > 0 && (
            <div className="lyr-alts">
              다른 발음
              {candidates.map((cand) => (
                <button
                  key={cand.ruby}
                  type="button"
                  aria-pressed={
                    cand.ruby === seg.ruby.trim() ||
                    (Boolean(cand.koPron) && cand.koPron === seg.koPron.trim())
                  }
                  title={cand.ruby}
                  onClick={() =>
                    handleUpdateSegment(line, seg.id, {
                      ruby: cand.ruby,
                      koPron: cand.koPron,
                      rubySource: 'user',
                    })
                  }
                >
                  {cand.koPron || cand.ruby}
                </button>
              ))}
            </div>
          )}

          <div className="lyr-two">
            <TimeField
              label="시작"
              name="단어 시작"
              value={seg.startTime}
              currentTime={currentTime}
              onChange={(sec) => handleUpdateSegmentTiming(line, segIndex, 'startTime', sec)}
            />
            <TimeField
              label="끝"
              name="단어 끝"
              value={seg.endTime}
              currentTime={currentTime}
              onChange={(sec) => handleUpdateSegmentTiming(line, segIndex, 'endTime', sec)}
            />
          </div>

          <div className="lyr-row">
            <button type="button" className="lyr-btn" onClick={() => onPlayFrom(seg.startTime)}>
              <Play />
              여기부터 듣기
            </button>
            <button
              type="button"
              className="lyr-btn"
              disabled={Array.from(seg.jp).length < 2}
              onClick={() => handleSplitSegment(line, segIndex)}
            >
              둘로 나누기
            </button>
            <button
              type="button"
              className="lyr-btn"
              disabled={line.segments.length < 2}
              onClick={() => handleDeleteSegment(line, segIndex)}
            >
              단어 삭제
            </button>
          </div>
        </div>
      )}

      <input
        type="text"
        className="lyr-input"
        value={line.koTranslation}
        onChange={(e) => updateLine(line.id, (l) => ({ ...l, koTranslation: e.target.value }))}
        aria-label="번역"
        placeholder="번역"
      />
    </div>
  );
}
