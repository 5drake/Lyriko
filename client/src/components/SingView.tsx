import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { KaraokeProject } from '@shared/types';
import { formatTime } from '@shared/timing';
import type { RenderResources } from '../engine/karaokeRenderer';
import type { SingSession } from '../hooks/useSingSession';
import type { SingTrack } from '../services/singList';
import { LyricsList } from './LyricsList';
import { SingRemote, type RemoteMode } from './SingRemote';
import { StageCanvas } from './StageCanvas';
import type { YoutubeTrackControls } from './StagePreview';
import '../sing.css';

function RemoteIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="7" y="2.5" width="10" height="19" rx="3" />
      <circle cx="12" cy="8" r="2" />
      <path d="M10.5 13.5h.01M13.5 13.5h.01M10.5 17h.01M13.5 17h.01" strokeWidth="2.4" />
    </svg>
  );
}

const JUMP_MIN_GAP_SEC = 6;
const JUMP_LEAD_SEC = 3;

function filled(ratio: number): CSSProperties {
  return { '--filled': `${(ratio * 100).toFixed(2)}%` } as CSSProperties;
}

interface SingViewProps {
  isMobile: boolean;
  shortcutsOn: boolean;
  hasSong: boolean;
  project: KaraokeProject;
  currentTime: number;
  lyricOffset: number;
  isPlaying: boolean;
  playbackRate: number;
  volume: number;
  resources: RenderResources;
  session: SingSession;
  libraryVersion: number;
  track: SingTrack;
  hasLocalAudio: boolean;
  workerConnected: boolean;
  youtubeTrack: YoutubeTrackControls | null;
  trackAttachStatus: string;
  audioProcessing: boolean;
  audioError: string;
  onClearAudioError: () => void;
  onAttachTracks?: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (time: number) => void;
  onChangeTrack: (track: SingTrack) => void;
  onStepKey: (direction: 1 | -1) => void;
  onStepTempo: (direction: 1 | -1) => void;
  onStepSync: (direction: 1 | -1) => void;
  onChangeVolume: (volume: number) => void;
  onToggleStyleFlag: (key: 'showFurigana' | 'showKoPron' | 'showTranslation') => void;
}

