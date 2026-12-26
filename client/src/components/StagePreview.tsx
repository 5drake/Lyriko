import { useMemo, useRef } from 'react';
import {
  AlertCircle,
  Loader2,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  normalizeAudioPlayMode,
  type AudioPlayMode,
  type KaraokeProject,
} from '@shared/types';
import { formatTime } from '@shared/timing';
import type { RenderResources } from '../engine/karaokeRenderer';
import { StageCanvas } from './StageCanvas';
import type { StylePreview } from './StylePanel';

export interface YoutubeTrackControls {
  slot: 'original' | 'mr' | 'karaoke';
  sourceUrl: string;
  offsetSec: number;
  status: 'ok' | 'searching' | 'replaced' | 'failed';
  alternateTitle?: string;
  onChangeOffset: (offsetSec: number) => void;
  onTryAnother: () => void;
}

const SLOT_LABEL = { original: '원곡', mr: 'MR', karaoke: '노래방' } as const;

interface StagePreviewProps {
  stylePreview: StylePreview | null;
  project: KaraokeProject;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  volume: number;
  audioProcessing: boolean;
  aiAligning: boolean;
  aiAlignStatus: string;
  mrSyncing: boolean;
  mrSyncStatus: string;
  mrSyncMonitorOriginal: boolean;
  usingYoutubeFallback?: boolean;
  youtubeTrack?: YoutubeTrackControls | null;
  trackAttachStatus: string;
  onAttachTracks?: () => void;
  audioError: string;
  selectedLineId?: string | null;
  resources: RenderResources;
  onTogglePlay: () => void;
  onChangeAudioMode: (mode: AudioPlayMode) => void;
  onChangeKeyShift: (nextShift: number) => void;
  onAutoSyncMr: (targetSlot?: 'mr' | 'karaoke') => Promise<void>;
  onChangeMrSyncOffset: (offsetSec: number) => void;
  onChangeKaraokeSyncOffset: (offsetSec: number) => void;
  onToggleMrSyncMonitor: () => void;
  onClearAudioError: () => void;
  onSeek: (time: number) => void;
  onChangeRate: (rate: number) => void;
  onChangeVolume: (vol: number) => void;
  onOpenSongSearch?: () => void;
  onUpdateProject?: (updater: (prev: KaraokeProject) => KaraokeProject) => void;
  onSelectLine?: (id: string) => void;
}

