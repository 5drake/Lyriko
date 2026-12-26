import { useEffect, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import type { KaraokeProject } from '@shared/types';
import { formatTime } from '@shared/timing';
import {
  getSavedContributorName,
  type PublishSongOptions,
  type PublishSongResult,
} from '../services/communityDb';
import type { PublishDiff, PublishedSong } from '../services/publishDiff';

interface PublishButtonProps {
  project: KaraokeProject;
  published: PublishedSong | null;
  diff: PublishDiff;
  onPublish: (opts?: PublishSongOptions) => Promise<PublishSongResult>;
  onNotice: (message: string) => void;
  onOpenChange: (open: boolean) => void;
}

const SHOWN_LINES = 4;
const INPUT_CLASS =
  'w-full rounded-lg border border-white/[0.1] bg-black/40 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none';

export function PublishButton({
  project,
  published,
  diff,
  onPublish,
  onNotice,
  onOpenChange,
}: PublishButtonProps) {
  const [open, setOpen] = useState(false);
  const [author, setAuthor] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onOpenChange(open);
    return () => onOpenChange(false);
  }, [open, onOpenChange]);

  const record = published?.status === 'ready' ? published.record : null;
  const isNew = published?.status === 'ready' && !record;
  const label = isNew ? '라이브러리에 올리기' : '수정본 올리기';
  const changedLines = project.lines.filter((l) => diff.changedIds.has(l.id));
  const upToDate =
    Boolean(record) && !changedLines.length && !diff.removedCount && !diff.infoChanged;
  const blocked = !project.youtubeVideoId
    ? '유튜브 영상이 있는 곡만 올릴 수 있습니다.'
    : !project.lines.length
    ? '가사를 넣으면 올릴 수 있습니다.'
    : !published
    ? '라이브러리와 비교하는 중입니다.'
    : upToDate
    ? '라이브러리에 있는 내용과 같습니다.'
    : '';

  useEffect(() => {
    // While sending it stays open, so that a failure is seen.
    if (!open || sending) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, sending]);

  const handleToggle = () => {
    if (!open) {
      setAuthor(getSavedContributorName());
      setError('');
    }
    setOpen((v) => !v);
  };

  const handleSend = async () => {
    setSending(true);
    setError('');
    try {
      const res = await onPublish({
        authorName: author.trim() || undefined,
        editNote: note.trim() || undefined,
      });
      if (!res.ok) {
        const message = res.error || '라이브러리에 올리지 못했습니다.';
        if (mountedRef.current) setError(message);
        else onNotice(`${project.title}: ${message}`);
        return;
      }
      setOpen(false);
      setNote('');
      onNotice(
        res.pendingSuggestion
          ? '수정 제안으로 올렸습니다. 지금 버전은 그대로입니다.'
          : isNew
          ? '라이브러리에 올렸습니다.'
          : '수정본을 올렸습니다.'
      );
    } finally {
      setSending(false);
    }
  };

  const changes = [
    diff.infoChanged && '곡 정보와 음원 설정',
    changedLines.length > 0 && `고친 소절 ${changedLines.length}개`,
    diff.removedCount > 0 && `줄어든 소절 ${diff.removedCount}개`,
  ].filter(Boolean);
  const summary = isNew
    ? `아직 라이브러리에 없는 곡입니다. 가사 ${project.lines.length}소절이 새 곡으로 올라가고, 누구나 부르고 고칠 수 있습니다.`
    : !record
    ? `라이브러리와 비교하지 못했습니다. 지금 가사 ${project.lines.length}소절을 그대로 올립니다.`
    : record.locked
    ? '검수가 끝나 잠긴 곡이라 수정 제안으로 올라갑니다. 지금 버전은 그대로 유지됩니다.'
    : '새 버전으로 올라갑니다. 이전 버전은 기록에 남습니다.';

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-tour="publish-btn"
        onClick={handleToggle}
        disabled={Boolean(blocked) || sending}
        title={blocked || undefined}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50 transition"
      >
        <Upload className="h-3.5 w-3.5 shrink-0" />
        {label}
      </button>

      {open && !blocked && (
        <form
          role="dialog"
          aria-label={label}
          onSubmit={(e) => {
            e.preventDefault();
            if (!sending) void handleSend();
          }}
          className="absolute right-0 top-full mt-2 w-[340px] space-y-3 rounded-xl border border-white/[0.14] bg-[#0d1322] p-4 text-xs text-slate-300 shadow-2xl"
        >
          <p>{summary}</p>
          {changes.length > 0 && (
            <p className="font-semibold text-slate-100">{changes.join(', ')}</p>
          )}
          {changedLines.length > 0 && (
            <ul className="space-y-1">
              {changedLines.slice(0, SHOWN_LINES).map((line) => (
                <li key={line.id} className="flex gap-2.5">
                  <span className="shrink-0 tabular-nums text-slate-400">
                    {formatTime(line.startTime)}
                  </span>
                  <span className="truncate text-slate-100">{line.jpText}</span>
                </li>
              ))}
              {changedLines.length > SHOWN_LINES && (
                <li className="text-slate-400">그 밖에 {changedLines.length - SHOWN_LINES}개</li>
              )}
            </ul>
          )}
          <input
            type="text"
            autoFocus
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            maxLength={32}
            aria-label="닉네임"
            placeholder="닉네임"
            className={INPUT_CLASS}
          />
          {!isNew && (
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              aria-label="고친 내용"
              placeholder="고친 내용 (선택)"
              className={INPUT_CLASS}
            />
          )}
          {error && (
            <p role="alert" className="text-rose-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={() => setOpen(false)}
              className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 font-semibold text-slate-300 hover:bg-white/[0.08] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition"
            >
              {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              올리기
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