export function SingView({
  isMobile,
  shortcutsOn,
  hasSong,
  project,
  currentTime,
  lyricOffset,
  isPlaying,
  playbackRate,
  volume,
  resources,
  session,
  libraryVersion,
  track,
  hasLocalAudio,
  workerConnected,
  youtubeTrack,
  trackAttachStatus,
  audioProcessing,
  audioError,
  onClearAudioError,
  onAttachTracks,
  onTogglePlay,
  onRestart,
  onSeek,
  onChangeTrack,
  onStepKey,
  onStepTempo,
  onStepSync,
  onChangeVolume,
  onToggleStyleFlag,
}: SingViewProps) {
  const [query, setQuery] = useState('');
  const [submitNonce, setSubmitNonce] = useState(0);
  const [remoteOpen, setRemoteOpen] = useState(isMobile && !hasSong);
  const [remoteMode, setRemoteMode] = useState<RemoteMode>('find');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const remoteButtonRef = useRef<HTMLButtonElement | null>(null);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);

  const duration = Math.max(1, project.duration || 1);
  const position = hasSong ? Math.min(duration, currentTime) : 0;
  const rawLyricTime = currentTime + lyricOffset;
  const lyricTime = Math.max(0, rawLyricTime);
  const nextSong = session.queue[0];
  const loadingTitle = session.loadingSong?.title;

  const singing = project.lines.some((l) => rawLyricTime >= l.startTime && rawLyricTime < l.endTime);
  let nextLine: KaraokeProject['lines'][number] | undefined;
  if (!singing) {
    for (const line of project.lines) {
      if (line.startTime > rawLyricTime && (!nextLine || line.startTime < nextLine.startTime)) {
        nextLine = line;
      }
    }
  }
  const canJump =
    hasSong && nextLine !== undefined && nextLine.startTime - rawLyricTime > JUMP_MIN_GAP_SEC;

  const openRemote = useCallback(
    (mode?: RemoteMode) => {
      if (mode) setRemoteMode(mode);
      setRemoteOpen(true);
      // On a phone this would bring up the keyboard over the list.
      if (!isMobile) setSearchFocusNonce((n) => n + 1);
    },
    [isMobile]
  );
  const closeRemote = useCallback(() => {
    if (document.activeElement?.closest('.sing-remote')) remoteButtonRef.current?.focus();
    setRemoteOpen(false);
  }, []);

  useEffect(() => {
    if (searchFocusNonce > 0) document.getElementById('sing-search')?.focus();
  }, [searchFocusNonce]);

  useEffect(() => {
    if (!shortcutsOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyK') {
        e.preventDefault();
        openRemote('find');
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        closeRemote();
        return;
      }
      const target = e.target;
      const typing =
        (target instanceof HTMLInputElement && target.type !== 'range') ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      if (typing || e.code !== 'KeyR') return;
      e.preventDefault();
      if (remoteOpen) closeRemote();
      else openRemote();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsOn, remoteOpen, openRemote, closeRemote]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    // The whole view on a PC, so the remote also works there.
    const target = isMobile ? stageRef.current : rootRef.current;
    void target?.requestFullscreen().catch(() => {});
  };

  const remoteButton = (
    <button
      ref={remoteButtonRef}
      type="button"
      className="sing-open"
      aria-expanded={remoteOpen}
      title={isMobile ? undefined : '리모컨 (R)'}
      onClick={() => (remoteOpen ? closeRemote() : openRemote())}
    >
      <RemoteIcon />
      리모컨
      {session.queue.length > 0 && (
        <span aria-label={`예약 ${session.queue.length}곡`}>{session.queue.length}</span>
      )}
    </button>
  );

  const notice = audioError ? (
    <div className="sing-notice" role="alert">
      <span>{audioError}</span>
      <button
        type="button"
        className="sing-icon"
        aria-label="오류 닫기"
        onClick={onClearAudioError}
      >
        <X />
      </button>
    </div>
  ) : youtubeTrack?.status === 'failed' ? (
    <div className="sing-notice" role="alert">
      <span>이 영상은 여기서 재생할 수 없습니다.</span>
      <a className="sing-link" href={youtubeTrack.sourceUrl} target="_blank" rel="noreferrer">
        YouTube에서 열기
      </a>
    </div>
  ) : audioProcessing || youtubeTrack?.status === 'searching' ? (
    <div className="sing-notice" role="status">
      <Loader2 className="animate-spin" />
      <span>
        {audioProcessing ? '키와 싱크를 바꾸는 중입니다.' : '다른 영상을 찾는 중입니다.'}
      </span>
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      className="sing"
      data-mobile={isMobile || undefined}
      data-remote={remoteOpen || undefined}
    >
      <section className="sing-stage-col" aria-label="노래 화면">
        <div
          ref={stageRef}
          className="sing-stage"
          data-keep-dark="true"
          onClick={hasSong ? onTogglePlay : undefined}
        >
          {hasSong ? (
            <StageCanvas project={project} time={lyricTime} resources={resources} />
          ) : (
            <div className="sing-idle">
              <b>{loadingTitle ? `${loadingTitle} 준비 중` : '부를 노래를 골라 주세요'}</b>
              <p>
                {loadingTitle
                  ? '영상과 가사를 찾고 있습니다.'
                  : '리모컨에서 찾으면 바로 시작합니다.'}
              </p>
              {!loadingTitle && !remoteOpen && (
                <button type="button" className="sing-start" onClick={() => openRemote('find')}>
                  <RemoteIcon />
                  리모컨 열기
                </button>
              )}
            </div>
          )}
          {hasSong && loadingTitle && (
            <span className="sing-pill" role="status">
              <Loader2 className="animate-spin" />
              {loadingTitle} 준비 중
            </span>
          )}
          {hasSong && !loadingTitle && nextSong && duration - position < 20 && (
            <span className="sing-pill">다음 곡 {nextSong.title}</span>
          )}
        </div>
        {notice}
        <div className="sing-seek">
          <span>{formatTime(position)}</span>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={position}
            disabled={!hasSong}
            aria-label="재생 위치"
            style={filled(position / duration)}
            onChange={(e) => onSeek(Number(e.target.value))}
          />
          <span>{formatTime(hasSong ? duration : 0)}</span>
          {!isMobile && (
            <>
              <button
                type="button"
                className="sing-icon"
                aria-label={volume === 0 ? '음소거 해제' : '음소거'}
                onClick={() => onChangeVolume(volume > 0 ? 0 : 0.25)}
              >
                {volume === 0 ? <VolumeX /> : <Volume2 />}
              </button>
              <input
                type="range"
                className="sing-volume"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                aria-label="소리 크기"
                style={filled(volume)}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
              />
            </>
          )}
          <button
            type="button"
            className="sing-icon"
            aria-label="전체 화면"
            title="전체 화면"
            onClick={toggleFullscreen}
          >
            <Maximize2 />
          </button>
          {!isMobile && remoteButton}
        </div>
      </section>

      {isMobile && (
        <div className="sing-side">
          {hasSong && (
            <LyricsList
              project={project}
              currentTime={lyricTime}
              isPlaying={isPlaying}
              onSeek={(time) => onSeek(time - lyricOffset)}
              onToggleStyleFlag={onToggleStyleFlag}
            />
          )}
          <div className="sing-dock">
            <button type="button" aria-label="처음부터" disabled={!hasSong} onClick={onRestart}>
              <RotateCcw />
            </button>
            {remoteButton}
            <button
              type="button"
              aria-label={isPlaying ? '멈춤' : '재생'}
              disabled={!hasSong}
              onClick={onTogglePlay}
            >
              {isPlaying ? <Pause /> : <Play />}
            </button>
          </div>
        </div>
      )}

      {isMobile && remoteOpen && <div className="sing-veil" onClick={closeRemote} />}
      <SingRemote
        open={remoteOpen}
        mode={remoteMode}
        onChangeMode={setRemoteMode}
        onClose={closeRemote}
        query={query}
        onChangeQuery={setQuery}
        submitNonce={submitNonce}
        onSubmitQuery={() => setSubmitNonce((n) => n + 1)}
        onPicked={() => {
          setQuery('');
          closeRemote();
        }}
        isMobile={isMobile}
        hasSong={hasSong}
        project={project}
        lyricOffset={lyricOffset}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        session={session}
        libraryVersion={libraryVersion}
        track={track}
        hasLocalAudio={hasLocalAudio}
        workerConnected={workerConnected}
        youtubeTrack={youtubeTrack}
        trackAttachStatus={trackAttachStatus}
        onAttachTracks={onAttachTracks}
        onTogglePlay={onTogglePlay}
        onRestart={onRestart}
        onJump={
          canJump && nextLine
            ? () => onSeek(Math.max(0, nextLine.startTime - JUMP_LEAD_SEC - lyricOffset))
            : undefined
        }
        onChangeTrack={onChangeTrack}
        onStepKey={onStepKey}
        onStepTempo={onStepTempo}
        onStepSync={onStepSync}
      />
    </div>
  );
}
