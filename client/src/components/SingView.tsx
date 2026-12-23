import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Loader2,
  Maximize2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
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
import { SongFinder } from './SongFinder';
import { StageCanvas } from './StageCanvas';
import type { YoutubeTrackControls } from './StagePreview';
import '../sing.css';

const TRACKS: Array<[SingTrack, string]> = [
  ['original', '원곡'],
  ['mr', 'MR'],
  ['karaoke', '노래방'],
];
const HOLD_DELAY_MS = 400;
const HOLD_REPEAT_MS = 90;

function filled(ratio: number): CSSProperties {
  return { '--filled': `${(ratio * 100).toFixed(2)}%` } as CSSProperties;
}

function signed(value: number, digits: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function Stepper({
  label,
  value,
  downLabel,
  upLabel,
  disabled,
  onStep,
}: {
  label: string;
  value: string;
  downLabel: string;
  upLabel: string;
  disabled: boolean;
  onStep: (direction: 1 | -1) => void;
}) {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const timerRef = useRef(0);

  const release = () => window.clearTimeout(timerRef.current);
  const hold = (direction: 1 | -1) => {
    const repeat = () => {
      onStepRef.current(direction);
      timerRef.current = window.setTimeout(repeat, HOLD_REPEAT_MS);
    };
    release();
    timerRef.current = window.setTimeout(repeat, HOLD_DELAY_MS);
  };
  // A disabled button never fires pointerup, so stop repeating when the control locks.
  useEffect(() => release, [disabled]);

  const button = (direction: 1 | -1, text: string) => (
    <button
      type="button"
      aria-label={text}
      title={text}
      disabled={disabled}
      onClick={() => onStep(direction)}
      onPointerDown={() => hold(direction)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
    >
      {direction > 0 ? <Plus /> : <Minus />}
    </button>
  );

  return (
    <div className="sing-step" data-off={disabled || undefined}>
      {label}
      <div>
        {button(-1, downLabel)}
        <output>{value}</output>
        {button(1, upLabel)}
      </div>
    </div>
  );
}

interface SingViewProps {
  isMobile: boolean;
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
  const [folded, setFolded] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'songs' | 'lyrics'>('songs');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const duration = Math.max(1, project.duration || 1);
  const position = hasSong ? Math.min(duration, currentTime) : 0;
  const lyricTime = Math.max(0, currentTime + lyricOffset);
  const nextSong = session.queue[0];
  const loadingTitle = session.loadingSong?.title;
  const available: Record<SingTrack, boolean> = hasLocalAudio
    ? {
        original: Boolean(project.audioFileId),
        mr: Boolean(project.mrAudioFileId),
        karaoke: Boolean(project.karaokeAudioFileId),
      }
    : {
        original: Boolean(project.youtubeVideoId),
        mr: Boolean(project.mrYoutubeId),
        karaoke: Boolean(project.karaokeYoutubeId),
      };
  const keyLocked = !hasSong || !hasLocalAudio || track === 'original';
  const keyShift = project.keyShift ?? 0;
  // Phones cannot reach the worker that shifts keys; a narrow PC window still can.
  const showKey = !isMobile || hasLocalAudio || workerConnected;
  const showLyrics = isMobile && !sheetOpen && mobileTab === 'lyrics';

  const closeSearch = () => {
    setQuery('');
    setSheetOpen(false);
    inputRef.current?.blur();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void stageRef.current?.requestFullscreen().catch(() => {});
  };

  const keyHint = () => {
    if (!hasSong || !keyLocked || !showKey) return null;
    if (track === 'original') {
      return <p className="sing-hint">원곡은 키를 바꿀 수 없습니다. MR이나 노래방에서 바꿔 주세요.</p>;
    }
    if (!workerConnected) return <p className="sing-hint">키를 바꾸려면 로컬 워커를 켜 주세요.</p>;
    if (trackAttachStatus) {
      return <p className="sing-hint">{trackAttachStatus}. 끝나면 키를 바꿀 수 있습니다.</p>;
    }
    return (
      onAttachTracks && (
        <p className="sing-hint sing-inline">
          키를 바꾸려면 음원이 필요합니다.
          <button type="button" className="sing-link" onClick={onAttachTracks}>
            음원 연결
          </button>
        </p>
      )
    );
  };

  return (
    <div
      className="sing"
      data-mobile={isMobile || undefined}
      data-folded={(folded && !isMobile) || undefined}
      data-sheet={(sheetOpen && isMobile) || undefined}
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
                  : isMobile
                  ? '아래에서 찾으면 바로 시작합니다.'
                  : '오른쪽 리모컨에서 찾으면 바로 시작합니다.'}
              </p>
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
          {folded && !isMobile && (
            <button type="button" className="sing-open" onClick={() => setFolded(false)}>
              <PanelRightOpen />
              리모컨 열기
            </button>
          )}
        </div>
      </section>

      <aside className="sing-remote" aria-label="리모컨">
        <form
          className="sing-find"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitNonce((n) => n + 1);
          }}
        >
          <div className="sing-field">
            <Search />
            <input
              ref={inputRef}
              id="sing-search"
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              aria-label="노래 찾기"
              placeholder="곡명, 가수, YouTube 링크"
              onFocus={() => setSheetOpen(true)}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="sing-icon"
                aria-label="검색어 지우기"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X />
              </button>
            )}
          </div>
          {isMobile ? (
            sheetOpen && (
              <button type="button" className="sing-link" onClick={closeSearch}>
                닫기
              </button>
            )
          ) : (
            <button
              type="button"
              className="sing-icon"
              aria-label="리모컨 숨기기"
              title="리모컨 숨기기"
              onClick={() => setFolded(true)}
            >
              <PanelRightClose />
            </button>
          )}
        </form>

        {isMobile && !sheetOpen && (
          <div className="sing-tabs" role="group" aria-label="목록 보기">
            <button
              type="button"
              aria-pressed={mobileTab === 'songs'}
              onClick={() => setMobileTab('songs')}
            >
              곡 목록
            </button>
            <button
              type="button"
              aria-pressed={mobileTab === 'lyrics'}
              onClick={() => setMobileTab('lyrics')}
            >
              가사
            </button>
          </div>
        )}

        {showLyrics ? (
          <LyricsList
            project={project}
            currentTime={lyricTime}
            isPlaying={isPlaying}
            onSeek={(time) => onSeek(time - lyricOffset)}
            onToggleStyleFlag={onToggleStyleFlag}
          />
        ) : (
          <SongFinder
            query={query}
            submitNonce={submitNonce}
            libraryVersion={libraryVersion}
            currentVideoId={hasSong ? project.youtubeVideoId : undefined}
            session={session}
            onPicked={closeSearch}
          />
        )}

        <div className="sing-deck">
          <div className="sing-now">
            <b>{hasSong ? project.title : '고른 곡 없음'}</b>
            <span>{hasSong ? project.artist : ''}</span>
            {isMobile && hasSong && youtubeTrack && (
              <button type="button" className="sing-link" onClick={youtubeTrack.onTryAnother}>
                다른 영상
              </button>
            )}
          </div>
          <div className="sing-keys">
            <button type="button" disabled={!hasSong} onClick={onRestart}>
              <RotateCcw />
              처음
            </button>
            <button type="button" className="sing-play" disabled={!hasSong} onClick={onTogglePlay}>
              {isPlaying ? <Pause /> : <Play />}
              {isPlaying ? '정지' : '재생'}
            </button>
            <button type="button" disabled={!nextSong} onClick={session.playNext}>
              <SkipForward />
              다음
            </button>
          </div>
          <div className="sing-tracks" role="group" aria-label="음원">
            {TRACKS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={hasSong && track === id}
                disabled={!hasSong || !available[id]}
                onClick={() => onChangeTrack(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="sing-steps">
            {showKey && (
              <Stepper
                label="키"
                value={keyLocked || keyShift === 0 ? '원키' : signed(keyShift, 0)}
                downLabel="키 내리기"
                upLabel="키 올리기"
                disabled={keyLocked}
                onStep={onStepKey}
              />
            )}
            <Stepper
              label="빠르기"
              value={`${Number(playbackRate.toFixed(2))}배`}
              downLabel="느리게"
              upLabel="빠르게"
              disabled={!hasSong}
              onStep={onStepTempo}
            />
            <Stepper
              label="가사 싱크"
              value={`${signed(lyricOffset, 1)}초`}
              downLabel="가사를 늦게"
              upLabel="가사를 빠르게"
              disabled={!hasSong}
              onStep={onStepSync}
            />
          </div>
          {audioError ? (
            <p className="sing-hint sing-inline sing-error" role="alert">
              {audioError}
              <button
                type="button"
                className="sing-icon"
                aria-label="오류 닫기"
                onClick={onClearAudioError}
              >
                <X />
              </button>
            </p>
          ) : audioProcessing ? (
            <p className="sing-hint sing-inline" role="status">
              <Loader2 className="animate-spin" />
              키와 싱크를 바꾸는 중입니다.
            </p>
          ) : youtubeTrack?.status === 'searching' ? (
            <p className="sing-hint sing-inline" role="status">
              <Loader2 className="animate-spin" />
              다른 영상을 찾는 중입니다.
            </p>
          ) : youtubeTrack?.status === 'failed' ? (
            <p className="sing-hint sing-inline" role="alert">
              이 영상은 여기서 재생할 수 없습니다.
              <a className="sing-link" href={youtubeTrack.sourceUrl} target="_blank" rel="noreferrer">
                YouTube에서 열기
              </a>
            </p>
          ) : (
            <>
              {keyHint()}
              {!isMobile && hasSong && youtubeTrack && (
                <p className="sing-hint sing-inline">
                  <span title={youtubeTrack.alternateTitle}>
                    {youtubeTrack.alternateTitle
                      ? `대체 영상 ${youtubeTrack.alternateTitle}`
                      : '영상이 마음에 안 들면 바꿀 수 있습니다.'}
                  </span>
                  <button type="button" className="sing-link" onClick={youtubeTrack.onTryAnother}>
                    다른 영상
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
