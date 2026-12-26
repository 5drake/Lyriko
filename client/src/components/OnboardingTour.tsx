import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';

export const TOUR_STORAGE_KEY = 'utakana_tour_done_v1';

interface TourPoint {
  label: string;
  text: string;
  needsWorker?: boolean;
}

interface TourStep {
  id: string;
  target: string | null;
  title: string;
  subtitle?: string;
  overviewComparison?: {
    webOnly: string[];
    withWorker: string[];
  };
  points: TourPoint[];
  shortcuts?: Array<{ keyLabel: string; action: string }>;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'overview',
    target: null,
    title: 'Lyriko 사용법',
    subtitle:
      '일본어 노래 가사에 한국어 발음과 번역을 붙여 부르고, 노래방 영상으로 저장할 수 있습니다.',
    overviewComparison: {
      webOnly: [
        '새 곡 검색',
        '가사와 발음 자동 입력',
        '가사, 싱크, 스타일 편집',
        '라이브러리에 올리기',
      ],
      withWorker: ['음원 내려받기', 'AI 싱크', '키 조절', 'MP4 내보내기'],
    },
    points: [
      {
        label: '작업 순서',
        text: '곡을 찾고, 발음과 싱크를 고치고, 스타일을 정한 뒤 MP4로 내보냅니다.',
      },
    ],
  },
  {
    id: 'worker',
    target: '[data-tour="worker-btn"]',
    title: '로컬 워커',
    points: [
      {
        label: '설치',
        text: '이 버튼을 누르면 설치 방법과 필요한 PC 사양이 나옵니다. Windows PC에서 쓸 수 있습니다.',
      },
      {
        label: '연결',
        text: '내 PC에서 Lyriko-Worker.bat을 실행하면 자동으로 연결됩니다.',
      },
    ],
  },
  {
    id: 'search',
    target: '[data-tour="topbar-song-search"]',
    title: '곡 찾기',
    points: [
      {
        label: '새 곡 검색',
        text: '영상을 고르고 시작하면 가사와 발음이 소절 단위 싱크로 들어갑니다. 로컬 워커가 연결되어 있으면 음원까지 가져와 AI 싱크를 맞추고, 공유 라이브러리에 없는 곡이면 자동으로 올립니다.',
      },
      {
        label: '공유 라이브러리',
        text: '다른 사용자가 올린 곡을 가사, 발음, 싱크까지 불러옵니다.',
      },
      {
        label: '내 작업',
        text: '편집한 곡은 이 브라우저에 자동 저장됩니다.',
      },
      {
        label: '라이브러리에 올리기',
        text: '오른쪽 위 [수정본 올리기]를 누르면 고친 발음, 번역, 싱크를 새 버전으로 공유합니다. 이전 버전도 남습니다.',
      },
    ],
    shortcuts: [{ keyLabel: 'Ctrl + K', action: '곡 검색' }],
  },
  {
    id: 'preview',
    target: '[data-tour="stage-preview"]',
    title: '재생',
    points: [
      {
        label: '음원',
        text: '원곡, MR, 노래방 중에서 고릅니다.',
      },
      {
        label: '키',
        text: 'MR과 노래방에서 위아래로 6키까지 바꿉니다.',
        needsWorker: true,
      },
      {
        label: 'MR 싱크',
        text: '[자동 맞춤]으로 원곡에 맞추고, [겹쳐 듣기]로 확인합니다.',
        needsWorker: true,
      },
    ],
    shortcuts: [
      { keyLabel: 'Space', action: '재생 / 일시정지' },
      { keyLabel: '← / →', action: '5초 이동' },
      { keyLabel: ', / .', action: '1프레임 이동' },
      { keyLabel: '[ / ]', action: '소절 시작 / 끝을 지금으로' },
      { keyLabel: 'Ctrl + Z', action: '실행 취소' },
    ],
  },
  {
    id: 'inspector',
    target: '[data-tour="lyric-inspector"]',
    title: '가사 편집',
    points: [
      {
        label: '발음',
        text: '소절을 누르면 펼쳐집니다. 단어를 누르고 후리가나를 고치면 발음도 바뀝니다. 읽는 법이 여러 개면 후보를 눌러 고릅니다.',
      },
      {
        label: '소절 싱크',
        text: '노래를 들으며 시작과 끝의 [지금]을 누르거나, 타임라인에서 소절을 끌어 맞춥니다. [따라가기]를 켜면 재생 중인 소절이 펼쳐집니다.',
      },
      {
        label: '순서 바꾸기',
        text: '목록에서 소절을 끌어 옮깁니다. 시간 자리는 그대로 있고 가사만 바뀝니다.',
      },
      {
        label: 'AI 싱크',
        text: '[도구]에서 [AI 싱크 맞추기]를 누르면 단어까지 맞춥니다.',
        needsWorker: true,
      },
    ],
  },
  {
    id: 'export',
    target: '[data-tour="sidebar-style"]',
    title: '꾸미기와 MP4 내보내기',
    points: [
      {
        label: '꾸미기',
        text: '테마, 글자, 배경, 효과를 눌러 화면을 바꿉니다. 마음에 드는 모습은 내 스타일로 저장합니다.',
      },
      {
        label: 'MP4 내보내기',
        text: '오른쪽 위 [MP4 내보내기]를 누르면 1920 × 1080 영상으로 저장합니다.',
        needsWorker: true,
      },
    ],
  },
];

