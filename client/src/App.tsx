import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  createDefaultProject,
  normalizeAudioPlayMode,
  type AudioPlayMode,
  type KaraokeProject,
  type LibrarySongSummary,
  type LyricLine,
  type SpectrumData,
  type WorkerHealthResponse,
} from '@shared/types';
import {
  alignLyricsWithAiProgress,
  autoSyncMrApi,
  convertJapaneseLyricsWithMeta,
  fetchDemoProject,
  importYoutubeWithProgress,
  prepareProcessedAudioApi,
  searchLyricsOnline,
  searchYoutubeTracksApi,
  translateLyricsSmart,
  type YoutubeImportResult,
  type YoutubeSearchCandidate,
} from './api';
import { ExportModal } from './components/ExportModal';
import { LyricInspector } from './components/LyricInspector';
import { LyricsInputModal } from './components/LyricsInputModal';
import {
  OnboardingTour,
  TOUR_STORAGE_KEY,
} from './components/OnboardingTour';
import { PublishButton } from './components/PublishButton';
import {
  SettingsModal,
  type UiFontSizeMode,
  type UiThemeMode,
} from './components/SettingsModal';
import { SingView } from './components/SingView';
import { StagePreview, type YoutubeTrackControls } from './components/StagePreview';
import { StylePanel, type StylePreview } from './components/StylePanel';
import { SongLibraryModal } from './components/SongLibraryModal';
import { Timeline } from './components/Timeline';
import { TopBar, type UiMode } from './components/TopBar';
import { WorkerStatusModal } from './components/WorkerStatusModal';
import type { WebSongPick } from './components/YoutubeSongSearchPanel';
import { useSingSession } from './hooks/useSingSession';
import { setLineTime, sortLines } from './services/lyricEdit';
import { diffFromPublished, NO_DIFF, type PublishedSong } from './services/publishDiff';
import type { RenderResources } from './engine/karaokeRenderer';
import { analyzeAudioSpectrum } from './engine/spectrumAnalyzer';
import { isUnplayableVideoError, YoutubeFallbackController } from './engine/youtubeIframeAudio';
import {
  getLibraryRevisionDetail,
  getLibrarySongDetail,
  getPublishedSong,
  listLibrarySongs,
  lookupSongAnalysis,
  publishSongAnalysis,
  type PublishSongOptions,
  type PublishSongResult,
} from './services/communityDb';
import {
  isLocalMediaId,
  loadLatestLocalProject,
  loadLocalMediaUrl,
  loadLocalProject,
  pruneLocalStore,
  saveLocalProject,
  type StoredProject,
} from './services/projectStore';
import {
  loadSingSync,
  loadSingTrack,
  saveSingSync,
  saveSingTrack,
  type SingSong,
  type SingTrack,
} from './services/singList';
import { isVideoFileName, newSongSettings } from './services/styles';
import {
  findYoutubeAlternates,
  loadYoutubeAlternates,
  saveYoutubeAlternates,
  type YoutubeSlot,
} from './services/youtubeAlternates';
import { isWorkerOnline, probeWorkerHealth, workerUrl } from './workerClient';

const UI_THEME_KEY = 'utakana_ui_theme_v1';
const UI_FONT_SIZE_KEY = 'utakana_ui_font_size_v1';
const UI_MODE_KEY = 'lyriko_ui_mode_v1';
const YOUTUBE_RATES = [0.5, 0.75, 1, 1.25, 1.5];
const FRAME_STEP_FPS = 30;
const FRAME_STEP_SEC = 1 / FRAME_STEP_FPS;
const SCRUB_BLIP_SEC = 0.068;
const MAX_UNDO_HISTORY = 40;
const AUTOSAVE_DELAY_MS = 800;
const DEMO_PROJECT_ID = 'demo_tobu_toki';

function newProjectId(): string {
  return `proj_${Date.now().toString(36)}`;
}

function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

interface OpenSongOptions {
  revId?: string;
  track?: SingTrack;
  isCurrent?: () => boolean;
}

function availableTrack(
  song: Pick<KaraokeProject, 'mrYoutubeId' | 'karaokeYoutubeId'>,
  wanted?: SingTrack
): SingTrack {
  if (wanted === 'mr' && song.mrYoutubeId) return 'mr';
  if (wanted === 'karaoke' && song.karaokeYoutubeId) return 'karaoke';
  return 'original';
}

async function findWebSong(song: SingSong): Promise<WebSongPick> {
  const res = await searchYoutubeTracksApi(`${song.title} ${song.artist}`, {
    title: song.title,
    artist: song.artist,
    duration: song.duration,
  });
  const { original, mr, karaoke } = res.recommended;
  if (!original) throw new Error('재생할 영상을 찾지 못했습니다.');
  return {
    original,
    mr,
    karaoke,
    resolvedSong: res.resolvedSong,
  };
}

function clampOffset(offsetSec: number): number {
  return Number(Math.max(-45, Math.min(45, Number(offsetSec) || 0)).toFixed(3));
}

function loadAudioElementSource(
  el: HTMLAudioElement,
  url: string,
  vol: number,
  rate: number,
  seekToSec?: number
): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    let loadTimer: number | undefined;
    let seekTimer: number | undefined;

    const cleanup = () => {
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('error', finish);
      el.removeEventListener('seeked', finish);
      if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      if (seekTimer !== undefined) window.clearTimeout(seekTimer);
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onCanPlay = () => {
      el.removeEventListener('canplay', onCanPlay);
      if (loadTimer !== undefined) {
        window.clearTimeout(loadTimer);
        loadTimer = undefined;
      }
      if (seekToSec !== undefined && Number.isFinite(seekToSec) && seekToSec > 0.02) {
        const clamped = Math.min(
          seekToSec,
          Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.05) : seekToSec
        );
        if (Math.abs(el.currentTime - clamped) > 0.015) {
          el.addEventListener('seeked', finish, { once: true });
          seekTimer = window.setTimeout(finish, 700);
          el.currentTime = clamped;
          return;
        }
      }
      finish();
    };

    el.addEventListener('canplay', onCanPlay, { once: true });
    el.addEventListener('error', finish, { once: true });
    loadTimer = window.setTimeout(onCanPlay, 3500);
    el.src = url;
    el.muted = false;
    el.volume = vol;
    el.playbackRate = rate;
    el.load();
  });
}

function clearAudioElementSource(el: HTMLAudioElement | null): void {
  if (!el) return;
  el.pause();
  el.removeAttribute('src');
  el.load();
}

