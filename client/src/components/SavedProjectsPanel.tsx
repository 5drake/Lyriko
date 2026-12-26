import { useEffect, useState } from 'react';
import { FolderOpen, Loader2, Trash2 } from 'lucide-react';
import { formatTime } from '@shared/timing';
import {
  deleteLocalProject,
  listLocalProjects,
  type SavedProjectSummary,
} from '../services/projectStore';

interface SavedProjectsPanelProps {
  currentProjectId: string;
  onOpenProject: (id: string) => Promise<void>;
}

export function SavedProjectsPanel({ currentProjectId, onOpenProject }: SavedProjectsPanelProps) {
  const [items, setItems] = useState<SavedProjectSummary[] | null>(null);
  const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState('');

  const refresh = () =>
    listLocalProjects().then(setItems, () => {
      setItems([]);
      setError('이 브라우저에서는 작업을 저장할 수 없습니다. 시크릿 모드인지 확인해 주세요.');
    });

  useEffect(() => {
    void refresh();
  }, []);

  const act = async (action: () => Promise<void>) => {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
      <p className="text-slate-400">이 브라우저에만 자동으로 저장됩니다.</p>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-200"
        >
          {error}
        </p>
      )}
      {items === null ? (
        <Loader2 className="mx-auto h-5 w-5 animate-spin text-sky-400" />
      ) : items.length === 0 ? (
        <p className="py-12 text-center text-slate-400">
          저장된 작업이 없습니다. 곡을 불러와 편집하면 여기에 저장됩니다.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-black/30 p-3"
            >
              {item.artworkUrl && (
                <img
                  src={item.artworkUrl}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-[13px] font-semibold text-slate-100">
                    {item.title || '제목 없음'}
                  </span>
                  <span className="truncate text-slate-400">{item.artist}</span>
                </div>
                <div className="mt-0.5 flex gap-3 text-slate-400 tabular-nums">
                  <span>
                    {new Date(item.updatedAt).toLocaleString('ko-KR', {
                      month: 'long',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                  <span>{item.lineCount}소절</span>
                  <span>{formatTime(item.duration)}</span>
                </div>
              </div>
              {item.id === currentProjectId ? (
                <span className="shrink-0 text-emerald-300">작업 중</span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void act(() => onOpenProject(item.id))}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 transition"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    이어서 작업
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirmId !== item.id) {
                        setConfirmId(item.id);
                        return;
                      }
                      void act(async () => {
                        await deleteLocalProject(item.id);
                        await refresh();
                      });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-slate-300 hover:border-rose-400/45 hover:text-rose-300 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {confirmId === item.id ? '정말 삭제' : '삭제'}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