interface OnboardingTourProps {
  open: boolean;
  onClose: () => void;
}

interface SpotlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function OnboardingTour({ open, onClose }: OnboardingTourProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [spot, setSpot] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    if (open) {
      setStepIdx(0);
    }
  }, [open]);

  const finishTour = useCallback(() => {
    try {
      window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    onClose();
  }, [onClose]);

  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];

  const measureTarget = useCallback(() => {
    if (!step.target) {
      setSpot(null);
      return;
    }
    const el = document.querySelector(step.target);
    if (!el) {
      setSpot(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      setSpot(null);
      return;
    }
    const pad = 6;
    setSpot({
      left: Math.max(4, r.left - pad),
      top: Math.max(4, r.top - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  }, [step.target]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => measureTarget());
    const t = window.setTimeout(() => measureTarget(), 80);
    const t2 = window.setTimeout(() => measureTarget(), 260);
    window.addEventListener('resize', measureTarget);
    let ro: ResizeObserver | null = null;
    const targetEl = step.target ? document.querySelector(step.target) : null;
    if (typeof ResizeObserver !== 'undefined' && targetEl) {
      ro = new ResizeObserver(() => measureTarget());
      ro.observe(targetEl);
      if (targetEl.parentElement) ro.observe(targetEl.parentElement);
    }
    void document.fonts?.ready.then(() => measureTarget());
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measureTarget);
      ro?.disconnect();
    };
  }, [open, step.target, measureTarget]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishTour();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (stepIdx < TOUR_STEPS.length - 1) {
          setStepIdx((i) => i + 1);
        } else {
          finishTour();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (stepIdx > 0) {
          setStepIdx((i) => i - 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIdx, finishTour]);

  if (!open) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1366;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
  const cardW = Math.min(step.overviewComparison ? 492 : 356, vw - 24);
  const shortcutsH = !step.shortcuts ? 0 : step.shortcuts.length > 2 ? 70 : 40;
  const estCardH = step.overviewComparison ? 450 : 156 + step.points.length * 90 + shortcutsH;

  let cardLeft = clamp((vw - cardW) / 2, 12, vw - cardW - 12);
  let cardTop = clamp((vh - estCardH) / 2, 12, vh - estCardH - 12);

  if (spot) {
    const rightEdge = spot.left + spot.width;
    const bottomEdge = spot.top + spot.height;
    const isTopBarTarget = spot.top < 72;
    if (isTopBarTarget && bottomEdge + 14 + estCardH <= vh - 12) {
      cardLeft = clamp(spot.left, 12, vw - cardW - 12);
      cardTop = bottomEdge + 14;
    } else if (rightEdge + 16 + cardW <= vw - 12) {
      cardLeft = rightEdge + 16;
      cardTop = clamp(spot.top, 12, vh - estCardH - 12);
    } else if (spot.left - 16 - cardW >= 12) {
      cardLeft = spot.left - 16 - cardW;
      cardTop = clamp(spot.top, 12, vh - estCardH - 12);
    } else if (bottomEdge + 14 + estCardH <= vh - 12) {
      cardLeft = clamp(spot.left, 12, vw - cardW - 12);
      cardTop = bottomEdge + 14;
    } else if (spot.top - 14 - estCardH >= 12) {
      cardLeft = clamp(spot.left, 12, vw - cardW - 12);
      cardTop = spot.top - 14 - estCardH;
    } else {
      cardLeft = clamp((vw - cardW) / 2, 12, vw - cardW - 12);
      cardTop = clamp(vh - estCardH - 18, 12, vh - estCardH - 12);
    }
  }

  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label="Lyriko 사용법"
    >
      {/* Dimmed backdrop when target isn't spotlighted */}
      {!spot && (
        <div
          className="fixed inset-0 bg-[#040812]/75 backdrop-blur-[1px]"
          onClick={finishTour}
        />
      )}

      {/* Spotlight Ring Cutout */}
      {spot && (
        <>
          <div
            className="fixed inset-0 bg-transparent"
            onClick={finishTour}
          />
          <div
            className="fixed pointer-events-none rounded-xl border-2 border-sky-400/90"
            style={{
              left: spot.left,
              top: spot.top,
              width: spot.width,
              height: spot.height,
              boxShadow: '0 0 0 9999px rgba(4, 8, 18, 0.74)',
            }}
          />
        </>
      )}

      {/* Floating Guide Card */}
      <div
        className="fixed z-10 overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#0d1424] p-4 text-xs shadow-2xl"
        style={{
          left: cardLeft,
          top: cardTop,
          width: cardW,
          maxHeight: vh - cardTop - 12,
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[11px] text-slate-400 tabular-nums">
            {stepIdx + 1} / {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={finishTour}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white transition"
            title="사용법 닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <h3 className="text-sm font-semibold text-white mb-1.5">{step.title}</h3>
        {step.subtitle && (
          <p className="text-xs leading-relaxed text-slate-300 mb-3">
            {step.subtitle}
          </p>
        )}

        {step.overviewComparison && (
          <div className="mb-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5 space-y-1.5">
              <div className="font-semibold text-slate-100">로컬 워커 없이 되는 기능</div>
              <ul className="space-y-1 text-slate-300">
                {step.overviewComparison.webOnly.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5 space-y-1.5">
              <div className="font-semibold text-slate-100">로컬 워커가 필요한 기능</div>
              <ul className="space-y-1 text-slate-300">
                {step.overviewComparison.withWorker.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <ul className="space-y-2 text-xs">
          {step.points.map((pt) => (
            <li key={pt.label}>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <strong className="font-semibold text-white">{pt.label}</strong>
                {pt.needsWorker && (
                  <span className="text-[11px] text-slate-400">로컬 워커 필요</span>
                )}
              </div>
              <div className="text-slate-300 mt-0.5 leading-relaxed">{pt.text}</div>
            </li>
          ))}
        </ul>

        {step.shortcuts && step.shortcuts.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {step.shortcuts.map((sc) => (
              <span
                key={sc.keyLabel}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-black/40 px-2 py-0.5 text-[11px]"
              >
                <kbd className="font-sans font-semibold text-slate-200">{sc.keyLabel}</kbd>
                <span className="text-slate-400">{sc.action}</span>
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.07]">
          <div className="flex items-center gap-1.5">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                className={`h-2 rounded-full transition-[width,background-color] ${
                  idx === stepIdx
                    ? 'w-5 bg-sky-400'
                    : idx < stepIdx
                    ? 'w-2 bg-sky-400/45 hover:bg-sky-400/75'
                    : 'w-2 bg-white/15 hover:bg-white/30'
                }`}
                title={s.title}
                aria-label={s.title}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            {!isLast && (
              <button
                type="button"
                onClick={finishTour}
                className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200 transition whitespace-nowrap"
              >
                건너뛰기
              </button>
            )}

            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/[0.1] transition whitespace-nowrap"
              >
                이전
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  finishTour();
                } else {
                  setStepIdx((i) => i + 1);
                }
              }}
              className="rounded-lg bg-sky-500 px-3 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 transition whitespace-nowrap"
            >
              {isLast ? '시작하기' : '다음'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
