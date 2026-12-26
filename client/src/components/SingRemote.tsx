import { useEffect, useRef, type ReactNode } from 'react';
import {
  FastForward,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  X,
} from 'lucide-react';
import type { KaraokeProject } from '@shared/types';
import type { SingSession } from '../hooks/useSingSession';
import type { SingTrack } from '../services/singList';
import { SongFinder } from './SongFinder';
import type { YoutubeTrackControls } from './StagePreview';

export type RemoteMode = 'find' | 'queue' | 'tune';

// "노래방" alone is the name of this whole screen.
const TRACKS: Array<[SingTrack, string]> = [
  ['original', '원곡'],
  ['mr', 'MR'],
  ['karaoke', '노래방 반주'],
];
const HOLD_DELAY_MS = 400;
const HOLD_REPEAT_MS = 90;

function signed(value: number, digits: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function Stepper({
  label,
  note,
  value,
  downLabel,
  upLabel,
  disabled,
  onStep,
}: {
  label: string;
  note: ReactNode;
  value: string;
  downLabel: string;
  upLabel: string;
  disabled: boolean;
  onStep: (direction: 1 | -1) => void;
}) {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const timerRef = useRef(0);
  const heldRef = useRef(false);

  const release = () => window.clearTimeout(timerRef.current);
  const cancelHold = () => {
    release();
    heldRef.current = false;
  };
  const hold = (direction: 1 | -1) => {
    heldRef.current = false;
    const repeat = () => {
      heldRef.current = true;
      onStepRef.current(direction);
      timerRef.current = window.setTimeout(repeat, HOLD_REPEAT_MS);
    };
    release();
    timerRef.current = window.setTimeout(repeat, HOLD_DELAY_MS);
  };
  // A disabled button never fires pointerup, so stop repeating when the control locks.
  useEffect(() => cancelHold, [disabled]);

  const button = (direction: 1 | -1, text: string) => (
    <button
      type="button"
      aria-label={text}
      title={text}
      disabled={disabled}
      onClick={() => {
        if (heldRef.current) {
          heldRef.current = false;
          return;
        }
        onStep(direction);
      }}
      onPointerDown={(e) => {
        if (e.button === 0) hold(direction);
      }}
      onPointerUp={release}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
    >
      {direction > 0 ? <Plus /> : <Minus />}
    </button>
  );

  return (
    <div className="sing-step" data-off={disabled || undefined}>
      <div>
        <b>{label}</b>
        <small>{note}</small>
      </div>
      <div className="sing-rocker">
        {button(-1, downLabel)}
        <output>{value}</output>
        {button(1, upLabel)}
      </div>
    </div>
  );
}


interface SingRemoteProps {
  open: boolean;
  mode: RemoteMode;
  onChangeMode: (mode: RemoteMode) => void;
  onClose: () => void;
  query: string;
  onChangeQuery: (query: string) => void;
  submitNonce: number;
  onSubmitQuery: () => void;
  onPicked: () => void;
  isMobile: boolean;
  hasSong: boolean;
  project: KaraokeProject;
  lyricOffset: number;
  isPlaying: boolean;
  playbackRate: number;
  session: SingSession;
  libraryVersion: number;
  track: SingTrack;
  hasLocalAudio: boolean;
  workerConnected: boolean;
  youtubeTrack: YoutubeTrackControls | null;
  trackAttachStatus: string;
  onAttachTracks?: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  // Absent when there is no long gap to skip.
  onJump?: () => void;
  onChangeTrack: (track: SingTrack) => void;
  onStepKey: (direction: 1 | -1) => void;
  onStepTempo: (direction: 1 | -1) => void;
  onStepSync: (direction: 1 | -1) => void;
}

export function SingRemote({
  open,
  mode,
  onChangeMode,
  onClose,
  query,
  onChangeQuery,
  submitNonce,
  onSubmitQuery,
  onPicked,
  isMobile,
  hasSong,
  project,
  lyricOffset,
  isPlaying,
  playbackRate,
  session,
  libraryVersion,
  track,
  hasLocalAudio,
  workerConnected,
  youtubeTrack,
  trackAttachStatus,
  onAttachTracks,
  onTogglePlay,
  onRestart,
  onJump,
  onChangeTrack,
  onStepKey,
  onStepTempo,
  onStepSync,
}: SingRemoteProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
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
  const keyText = keyLocked || keyShift === 0 ? '원키' : signed(keyShift, 0);
  const tempoText = `${Number(playbackRate.toFixed(2))}배`;
  const loading = session.loadingSong;
  const settings = [
    TRACKS.find(([id]) => id === track)?.[1],
    showKey && (keyText === '원키' ? keyText : `키 ${keyText}`),
    tempoText,
  ].filter(Boolean);

  const keyNote = (): ReactNode => {
    if (!hasSong || !keyLocked) return '반음씩 바뀝니다';
    if (track === 'original') return '원곡은 바꿀 수 없습니다';
    if (!workerConnected) return '로컬 워커가 필요합니다';
    if (trackAttachStatus) return trackAttachStatus;
    return (
      onAttachTracks && (
        <button type="button" className="sing-link" onClick={onAttachTracks}>
          음원 연결하고 바꾸기
        </button>
      )
    );
  };

  return (
    <section
      className="sing-remote"
      aria-label="리모컨"
      data-mode={mode}
      hidden={!open}
    >
      <div className="sing-lcd">
        <b>{loading ? loading.title : hasSong ? project.title : '노래를 골라 주세요'}</b>
        <p>
          {loading
            ? '영상과 가사를 찾고 있습니다'
            : hasSong
            ? project.artist
            : '찾아서 시작을 누르면 바로 나옵니다'}
        </p>
        {hasSong && !loading && <p className="sing-lcd-set">{settings.join(' · ')}</p>}
        <button type="button" aria-label="리모컨 닫기" title="닫기 (Esc)" onClick={onClose}>
          <X />
        </button>
      </div>

      <div className="sing-modes" role="group" aria-label="리모컨 화면">
        {(
          [
            ['find', '노래 찾기'],
            ['queue', session.queue.length > 0 ? `예약 ${session.queue.length}` : '예약'],
            ['tune', '조절'],
          ] as Array<[RemoteMode, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => onChangeMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="sing-face">
        {mode === 'find' && (
          <form
            className="sing-find"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitQuery();
            }}
          >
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
              onChange={(e) => onChangeQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="sing-icon"
                aria-label="검색어 지우기"
                onClick={() => {
                  onChangeQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X />
              </button>
            )}
          </form>
        )}
        {/* Stays mounted so that search results survive switching screens and closing the remote. */}
        <div className="sing-face-body" hidden={mode === 'tune'}>
          <SongFinder
            view={mode === 'queue' ? 'queue' : 'find'}
            query={query}
            submitNonce={submitNonce}
            libraryVersion={libraryVersion}
            currentVideoId={hasSong ? project.youtubeVideoId : undefined}
            session={session}
            onPicked={onPicked}
            onFind={() => onChangeMode('find')}
          />
        </div>
        {mode === 'tune' && (
          <div className="sing-tune">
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
            {showKey && (
              <Stepper
                label="키"
                note={keyNote()}
                value={keyText}
                downLabel="키 내리기"
                upLabel="키 올리기"
                disabled={keyLocked}
                onStep={onStepKey}
              />
            )}
            <Stepper
              label="빠르기"
              note="노래가 느려지거나 빨라집니다"
              value={tempoText}
              downLabel="느리게"
              upLabel="빠르게"
              disabled={!hasSong}
              onStep={onStepTempo}
            />
            <Stepper
              label="가사 싱크"
              note="가사가 늦으면 + 를 누르세요"
              value={`${signed(lyricOffset, 1)}초`}
              downLabel="가사를 늦게"
              upLabel="가사를 빠르게"
              disabled={!hasSong}
              onStep={onStepSync}
            />
            {hasSong && youtubeTrack && (
              <div className="sing-other">
                <span title={youtubeTrack.alternateTitle}>
                  {youtubeTrack.alternateTitle
                    ? `대체 영상: ${youtubeTrack.alternateTitle}`
                    : '영상이 안 맞나요?'}
                </span>
                <button type="button" className="sing-link" onClick={youtubeTrack.onTryAnother}>
                  다른 영상 찾기
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sing-keys">
        <button type="button" disabled={!hasSong} onClick={onRestart}>
          <RotateCcw />
          처음부터
        </button>
        <button
          type="button"
          disabled={!onJump}
          title="다음 가사 직전으로 넘어갑니다"
          onClick={onJump}
        >
          <FastForward />
          간주 점프
        </button>
        <button type="button" className="sing-play" disabled={!hasSong} onClick={onTogglePlay}>
          {isPlaying ? <Pause /> : <Play />}
          {isPlaying ? '멈춤' : '재생'}
        </button>
        <button type="button" disabled={session.queue.length === 0} onClick={session.playNext}>
          <SkipForward />
          다음 곡
        </button>
      </div>
    </section>
  );
}
