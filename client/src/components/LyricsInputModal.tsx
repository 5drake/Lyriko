import { useEffect, useState } from 'react';
import { FileText, Loader2, Search, X } from 'lucide-react';
import type { LrcSearchResult } from '@shared/types';
import { formatTime } from '@shared/timing';
import { searchLyricsOnline } from '../api';

interface LyricsInputModalProps {
  defaultQuery: string;
  duration: number;
  replacesExisting: boolean;
  onApply: (rawText: string) => Promise<void>;
  onClose: () => void;
}

export function LyricsInputModal({
  defaultQuery,
  duration,
  replacesExisting,
  onApply,
  onClose,
}: LyricsInputModalProps) {
  const [query, setQuery] = useState(defaultQuery);
  const [results, setResults] = useState<LrcSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !applying) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applying, onClose]);

  const hasTiming = /\[\d{1,3}:\d{2}|-->/.test(text);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || searching) return;
    setSearching(true);
    setError('');
    try {
      setResults(await searchLyricsOnline(query.trim(), duration));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleApply = async () => {
    setApplying(true);
    setError('');
    try {
      await onApply(text);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0d1322] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <FileText className="h-4 w-4 text-sky-400" />
            가사 넣기
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={applying}
            aria-label="닫기"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-40 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-5 text-xs">
          <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="가사 검색어"
              placeholder="곡명 + 가수로 가사 검색"
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-black/40 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.06] px-3 py-2 font-semibold text-slate-100 hover:bg-white/[0.12] disabled:opacity-40 transition"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              가사 검색
            </button>
          </form>

          {results && results.length === 0 && (
            <p className="text-slate-400">
              검색된 가사가 없습니다. 검색어를 바꾸거나 아래에 직접 붙여넣어 주세요.
            </p>
          )}
          {results && results.length > 0 && (
            <ul className="max-h-44 space-y-1 overflow-y-auto">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setText(r.syncedLyrics || r.plainLyrics)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-black/30 px-3 py-1.5 text-left hover:border-sky-400/45 transition"
                  >
                    <span className="min-w-0 truncate text-slate-200">
                      {r.trackName}
                      <span className="text-slate-400"> · {r.artistName}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                      {formatTime(r.duration)}
                      <span className={r.hasSynced ? 'text-emerald-300' : 'text-amber-300'}>
                        {r.hasSynced ? '싱크 있음' : '싱크 없음'}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <textarea
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="일본어 가사"
            placeholder={'일본어 가사를 한 줄에 한 소절씩 붙여넣으세요.\n싱크가 있는 LRC · SRT 자막도 그대로 넣을 수 있습니다.'}
            className="w-full rounded-lg border border-white/[0.1] bg-black/40 p-3 leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />

          {text.trim() && (
            <p className={hasTiming ? 'text-emerald-300' : 'text-amber-300'}>
              {hasTiming
                ? '싱크 정보가 있어 줄마다 시간이 맞춰집니다.'
                : '싱크 정보가 없어 시간을 고르게 나눕니다. 적용한 뒤 직접 맞춰 주세요.'}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-200"
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] px-5 py-3 text-xs">
          <span className="text-slate-400">
            {replacesExisting ? '지금 가사를 바꿉니다. Ctrl+Z로 되돌릴 수 있습니다.' : ''}
          </span>
          <button
            type="button"
            onClick={() => void handleApply()}
            disabled={applying || !text.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition"
          >
            {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {applying ? '발음 변환 중...' : '가사 적용'}
          </button>
        </div>
      </div>
    </div>
  );
}