export default function App() {
  const [project, setProject] = useState<KaraokeProject>(() => {
    const initial = createDefaultProject();
    return { ...initial, settings: newSongSettings(initial.settings) };
  });
  const [stylePreview, setStylePreview] = useState<StylePreview | null>(null);
  const [currentTime, setCurrentTime] = useState(11.6);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(0.25);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [followPlayback, setFollowPlayback] = useState(true);

  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [spectrum, setSpectrum] = useState<SpectrumData | undefined>(undefined);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [bgVideo, setBgVideo] = useState<HTMLVideoElement | null>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [workerOpen, setWorkerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uiTheme, setUiTheme] = useState<UiThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem(UI_THEME_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [uiFontSize, setUiFontSize] = useState<UiFontSizeMode>(() => {
    try {
      const saved = window.localStorage.getItem(UI_FONT_SIZE_KEY);
      if (saved === 'normal' || saved === 'xlarge') return saved;
      return 'large';
    } catch {
      return 'large';
    }
  });
  const [uiMode, setUiMode] = useState<UiMode>(() => {
    try {
      return window.localStorage.getItem(UI_MODE_KEY) === 'edit' ? 'edit' : 'sing';
    } catch {
      return 'sing';
    }
  });
  const [singSync, setSingSync] = useState(loadSingSync);
  const [autoplayNonce, setAutoplayNonce] = useState(0);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [lyricsInputOpen, setLyricsInputOpen] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [saveState, setSaveState] = useState<'none' | 'saving' | 'saved' | 'error'>('none');
  const [trackAttachStatus, setTrackAttachStatus] = useState('');
  const [ytAlternates, setYtAlternates] = useState(loadYoutubeAlternates);
  const [ytBlocked, setYtBlocked] = useState<{
    sourceId: string;
    status: 'searching' | 'failed';
  } | null>(null);
  const [libraryHubTab, setLibraryHubTab] = useState<'search' | 'library'>('library');
  const [libraryInitialPublish, setLibraryInitialPublish] = useState(false);
  const [libraryInitialQuery, setLibraryInitialQuery] = useState('');
  const [librarySearchNonce, setLibrarySearchNonce] = useState(0);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [publishOpen, setPublishOpen] = useState(false);
  const [published, setPublished] = useState<PublishedSong | null>(null);
  const [libraryLoadingId, setLibraryLoadingId] = useState<string | null>(null);
  const [libraryLoadStatus, setLibraryLoadStatus] = useState('');
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(max-width: 1023px)').matches;
  });
  const [ytDirectTapNeeded, setYtDirectTapNeeded] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => {
    try {
      if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023px)').matches) {
        return false;
      }
      return window.localStorage.getItem(TOUR_STORAGE_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [workerHealth, setWorkerHealth] = useState<WorkerHealthResponse | null>(null);
  const [workerChecking, setWorkerChecking] = useState(true);

  const [audioError, setAudioError] = useState('');
  const [audioProcessing, setAudioProcessing] = useState(false);
  const [aiAligning, setAiAligning] = useState(false);
  const [aiAlignStatus, setAiAlignStatus] = useState('');
  const [mrSyncing, setMrSyncing] = useState(false);
  const [mrSyncStatus, setMrSyncStatus] = useState('');
  const [mrSyncMonitorOriginal, setMrSyncMonitorOriginal] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    canUndoAction?: boolean;
  } | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const projectRef = useRef<KaraokeProject>(project);
  const lastFrameTsRef = useRef<number>(0);
  const resolvedAudioSpecRef = useRef<string>('');
  const currentTimeRef = useRef<number>(currentTime);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const playbackRateRef = useRef<number>(playbackRate);
  const volumeRef = useRef<number>(volume);
  const keyShiftRef = useRef<number>(0);
  const prevEffectiveModeRef = useRef<'original' | 'mr' | 'karaoke'>('original');
  const scrubCtxRef = useRef<AudioContext | null>(null);
  const scrubSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const scrubGainRef = useRef<GainNode | null>(null);
  const scrubTimerRef = useRef<number | null>(null);
  const undoStackRef = useRef<KaraokeProject[]>([]);
  const redoStackRef = useRef<KaraokeProject[]>([]);
  const lastHistoryPushRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const ytControllerRef = useRef<YoutubeFallbackController | null>(null);
  const ytLoadedVideoIdRef = useRef<string>('');
  const ytUnplayableRef = useRef(new Set<string>());
  const ytCandidatesRef = useRef(new Map<string, YoutubeSearchCandidate[]>());
  const ytSearchingIdRef = useRef('');
  const attachTokenRef = useRef(0);
  const onSongEndedRef = useRef<() => void>(() => {});
  const workerWasOnlineRef = useRef(false);
  const initialProbeRef = useRef<Promise<void> | null>(null);
  // Only songs the user has worked on are saved; songs merely opened to listen are not.
  const dirtyProjectIdRef = useRef('');
  const singOnlyIdRef = useRef('');
  const pendingSaveRef = useRef<KaraokeProject | null>(null);

  const singMode = isMobile || uiMode === 'sing';
  const singModeRef = useRef(singMode);
  singModeRef.current = singMode;
  const audioMode = normalizeAudioPlayMode(project.audioMode);
  const keyShift = Math.max(-6, Math.min(6, Math.round(project.keyShift ?? 0)));
  const mrSyncOffset = Math.max(-45, Math.min(45, Number(project.mrSyncOffset ?? 0)));
  const karaokeSyncOffset = Math.max(
    -45,
    Math.min(45, Number(project.karaokeSyncOffset ?? 0))
  );

  projectRef.current = project;
  currentTimeRef.current = currentTime;
  isPlayingRef.current = isPlaying;
  playbackRateRef.current = playbackRate;
  volumeRef.current = volume;
  keyShiftRef.current = keyShift;

  const showToast = useCallback(
    (
      message: string,
      opts?: { canUndoAction?: boolean; durationMs?: number }
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ message, canUndoAction: opts?.canUndoAction });
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setToast(null);
      }, opts?.durationMs ?? 2400);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const clearHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastHistoryPushRef.current = 0;
  }, []);

  const markDirty = useCallback(() => {
    singOnlyIdRef.current = '';
    dirtyProjectIdRef.current = projectRef.current.id;
  }, []);

  const flushSave = useCallback(() => {
    const target = pendingSaveRef.current;
    if (!target) return;
    pendingSaveRef.current = null;
    saveLocalProject({ ...target, singOnly: singOnlyIdRef.current === target.id }).then(
      () => {
        if (dirtyProjectIdRef.current === target.id && !pendingSaveRef.current) {
          setSaveState('saved');
        }
      },
      () => setSaveState('error')
    );
  }, []);

  useEffect(() => {
    if (dirtyProjectIdRef.current !== project.id) {
      setSaveState('none');
      return;
    }
    setSaveState('saving');
    pendingSaveRef.current = project;
    const timer = window.setTimeout(flushSave, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [project, flushSave]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushSave();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushSave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushSave);
    };
  }, [flushSave]);

  const updateProjectWithHistory: React.Dispatch<
    React.SetStateAction<KaraokeProject>
  > = useCallback((action) => {
    const prev = projectRef.current;
    const updated = typeof action === 'function' ? action(prev) : action;
    if (updated === prev) return;
    const next =
      updated.id === DEMO_PROJECT_ID ? { ...updated, id: newProjectId() } : updated;
    dirtyProjectIdRef.current = next.id;
    singOnlyIdRef.current = '';
    const now = Date.now();
    const shouldCoalesce =
      undoStackRef.current.length > 0 && now - lastHistoryPushRef.current < 450;
    if (!shouldCoalesce) {
      undoStackRef.current = [
        ...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
        prev,
      ];
    }
    lastHistoryPushRef.current = now;
    redoStackRef.current = [];
    projectRef.current = next;
    setProject(next);
  }, []);

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    const cur = projectRef.current;
    redoStackRef.current = [
      ...redoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
      cur,
    ];
    lastHistoryPushRef.current = 0;
    projectRef.current = prev;
    setProject(prev);
    showToast('실행 취소됨', { durationMs: 1800 });
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    const cur = projectRef.current;
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
      cur,
    ];
    lastHistoryPushRef.current = 0;
    projectRef.current = next;
    setProject(next);
    showToast('다시 실행됨', { durationMs: 1800 });
  }, [showToast]);

  const refreshWorkerHealth = useCallback(
    async (background = false) => {
      if (!background) setWorkerChecking(true);
      const res = await probeWorkerHealth(3000);
      setWorkerHealth(res);
      if (background && res && !workerWasOnlineRef.current) {
        showToast('로컬 워커가 연결되었습니다');
      }
      workerWasOnlineRef.current = Boolean(res);
      if (!background) setWorkerChecking(false);
    },
    [showToast]
  );

  const firstWorkerProbe = useCallback(() => {
    initialProbeRef.current ??= refreshWorkerHealth();
    return initialProbeRef.current;
  }, [refreshWorkerHealth]);

  useEffect(() => {
    void firstWorkerProbe();
    // Starting the worker happens in another window, so coming back here is when to look again.
    const onFocus = () => void refreshWorkerHealth(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [firstWorkerProbe, refreshWorkerHealth]);

  const workerConnected = Boolean(workerHealth?.ok);
  useEffect(() => {
    if (!workerOpen || workerConnected) return;
    const timer = window.setInterval(() => void refreshWorkerHealth(true), 4000);
    return () => window.clearInterval(timer);
  }, [workerOpen, workerConnected, refreshWorkerHealth]);

  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme;
    try {
      window.localStorage.setItem(UI_THEME_KEY, uiTheme);
    } catch {
      // ignore storage failure
    }
  }, [uiTheme]);

  useEffect(() => {
    document.documentElement.dataset.fontSize = uiFontSize;
    try {
      window.localStorage.setItem(UI_FONT_SIZE_KEY, uiFontSize);
    } catch {
      // ignore storage failure
    }
  }, [uiFontSize]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  const openSongSearchModal = useCallback(
    (initialQuery?: string) => {
      setLibraryHubTab('search');
      setLibraryInitialPublish(false);
      if (initialQuery?.trim()) {
        setLibraryInitialQuery(initialQuery.trim());
        setLibrarySearchNonce((n) => n + 1);
      } else {
        setLibraryInitialQuery('');
      }
      setLibraryModalOpen(true);
    },
    []
  );

  // Load demo project on initial mount so the user sees live karaoke styling immediately
  const loadDemo = useCallback(async () => {
    try {
      const demo = await fetchDemoProject();
      resolvedAudioSpecRef.current = '';
      setMrSyncMonitorOriginal(false);
      setMrSyncStatus('');
      setProject(demo);
      setAudioBuffer(null);
      setSpectrum(undefined);
      setAudioError('');
      setSelectedLineId(demo.lines[1]?.id ?? demo.lines[0]?.id ?? null);
      setIsPlaying(false);
      setCurrentTime(12.8); // Right in the middle of line 2 with line 3 preview visible!
      clearAudioElementSource(audioElRef.current);
    } catch {
      // On static hosts without a local worker, load the top starter library song cleanly
      try {
        const list = await listLibrarySongs({ sort: 'recommended', limit: 1 });
        const first = list.items[0];
        const detail = first ? await getLibrarySongDetail(first.youtubeVideoId) : null;
        if (detail && Array.isArray(detail.lines) && detail.lines.length > 0) {
          const sampleLine = detail.lines[1] ?? detail.lines[0];
          const sampleTime = sampleLine
            ? Number(
                (
                  sampleLine.startTime +
                  (sampleLine.endTime - sampleLine.startTime) * 0.45
                ).toFixed(2)
              )
            : 0;
          const nextProject = createDefaultProject();
          resolvedAudioSpecRef.current = '';
          ytLoadedVideoIdRef.current = '';
          setMrSyncMonitorOriginal(false);
          setMrSyncStatus('');
          setProject({
            ...nextProject,
            title: detail.title,
            artist: detail.artist,
            duration: Number(detail.duration) || 240,
            youtubeVideoId: detail.youtubeVideoId,
            mrYoutubeId: detail.mrYoutubeId,
            mrSyncOffset: Number(detail.mrSyncOffset ?? 0),
            karaokeYoutubeId: detail.karaokeYoutubeId,
            karaokeSyncOffset: Number(detail.karaokeSyncOffset ?? 0),
            audioMode: 'original',
            keyShift: 0,
            syncOffset: 0,
            lines: detail.lines,
            settings: {
              ...nextProject.settings,
              albumArtUrl:
                detail.artworkUrl ||
                `https://i.ytimg.com/vi/${detail.youtubeVideoId}/hqdefault.jpg`,
            },
          });
          setAudioBuffer(null);
          setSpectrum(undefined);
          setAudioError('');
          setSelectedLineId(sampleLine?.id ?? detail.lines[0]?.id ?? null);
          setIsPlaying(false);
          setCurrentTime(sampleTime);
          clearAudioElementSource(audioElRef.current);
        }
      } catch {
        // ignore offline fallback failure
      }
    }
  }, []);

  // Decode audio file into AudioBuffer + precompute 60fps spectrum
  const decodeAndAnalyzeAudio = useCallback(async (
    url: string,
    isCurrent: () => boolean = () => true
  ) => {
    try {
      const res = await fetch(url);
      const arrBuf = await res.arrayBuffer();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arrBuf);
      await ctx.close().catch(() => {});
      if (!isCurrent()) return;

      setAudioBuffer(decoded);
      setProject((prev) => ({
        ...prev,
        duration: Number(decoded.duration.toFixed(2)),
      }));
      const spec = await analyzeAudioSpectrum(decoded, 60, 64);
      if (isCurrent()) setSpectrum(spec);
    } catch (err) {
      console.error('Audio decode error:', err);
    }
  }, []);

  const handleAudioLoaded = useCallback(
    async (
      fileId: string,
      originalName: string,
      url: string,
      opts?: {
        youtubeVideoId?: string;
        initialKeyShift?: number;
        preserveTrackOffsets?: boolean;
      }
    ) => {
      const nextKeyShift =
        typeof opts?.initialKeyShift === 'number' && Number.isFinite(opts.initialKeyShift)
          ? Math.max(-6, Math.min(6, Math.round(opts.initialKeyShift)))
          : 0;
      keyShiftRef.current = nextKeyShift;
      setIsPlaying(false);
      setCurrentTime(0);
      setAudioError('');
      setMrSyncMonitorOriginal(false);
      setMrSyncStatus('');
      resolvedAudioSpecRef.current = `orig|${fileId}|k0`;
      prevEffectiveModeRef.current = 'original';
      setProject((prev) => {
        const keepTrackSlots =
          Boolean(opts?.preserveTrackOffsets) || prev.audioFileId === fileId;
        return {
          ...prev,
          id: prev.id === DEMO_PROJECT_ID ? newProjectId() : prev.id,
          audioFileId: fileId,
          audioFileName: originalName,
          youtubeVideoId:
            opts?.youtubeVideoId ??
            (prev.audioFileId !== fileId ? undefined : prev.youtubeVideoId),
          mrAudioFileId: keepTrackSlots ? prev.mrAudioFileId : undefined,
          mrAudioFileName: keepTrackSlots ? prev.mrAudioFileName : undefined,
          mrYoutubeId: keepTrackSlots ? prev.mrYoutubeId : undefined,
          mrSyncOffset: keepTrackSlots ? (prev.mrSyncOffset ?? 0) : 0,
          karaokeAudioFileId: keepTrackSlots ? prev.karaokeAudioFileId : undefined,
          karaokeAudioFileName: keepTrackSlots ? prev.karaokeAudioFileName : undefined,
          karaokeYoutubeId: keepTrackSlots ? prev.karaokeYoutubeId : undefined,
          karaokeSyncOffset: keepTrackSlots ? (prev.karaokeSyncOffset ?? 0) : 0,
          vocalFileId: undefined,
          vocalFileName: undefined,
          pitchNotes: prev.audioFileId !== fileId ? [] : prev.pitchNotes,
          audioMode: 'original',
          keyShift: nextKeyShift,
        };
      });
      let playUrl = url;
      try {
        const prepared = await prepareProcessedAudioApi({
          audioFileId: fileId,
          mode: 'original',
          keyShift: 0,
        });
        playUrl = prepared.url;
      } catch {
        // fallback to raw media URL
      }
      if (audioElRef.current) {
        await loadAudioElementSource(audioElRef.current, playUrl, volume, playbackRate, 0);
      }
      await decodeAndAnalyzeAudio(playUrl);
    },
    [decodeAndAnalyzeAudio, playbackRate, volume]
  );

  const runAutoSyncMr = useCallback(
    async (
      targetSlot: 'mr' | 'karaoke' = 'mr',
      overrideAudioId?: string,
      overrideTargetId?: string,
      overrideKeyShift?: number
    ) => {
      const targetAudioId = overrideAudioId ?? project.audioFileId;
      const targetTrackId =
        overrideTargetId ??
        (targetSlot === 'karaoke' ? project.karaokeAudioFileId : project.mrAudioFileId);
      if (!targetAudioId || !targetTrackId) return;

      const label = targetSlot === 'karaoke' ? '노래방' : 'MR';
      setMrSyncing(true);
      setMrSyncStatus(`원곡과 ${label}의 싱크를 맞추는 중`);
      setAudioError('');
      try {
        const res = await autoSyncMrApi(targetAudioId, targetTrackId);
        const cleanOffset = Number(res.offsetSec.toFixed(3));
        setProject((prev) => {
          const currentSlotId =
            targetSlot === 'karaoke' ? prev.karaokeAudioFileId : prev.mrAudioFileId;
          if (prev.audioFileId !== targetAudioId || currentSlotId !== targetTrackId) {
            return prev;
          }
          return targetSlot === 'karaoke'
            ? { ...prev, karaokeSyncOffset: cleanOffset }
            : { ...prev, mrSyncOffset: cleanOffset };
        });

        const effectiveShift =
          typeof overrideKeyShift === 'number' && Number.isFinite(overrideKeyShift)
            ? Math.max(-6, Math.min(6, Math.round(overrideKeyShift)))
            : keyShiftRef.current;
        setMrSyncStatus(`${label} 음원 준비하는 중`);
        const prepareArgs = {
          audioFileId: targetAudioId,
          mrAudioFileId: targetSlot === 'mr' ? targetTrackId : undefined,
          karaokeAudioFileId: targetSlot === 'karaoke' ? targetTrackId : undefined,
          mode: targetSlot,
          keyShift: effectiveShift,
          mrSyncOffset: targetSlot === 'mr' ? cleanOffset : undefined,
          karaokeSyncOffset: targetSlot === 'karaoke' ? cleanOffset : undefined,
        };
        await prepareProcessedAudioApi({ ...prepareArgs, monitorOriginal: false }).catch(
          () => {}
        );
        void prepareProcessedAudioApi({ ...prepareArgs, monitorOriginal: true }).catch(
          () => {}
        );

        const sign = cleanOffset >= 0 ? '+' : '';
        const warnSuffix = res.warning ? ` ${res.warning}` : '';
        setMrSyncStatus(
          `${label} 싱크를 맞췄습니다 (${sign}${cleanOffset.toFixed(2)}초).${warnSuffix}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMrSyncStatus(`싱크를 맞추지 못했습니다: ${msg}`);
        setAudioError(msg);
      } finally {
        setMrSyncing(false);
      }
    },
    [project.audioFileId, project.karaokeAudioFileId, project.mrAudioFileId]
  );

  const handleChangeMrSyncOffset = useCallback((offsetSec: number) => {
    markDirty();
    setProject((prev) => ({ ...prev, mrSyncOffset: clampOffset(offsetSec) }));
  }, [markDirty]);

  const handleChangeKaraokeSyncOffset = useCallback((offsetSec: number) => {
    markDirty();
    setProject((prev) => ({ ...prev, karaokeSyncOffset: clampOffset(offsetSec) }));
  }, [markDirty]);

  const loadSyncedSlotTrack = useCallback(
    async (
      slot: 'mr' | 'karaoke',
      fileId: string,
      originalName: string,
      overrideAudioId?: string,
      overrideKeyShift?: number,
      youtubeVideoId?: string
    ) => {
      setAudioError('');
      setMrSyncStatus('');
      markDirty();
      const baseAudioId = overrideAudioId ?? project.audioFileId;
      const effectiveShift =
        typeof overrideKeyShift === 'number' && Number.isFinite(overrideKeyShift)
          ? Math.max(-6, Math.min(6, Math.round(overrideKeyShift)))
          : keyShiftRef.current;
      if (typeof overrideKeyShift === 'number' && Number.isFinite(overrideKeyShift)) {
        keyShiftRef.current = effectiveShift;
      }
      setProject((prev) => ({
        ...prev,
        ...(slot === 'karaoke'
          ? {
              karaokeAudioFileId: fileId,
              karaokeAudioFileName: originalName,
              karaokeYoutubeId: youtubeVideoId ?? prev.karaokeYoutubeId,
              karaokeSyncOffset: 0,
            }
          : {
              mrAudioFileId: fileId,
              mrAudioFileName: originalName,
              mrYoutubeId: youtubeVideoId ?? prev.mrYoutubeId,
              mrSyncOffset: 0,
            }),
        ...(typeof overrideKeyShift === 'number' && Number.isFinite(overrideKeyShift)
          ? { keyShift: effectiveShift }
          : {}),
        audioMode: overrideAudioId ? prev.audioMode : slot,
      }));
      if (baseAudioId) {
        await runAutoSyncMr(slot, baseAudioId, fileId, effectiveShift);
      } else {
        await prepareProcessedAudioApi({
          mrAudioFileId: slot === 'mr' ? fileId : undefined,
          karaokeAudioFileId: slot === 'karaoke' ? fileId : undefined,
          mode: slot,
          keyShift: effectiveShift,
          mrSyncOffset: 0,
          karaokeSyncOffset: 0,
          monitorOriginal: false,
        }).catch(() => {});
      }
    },
    [markDirty, project.audioFileId, runAutoSyncMr]
  );

  const handleMrAudioLoaded = useCallback(
    (
      fileId: string,
      originalName: string,
      overrideAudioId?: string,
      overrideKeyShift?: number,
      youtubeVideoId?: string
    ) =>
      loadSyncedSlotTrack(
        'mr',
        fileId,
        originalName,
        overrideAudioId,
        overrideKeyShift,
        youtubeVideoId
      ),
    [loadSyncedSlotTrack]
  );

  const handleKaraokeAudioLoaded = useCallback(
    (
      fileId: string,
      originalName: string,
      overrideAudioId?: string,
      overrideKeyShift?: number,
      youtubeVideoId?: string
    ) =>
      loadSyncedSlotTrack(
        'karaoke',
        fileId,
        originalName,
        overrideAudioId,
        overrideKeyShift,
        youtubeVideoId
      ),
    [loadSyncedSlotTrack]
  );

  const loadedBgFileIdRef = useRef('');
  const loadBackgroundMedia = useCallback(
    (kind: 'image' | 'video', url: string) => {
      if (kind === 'image') {
        setBgVideo(null);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => setBgImage(img);
        img.src = url;
      } else {
        setBgImage(null);
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.onloadeddata = () => setBgVideo(vid);
        vid.src = url;
      }
    },
    []
  );

  const handleBackgroundLoaded = useCallback(
    (
      kind: 'image' | 'video',
      fileId: string,
      originalName: string,
      url: string,
      keepBgType?: boolean
    ) => {
      const shouldLinkAudio =
        kind === 'video' &&
        !project.audioFileId &&
        !project.youtubeVideoId &&
        !isLocalMediaId(fileId);
      loadedBgFileIdRef.current = fileId;
      updateProjectWithHistory((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          bgType: keepBgType ? prev.settings.bgType : kind,
          bgFileId: fileId,
          bgFileName: originalName,
        },
      }));
      loadBackgroundMedia(kind, url);
      if (shouldLinkAudio) {
        void handleAudioLoaded(fileId, originalName, url);
      }
    },
    [
      handleAudioLoaded,
      loadBackgroundMedia,
      updateProjectWithHistory,
      project.audioFileId,
      project.youtubeVideoId,
    ]
  );

  // Undo and redo bring back only the file's id, so its picture has to be loaded again.
  useEffect(() => {
    const { bgFileId, bgFileName, bgType } = project.settings;
    if (loadedBgFileIdRef.current === (bgFileId ?? '')) return;
    loadedBgFileIdRef.current = bgFileId ?? '';
    if (!bgFileId) return;
    void (async () => {
      const url = isLocalMediaId(bgFileId)
        ? await loadLocalMediaUrl(bgFileId).catch(() => null)
        : isWorkerOnline()
        ? workerUrl(`/api/media/${bgFileId}`)
        : null;
      if (!url || projectRef.current.settings.bgFileId !== bgFileId) return;
      const isVideo = bgType === 'video' || isVideoFileName(bgFileName);
      loadBackgroundMedia(isVideo ? 'video' : 'image', url);
    })();
  }, [project.settings.bgFileId, loadBackgroundMedia]);

  // Auto-load album cover artwork when no custom background file is uploaded
  useEffect(() => {
    if (project.settings.bgFileId) return;
    if (project.settings.albumArtUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => setBgImage(img);
      img.onerror = () => setBgImage(null);
      img.src = project.settings.albumArtUrl;
    } else {
      setBgImage(null);
    }
  }, [project.settings.albumArtUrl, project.settings.bgFileId]);

  const handleShiftAllLyrics = useCallback((deltaSec: number) => {
    if (!deltaSec || !Number.isFinite(deltaSec)) return;
    updateProjectWithHistory((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        const dur = Math.max(0.1, line.endTime - line.startTime);
        const nextStart = Math.max(0, Number((line.startTime + deltaSec).toFixed(3)));
        const shift = nextStart - line.startTime;
        const nextEnd = Number(
          Math.max(nextStart + dur, line.endTime + shift).toFixed(3)
        );
        return {
          ...line,
          startTime: nextStart,
          endTime: nextEnd,
          segments: line.segments.map((seg) => {
            const sDur = Math.max(0.05, seg.endTime - seg.startTime);
            const sStart = Math.max(
              nextStart,
              Number((seg.startTime + shift).toFixed(3))
            );
            const sEnd = Number(
              Math.max(sStart + sDur, seg.endTime + shift).toFixed(3)
            );
            return {
              ...seg,
              startTime: sStart,
              endTime: sEnd,
            };
          }),
        };
      }),
    }));
  }, [updateProjectWithHistory]);

  // Master playback loop (local audio, YouTube IFrame fallback, OR virtual clock)
  const hasAnyAudioTrack = Boolean(
    project.audioFileId || project.mrAudioFileId || project.karaokeAudioFileId
  );

  const activeYtTarget = useMemo(() => {
    if (hasAnyAudioTrack) return null;
    const resolve = (slot: YoutubeSlot, sourceId: string, offsetSec: number) => {
      const alternate = ytAlternates[sourceId];
      return {
        slot,
        sourceId,
        videoId: alternate?.videoId ?? sourceId,
        offsetSec: alternate?.offsetSec ?? offsetSec,
        alternateTitle: alternate?.title,
      };
    };
    if (audioMode === 'karaoke' && project.karaokeYoutubeId) {
      return resolve('karaoke', project.karaokeYoutubeId, karaokeSyncOffset);
    }
    if ((audioMode === 'mr' || audioMode === 'karaoke') && project.mrYoutubeId) {
      return resolve('mr', project.mrYoutubeId, mrSyncOffset);
    }
    if (project.youtubeVideoId) {
      return resolve('original', project.youtubeVideoId, 0);
    }
    return null;
  }, [
    ytAlternates,
    hasAnyAudioTrack,
    audioMode,
    project.karaokeYoutubeId,
    project.mrYoutubeId,
    project.youtubeVideoId,
    karaokeSyncOffset,
    mrSyncOffset,
  ]);
  const usingYoutubeFallback = Boolean(activeYtTarget);
  const hasSong =
    project.id !== DEMO_PROJECT_ID &&
    Boolean(project.youtubeVideoId || project.lines.length > 0 || hasAnyAudioTrack);
  const activeYtTargetRef = useRef(activeYtTarget);
  activeYtTargetRef.current = activeYtTarget;
  const ytAlternatesRef = useRef(ytAlternates);
  ytAlternatesRef.current = ytAlternates;

  const switchToAlternateVideo = useCallback(async () => {
    const target = activeYtTargetRef.current;
    if (!target) return;
    const { slot, sourceId, videoId } = target;
    if (ytSearchingIdRef.current === sourceId) return;
    let candidates = ytCandidatesRef.current.get(sourceId);
    if (!candidates) {
      const { title, artist, duration } = projectRef.current;
      setYtBlocked({ sourceId, status: 'searching' });
      ytSearchingIdRef.current = sourceId;
      try {
        candidates = await findYoutubeAlternates({
          slot,
          blockedVideoId: sourceId,
          title,
          artist,
          duration,
        });
        ytCandidatesRef.current.set(sourceId, candidates);
      } catch {
        candidates = [];
        if (activeYtTargetRef.current?.sourceId === sourceId) {
          showToast('대체 영상 검색이 응답하지 않습니다. 잠시 후 재생을 다시 눌러 주세요.', {
            durationMs: 6000,
          });
        }
      } finally {
        ytSearchingIdRef.current = '';
      }
    }
    if (activeYtTargetRef.current?.sourceId !== sourceId) return;

    const unplayable = ytUnplayableRef.current;
    const playable = [{ videoId: sourceId, title: '' }, ...candidates].filter(
      (c) => !unplayable.has(c.videoId)
    );
    const next =
      playable[(playable.findIndex((c) => c.videoId === videoId) + 1) % playable.length];
    if (!next && unplayable.has(videoId)) {
      if (
        singModeRef.current &&
        slot !== 'original' &&
        !unplayable.has(projectRef.current.youtubeVideoId ?? videoId)
      ) {
        setYtBlocked(null);
        setProject((prev) => ({ ...prev, audioMode: 'original' }));
        showToast(
          `이 곡의 ${slot === 'mr' ? 'MR' : '노래방'} 영상은 재생할 수 없어 원곡으로 틉니다`,
          { durationMs: 5000 }
        );
        return;
      }
      setYtBlocked({ sourceId, status: 'failed' });
      setIsPlaying(false);
      return;
    }
    setYtBlocked(null);
    if (!next || next.videoId === videoId) {
      showToast('바꿀 수 있는 다른 영상이 없습니다');
      return;
    }
    if (next.videoId === sourceId) {
      const { [sourceId]: _dropped, ...rest } = ytAlternatesRef.current;
      setYtAlternates(rest);
      saveYoutubeAlternates(rest);
      return;
    }
    setYtAlternates((prev) => ({
      ...prev,
      [sourceId]: { videoId: next.videoId, title: next.title, offsetSec: target.offsetSec },
    }));
  }, [showToast]);

  const finishPlayback = useCallback(() => {
    if (!isPlayingRef.current) return;
    isPlayingRef.current = false;
    setIsPlaying(false);
    onSongEndedRef.current();
  }, []);

  const handleYoutubeErrorRef = useRef<(code: number, msg: string) => void>(() => {});
  handleYoutubeErrorRef.current = (code, msg) => {
    if (activeYtTargetRef.current && isUnplayableVideoError(code)) {
      ytUnplayableRef.current.add(ytLoadedVideoIdRef.current);
      void switchToAlternateVideo();
      return;
    }
    setAudioError(msg);
    setIsPlaying(false);
  };

  const handleChangeYoutubeOffset = useCallback(
    (offsetSec: number) => {
      const target = activeYtTargetRef.current;
      if (!target) return;
      const alternate = ytAlternatesRef.current[target.sourceId];
      if (alternate) {
        const next = {
          ...ytAlternatesRef.current,
          [target.sourceId]: { ...alternate, offsetSec: clampOffset(offsetSec) },
        };
        setYtAlternates(next);
        saveYoutubeAlternates(next);
      } else if (target.slot === 'karaoke') {
        handleChangeKaraokeSyncOffset(offsetSec);
      } else if (target.slot === 'mr') {
        handleChangeMrSyncOffset(offsetSec);
      }
    },
    [handleChangeKaraokeSyncOffset, handleChangeMrSyncOffset]
  );

  // Clean up YouTube fallback controller on unmount
  useEffect(() => {
    return () => {
      ytControllerRef.current?.destroy();
      ytControllerRef.current = null;
    };
  }, []);

  // Load / switch YouTube fallback video whenever local audio isn't attached
  useEffect(() => {
    if (!activeYtTarget) {
      ytLoadedVideoIdRef.current = '';
      ytControllerRef.current?.pause();
      return;
    }

    if (!ytControllerRef.current) {
      ytControllerRef.current = new YoutubeFallbackController({
        onStateChange: (state) => {
          if (state === 1) {
            const target = activeYtTargetRef.current;
            if (target?.alternateTitle) {
              saveYoutubeAlternates(ytAlternatesRef.current);
            } else if (target?.slot === 'original') {
              // A pasted link only has the album length; the video may run longer.
              const actual = Math.floor(ytControllerRef.current?.getDuration() ?? 0);
              setProject((prev) =>
                actual > prev.duration + 1 ? { ...prev, duration: actual } : prev
              );
            }
            setYtDirectTapNeeded(false);
            ytControllerRef.current?.setInteractiveMode(false);
          } else if (state === 0) {
            finishPlayback();
          }
        },
        onError: (code, msg) => handleYoutubeErrorRef.current(code, msg),
      });
    }

    if (ytUnplayableRef.current.has(activeYtTarget.videoId)) {
      ytLoadedVideoIdRef.current = '';
      ytControllerRef.current.pause();
      void switchToAlternateVideo();
      return;
    }

    if (ytLoadedVideoIdRef.current !== activeYtTarget.videoId) {
      ytLoadedVideoIdRef.current = activeYtTarget.videoId;
      const startYtSec = Math.max(0, currentTimeRef.current - activeYtTarget.offsetSec);
      const shouldAutoplay =
        isPlayingRef.current &&
        (activeYtTarget.offsetSec <= 0 || currentTimeRef.current >= activeYtTarget.offsetSec);
      void ytControllerRef.current.load(
        activeYtTarget.videoId,
        startYtSec,
        shouldAutoplay,
        volumeRef.current,
        playbackRateRef.current
      );
    }
  }, [activeYtTarget, finishPlayback, switchToAlternateVideo]);

  // Sync audio playbackRate and volume across local <audio> and YouTube fallback
  useEffect(() => {
    const audio = audioElRef.current;
    if (audio) {
      audio.playbackRate = playbackRate;
      audio.volume = volume;
    }
    if (ytControllerRef.current) {
      ytControllerRef.current.setPlaybackRate(playbackRate);
      ytControllerRef.current.setVolume(volume);
    }
  }, [playbackRate, volume]);

  // Mobile Safari/Chrome autoplay guard: expose direct YouTube tap box if playVideo() stays blocked
  useEffect(() => {
    if (!isPlaying || !usingYoutubeFallback || !isMobile) {
      setYtDirectTapNeeded(false);
      ytControllerRef.current?.setInteractiveMode(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (isPlayingRef.current && ytControllerRef.current?.getPlayerState() !== 1) {
        setYtDirectTapNeeded(true);
        ytControllerRef.current?.setInteractiveMode(true);
      }
    }, 2200);
    return () => {
      window.clearTimeout(timer);
      setYtDirectTapNeeded(false);
      ytControllerRef.current?.setInteractiveMode(false);
    };
  }, [isPlaying, usingYoutubeFallback, isMobile, activeYtTarget?.videoId]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    lastFrameTsRef.current = performance.now();

    const tick = (now: number) => {
      if (!isPlayingRef.current) return;
      const audio = audioElRef.current;
      const yt = ytControllerRef.current;
      if (hasAnyAudioTrack && audio && audio.src) {
        lastFrameTsRef.current = now;
        if (!audio.paused) {
          setCurrentTime(audio.currentTime);
        }
        if (audio.ended) {
          finishPlayback();
          return;
        }
      } else if (activeYtTarget && yt) {
        if (
          activeYtTarget.offsetSec > 0 &&
          currentTimeRef.current < activeYtTarget.offsetSec
        ) {
          const dt = ((now - lastFrameTsRef.current) / 1000) * playbackRate;
          lastFrameTsRef.current = now;
          const next = currentTimeRef.current + dt;
          if (yt.isPlayingState()) {
            yt.pause();
          }
          if (next >= activeYtTarget.offsetSec) {
            currentTimeRef.current = activeYtTarget.offsetSec;
            setCurrentTime(activeYtTarget.offsetSec);
            yt.seekTo(0);
            yt.play();
          } else {
            currentTimeRef.current = next;
            setCurrentTime(next);
          }
        } else {
          lastFrameTsRef.current = now;
          if (yt.isPlayingState()) {
            const rawYtTime = yt.getCurrentTime();
            const synced = Math.min(project.duration, rawYtTime + activeYtTarget.offsetSec);
            if (Number.isFinite(synced) && synced >= 0) {
              currentTimeRef.current = synced;
              setCurrentTime(synced);
            }
            if (synced >= project.duration) {
              yt.pause();
              finishPlayback();
              return;
            }
          }
        }
      } else {
        const dt = ((now - lastFrameTsRef.current) / 1000) * playbackRate;
        lastFrameTsRef.current = now;
        const next = Math.min(project.duration, currentTimeRef.current + dt);
        currentTimeRef.current = next;
        setCurrentTime(next);
        if (next >= project.duration) {
          finishPlayback();
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    playbackRate,
    hasAnyAudioTrack,
    activeYtTarget,
    project.duration,
    finishPlayback,
  ]);

  // Keep background <video> synchronized with preview currentTime
  useEffect(() => {
    if (!bgVideo || !Number.isFinite(bgVideo.duration) || bgVideo.duration <= 0) return;
    if (isPlaying) {
      if (bgVideo.paused) bgVideo.play().catch(() => {});
    } else {
      if (!bgVideo.paused) bgVideo.pause();
      const target = currentTime % bgVideo.duration;
      if (Math.abs(bgVideo.currentTime - target) > 0.08) {
        bgVideo.currentTime = target;
      }
    }
  }, [bgVideo, isPlaying, currentTime]);

  // Auto-prepare processed audio whenever tracks, audioMode, keyShift, or sync offsets change
  useEffect(() => {
    const audioId = project.audioFileId;
    const mrId = project.mrAudioFileId;
    const karaokeId = project.karaokeAudioFileId;
    const vocalId = project.vocalFileId;
    if (!audioId && !mrId && !karaokeId) {
      resolvedAudioSpecRef.current = '';
      return;
    }

    const effectiveMode: 'original' | 'mr' | 'karaoke' = audioMode;
    const activeOffsetSec =
      audioMode === 'karaoke' && karaokeId
        ? karaokeSyncOffset
        : audioMode !== 'original' && mrId
          ? mrSyncOffset
          : 0;
    const effectiveOffsetMs = Math.round(activeOffsetSec * 1000);
    const hasMonitor =
      mrSyncMonitorOriginal &&
      audioMode !== 'original' &&
      Boolean(audioId && (mrId || karaokeId));
    const effectiveTrackId =
      effectiveMode === 'karaoke'
        ? karaokeId || mrId || audioId || ''
        : effectiveMode === 'mr'
          ? mrId || audioId || ''
          : audioId || '';
    const spec =
      effectiveMode === 'original'
        ? `orig|${audioId || ''}|k0`
        : `${effectiveMode}|${effectiveTrackId}|${hasMonitor ? audioId || '' : ''}|k${keyShift}|o${effectiveOffsetMs}`;
    if (spec === resolvedAudioSpecRef.current) {
      return;
    }

    const modeChanged = prevEffectiveModeRef.current !== effectiveMode;
    prevEffectiveModeRef.current = effectiveMode;
    const delayMs = modeChanged ? 15 : 180;

    let cancelled = false;
    let spinnerTimer: number | undefined;
    const timer = window.setTimeout(async () => {
      setAudioError('');
      spinnerTimer = window.setTimeout(() => {
        if (!cancelled) setAudioProcessing(true);
      }, 120);
      try {
        const res = await prepareProcessedAudioApi({
          audioFileId: audioId,
          mrAudioFileId: mrId,
          karaokeAudioFileId: karaokeId,
          vocalFileId: vocalId,
          mode: audioMode,
          keyShift: effectiveMode === 'original' ? 0 : keyShift,
          mrSyncOffset,
          karaokeSyncOffset,
          monitorOriginal: hasMonitor,
        });
        if (cancelled) return;
        resolvedAudioSpecRef.current = spec;

        const audio = audioElRef.current;
        if (audio) {
          const wasPlaying = !audio.paused || isPlayingRef.current;
          const resumeAt =
            !audio.paused && Number.isFinite(audio.currentTime)
              ? audio.currentTime
              : currentTimeRef.current;
          audio.pause();

          await loadAudioElementSource(
            audio,
            res.url,
            volumeRef.current,
            playbackRateRef.current,
            resumeAt
          );
          if (cancelled) return;

          if (Number.isFinite(audio.currentTime)) {
            setCurrentTime(audio.currentTime);
          }
          if (wasPlaying) {
            audio.play().catch((err) => {
              setAudioError(
                `오디오 재생 실패: ${err instanceof Error ? err.message : String(err)}`
              );
              setIsPlaying(false);
            });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setAudioError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (spinnerTimer !== undefined) {
          window.clearTimeout(spinnerTimer);
        }
        if (!cancelled) {
          setAudioProcessing(false);
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (spinnerTimer !== undefined) {
        window.clearTimeout(spinnerTimer);
      }
    };
  }, [
    project.audioFileId,
    project.mrAudioFileId,
    project.karaokeAudioFileId,
    project.vocalFileId,
    audioMode,
    keyShift,
    mrSyncOffset,
    karaokeSyncOffset,
    mrSyncMonitorOriginal,
  ]);

  const runAiLyricsForcedAlign = useCallback(
    async (
      overrideAudioFileId?: string,
      overrideLines?: LyricLine[],
      metaOverride?: {
        youtubeVideoId?: string;
        title?: string;
        artist?: string;
        duration?: number;
      }
    ) => {
      const snap = projectRef.current;
      const targetAudioId = overrideAudioFileId ?? snap.audioFileId;
      const targetLines = overrideLines ?? snap.lines;
      if (!targetAudioId || targetLines.length === 0 || aiAligning) {
        return;
      }
      markDirty();
      setAiAligning(true);
      setAiAlignStatus('AI 싱크 준비하는 중');
      setAudioError('');
      try {
        const res = await alignLyricsWithAiProgress(
          {
            audioFileId: targetAudioId,
            lines: targetLines,
          },
          (job) => {
            setAiAlignStatus(`AI 싱크 맞추는 중 ${Math.round(job.percent)}%`);
          }
        );
        setProject((prev) => ({
          ...prev,
          lines: res.lines,
        }));
        const shiftInfo =
          typeof res.stats.globalShiftSec === 'number' &&
          Math.abs(res.stats.globalShiftSec) >= 0.05
            ? ` 전체를 ${res.stats.globalShiftSec > 0 ? '+' : ''}${res.stats.globalShiftSec.toFixed(2)}초 옮겼습니다.`
            : '';
        const baseStatus = `AI 싱크를 ${res.stats.alignedLines}소절에 맞췄습니다.${shiftInfo}`;
        setAiAlignStatus(baseStatus);

        const latest = projectRef.current;
        const targetVid = metaOverride?.youtubeVideoId || latest.youtubeVideoId;
        if (targetVid && res.lines.length > 0) {
          void publishSongAnalysis(
            {
              youtubeVideoId: targetVid,
              title: metaOverride?.title || latest.title,
              artist: metaOverride?.artist || latest.artist,
              duration: metaOverride?.duration || latest.duration,
              artworkUrl:
                latest.settings.albumArtUrl ||
                `https://i.ytimg.com/vi/${targetVid}/hqdefault.jpg`,
              mrYoutubeId: latest.mrYoutubeId,
              mrSyncOffset: latest.mrSyncOffset,
              karaokeYoutubeId: latest.karaokeYoutubeId,
              karaokeSyncOffset: latest.karaokeSyncOffset,
              lines: res.lines,
              disambiguatedCount: res.stats.disambiguatedCount,
              deviceLabel: workerHealth?.gpu?.name || res.stats.device,
            },
            {
              mode: 'auto',
              authorName: 'AI 자동 분석',
              editNote: 'AI 싱크',
            }
          ).then((pubRes) => {
            if (pubRes.ok && !pubRes.skipped) {
              setLibraryVersion((v) => v + 1);
              if (pubRes.savedTo === 'supabase') {
                setAiAlignStatus(`${baseStatus} 공유 라이브러리에 올렸습니다.`);
              }
            }
          });
        }
      } catch (err) {
        setAiAlignStatus('');
        setAudioError(err instanceof Error ? err.message : String(err));
      } finally {
        setAiAligning(false);
      }
    },
    [aiAligning, markDirty, workerHealth?.gpu?.name]
  );

  const runAutoLyricsPipeline = useCallback(
    async (opts: {
      query: string;
      audioFileId?: string;
      audioDuration?: number;
      youtubeVideoId?: string;
      fallbackTitle?: string;
      fallbackArtist?: string;
      autoApplyIfDemo?: boolean;
      forceApply?: boolean;
      autoTranslate?: boolean;
      autoAlign?: boolean;
      // Lyric sites often carry the video title instead of the song title.
      keepTitle?: boolean;
      onLyrics?: () => void;
    }) => {
      const q = opts.query.trim();
      if (!q) return;
      const snap = projectRef.current;
      const isCurrentSong = () =>
        !opts.youtubeVideoId || projectRef.current.youtubeVideoId === opts.youtubeVideoId;
      setAiAlignStatus('가사 찾는 중');
      setLyricsLoading(true);
      try {
        const targetDur =
          opts.audioDuration ?? (snap.audioFileId ? snap.duration : undefined);
        let results = await searchLyricsOnline(q, targetDur);
        if (results.length === 0 && opts.fallbackTitle && targetDur) {
          // The artist may be a cover singer; a title match of the same length is the same song.
          results = (await searchLyricsOnline(opts.fallbackTitle, targetDur)).filter(
            (r) => Math.abs(r.duration - targetDur) <= 10
          );
        }
        if (!isCurrentSong()) return;
        const linesBefore = projectRef.current.lines;
        if (results.length === 0) {
          setAiAlignStatus('가사를 찾지 못했습니다.');
          showToast(
            singModeRef.current
              ? '가사를 찾지 못해 노래만 틉니다. 편집 모드에서 가사를 넣을 수 있습니다.'
              : '가사를 찾지 못했습니다. [가사 넣기]에서 직접 넣어 주세요.',
            { durationMs: 5000 }
          );
          return;
        }
        const preferred = results.find((r) => r.hasSynced) ?? results[0];
        if (
          !preferred ||
          !((opts.autoApplyIfDemo && results[0]?.hasSynced) || opts.forceApply)
        ) {
          return;
        }
        const rawText = preferred.syncedLyrics || preferred.plainLyrics;
        if (!rawText) return;
        const dur = targetDur || preferred.duration || snap.duration;
        const appliedTitle = preferred.trackName || opts.fallbackTitle || snap.title;
        const appliedArtist = preferred.artistName || opts.fallbackArtist || snap.artist;
        setAiAlignStatus(
          isWorkerOnline()
            ? '한국어 발음으로 바꾸는 중'
            : '한국어 발음으로 바꾸는 중입니다. 처음에는 일본어 사전을 받느라 조금 걸립니다.'
        );
        const { lines } = await convertJapaneseLyricsWithMeta({
          rawText,
          duration: dur,
          longVowelMode: 'vowel',
          title: appliedTitle,
          artist: appliedArtist,
        });
        // Lyrics the user entered while this was running win over the automatic ones.
        if (!isCurrentSong() || projectRef.current.lines !== linesBefore) return;
        let finalLines = lines;
        setProject((prev) => ({
          ...prev,
          title: (!opts.keepTitle && preferred.trackName) || prev.title,
          artist: (!opts.keepTitle && preferred.artistName) || prev.artist,
          duration: prev.audioFileId
            ? prev.duration
            : Math.max(prev.duration, preferred.duration || 240),
          lines,
        }));
        setSelectedLineId(lines[0]?.id ?? null);
        opts.onLyrics?.();

        const targetVid = opts.youtubeVideoId || projectRef.current.youtubeVideoId;
        if (opts.autoTranslate) {
          setAiAlignStatus('번역 찾는 중');
          try {
            const transRes = await translateLyricsSmart({
              title: appliedTitle,
              artist: appliedArtist,
              youtubeVideoId: targetVid,
              lines,
            });
            if (!isCurrentSong()) return;
            finalLines = transRes.lines;
            const translations = new Map(transRes.lines.map((l) => [l.id, l.koTranslation]));
            setProject((prev) => ({
              ...prev,
              lines: prev.lines.map((l) => ({
                ...l,
                koTranslation: l.koTranslation || translations.get(l.id) || '',
              })),
              settings: { ...prev.settings, showTranslation: true },
            }));
          } catch {
            // keep lyrics even if translation fails
          }
        }

        const targetAudioId = opts.audioFileId || projectRef.current.audioFileId;
        if (opts.autoAlign && targetAudioId && finalLines.length > 0) {
          await runAiLyricsForcedAlign(targetAudioId, finalLines, {
            youtubeVideoId: targetVid,
            title: appliedTitle,
            artist: appliedArtist,
            duration: dur,
          });
        } else {
          setAiAlignStatus(`가사 ${finalLines.length}줄을 넣었습니다.`);
          showToast(
            preferred.hasSynced
              ? `가사 ${finalLines.length}줄을 줄 단위 싱크로 맞췄습니다`
              : `가사 ${finalLines.length}줄을 넣었습니다. 싱크 정보가 없어 직접 맞춰 주세요.`,
            { durationMs: 5000 }
          );
        }
      } catch (err) {
        const msg = `가사를 넣지 못했습니다: ${err instanceof Error ? err.message : String(err)}`;
        setAiAlignStatus(msg);
        if (isCurrentSong()) showToast(msg, { durationMs: 6000 });
      } finally {
        if (isCurrentSong()) setLyricsLoading(false);
      }
    },
    [runAiLyricsForcedAlign, showToast]
  );

  const resetForNewSong = useCallback(() => {
    flushSave();
    attachTokenRef.current += 1;
    setTrackAttachStatus('');
    setLyricsLoading(false);
    setYtBlocked(null);
    // The playback loop may tick once more before React commits; stop it from restoring the old time.
    isPlayingRef.current = false;
    ytControllerRef.current?.pause();
    clearAudioElementSource(audioElRef.current);
    setAudioBuffer(null);
    setSpectrum(undefined);
    setAudioError('');
    setIsPlaying(false);
    setCurrentTime(0);
    setFollowPlayback(true);
    setMrSyncMonitorOriginal(false);
    setMrSyncStatus('');
    resolvedAudioSpecRef.current = '';
    prevEffectiveModeRef.current = 'original';
    keyShiftRef.current = 0;
    clearHistory();
  }, [clearHistory, flushSave]);

  const attachYoutubeTracks = useCallback(
    async (song: Pick<KaraokeProject, 'youtubeVideoId' | 'mrYoutubeId' | 'karaokeYoutubeId'>) => {
      if (!song.youtubeVideoId) return;
      const token = ++attachTokenRef.current;
      const isCurrent = () => attachTokenRef.current === token;
      const importTrack = (videoId: string, label: string) =>
        importYoutubeWithProgress(youtubeWatchUrl(videoId), 'audio', (job) => {
          if (isCurrent()) setTrackAttachStatus(`${label} 음원 연결 중 ${job.percent}%`);
        });
      // Uploads that cannot be embedded often cannot be downloaded either.
      const importBacking = async (slot: YoutubeSlot, sourceId: string, label: string) => {
        const preferred = ytAlternatesRef.current[sourceId]?.videoId;
        const tried = preferred ? [preferred, sourceId] : [sourceId];
        for (const videoId of tried) {
          const imported = await importTrack(videoId, label).catch(() => null);
          if (imported || !isCurrent()) return imported;
        }
        const { title, artist, duration } = projectRef.current;
        const candidates = await findYoutubeAlternates({
          slot,
          blockedVideoId: sourceId,
          title,
          artist,
          duration,
        }).catch(() => []);
        for (const { videoId } of candidates.slice(0, 2)) {
          if (!isCurrent()) return null;
          const imported = await importTrack(videoId, label).catch(() => null);
          if (imported) return imported;
        }
        return null;
      };
      setTrackAttachStatus('음원 연결 준비 중');
      try {
        const original = await importTrack(song.youtubeVideoId, '원곡');
        const mr =
          isCurrent() && song.mrYoutubeId
            ? await importBacking('mr', song.mrYoutubeId, 'MR')
            : null;
        const karaoke =
          isCurrent() && song.karaokeYoutubeId
            ? await importBacking('karaoke', song.karaokeYoutubeId, '노래방')
            : null;
        if (!isCurrent()) return;

        // Without its own file the current track would silently fall back to the original vocals.
        const playing = activeYtTargetRef.current?.slot;
        if ((playing === 'mr' && !mr) || (playing === 'karaoke' && !karaoke)) {
          throw new Error('반주 음원을 내려받을 수 없습니다.');
        }

        // Undo snapshots taken before this point must not drop the attached audio.
        const withTracks = (p: KaraokeProject): KaraokeProject => ({
          ...p,
          audioFileId: original.media.id,
          audioFileName: original.media.originalName,
          ...(mr && { mrAudioFileId: mr.media.id, mrAudioFileName: mr.media.originalName }),
          ...(karaoke && {
            karaokeAudioFileId: karaoke.media.id,
            karaokeAudioFileName: karaoke.media.originalName,
          }),
        });
        undoStackRef.current = undoStackRef.current.map(withTracks);
        redoStackRef.current = redoStackRef.current.map(withTracks);
        resolvedAudioSpecRef.current = '';
        setProject(withTracks);

        const prepared = await prepareProcessedAudioApi({
          audioFileId: original.media.id,
          mode: 'original',
          keyShift: 0,
        }).catch(() => null);
        if (isCurrent()) {
          setTrackAttachStatus('파형 분석 중');
          await decodeAndAnalyzeAudio(prepared?.url ?? original.media.url, isCurrent);
        }
      } catch (err) {
        if (isCurrent()) {
          showToast(
            `음원을 연결하지 못해 YouTube로 계속 재생합니다: ${
              err instanceof Error ? err.message : String(err)
            }`,
            { durationMs: 6000 }
          );
        }
      } finally {
        if (isCurrent()) setTrackAttachStatus('');
      }
    },
    [decodeAndAnalyzeAudio, showToast]
  );

  const restoreProject = useCallback(
    async (
      { singOnly, ...saved }: StoredProject,
      { track, isCurrent }: OpenSongOptions = {}
    ) => {
      const { bgFileId, bgType } = saved.settings;
      const uploadedAudioOnly = Boolean(saved.audioFileId && !saved.youtubeVideoId);
      if ((bgFileId && !isLocalMediaId(bgFileId)) || uploadedAudioOnly) {
        await firstWorkerProbe();
      }
      const bgUrl = !bgFileId
        ? null
        : isLocalMediaId(bgFileId)
        ? await loadLocalMediaUrl(bgFileId)
        : isWorkerOnline()
        ? workerUrl(`/api/media/${bgFileId}`)
        : null;

      if (isCurrent && !isCurrent()) return;
      resetForNewSong();
      loadedBgFileIdRef.current = bgFileId ?? '';
      singOnlyIdRef.current = singOnly ? saved.id : '';
      setProject({
        ...saved,
        lines: sortLines(saved.lines),
        ...(track && { audioMode: availableTrack(saved, track) }),
        ...(uploadedAudioOnly && isWorkerOnline()
          ? {}
          : {
              audioFileId: undefined,
              audioFileName: undefined,
              mrAudioFileId: undefined,
              mrAudioFileName: undefined,
              karaokeAudioFileId: undefined,
              karaokeAudioFileName: undefined,
              vocalFileId: undefined,
              vocalFileName: undefined,
            }),
      });
      setBgVideo(null);
      if (bgUrl) {
        const isVideo = bgType === 'video' || isVideoFileName(saved.settings.bgFileName);
        loadBackgroundMedia(isVideo ? 'video' : 'image', bgUrl);
      } else if (bgFileId && saved.settings.albumArtUrl) {
        // The background lives on a worker that is off; keep the reference and show the cover.
        loadBackgroundMedia('image', saved.settings.albumArtUrl);
      }
      setSelectedLineId(saved.lines[0]?.id ?? null);
      void firstWorkerProbe().then(() => {
        if (isWorkerOnline() && projectRef.current.id === saved.id) {
          void attachYoutubeTracks(saved);
        }
      });
    },
    [attachYoutubeTracks, firstWorkerProbe, loadBackgroundMedia, resetForNewSong]
  );

  const loadEditorStart = useCallback(
    async (isCancelled: () => boolean = () => false) => {
      const latest = await loadLatestLocalProject().catch(() => null);
      if (isCancelled()) return;
      if (latest) {
        await restoreProject(latest);
        showToast(`"${latest.title}" 작업을 이어서 불러왔습니다`, { durationMs: 4000 });
      } else {
        await loadDemo();
      }
    },
    [loadDemo, restoreProject, showToast]
  );

  const startsInEditorRef = useRef(!singMode);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (startsInEditorRef.current) await loadEditorStart(() => cancelled);
      if (!cancelled) await pruneLocalStore().catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
    // Runs once on startup; every dependency is a stable callback.
  }, [loadEditorStart]);

  const handleOpenSavedProject = useCallback(
    async (id: string) => {
      flushSave();
      const saved = await loadLocalProject(id);
      if (!saved) throw new Error('저장된 작업을 찾을 수 없습니다.');
      await saveLocalProject(saved);
      await restoreProject(saved);
    },
    [flushSave, restoreProject]
  );

  const handleApplyRawLyrics = useCallback(
    async (rawText: string) => {
      const target = projectRef.current;
      const { lines } = await convertJapaneseLyricsWithMeta({
        rawText,
        duration: target.duration,
        longVowelMode: 'vowel',
        title: target.title,
        artist: target.artist,
      });
      if (projectRef.current.id !== target.id) return;
      updateProjectWithHistory((prev) => ({ ...prev, lines }));
      setSelectedLineId(lines[0]?.id ?? null);
      showToast(`가사 ${lines.length}줄을 넣었습니다`, { canUndoAction: true, durationMs: 4200 });
    },
    [showToast, updateProjectWithHistory]
  );

  const handleYoutubeImported = useCallback(
    async (
      result: YoutubeImportResult,
      mode: 'audio' | 'video',
      autoSearchLyrics: boolean,
      opts?: {
        autoTranslate?: boolean;
        autoAlign?: boolean;
        searchQueryOverride?: string;
        titleOverride?: string;
        artistOverride?: string;
        forceApplyLyrics?: boolean;
        initialKeyShift?: number;
        artworkUrl?: string;
      }
    ) => {
      setFollowPlayback(true);
      const wasDemoOrEmpty =
        project.id === DEMO_PROJECT_ID || project.lines.length === 0;
      const isSameSong = project.youtubeVideoId === result.meta.videoId;
      const projectId = isSameSong ? project.id : newProjectId();

      flushSave();
      attachTokenRef.current += 1;
      setTrackAttachStatus('');
      setLyricsLoading(false);
      dirtyProjectIdRef.current = projectId;
      singOnlyIdRef.current = '';
      clearHistory();
      setProject((prev) => ({
        ...prev,
        id: projectId,
        lines: isSameSong ? prev.lines : [],
        title: opts?.titleOverride || result.meta.title || prev.title,
        artist: opts?.artistOverride ?? result.meta.artist ?? prev.artist,
        youtubeVideoId: result.meta.videoId || prev.youtubeVideoId,
        duration: result.meta.duration > 0 ? result.meta.duration : prev.duration,
        pitchNotes: [],
        mrAudioFileId: undefined,
        mrAudioFileName: undefined,
        mrSyncOffset: 0,
        karaokeAudioFileId: undefined,
        karaokeAudioFileName: undefined,
        karaokeSyncOffset: 0,
        vocalFileId: undefined,
        vocalFileName: undefined,
        settings: {
          ...(isSameSong ? prev.settings : newSongSettings(prev.settings)),
          albumArtUrl:
            opts?.artworkUrl ||
            (isSameSong ? prev.settings.albumArtUrl : undefined) ||
            `https://i.ytimg.com/vi/${result.meta.videoId}/hqdefault.jpg`,
          ...(mode === 'video'
            ? {
                bgType: 'video' as const,
                bgFileId: result.media.id,
                bgFileName: result.media.originalName,
              }
            : {}),
        },
      }));

      if (mode === 'video') {
        loadedBgFileIdRef.current = result.media.id;
        loadBackgroundMedia('video', result.media.url);
      }

      await handleAudioLoaded(
        result.media.id,
        result.media.originalName,
        result.media.url,
        {
          youtubeVideoId: result.meta.videoId,
          initialKeyShift: opts?.initialKeyShift,
        }
      );

      if (autoSearchLyrics && result.meta.videoId) {
        const cached = await lookupSongAnalysis(result.meta.videoId);
        if (cached && cached.record.lines.length > 0) {
          setProject((prev) => ({
            ...prev,
            title: cached.record.title || prev.title,
            artist: cached.record.artist || prev.artist,
            mrYoutubeId: cached.record.mrYoutubeId ?? prev.mrYoutubeId,
            mrSyncOffset: cached.record.mrSyncOffset ?? prev.mrSyncOffset,
            karaokeYoutubeId: cached.record.karaokeYoutubeId ?? prev.karaokeYoutubeId,
            karaokeSyncOffset: cached.record.karaokeSyncOffset ?? prev.karaokeSyncOffset,
            lines: sortLines(cached.record.lines),
            settings: {
              ...prev.settings,
              albumArtUrl:
                cached.record.artworkUrl ||
                prev.settings.albumArtUrl ||
                `https://i.ytimg.com/vi/${result.meta.videoId}/hqdefault.jpg`,
            },
          }));
          setSelectedLineId(cached.record.lines[0]?.id ?? null);
          setAiAlignStatus(
            '공유 라이브러리에서 가사와 싱크를 불러왔습니다.'
          );
          return;
        }
      }

      const searchQ = opts?.searchQueryOverride || result.meta.searchQuery;
      if (autoSearchLyrics && searchQ) {
        void runAutoLyricsPipeline({
          query: searchQ,
          autoApplyIfDemo: wasDemoOrEmpty,
          forceApply: opts?.forceApplyLyrics,
          autoTranslate: opts?.autoTranslate,
          autoAlign: opts?.autoAlign,
          audioFileId: result.media.id,
          audioDuration: result.meta.duration,
          youtubeVideoId: result.meta.videoId,
          fallbackTitle: opts?.titleOverride || result.meta.title,
          fallbackArtist: opts?.artistOverride ?? result.meta.artist,
          keepTitle: Boolean(opts?.titleOverride),
        });
      }
    },
    [
      clearHistory,
      flushSave,
      handleAudioLoaded,
      loadBackgroundMedia,
      project.id,
      project.lines.length,
      project.youtubeVideoId,
      runAutoLyricsPipeline,
    ]
  );

  const handlePublishCurrentSong = useCallback(
    async (opts?: PublishSongOptions): Promise<PublishSongResult> => {
      if (!project.youtubeVideoId || project.lines.length === 0) {
        return {
          savedTo: 'local-cache',
          ok: false,
          error: 'YouTube 곡 정보가 없습니다.',
        };
      }
      const res = await publishSongAnalysis(
        {
          youtubeVideoId: project.youtubeVideoId,
          title: project.title,
          artist: project.artist,
          duration: project.duration,
          artworkUrl: project.settings.albumArtUrl,
          mrYoutubeId: project.mrYoutubeId,
          mrSyncOffset: project.mrSyncOffset,
          karaokeYoutubeId: project.karaokeYoutubeId,
          karaokeSyncOffset: project.karaokeSyncOffset,
          lines: project.lines,
          deviceLabel: workerHealth?.gpu?.name || undefined,
        },
        {
          mode: 'manual',
          authorName: opts?.authorName,
          editNote: opts?.editNote,
        }
      );
      if (res.ok) {
        setLibraryVersion((v) => v + 1);
      }
      return res;
    },
    [
      project.artist,
      project.duration,
      project.karaokeSyncOffset,
      project.karaokeYoutubeId,
      project.lines,
      project.mrSyncOffset,
      project.mrYoutubeId,
      project.settings.albumArtUrl,
      project.title,
      project.youtubeVideoId,
      workerHealth?.gpu?.name,
    ]
  );

  useEffect(() => {
    const videoId = project.youtubeVideoId;
    if (singMode || !videoId) return;
    let live = true;
    getPublishedSong(videoId).then(
      (record) => live && setPublished({ videoId, status: 'ready', record }),
      () => live && setPublished({ videoId, status: 'unknown' })
    );
    return () => {
      live = false;
    };
  }, [project.youtubeVideoId, singMode, libraryVersion]);

  const publishedHere = published?.videoId === project.youtubeVideoId ? published : null;
  const publishedRecord = publishedHere?.status === 'ready' ? publishedHere.record : null;
  const publishDiff = useMemo(
    () => (publishedRecord ? diffFromPublished(project, publishedRecord) : NO_DIFF),
    [project, publishedRecord]
  );

  const openLibrarySong = useCallback(
    async (videoId: string, { revId, track, isCurrent }: OpenSongOptions = {}) => {
      const record = revId
        ? await getLibraryRevisionDetail(videoId, revId)
        : await getLibrarySongDetail(videoId);
      if (!record || !record.lines.length) {
        throw new Error('라이브러리에서 곡 데이터를 찾을 수 없습니다.');
      }
      if (isCurrent && !isCurrent()) return null;

      resetForNewSong();
      setProject((prev) => ({
        ...prev,
        id: newProjectId(),
        title: record.title || prev.title,
        artist: record.artist || prev.artist,
        duration: record.duration > 0 ? record.duration : prev.duration,
        youtubeVideoId: record.youtubeVideoId,
        audioFileId: undefined,
        audioFileName: undefined,
        mrAudioFileId: undefined,
        mrAudioFileName: undefined,
        mrYoutubeId: record.mrYoutubeId,
        mrSyncOffset: record.mrSyncOffset ?? 0,
        karaokeAudioFileId: undefined,
        karaokeAudioFileName: undefined,
        karaokeYoutubeId: record.karaokeYoutubeId,
        karaokeSyncOffset: record.karaokeSyncOffset ?? 0,
        vocalFileId: undefined,
        vocalFileName: undefined,
        audioMode: availableTrack(record, track),
        keyShift: 0,
        pitchNotes: [],
        lines: sortLines(record.lines),
        settings: {
          ...newSongSettings(prev.settings),
          albumArtUrl:
            record.artworkUrl || `https://i.ytimg.com/vi/${record.youtubeVideoId}/hqdefault.jpg`,
        },
      }));
      setSelectedLineId(record.lines[0]?.id ?? null);
      setAiAlignStatus('');
      setLibraryModalOpen(false);
      if (isWorkerOnline()) void attachYoutubeTracks(record);
      return record;
    },
    [attachYoutubeTracks, resetForNewSong]
  );

  const handleLoadLibrarySong = useCallback(
    async (song: Pick<LibrarySongSummary, 'youtubeVideoId' | 'title'>, revId?: string) => {
      if (libraryLoadingId) return;
      setLibraryLoadingId(song.youtubeVideoId);
      setLibraryLoadStatus(`"${song.title}" 불러오는 중`);
      setAudioError('');
      try {
        await openLibrarySong(song.youtubeVideoId, { revId });
        setLibraryLoadStatus(`"${song.title}"을(를) 불러왔습니다.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLibraryLoadStatus(`불러오지 못했습니다: ${msg}`);
        setAudioError(msg);
      } finally {
        setLibraryLoadingId(null);
      }
    },
    [libraryLoadingId, openLibrarySong]
  );

  const startWebSong = useCallback(
    async (
      { original, mr, karaoke, resolvedSong }: WebSongPick,
      { track, isCurrent }: OpenSongOptions = {}
    ) => {
      const shared = await getLibrarySongDetail(original.videoId);
      if (isCurrent && !isCurrent()) return null;
      if (shared) {
        await openLibrarySong(original.videoId, { track, isCurrent });
        return { shared, projectId: undefined, lyrics: Promise.resolve() };
      }

      resetForNewSong();
      const title = resolvedSong?.title || original.title;
      const artist = resolvedSong?.artist || original.channel;
      const id = newProjectId();
      const tracks = {
        youtubeVideoId: original.videoId,
        mrYoutubeId: mr?.videoId,
        karaokeYoutubeId: karaoke?.videoId,
      };
      dirtyProjectIdRef.current = id;
      singOnlyIdRef.current = track ? id : '';
      setProject((prev) => ({
        ...createDefaultProject(),
        id,
        title,
        artist,
        duration: original.duration,
        ...tracks,
        audioMode: availableTrack(tracks, track),
        settings: {
          ...newSongSettings(prev.settings),
          albumArtUrl:
            resolvedSong?.artworkUrl?.replace('100x100bb', '600x600bb') ||
            `https://i.ytimg.com/vi/${original.videoId}/hqdefault.jpg`,
        },
      }));
      setSelectedLineId(null);
      setLibraryModalOpen(false);
      if (track && isWorkerOnline()) void attachYoutubeTracks(tracks);
      // Translation can take much longer than the lyrics, so singing does not wait for it.
      const lyrics = new Promise<void>((resolve) => {
        void runAutoLyricsPipeline({
          query: resolvedSong?.canonicalQuery || `${title} ${artist}`,
          audioDuration: original.duration,
          youtubeVideoId: original.videoId,
          fallbackTitle: title,
          fallbackArtist: artist,
          keepTitle: Boolean(resolvedSong),
          forceApply: true,
          autoTranslate: isWorkerOnline(),
          onLyrics: resolve,
        }).finally(resolve);
      });
      return { shared: null, projectId: id, lyrics };
    },
    [attachYoutubeTracks, openLibrarySong, resetForNewSong, runAutoLyricsPipeline]
  );

  const handleStartWebSong = useCallback(
    async (pick: WebSongPick) => {
      const started = await startWebSong(pick);
      if (started?.shared) {
        showToast('공유 라이브러리에 있는 곡이라 맞춰 둔 가사와 싱크를 불러왔습니다', {
          durationMs: 5000,
        });
      }
    },
    [showToast, startWebSong]
  );

  const openSingSong = useCallback(
    async (song: SingSong, isCurrent: () => boolean): Promise<SingSong | null> => {
      const opts = { track: loadSingTrack(), isCurrent };
      if (song.libraryId) {
        return (await openLibrarySong(song.libraryId, opts)) ? song : null;
      }
      const saved = song.projectId ? await loadLocalProject(song.projectId) : null;
      if (saved) {
        await restoreProject(saved, opts);
        return song;
      }
      const pick = song.pick ?? (await findWebSong(song));
      const started = await startWebSong(pick, opts);
      if (!started) return null;
      if (started.shared) {
        const { youtubeVideoId, title, artist, duration } = started.shared;
        return { key: youtubeVideoId, libraryId: youtubeVideoId, title, artist, duration };
      }
      await started.lyrics;
      return { ...song, videoId: pick.original.videoId, projectId: started.projectId };
    },
    [openLibrarySong, restoreProject, startWebSong]
  );

  const handleSingReady = useCallback(() => {
    setPlaybackRate(1);
    setAutoplayNonce((n) => n + 1);
  }, []);
  const handleSingError = useCallback(
    (message: string) => showToast(message, { durationMs: 6000 }),
    [showToast]
  );
  const singSession = useSingSession({
    openSong: openSingSong,
    onReady: handleSingReady,
    onError: handleSingError,
  });
  onSongEndedRef.current = () => {
    if (singModeRef.current) singSession.playNext();
  };

  const handleChangeMode = (mode: UiMode) => {
    setUiMode(mode);
    try {
      window.localStorage.setItem(UI_MODE_KEY, mode);
    } catch {
      // ignore storage failure
    }
    if (mode === 'edit') {
      singSession.cancel();
      if (!hasSong) void loadEditorStart();
    } else {
      setMrSyncMonitorOriginal(false);
    }
  };

  const singSyncKey = `${project.youtubeVideoId ?? project.id}:${audioMode}`;
  useEffect(() => saveSingSync(singSync), [singSync]);

  const stopAudioScrub = useCallback(() => {
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    const prevSource = scrubSourceRef.current;
    if (prevSource) {
      scrubSourceRef.current = null;
      try {
        prevSource.onended = null;
        prevSource.stop();
      } catch {
        // source already stopped
      }
      try {
        prevSource.disconnect();
      } catch {
        // already disconnected
      }
    }
    const prevGain = scrubGainRef.current;
    if (prevGain) {
      scrubGainRef.current = null;
      try {
        prevGain.disconnect();
      } catch {
        // already disconnected
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAudioScrub();
      const ctx = scrubCtxRef.current;
      scrubCtxRef.current = null;
      if (ctx) {
        ctx.close().catch(() => {});
      }
    };
  }, [stopAudioScrub]);

  const playAudioScrubBlip = useCallback(
    (atSec: number) => {
      stopAudioScrub();
      if (volumeRef.current <= 0.001) return;

      if (audioBuffer && audioMode === 'original' && keyShift === 0) {
        let ctx = scrubCtxRef.current;
        if (!ctx) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (!AudioCtx) return;
          ctx = new AudioCtx();
          scrubCtxRef.current = ctx;
        }
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const offset = Math.max(
          0,
          Math.min(atSec, Math.max(0, audioBuffer.duration - 0.02))
        );
        const dur = Math.min(
          SCRUB_BLIP_SEC,
          Math.max(0.015, audioBuffer.duration - offset)
        );
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        const gain = ctx.createGain();
        const peakGain = Math.min(1, Math.max(0.05, volumeRef.current));
        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peakGain, now + 0.005);
        gain.gain.setValueAtTime(peakGain, now + Math.max(0.01, dur - 0.014));
        gain.gain.linearRampToValueAtTime(0.0001, now + dur);

        source.connect(gain);
        gain.connect(ctx.destination);
        scrubSourceRef.current = source;
        scrubGainRef.current = gain;
        source.onended = () => {
          if (scrubSourceRef.current === source) {
            scrubSourceRef.current = null;
            try {
              source.disconnect();
            } catch {
              // ignore
            }
          }
          if (scrubGainRef.current === gain) {
            scrubGainRef.current = null;
            try {
              gain.disconnect();
            } catch {
              // ignore
            }
          }
        };
        source.start(now, offset, dur);
        return;
      }

      const audio = audioElRef.current;
      if (hasAnyAudioTrack && audio && audio.src) {
        audio.muted = false;
        audio.volume = volumeRef.current;
        audio.playbackRate = 1;
        audio.currentTime = atSec;
        audio.play().catch(() => {});
        scrubTimerRef.current = window.setTimeout(() => {
          scrubTimerRef.current = null;
          if (!isPlayingRef.current && audioElRef.current) {
            if (!audioElRef.current.paused) {
              audioElRef.current.pause();
            }
            audioElRef.current.currentTime = currentTimeRef.current;
          }
        }, 75);
      }
    },
    [audioBuffer, audioMode, keyShift, hasAnyAudioTrack, stopAudioScrub]
  );

  const handleTogglePlay = useCallback(() => {
    stopAudioScrub();
    const audio = audioElRef.current;
    const yt = ytControllerRef.current;
    if (isPlaying) {
      if (audio && !audio.paused) audio.pause();
      if (yt) yt.pause();
      setIsPlaying(false);
    } else {
      setAudioError('');
      let startAt = currentTime;
      if (startAt >= project.duration - 0.1) {
        startAt = 0;
        currentTimeRef.current = 0;
        setCurrentTime(0);
      }
      if (hasAnyAudioTrack && audio && audio.src) {
        audio.muted = false;
        audio.volume = volume;
        audio.playbackRate = playbackRate;
        if (Math.abs(audio.currentTime - startAt) > 0.08) {
          audio.currentTime = startAt;
        }
        audio.play().catch((err) => {
          setAudioError(
            `오디오 재생 실패: ${err instanceof Error ? err.message : String(err)}`
          );
          setIsPlaying(false);
        });
      } else if (activeYtTarget && ytUnplayableRef.current.has(activeYtTarget.videoId)) {
        void switchToAlternateVideo();
      } else if (activeYtTarget && yt) {
        const ytStart = Math.max(0, startAt - activeYtTarget.offsetSec);
        yt.setVolume(volume);
        yt.setPlaybackRate(playbackRate);
        if (ytLoadedVideoIdRef.current !== activeYtTarget.videoId) {
          ytLoadedVideoIdRef.current = activeYtTarget.videoId;
          void yt.load(
            activeYtTarget.videoId,
            ytStart,
            startAt >= activeYtTarget.offsetSec,
            volume,
            playbackRate
          );
        } else if (startAt >= activeYtTarget.offsetSec) {
          if (Math.abs(yt.getCurrentTime() - ytStart) > 0.35) {
            yt.seekTo(ytStart);
          }
          yt.play();
        }
      }
      setIsPlaying(true);
    }
  }, [
    stopAudioScrub,
    isPlaying,
    currentTime,
    project.duration,
    hasAnyAudioTrack,
    activeYtTarget,
    switchToAlternateVideo,
    volume,
    playbackRate,
  ]);

  useEffect(() => {
    if (autoplayNonce > 0 && !isPlayingRef.current) handleTogglePlay();
    // Only a new request may start playback, not a new handleTogglePlay.
  }, [autoplayNonce]);

  const handleSeek = useCallback((time: number) => {
    const clamped = Math.max(0, Math.min(project.duration || 300, time));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    if (audioElRef.current && hasAnyAudioTrack) {
      audioElRef.current.currentTime = clamped;
    } else if (activeYtTarget && ytControllerRef.current) {
      ytControllerRef.current.seekTo(Math.max(0, clamped - activeYtTarget.offsetSec));
    }
    if (bgVideo && Number.isFinite(bgVideo.duration) && bgVideo.duration > 0) {
      bgVideo.currentTime = clamped % bgVideo.duration;
    }
  }, [project.duration, hasAnyAudioTrack, activeYtTarget, bgVideo]);

  const handleStepFrame = useCallback(
    (frameDelta: number) => {
      if (isPlayingRef.current) {
        const audio = audioElRef.current;
        if (audio && !audio.paused) audio.pause();
        ytControllerRef.current?.pause();
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
      const duration = project.duration || 300;
      const nextTime = Math.max(
        0,
        Math.min(
          duration,
          Number((currentTimeRef.current + frameDelta * FRAME_STEP_SEC).toFixed(4))
        )
      );
      handleSeek(nextTime);
      playAudioScrubBlip(nextTime);
    },
    [project.duration, handleSeek, playAudioScrubBlip]
  );

  // Picking a line means working on it, so playback must not move the selection away.
  const handleSelectLine = useCallback((id: string) => {
    setSelectedLineId(id);
    setFollowPlayback(false);
  }, []);

  const handleChangeLineTime = useCallback(
    (id: string, start: number, end: number) =>
      updateProjectWithHistory((prev) => ({
        ...prev,
        lines: setLineTime(prev.lines, id, start, end),
      })),
    [updateProjectWithHistory]
  );

  const handleStampLine = useCallback(
    (edge: 'start' | 'end') => {
      const { lines } = projectRef.current;
      const line = lines.find((l) => l.id === selectedLineId) ?? lines[0];
      if (!line) return;
      handleSelectLine(line.id);
      const time = currentTimeRef.current;
      updateProjectWithHistory((prev) => ({
        ...prev,
        lines: setLineTime(
          prev.lines,
          line.id,
          edge === 'start' ? time : line.startTime,
          edge === 'end' ? time : line.endTime,
          { allowOverlap: true }
        ),
      }));
    },
    [handleSelectLine, selectedLineId, updateProjectWithHistory]
  );

  const tourVisible = tourOpen && !singMode;

  const anyModalOpen =
    tourVisible ||
    libraryModalOpen ||
    settingsOpen ||
    workerOpen ||
    exportOpen ||
    lyricsInputOpen ||
    publishOpen;

  // Global keyboard shortcuts: Ctrl/Cmd+K (search), Ctrl/Cmd+Z/Y (undo/redo), Space (play/pause), ArrowLeft/Right seek, Comma/Period 1-frame scrub, brackets set the selected line's start/end to now
  useEffect(() => {
    if (anyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditableTarget =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'k') {
          e.preventDefault();
          if (!singMode) openSongSearchModal();
          return;
        }
        // Sliders and colour pickers have no text of their own to undo.
        const hasOwnUndo =
          isEditableTarget &&
          !(target instanceof HTMLInputElement && ['range', 'color'].includes(target.type));
        if (hasOwnUndo || singMode) return;
        if (lower === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
        if (lower === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
        return;
      }

      if (e.altKey || isEditableTarget || (singMode && !hasSong)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 5;
        const delta = e.code === 'ArrowRight' ? step : -step;
        handleSeek(currentTimeRef.current + delta);
      } else if (e.code === 'Comma' || e.code === 'Period') {
        e.preventDefault();
        const frames = (e.shiftKey ? 5 : 1) * (e.code === 'Period' ? 1 : -1);
        handleStepFrame(frames);
      } else if (!singMode && !e.repeat && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        e.preventDefault();
        handleStampLine(e.code === 'BracketLeft' ? 'start' : 'end');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    anyModalOpen,
    singMode,
    hasSong,
    handleTogglePlay,
    handleSeek,
    handleStepFrame,
    handleStampLine,
    handleUndo,
    handleRedo,
    openSongSearchModal,
  ]);

  const resources: RenderResources = useMemo(
    () => ({
      spectrum,
      bgImage,
      bgVideo,
    }),
    [spectrum, bgImage, bgVideo]
  );

  const youtubeTrack: YoutubeTrackControls | null = activeYtTarget && {
    slot: activeYtTarget.slot,
    sourceUrl: youtubeWatchUrl(activeYtTarget.sourceId),
    offsetSec: activeYtTarget.offsetSec,
    status:
      ytBlocked?.sourceId === activeYtTarget.sourceId
        ? ytBlocked.status
        : activeYtTarget.alternateTitle
        ? 'replaced'
        : 'ok',
    alternateTitle: activeYtTarget.alternateTitle,
    onChangeOffset: handleChangeYoutubeOffset,
    onTryAnother: () => void switchToAlternateVideo(),
  };
  const handleAttachTracks =
    workerConnected && usingYoutubeFallback && project.youtubeVideoId
      ? () => void attachYoutubeTracks(project)
      : undefined;

  // Track and key changes while listening are not edits worth saving.
  const applyListeningChange = (change: (prev: KaraokeProject) => KaraokeProject) => {
    const dirtyId = dirtyProjectIdRef.current;
    const singOnlyId = singOnlyIdRef.current;
    updateProjectWithHistory(change);
    dirtyProjectIdRef.current = dirtyId;
    singOnlyIdRef.current = singOnlyId;
  };
  const handleChangeAudioMode = (mode: AudioPlayMode) => {
    if (mode === 'original') setMrSyncMonitorOriginal(false);
    applyListeningChange((prev) => ({ ...prev, audioMode: mode }));
  };
  const handleChangeKeyShift = (nextShift: number) => {
    applyListeningChange((prev) =>
      (prev.audioMode ?? 'original') === 'original'
        ? prev
        : { ...prev, keyShift: Math.max(-6, Math.min(6, Math.round(nextShift))) }
    );
  };
  const handleOpenTour = () => {
    if (isMobile) return;
    if (uiMode !== 'edit') handleChangeMode('edit');
    setTourOpen(true);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070b14] text-slate-100">
      <audio ref={audioElRef} crossOrigin="anonymous" className="hidden" />

      <TopBar
        mode={uiMode}
        onChangeMode={handleChangeMode}
        uiTheme={uiTheme}
        isMobile={isMobile}
        songTitle={project.title}
        songArtist={project.artist}
        saveState={saveState}
        onToggleTheme={() => setUiTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenExport={() => {
          if (isPlaying) handleTogglePlay();
          setMrSyncMonitorOriginal(false);
          setExportOpen(true);
        }}
        onOpenTour={handleOpenTour}
        onOpenSongSearch={() => openSongSearchModal()}
        workerHealth={workerHealth}
        workerChecking={workerChecking}
        onOpenWorkerModal={() => {
          setWorkerOpen(true);
          void refreshWorkerHealth();
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        publish={
          <PublishButton
            key={project.youtubeVideoId ?? ''}
            project={project}
            published={publishedHere}
            diff={publishDiff}
            onPublish={handlePublishCurrentSong}
            onNotice={showToast}
            onOpenChange={setPublishOpen}
          />
        }
      />

      <main className="flex flex-1 min-h-0 overflow-hidden">
        {singMode ? (
          <SingView
            isMobile={isMobile}
            shortcutsOn={!anyModalOpen}
            hasSong={hasSong}
            project={project}
            currentTime={currentTime}
            lyricOffset={singSync[singSyncKey] ?? 0}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            volume={volume}
            resources={resources}
            session={singSession}
            libraryVersion={libraryVersion}
            track={audioMode}
            hasLocalAudio={hasAnyAudioTrack}
            workerConnected={workerConnected}
            youtubeTrack={youtubeTrack}
            trackAttachStatus={trackAttachStatus}
            audioProcessing={audioProcessing}
            audioError={audioError}
            onClearAudioError={() => setAudioError('')}
            onAttachTracks={handleAttachTracks}
            onTogglePlay={handleTogglePlay}
            onRestart={() => {
              handleSeek(0);
              setAutoplayNonce((n) => n + 1);
            }}
            onSeek={handleSeek}
            onChangeTrack={(track) => {
              saveSingTrack(track);
              handleChangeAudioMode(track);
            }}
            onStepKey={(direction) => handleChangeKeyShift(keyShift + direction)}
            onStepTempo={(direction) =>
              setPlaybackRate((prev) => {
                if (!usingYoutubeFallback) {
                  return Math.max(0.5, Math.min(1.5, Number((prev + direction * 0.1).toFixed(2))));
                }
                // YouTube only plays at these speeds.
                return (
                  (direction > 0
                    ? YOUTUBE_RATES.find((r) => r > prev + 0.01)
                    : YOUTUBE_RATES.filter((r) => r < prev - 0.01).at(-1)) ?? prev
                );
              })
            }
            onStepSync={(direction) =>
              setSingSync((prev) => ({
                ...prev,
                [singSyncKey]: Math.max(
                  -30,
                  Math.min(30, Number(((prev[singSyncKey] ?? 0) + direction * 0.1).toFixed(1)))
                ),
              }))
            }
            onChangeVolume={setVolume}
            onToggleStyleFlag={(key) =>
              setProject((prev) => ({
                ...prev,
                settings: { ...prev.settings, [key]: !prev.settings[key] },
              }))
            }
          />
        ) : (
          <>
            <StylePanel
              project={project}
              backgroundImage={bgImage}
              onUpdateProject={updateProjectWithHistory}
              onBackgroundLoaded={handleBackgroundLoaded}
              onPreview={setStylePreview}
            />

            <section className="flex flex-1 min-w-0 flex-col gap-2.5 overflow-y-auto bg-[#070b14] p-3">
              <StagePreview
                project={project}
                stylePreview={stylePreview}
                currentTime={currentTime}
                isPlaying={isPlaying}
                playbackRate={playbackRate}
                volume={volume}
                audioProcessing={audioProcessing}
                aiAligning={aiAligning}
                aiAlignStatus={aiAlignStatus}
                mrSyncing={mrSyncing}
                mrSyncStatus={mrSyncStatus}
                mrSyncMonitorOriginal={mrSyncMonitorOriginal}
                usingYoutubeFallback={usingYoutubeFallback}
                youtubeTrack={youtubeTrack}
                trackAttachStatus={trackAttachStatus}
                onAttachTracks={handleAttachTracks}
                audioError={audioError}
                selectedLineId={selectedLineId}
                resources={resources}
                onTogglePlay={handleTogglePlay}
                onChangeAudioMode={handleChangeAudioMode}
                onChangeKeyShift={handleChangeKeyShift}
                onAutoSyncMr={(slot) => runAutoSyncMr(slot)}
                onChangeMrSyncOffset={handleChangeMrSyncOffset}
                onChangeKaraokeSyncOffset={handleChangeKaraokeSyncOffset}
                onToggleMrSyncMonitor={() => setMrSyncMonitorOriginal((v) => !v)}
                onClearAudioError={() => setAudioError('')}
                onSeek={handleSeek}
                onChangeRate={setPlaybackRate}
                onChangeVolume={setVolume}
                onOpenSongSearch={() => openSongSearchModal()}
                onUpdateProject={updateProjectWithHistory}
                onSelectLine={handleSelectLine}
              />

              <Timeline
                project={project}
                audioBuffer={audioBuffer}
                currentTime={currentTime}
                selectedLineId={selectedLineId}
                uiTheme={uiTheme}
                onSeek={handleSeek}
                onSelectLine={handleSelectLine}
                onChangeLineTime={handleChangeLineTime}
              />
            </section>

            <LyricInspector
              project={project}
              currentTime={currentTime}
              selectedLineId={selectedLineId}
              isPlaying={isPlaying}
              aiAligning={aiAligning}
              aiAlignStatus={aiAlignStatus}
              aiAvailable={Boolean(workerHealth?.aiAudio)}
              changedIds={publishDiff.changedIds}
              following={followPlayback}
              onChangeFollowing={setFollowPlayback}
              onFollowLine={setSelectedLineId}
              onSelectLine={handleSelectLine}
              onSeek={handleSeek}
              onPlayFrom={(time) => {
                handleSeek(time);
                setAutoplayNonce((n) => n + 1);
              }}
              onTogglePlay={handleTogglePlay}
              onUpdateProject={updateProjectWithHistory}
              workerConnected={workerConnected}
              lyricsLoading={lyricsLoading}
              onOpenLyricsInput={() => setLyricsInputOpen(true)}
              onRunAiLyricsAlign={() => runAiLyricsForcedAlign()}
              onShiftAllLyrics={handleShiftAllLyrics}
              onLineDeleted={() =>
                showToast('소절을 삭제했습니다', { canUndoAction: true, durationMs: 4200 })
              }
            />
          </>
        )}
      </main>

      <ExportModal
        open={exportOpen}
        project={project}
        resources={resources}
        workerConnected={workerConnected}
        onOpenWorkerModal={() => {
          setExportOpen(false);
          setWorkerOpen(true);
        }}
        onClose={() => setExportOpen(false)}
      />

      {lyricsInputOpen && (
        <LyricsInputModal
          defaultQuery={`${project.title} ${project.artist}`.trim()}
          duration={project.duration}
          replacesExisting={project.lines.length > 0}
          onApply={handleApplyRawLyrics}
          onClose={() => setLyricsInputOpen(false)}
        />
      )}

      <WorkerStatusModal
        open={workerOpen}
        project={project}
        workerHealth={workerHealth}
        workerChecking={workerChecking}
        onRefreshWorker={() => refreshWorkerHealth()}
        onPublishCurrentSong={handlePublishCurrentSong}
        onClose={() => setWorkerOpen(false)}
      />

      <SongLibraryModal
        open={libraryModalOpen}
        isMobile={isMobile}
        initialTab={libraryHubTab}
        initialPublishOpen={libraryInitialPublish}
        initialSearchQuery={libraryInitialQuery}
        initialSearchNonce={librarySearchNonce}
        project={project}
        workerConnected={workerConnected}
        libraryVersion={libraryVersion}
        loadingVideoId={libraryLoadingId}
        loadingStatus={libraryLoadStatus}
        onStartWebSong={handleStartWebSong}
        onOpenSavedProject={handleOpenSavedProject}
        onYoutubeImported={handleYoutubeImported}
        onMrAudioLoaded={handleMrAudioLoaded}
        onKaraokeAudioLoaded={handleKaraokeAudioLoaded}
        onLoadSong={handleLoadLibrarySong}
        onPublishCurrentSong={handlePublishCurrentSong}
        onLibraryChanged={() => setLibraryVersion((v) => v + 1)}
        onOpenWorkerModal={() => {
          setLibraryModalOpen(false);
          setWorkerOpen(true);
          void refreshWorkerHealth();
        }}
        onClose={() => {
          setLibraryModalOpen(false);
          setLibraryInitialPublish(false);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        uiTheme={uiTheme}
        uiFontSize={uiFontSize}
        onChangeTheme={setUiTheme}
        onChangeFontSize={setUiFontSize}
        onOpenTour={isMobile ? undefined : handleOpenTour}
        onOpenWorkerModal={() => {
          setWorkerOpen(true);
          void refreshWorkerHealth();
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <OnboardingTour
        open={tourVisible}
        onClose={() => {
          try {
            window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
          } catch {
            // ignore
          }
          setTourOpen(false);
        }}
      />

      {ytDirectTapNeeded && isMobile && (
        <div className="fixed bottom-[160px] left-1/2 -translate-x-1/2 z-[60] w-[260px] rounded-xl border border-white/[0.16] bg-[#0d1322] px-3 py-2 text-[11px] text-slate-100 shadow-2xl backdrop-blur-md flex items-center justify-between gap-2">
          <span className="leading-snug">
            소리가 나오지 않으면 아래 ▶ 버튼을 한 번 눌러 시작해 주세요
          </span>
          <button
            type="button"
            onClick={() => {
              setYtDirectTapNeeded(false);
              ytControllerRef.current?.setInteractiveMode(false);
            }}
            aria-label="닫기"
            className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2.5 rounded-xl border lg:bottom-4 border-white/[0.14] bg-[#0d1322] px-3.5 py-2 text-xs text-slate-100 shadow-xl backdrop-blur-md"
        >
          <span>{toast.message}</span>
          {toast.canUndoAction && (
            <button
              type="button"
              onClick={handleUndo}
              className="rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-300 hover:bg-sky-500/25 transition"
            >
              되돌리기 (Ctrl+Z)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
