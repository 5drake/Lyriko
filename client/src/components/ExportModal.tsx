import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { ExportQualityPreset, KaraokeProject } from '@shared/types';
import { formatTime } from '@shared/timing';
import type { RenderResources } from '../engine/karaokeRenderer';
import { exportProjectToMp4, type ExportResult } from '../engine/videoExporter';

const QUALITY_META: Record<ExportQualityPreset, { mbps30: number; mbps60: number }> = {
  compact: { mbps30: 1.15, mbps60: 1.35 },
  balanced: { mbps30: 1.55, mbps60: 1.85 },
  high: { mbps30: 2.4, mbps60: 3.0 },
};

interface ExportModalProps {
  open: boolean;
  project: KaraokeProject;
  resources: RenderResources;
  workerConnected: boolean;
  onOpenWorkerModal: () => void;
  onClose: () => void;
}

export function ExportModal({
  open,
  project,
  resources,
  workerConnected,
  onOpenWorkerModal,
  onClose,
}: ExportModalProps) {
  const [fps, setFps] = useState<60 | 30>(30);
  const [quality, setQuality] = useState<ExportQualityPreset>('compact');
  const [preferWebCodecs, setPreferWebCodecs] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({
    frame: 0,
    totalFrames: 0,
    percent: 0,
    fps: 0,
    etaSeconds: 0,
    encoderUsed: '',
  });
  const [result, setResult] = useState<ExportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        e.preventDefault();
        setResult(null);
        setErrorMsg('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, exporting, onClose]);

  if (!open) return null;

  const handleStart = async () => {
    setExporting(true);
    setResult(null);
    setErrorMsg('');
    setProgress({
      frame: 0,
      totalFrames: 0,
      percent: 0,
      fps: 0,
      etaSeconds: 0,
      encoderUsed: '',
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await exportProjectToMp4({
        project,
        resources,
        fps,
        quality,
        preferWebCodecs,
        onProgress: setProgress,
        signal: controller.signal,
      });
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleClose = () => {
    if (exporting) {
      abortRef.current?.abort();
    }
    setResult(null);
    setErrorMsg('');
    onClose();
  };

  const estDuration = Math.max(
    4,
    project.duration || project.lines.reduce((m, l) => Math.max(m, l.endTime), 0) + 3
  );
  const qualityMeta = QUALITY_META[quality];
  const baseMbps = fps === 60 ? qualityMeta.mbps60 : qualityMeta.mbps30;
  const estMbps = project.settings.bgType === 'video' ? baseMbps * 1.55 : baseMbps;
  const estSizeMb = (estDuration * estMbps) / 8;
  const estSizeLabel = `약 ${estSizeMb < 10 ? estSizeMb.toFixed(1) : Math.round(estSizeMb)} MB`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) {
          handleClose();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#0d1322] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <span className="font-semibold text-slate-100 text-sm">MP4 내보내기</span>
          <button
            type="button"
            onClick={handleClose}
            title="닫기"
            aria-label="닫기"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Spec summary */}
          <div className="rounded-xl border border-white/[0.07] bg-black/30 p-3.5">
            <div className="grid grid-cols-[92px_1fr] gap-y-1.5 text-slate-400">
              <span>해상도</span>
              <span className="text-slate-200 font-medium tabular-nums">1920 × 1080</span>
              <span>길이</span>
              <span className="text-slate-200 font-medium tabular-nums">{formatTime(estDuration)}</span>
              <span>예상 용량</span>
              <span className="text-slate-200 font-medium tabular-nums">{estSizeLabel}</span>
              <span>음원</span>
              <span className="text-slate-200 font-medium">
                {project.audioMode === 'mr'
                  ? 'MR'
                  : project.audioMode === 'karaoke'
                  ? '노래방'
                  : '원곡'}
              </span>
              <span>키</span>
              <span className="text-slate-200 font-medium tabular-nums">
                {(() => {
                  const exportMode = project.audioMode ?? 'original';
                  const isOrigMode = exportMode !== 'mr' && exportMode !== 'karaoke';
                  const exportKey = isOrigMode ? 0 : (project.keyShift ?? 0);
                  return exportKey === 0 ? '원키' : `${exportKey > 0 ? '+' : ''}${exportKey}`;
                })()}
              </span>
              {((project.audioMode === 'mr' &&
                project.mrAudioFileId &&
                Math.abs(project.mrSyncOffset ?? 0) >= 0.001) ||
                ((project.audioMode === 'karaoke' ||
                  project.audioMode === 'mr-vocal' ||
                  project.audioMode === 'mr-melody') &&
                  ((project.karaokeAudioFileId &&
                    Math.abs(project.karaokeSyncOffset ?? 0) >= 0.001) ||
                    (!project.karaokeAudioFileId &&
                      project.mrAudioFileId &&
                      Math.abs(project.mrSyncOffset ?? 0) >= 0.001)))) && (
                <>
                  <span>싱크 보정</span>
                  <span className="text-slate-200 font-medium tabular-nums">
                    {(() => {
                      const off =
                        project.audioMode !== 'mr' && project.karaokeAudioFileId
                          ? (project.karaokeSyncOffset ?? 0)
                          : (project.mrSyncOffset ?? 0);
                      return `${off > 0 ? '+' : ''}${off.toFixed(2)}초`;
                    })()}
                  </span>
                </>
              )}
              <span>음원 파일</span>
              {(() => {
                const mode = project.audioMode ?? 'original';
                const activeName =
                  mode === 'mr'
                    ? project.mrAudioFileName || project.audioFileName
                    : mode === 'karaoke' && project.karaokeAudioFileName
                    ? project.karaokeAudioFileName
                    : mode === 'karaoke'
                    ? project.mrAudioFileName || project.audioFileName
                    : project.audioFileName;
                const hasExportAudio =
                  mode === 'mr'
                    ? Boolean(project.mrAudioFileId || project.audioFileId)
                    : mode === 'karaoke'
                    ? Boolean(
                        project.karaokeAudioFileId ||
                          project.mrAudioFileId ||
                          project.audioFileId
                      )
                    : Boolean(project.audioFileId);
                return (
                  <span
                    className={
                      hasExportAudio
                        ? 'min-w-0 truncate text-slate-200 font-medium'
                        : 'min-w-0 break-words text-amber-300'
                    }
                    title={activeName || undefined}
                  >
                    {activeName || '없음. 소리 없이 저장됩니다.'}
                  </span>
                );
              })()}
            </div>
          </div>

          {/* Options */}
          {!exporting && !result && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">화질</label>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as ExportQualityPreset)}
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-2 text-slate-100 focus:border-sky-400/60 focus:outline-none"
                >
                  <option value="compact">작은 용량 (권장)</option>
                  <option value="balanced">표준</option>
                  <option value="high">고화질</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">초당 프레임</label>
                <select
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value) as 60 | 30)}
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-2 text-slate-100 focus:border-sky-400/60 focus:outline-none"
                >
                  <option value={30}>30프레임 (권장)</option>
                  <option value={60}>60프레임 (더 부드러움)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">내보내기 방식</label>
                <select
                  value={preferWebCodecs ? 'webcodecs' : 'ffmpeg'}
                  onChange={(e) => setPreferWebCodecs(e.target.value === 'webcodecs')}
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-2 text-slate-100 focus:border-sky-400/60 focus:outline-none"
                >
                  <option value="webcodecs">빠르게 (권장)</option>
                  <option value="ffmpeg">호환 모드</option>
                </select>
              </div>
            </div>
          )}

          {/* Live progress */}
          {exporting && (
            <div className="rounded-xl border border-white/[0.08] bg-black/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between font-semibold text-slate-100">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                  MP4 내보내는 중
                </span>
                <span className="tabular-nums text-sm">{progress.percent}%</span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full bg-sky-400 transition-[width] duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>

              <div className="text-right text-slate-400 tabular-nums">
                남은 시간 약 {progress.etaSeconds}초
              </div>
            </div>
          )}

          {/* Error */}
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-rose-200 break-words">
              {errorMsg}
            </div>
          )}

          {/* Done */}
          {result && (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 space-y-3">
              <div className="font-semibold text-emerald-300 text-sm">MP4를 만들었습니다</div>
              <div className="text-slate-300 space-y-0.5 break-all tabular-nums">
                <div>파일명: {result.fileName}</div>
                <div>크기: {(result.fileSize / (1024 * 1024)).toFixed(2)} MB</div>
                <div>저장 위치: {result.filePath}</div>
              </div>
              <a
                href={result.downloadUrl}
                download={result.fileName}
                className="flex w-full items-center justify-center rounded-lg bg-sky-500 py-2.5 font-semibold text-slate-950 hover:bg-sky-400 transition"
              >
                MP4 내려받기
              </a>
            </div>
          )}

          {!workerConnected && !exporting && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-amber-200">
              <span>MP4 내보내기에는 로컬 워커가 필요합니다.</span>
              <button
                type="button"
                onClick={onOpenWorkerModal}
                className="shrink-0 rounded-lg border border-amber-400/40 px-3 py-1.5 font-semibold hover:bg-amber-500/20 transition"
              >
                워커 연결 안내
              </button>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex justify-end gap-2 pt-1">
            {exporting ? (
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-lg bg-rose-500 px-4 py-2 font-semibold text-white hover:bg-rose-400 transition"
              >
                내보내기 취소
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-4 py-2 font-medium text-slate-200 hover:bg-white/[0.09] transition"
                >
                  닫기
                </button>
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={!workerConnected}
                  className={`rounded-lg px-5 py-2 font-semibold disabled:opacity-40 transition ${
                    result
                      ? 'border border-white/[0.08] bg-white/[0.04] text-slate-200 hover:bg-white/[0.09]'
                      : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                  }`}
                >
                  {result ? '다시 내보내기' : '내보내기 시작'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