export function StagePreview({
  stylePreview,
  project,
  currentTime,
  isPlaying,
  playbackRate,
  volume,
  audioProcessing,
  aiAligning,
  aiAlignStatus,
  mrSyncing,
  mrSyncStatus,
  mrSyncMonitorOriginal,
  usingYoutubeFallback = false,
  youtubeTrack,
  trackAttachStatus,
  onAttachTracks,
  audioError,
  resources,
  onTogglePlay,
  onChangeAudioMode,
  onChangeKeyShift,
  onAutoSyncMr,
  onChangeMrSyncOffset,
  onChangeKaraokeSyncOffset,
  onToggleMrSyncMonitor,
  onClearAudioError,
  onSeek,
  onChangeRate,
  onChangeVolume,
  onOpenSongSearch,
}: StagePreviewProps) {
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const stageProject = useMemo(
    () =>
      stylePreview
        ? { ...project, settings: { ...project.settings, ...stylePreview.settings } }
        : project,
    [project, stylePreview]
  );

  const toggleFullscreen = () => {
    const el = stageBoxRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  const duration = Math.max(1, project.duration || 60);
  const clampedTime = Math.max(0, Math.min(duration, currentTime));
  const audioMode = normalizeAudioPlayMode(project.audioMode);
  const missingTrackLabel =
    audioMode === 'mr' && !project.mrAudioFileId && !project.mrYoutubeId
      ? SLOT_LABEL.mr
      : audioMode === 'karaoke' && !project.karaokeAudioFileId && !project.karaokeYoutubeId
      ? SLOT_LABEL.karaoke
      : null;
  const progressPct = Math.max(0, Math.min(100, (clampedTime / duration) * 100));

  const stepRate = (delta: number) => {
    const next = Number(Math.max(0.5, Math.min(1.5, playbackRate + delta)).toFixed(2));
    onChangeRate(next);
  };

  const renderProgressScrubber = (className: string) => (
    <div className={className}>
      <div className="relative w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
        {project.lines.map((ln) => {
          const leftPct = Math.max(0, Math.min(100, (ln.startTime / duration) * 100));
          const widthPct = Math.max(
            0.5,
            Math.min(100 - leftPct, ((ln.endTime - ln.startTime) / duration) * 100)
          );
          return (
            <span
              key={ln.id}
              className="pointer-events-none absolute top-0 bottom-0 bg-white/15"
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
            />
          );
        })}
        <div
          className="h-full rounded-full bg-sky-400 transition-[width] duration-75"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <span
        className="pointer-events-none absolute h-3 w-3 -ml-1.5 rounded-full bg-white border border-sky-400"
        style={{ left: `${progressPct}%` }}
      />
      <input
        type="range"
        min={0}
        max={duration}
        step={0.05}
        value={clampedTime}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label="재생 위치"
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
    </div>
  );

  const renderTransportButtons = () => (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => onSeek(Math.max(0, currentTime - 5))}
        className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white transition"
        title="5초 뒤로 (←), 1초 뒤로 (Shift+←), 1프레임 뒤로 (,)"
      >
        <RotateCcw className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-950 hover:bg-sky-100 transition shadow-sm"
        title="재생 / 일시정지 (Space)"
      >
        {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 ml-0.5 fill-current" />}
      </button>

      <button
        type="button"
        onClick={() => onSeek(Math.min(duration, currentTime + 5))}
        className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white transition"
        title="5초 앞으로 (→), 1초 앞으로 (Shift+→), 1프레임 앞으로 (.)"
      >
        <RotateCw className="h-4 w-4" />
      </button>

      <span className="ml-1.5 whitespace-nowrap tabular-nums text-xs text-slate-200">
        <span className="font-semibold text-white">{formatTime(currentTime, true)}</span>
        <span className="text-slate-500"> / {formatTime(duration, false)}</span>
      </span>
    </div>
  );

  return (
    <div data-tour="stage-preview" className="flex flex-col gap-2.5">
      <div
        ref={stageBoxRef}
        data-keep-dark="true"
        onClick={onTogglePlay}
        className="relative w-full overflow-hidden rounded-xl border border-white/[0.08] bg-black aspect-video flex items-center justify-center cursor-pointer select-none"
        title="재생 / 일시정지 (Space)"
      >
        <StageCanvas project={stageProject} time={currentTime} resources={resources} />
        {stylePreview && <span className="stage-preview-name">{stylePreview.name} 미리보기</span>}
      </div>

      <div className="rounded-xl border border-white/[0.07] bg-[#0c111d] overflow-hidden divide-y divide-white/[0.06]">
        <div className="flex items-center justify-between gap-3 px-3 py-2">
          {renderTransportButtons()}
          {renderProgressScrubber('relative flex-1 min-w-[80px] h-5 flex items-center')}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeVolume(volume > 0 ? 0 : 0.25)}
                className="text-slate-400 hover:text-white transition"
                title={volume === 0 ? '음소거 해제' : '음소거'}
              >
                {volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
                aria-label="소리 크기"
                className="w-16"
              />
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white transition"
              title="전체 화면"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-400 mr-0.5">음원</span>
            <div className="inline-flex rounded-lg bg-black/35 p-0.5 border border-white/[0.06]">
              {(
                [
                  ['original', '원곡', Boolean(project.audioFileId || project.youtubeVideoId)],
                  ['mr', 'MR', Boolean(project.mrAudioFileId || project.mrYoutubeId)],
                  [
                    'karaoke',
                    '노래방',
                    Boolean(project.karaokeAudioFileId || project.karaokeYoutubeId),
                  ],
                ] as Array<['original' | 'mr' | 'karaoke', string, boolean]>
              ).map(([modeVal, label, hasTrack]) => {
                const active = audioMode === modeVal;
                return (
                  <button
                    key={modeVal}
                    type="button"
                    onClick={() => onChangeAudioMode(modeVal)}
                    title={hasTrack ? undefined : `${label} 음원 없음`}
                    className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'border-sky-400/35 bg-sky-500/20 text-sky-200'
                        : hasTrack
                        ? 'border-transparent text-slate-300 hover:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(() => {
              const isOriginalMode = audioMode === 'original';
              const isKeyDisabled = isOriginalMode || Boolean(usingYoutubeFallback);
              const keyShift = project.keyShift ?? 0;
              const displayedKey = isOriginalMode
                ? '원키'
                : keyShift === 0
                ? '원키'
                : `${keyShift > 0 ? '+' : ''}${keyShift}`;
              const disabledHint = usingYoutubeFallback
                ? '키를 바꾸려면 로컬 워커가 필요합니다'
                : '키는 MR이나 노래방에서 바꿀 수 있습니다';
              return (
                <div
                  className={`flex items-center gap-1 ${
                    isKeyDisabled ? 'opacity-45' : ''
                  }`}
                  title={isKeyDisabled ? disabledHint : undefined}
                >
                  <span className="text-[11px] font-medium text-slate-400">키</span>
                  <div className="inline-flex items-center bg-black/35 border border-white/[0.07] rounded-lg overflow-hidden divide-x divide-white/[0.06]">
                    <button
                      type="button"
                      disabled={isKeyDisabled || keyShift <= -6}
                      onClick={() => onChangeKeyShift(keyShift - 1)}
                      className="flex h-6 w-6 items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition"
                      title={
                        isKeyDisabled
                          ? disabledHint
                          : '키 반음 내리기'
                      }
                    >
                      <Minus className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      disabled={isKeyDisabled}
                      onClick={() => onChangeKeyShift(0)}
                      className={`min-w-[38px] h-6 px-1.5 tabular-nums text-[11px] font-semibold transition disabled:cursor-not-allowed ${
                        !isKeyDisabled && keyShift !== 0
                          ? 'bg-sky-500/15 text-sky-200'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title={
                        isKeyDisabled
                          ? disabledHint
                          : '원키로 되돌리기'
                      }
                    >
                      {displayedKey}
                    </button>

                    <button
                      type="button"
                      disabled={isKeyDisabled || keyShift >= 6}
                      onClick={() => onChangeKeyShift(keyShift + 1)}
                      className="flex h-6 w-6 items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition"
                      title={
                        isKeyDisabled
                          ? disabledHint
                          : '키 반음 올리기'
                      }
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })()}

            <span className="h-4 w-px bg-white/[0.08]" />

            <div className="flex items-center gap-1">
              <span className="text-[11px] font-medium text-slate-400">빠르기</span>
              <div className="inline-flex items-center bg-black/35 border border-white/[0.07] rounded-lg overflow-hidden divide-x divide-white/[0.06]">
                <button
                  type="button"
                  disabled={playbackRate <= 0.5}
                  onClick={() => stepRate(-0.1)}
                  className="flex h-6 w-6 items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 transition"
                  title="느리게"
                >
                  <Minus className="h-3 w-3" />
                </button>

                <button
                  type="button"
                  onClick={() => onChangeRate(1)}
                  className={`min-w-[38px] h-6 px-1.5 tabular-nums text-[11px] font-semibold transition ${
                    Math.abs(playbackRate - 1) > 0.01
                      ? 'bg-sky-500/15 text-sky-200'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title="원래 빠르기로 되돌리기"
                >
                  {playbackRate.toFixed(1)}배
                </button>

                <button
                  type="button"
                  disabled={playbackRate >= 1.5}
                  onClick={() => stepRate(0.1)}
                  className="flex h-6 w-6 items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 transition"
                  title="빠르게"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {(usingYoutubeFallback ||
          trackAttachStatus ||
          missingTrackLabel ||
          audioProcessing ||
          aiAligning) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-xs text-slate-300">
            {(audioProcessing || aiAligning) && (
              <span role="status" className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                {aiAligning
                  ? aiAlignStatus || 'AI 싱크 맞추는 중'
                  : '키와 싱크를 바꾸는 중입니다.'}
              </span>
            )}

            {trackAttachStatus && (
              <span role="status" className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                {trackAttachStatus}
              </span>
            )}

            {missingTrackLabel && (
              <span className="inline-flex items-center gap-2">
                <span className="text-amber-300">{missingTrackLabel} 음원이 없습니다.</span>
                <button
                  type="button"
                  onClick={() => onOpenSongSearch?.()}
                  className="whitespace-nowrap rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-100 hover:bg-white/[0.12] transition"
                >
                  {missingTrackLabel} 찾기
                </button>
              </span>
            )}

            {usingYoutubeFallback && !trackAttachStatus && (
              <span className="inline-flex items-center gap-2">
                {onAttachTracks
                  ? '음원을 연결하면 키 조절, 파형, AI 싱크를 쓸 수 있습니다.'
                  : '키 조절, 파형, AI 싱크에는 로컬 워커가 필요합니다.'}
                {onAttachTracks && (
                  <button
                    type="button"
                    onClick={onAttachTracks}
                    className="whitespace-nowrap rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-100 hover:bg-white/[0.12] transition"
                  >
                    음원 연결
                  </button>
                )}
              </span>
            )}
          </div>
        )}

        {youtubeTrack &&
          (youtubeTrack.status !== 'ok' ||
            youtubeTrack.slot !== 'original') && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 bg-white/[0.015] px-3 py-1.5 text-xs"
            >
              {youtubeTrack.status === 'searching' && (
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  이 영상은 재생할 수 없어 다른 영상을 찾는 중입니다.
                </span>
              )}

              {youtubeTrack.status === 'failed' && (
                <span className="text-amber-300">
                  이 {SLOT_LABEL[youtubeTrack.slot]} 영상은 재생할 수 없습니다. 다른 음원을 골라 보세요.
                </span>
              )}

              {youtubeTrack.status === 'replaced' && (
                <span
                  className="min-w-0 max-w-[340px] truncate text-slate-300"
                  title={youtubeTrack.alternateTitle}
                >
                  <span className="font-medium text-slate-400">대체 영상</span>{' '}
                  {youtubeTrack.alternateTitle}
                </span>
              )}

              {youtubeTrack.status === 'replaced' && (
                <button
                  type="button"
                  onClick={youtubeTrack.onTryAnother}
                  className="rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-100 hover:bg-white/[0.12] transition"
                >
                  다른 영상
                </button>
              )}

              {youtubeTrack.status === 'failed' && (
                <a
                  href={youtubeTrack.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-sky-300 hover:text-sky-200"
                >
                  YouTube에서 열기
                </a>
              )}

              {(youtubeTrack.status === 'ok' || youtubeTrack.status === 'replaced') && (
                  <span className="inline-flex items-center gap-1 text-[11px]">
                    <span className="mr-0.5 font-medium text-slate-400">
                      {SLOT_LABEL[youtubeTrack.slot]} 싱크
                    </span>
                    {[-0.5, -0.05].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => youtubeTrack.onChangeOffset(youtubeTrack.offsetSec + d)}
                        className="rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 tabular-nums text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
                      >
                        {d}초
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => youtubeTrack.onChangeOffset(0)}
                      title="싱크를 0초로 되돌리기"
                      className="min-w-[58px] rounded-md border border-white/[0.08] bg-black/35 px-2 py-0.5 font-semibold tabular-nums text-slate-200"
                    >
                      {youtubeTrack.offsetSec >= 0 ? '+' : ''}
                      {youtubeTrack.offsetSec.toFixed(2)}초
                    </button>
                    {[0.05, 0.5].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => youtubeTrack.onChangeOffset(youtubeTrack.offsetSec + d)}
                        className="rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 tabular-nums text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
                      >
                        +{d}초
                      </button>
                    ))}
                  </span>
                )}
            </div>
          )}

        {(() => {
          const usingKaraokeSlot =
            audioMode === 'karaoke' && Boolean(project.karaokeAudioFileId);
          const usingMrSlot =
            (audioMode === 'mr' && Boolean(project.mrAudioFileId)) ||
            (audioMode === 'karaoke' &&
              !project.karaokeAudioFileId &&
              Boolean(project.mrAudioFileId));
          if (!usingKaraokeSlot && !usingMrSlot) return null;

          const activeSlot: 'mr' | 'karaoke' = usingKaraokeSlot ? 'karaoke' : 'mr';
          const activeOffset = usingKaraokeSlot
            ? (project.karaokeSyncOffset ?? 0)
            : (project.mrSyncOffset ?? 0);
          const setOffset = usingKaraokeSlot
            ? onChangeKaraokeSyncOffset
            : onChangeMrSyncOffset;

          return (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white/[0.015] text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400">
                  {usingKaraokeSlot ? '노래방 싱크' : 'MR 싱크'}
                </span>
                <button
                  type="button"
                  onClick={() => setOffset(Number((activeOffset - 0.05).toFixed(3)))}
                  className="rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 tabular-nums text-[11px] text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
                >
                  -0.05초
                </button>
                <button
                  type="button"
                  onClick={() => setOffset(0)}
                  title="싱크를 0초로 되돌리기"
                  className={`min-w-[58px] rounded-md border px-2 py-0.5 tabular-nums text-[11px] font-semibold transition ${
                    Math.abs(activeOffset) >= 0.001
                      ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                      : 'border-white/[0.08] bg-black/35 text-slate-300'
                  }`}
                >
                  {activeOffset >= 0 ? '+' : ''}
                  {activeOffset.toFixed(2)}초
                </button>
                <button
                  type="button"
                  onClick={() => setOffset(Number((activeOffset + 0.05).toFixed(3)))}
                  className="rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 tabular-nums text-[11px] text-slate-300 hover:bg-white/[0.08] hover:text-white transition"
                >
                  +0.05초
                </button>

                {project.audioFileId && (
                  <>
                    <button
                      type="button"
                      disabled={mrSyncing}
                      onClick={() => void onAutoSyncMr(activeSlot)}
                      title="로컬 워커가 원곡에 맞춰 싱크를 잡습니다"
                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.08] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/[0.14] disabled:opacity-45 transition"
                    >
                      {mrSyncing && <Loader2 className="h-3 w-3 animate-spin" />}
                      자동 맞춤
                    </button>
                    <button
                      type="button"
                      onClick={onToggleMrSyncMonitor}
                      aria-pressed={mrSyncMonitorOriginal}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                        mrSyncMonitorOriginal
                          ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                          : 'border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      겹쳐 듣기
                    </button>
                  </>
                )}
              </div>
              {mrSyncStatus && (
                <span className="text-xs text-slate-300 truncate max-w-full" title={mrSyncStatus}>
                  {mrSyncStatus}
                </span>
              )}
            </div>
          );
        })()}
      </div>

      {audioError && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{audioError}</span>
          </div>
          <button
            type="button"
            onClick={onClearAudioError}
            aria-label="오류 닫기"
            className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
