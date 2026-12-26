import type { ReactNode } from 'react';
import { HelpCircle, Moon, Music2, Search, Settings, Sun } from 'lucide-react';
import type { WorkerHealthResponse } from '@shared/types';

export type UiMode = 'sing' | 'edit';

interface TopBarProps {
  mode: UiMode;
  onChangeMode: (mode: UiMode) => void;
  uiTheme: 'light' | 'dark';
  isMobile?: boolean;
  songTitle?: string;
  songArtist?: string;
  saveState: 'none' | 'saving' | 'saved' | 'error';
  onToggleTheme: () => void;
  onOpenExport: () => void;
  onOpenTour: () => void;
  onOpenSongSearch: () => void;
  workerHealth: WorkerHealthResponse | null;
  workerChecking: boolean;
  onOpenWorkerModal: () => void;
  onOpenSettings: () => void;
  publish: ReactNode;
}

export function TopBar({
  mode,
  onChangeMode,
  uiTheme,
  isMobile = false,
  songTitle,
  songArtist,
  saveState,
  onToggleTheme,
  onOpenExport,
  onOpenTour,
  onOpenSongSearch,
  workerHealth,
  workerChecking,
  onOpenWorkerModal,
  onOpenSettings,
  publish,
}: TopBarProps) {
  const editing = !isMobile && mode === 'edit';
  const workerLabel = workerChecking
    ? '로컬 워커 확인 중'
    : workerHealth?.ok
    ? '로컬 워커 연결됨'
    : '로컬 워커 연결 안 됨';

  return (
    <header className="relative z-30 flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0a0f1c]/95 px-3 sm:px-3.5 py-1.5 backdrop-blur-md">
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500 text-slate-950 shrink-0">
            <Music2 className="h-4 w-4 stroke-[2.25]" />
          </div>
          <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-white">
            Lyriko
          </span>
        </div>

        {!isMobile && (
          <div
            role="group"
            aria-label="화면 모드"
            className="flex shrink-0 rounded-lg border border-white/[0.08] bg-black/35 p-0.5"
          >
            {(
              [
                ['sing', '노래방'],
                ['edit', '편집'],
              ] as Array<[UiMode, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => onChangeMode(id)}
                className={`rounded-md px-3.5 py-1 text-xs font-semibold transition ${
                  mode === id
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {editing && (
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-tour="topbar-song-search"
              onClick={onOpenSongSearch}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/[0.1] hover:text-white transition"
              title="곡 검색과 공유 라이브러리 열기"
            >
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>곡 검색</span>
            </button>
          </div>
        )}

        {editing && songTitle && (
          <button
            type="button"
            onClick={onOpenSongSearch}
            className="hidden lg:flex items-center gap-2 min-w-0 max-w-[280px] xl:max-w-[360px] rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-1 text-[11.5px] text-slate-300 hover:bg-white/[0.06] transition"
            title={songArtist ? `${songTitle} (${songArtist})` : songTitle}
          >
            <span className="truncate font-medium text-slate-100">{songTitle}</span>
            {songArtist && (
              <span className="hidden xl:inline truncate text-slate-400 shrink-0 max-w-[110px]">
                {songArtist}
              </span>
            )}
          </button>
        )}
        {editing && saveState !== 'none' && (
          <span
            role="status"
            className={`hidden shrink-0 whitespace-nowrap text-[11px] lg:inline ${
              saveState === 'error' ? 'text-rose-300' : 'text-slate-400'
            }`}
          >
            {saveState === 'saving'
              ? '저장 중...'
              : saveState === 'saved'
              ? '자동 저장됨'
              : '저장 실패'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {!isMobile && (
          <>
            {editing && (
              <button
                type="button"
                onClick={onOpenTour}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
                title="사용법 보기"
              >
                <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">사용법</span>
              </button>
            )}

            <button
              type="button"
              data-tour="worker-btn"
              onClick={onOpenWorkerModal}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
              title="로컬 워커 상태 보기"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  workerChecking
                    ? 'bg-sky-400 animate-pulse'
                    : workerHealth?.ok
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`}
              />
              <span>{workerLabel}</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={uiTheme === 'light' ? '다크 테마로 바꾸기' : '밝은 테마로 바꾸기'}
          className="inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-white transition"
          title={uiTheme === 'light' ? '다크 테마로 바꾸기' : '밝은 테마로 바꾸기'}
        >
          {uiTheme === 'light' ? (
            <Sun className="h-4 w-4 shrink-0" />
          ) : (
            <Moon className="h-4 w-4 shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="설정"
          className="inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-white transition"
          title="설정"
        >
          <Settings className="h-4 w-4 shrink-0" />
        </button>

        {editing && (
          <>
            <button
              type="button"
              data-tour="export-btn"
              onClick={onOpenExport}
              className="whitespace-nowrap rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition"
            >
              MP4 내보내기
            </button>
            {publish}
          </>
        )}
      </div>
    </header>
  );
}
