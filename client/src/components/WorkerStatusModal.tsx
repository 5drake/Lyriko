import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, X } from 'lucide-react';
import type { KaraokeProject, WorkerHealthResponse } from '@shared/types';
import { getSavedWorkerOverrideUrl, setWorkerBaseUrl } from '../workerClient';
import { getCommunityDbStatus } from '../services/communityDb';

interface WorkerStatusModalProps {
  open: boolean;
  project: KaraokeProject;
  workerHealth: WorkerHealthResponse | null;
  workerChecking: boolean;
  onRefreshWorker: () => Promise<void>;
  onPublishCurrentSong: () => Promise<{
    savedTo: 'supabase' | 'local-server' | 'local-cache';
    ok: boolean;
    pendingSuggestion?: boolean;
    error?: string;
  }>;
  onClose: () => void;
}

export function WorkerStatusModal({
  open,
  project,
  workerHealth,
  workerChecking,
  onRefreshWorker,
  onPublishCurrentSong,
  onClose,
}: WorkerStatusModalProps) {
  const [workerUrlInput, setWorkerUrlInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState('');

  useEffect(() => {
    if (open) {
      setWorkerUrlInput(getSavedWorkerOverrideUrl());
      setPublishMsg('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const dbStatus = getCommunityDbStatus();
  const gpuInfo = workerHealth?.gpu;
  const unavailable = workerHealth
    ? [
        !workerHealth.aiAudio && 'AI 싱크',
        !workerHealth.kuromojiReady && '발음 변환',
        !workerHealth.ffmpeg && 'MP4 내보내기',
      ].filter(Boolean)
    : [];

  const handleApplyUrl = async () => {
    setWorkerBaseUrl(workerUrlInput);
    await onRefreshWorker();
  };

  const handlePublish = async () => {
    setPublishing(true);
    setPublishMsg('');
    try {
      const res = await onPublishCurrentSong();
      if (res.pendingSuggestion) {
        setPublishMsg('검수가 끝나 잠긴 곡이라 수정 제안으로 올렸습니다.');
      } else if (res.savedTo === 'supabase' && res.ok) {
        setPublishMsg('공유 라이브러리에 올렸습니다.');
      } else if (res.savedTo === 'local-server' && res.ok) {
        setPublishMsg('로컬 워커의 라이브러리에 저장했습니다.');
      } else if (res.ok) {
        setPublishMsg('공유 라이브러리에 연결되어 있지 않아 이 브라우저에만 저장했습니다.');
      } else {
        setPublishMsg(res.error || '올리지 못했습니다. 다시 시도해 주세요.');
      }
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/[0.1] bg-[#0d1322] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <span className="font-semibold text-slate-100 text-sm">로컬 워커</span>
          <button
            type="button"
            onClick={onClose}
            title="닫기"
            aria-label="닫기"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
          {/* Local Worker Status */}
          <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">연결 상태</span>
              {workerChecking ? (
                <span className="rounded-md border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                  확인 중
                </span>
              ) : workerHealth?.ok ? (
                <span className="rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  연결됨
                </span>
              ) : (
                <span className="rounded-md border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  연결 안 됨
                </span>
              )}
            </div>

            {workerHealth?.ok ? (
              <>
                <div className="grid grid-cols-[90px_1fr] gap-y-1 text-slate-400">
                  <span>처리 장치</span>
                  <span className="font-medium text-slate-100">
                    {gpuInfo?.available ? gpuInfo.name : 'CPU'}
                  </span>
                </div>
                {unavailable.length > 0 && (
                  <p className="text-amber-300">지금 쓸 수 없는 기능: {unavailable.join(', ')}</p>
                )}
              </>
            ) : (
              <p className="text-slate-300 leading-relaxed">
                키 조절, 음원 내려받기, AI 싱크, MP4 내보내기에 필요합니다. 이 PC에서 로컬 워커를
                실행하면 자동으로 연결됩니다.
              </p>
            )}

            <label htmlFor="worker-url" className="block text-slate-400">
              로컬 워커 주소 (비워 두면 기본 주소로 연결)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="worker-url"
                type="text"
                value={workerUrlInput}
                onChange={(e) => setWorkerUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:3840"
                className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                disabled={workerChecking}
                className="shrink-0 rounded-lg border border-white/[0.1] bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/[0.12] disabled:opacity-50 transition"
              >
                다시 연결
              </button>
            </div>
          </div>

          {/* Install steps */}
          <div className="rounded-xl border border-white/[0.08] bg-black/25 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">설치 방법</span>
              <a
                href="https://github.com/5drake/Lyriko/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/[0.12] transition shrink-0"
              >
                <span>GitHub에서 내려받기</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-slate-300 leading-relaxed">
              <li>
                <code className="break-all text-slate-100">Lyriko-Worker-Portable.zip</code>을 내려받아
                압축을 풉니다.
              </li>
              <li>
                푼 폴더에서 <code className="break-all text-slate-100">Lyriko-Worker.bat</code>을
                더블클릭합니다.
              </li>
              <li>
                &quot;Windows의 PC 보호&quot; 창이 뜨면 [추가 정보]를 누르고 [실행]을 누릅니다.
                서명되지 않은 개인 배포 파일이라 나오는 경고입니다.
              </li>
              <li>
                처음에는 필요한 프로그램을 내려받느라 약 3~5분 걸립니다. 끝날 때까지 검은 창을 닫지
                마세요.
              </li>
            </ol>
            <p className="text-slate-400 leading-relaxed">
              Node.js를 내려받지 못했다고 나오면{' '}
              <a
                href="https://nodejs.org"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 underline decoration-sky-400/40 underline-offset-2 hover:text-sky-200"
              >
                nodejs.org
              </a>
              에서 LTS 버전을 설치하거나 터미널에서{' '}
              <code className="text-slate-200">winget install OpenJS.NodeJS.LTS</code>를 실행한 뒤 다시
              시작하세요.
            </p>
            <p className="text-slate-400 leading-relaxed">
              지우려면 검은 창을 닫고 압축을 푼 폴더를 삭제하세요.
            </p>
          </div>

          {/* PC Minimum / Recommended Specs */}
          <div className="rounded-xl border border-white/[0.08] bg-black/25 p-3.5 space-y-2">
            <div className="font-semibold text-slate-100">필요한 PC 사양</div>

            <div className="overflow-hidden rounded-lg border border-white/[0.08]">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.03] text-slate-300">
                    <th className="px-2.5 py-1.5 font-semibold w-[84px]">항목</th>
                    <th className="px-2.5 py-1.5 font-semibold">최소</th>
                    <th className="px-2.5 py-1.5 font-semibold">권장</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-slate-300">
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-400">운영체제</td>
                    <td colSpan={2} className="px-2.5 py-1.5">
                      Windows 10, 11 (64비트)
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-400">그래픽카드</td>
                    <td className="px-2.5 py-1.5">NVIDIA GTX 16, RTX 20 이상 (VRAM 6 GB 이상)</td>
                    <td className="px-2.5 py-1.5">RTX 3060 (VRAM 8~12 GB) 이상, 최신 드라이버</td>
                  </tr>
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-400">메모리</td>
                    <td className="px-2.5 py-1.5">8 GB</td>
                    <td className="px-2.5 py-1.5">16 GB 이상</td>
                  </tr>
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-400">저장 공간</td>
                    <td className="px-2.5 py-1.5">10 GB</td>
                    <td className="px-2.5 py-1.5">15 GB 이상</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-slate-400 leading-relaxed">
              NVIDIA 그래픽카드가 없어도 실행되지만 AI 싱크가 더 오래 걸립니다.
            </p>
          </div>

          {/* Shared library */}
          <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">공유 라이브러리</span>
              {!dbStatus.configured && (
                <span className="rounded-md border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                  연결 안 됨
                </span>
              )}
            </div>

            <p className="text-slate-400 leading-relaxed">
              지금 연 곡의 가사, 싱크, 발음, 번역을 공유합니다. 음원 파일은 올라가지 않습니다.
            </p>

            <div className="flex items-center justify-between gap-2">
              <span
                className={`min-w-0 text-slate-300 ${project.youtubeVideoId ? 'truncate' : ''}`}
              >
                {project.youtubeVideoId
                  ? project.title
                  : 'YouTube에서 가져온 곡만 올릴 수 있습니다.'}
              </span>
              <button
                type="button"
                disabled={
                  publishing || !project.youtubeVideoId || project.lines.length === 0
                }
                onClick={handlePublish}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition shrink-0"
              >
                {publishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                라이브러리에 올리기
              </button>
            </div>

            {publishMsg && (
              <div
                role="status"
                className="break-words rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1.5 text-slate-200"
              >
                {publishMsg}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 py-1.5 text-slate-200 hover:bg-white/[0.09] transition"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
