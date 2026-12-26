import { useEffect, useRef } from 'react';
import {
  createDefaultProject,
  type LyricLine,
  type RenderSettings,
  type SpectrumData,
} from '@shared/types';
import { renderKaraokeFrame, STAGE_HEIGHT, STAGE_WIDTH } from '../engine/karaokeRenderer';

type ThumbScene = 'full' | 'background' | 'visualizer';

const THUMB_WIDTH = 288;
const THUMB_HEIGHT = 162;
const SAMPLE_TIME = 4;

function sampleLine(
  id: string,
  startTime: number,
  koTranslation: string,
  words: Array<[string, string, string]>
): LyricLine {
  const length = 3.2 / words.length;
  return {
    id,
    startTime,
    endTime: startTime + 3.2,
    jpText: words.map(([jp]) => jp).join(''),
    koTranslation,
    segments: words.map(([jp, ruby, koPron], i) => ({
      id: `${id}_${i}`,
      jp,
      ruby,
      koPron,
      startTime: startTime + i * length,
      endTime: startTime + (i + 1) * length,
    })),
  };
}

const SAMPLE_LINES = [
  sampleLine('a', 2, '노래가 들려와', [
    ['歌が', 'うた', '우타가'],
    ['聞こえる', 'き', '키코에루'],
  ]),
  sampleLine('b', 6.6, '밤하늘 너머로', [
    ['夜空の', 'よぞら', '요조라노'],
    ['向こうへ', 'む', '무코오에'],
  ]),
];

// One loud moment, so the cards show the shapes and not the near-silent idle state.
const SAMPLE_SPECTRUM: SpectrumData = {
  fps: 1,
  bands: 64,
  totalFrames: 1,
  data: Uint8Array.from({ length: 64 }, (_, i) =>
    Math.round(150 + 60 * Math.sin(i * 0.9) + 45 * Math.sin(i * 2.3 + 1))
  ),
};

function sceneSettings(settings: RenderSettings, scene: ThumbScene): RenderSettings {
  // Lyrics at their real size are unreadable in a card this small.
  if (scene === 'full') return { ...settings, layoutMode: 'auto', fontScale: 1.9 };
  if (scene === 'background') {
    return { ...settings, showVisualizer: false, showProgressBar: false, bgDim: 0, bgBlur: 0 };
  }
  return {
    ...settings,
    bgType: 'gradient',
    bgLoopStyle: 'classic-bokeh',
    showParticles: false,
    showProgressBar: false,
    showVisualizer: true,
  };
}

// Rings and bars are thin lines that vanish at card size, so those cards show a closer view.
function visibleArea(settings: RenderSettings, scene: ThumbScene) {
  if (scene === 'full' || (scene === 'background' && settings.bgType !== 'gradient')) {
    return { x: 0, y: 0, width: STAGE_WIDTH, height: STAGE_HEIGHT };
  }
  const alongBottom =
    scene === 'visualizer' &&
    settings.visualizerStyle !== 'cd-radial' &&
    settings.visualizerStyle !== 'dual-ring';
  const zoom = alongBottom ? 0.3 : 0.7;
  const width = STAGE_WIDTH * zoom;
  const height = STAGE_HEIGHT * zoom;
  return {
    x: (STAGE_WIDTH - width) / 2,
    y: alongBottom ? STAGE_HEIGHT - height : (STAGE_HEIGHT - height) / 2,
    width,
    height,
  };
}

// One full-size frame per animation frame keeps the panel responsive while it fills in.
const jobs = new Set<() => void>();
let running = false;
function runJobs(): void {
  const [job] = jobs;
  if (!job) {
    running = false;
    return;
  }
  jobs.delete(job);
  job();
  window.requestAnimationFrame(runJobs);
}
function schedule(job: () => void): () => void {
  jobs.add(job);
  if (!running) {
    running = true;
    window.requestAnimationFrame(runJobs);
  }
  return () => jobs.delete(job);
}

let stage: HTMLCanvasElement | null = null;

interface StyleThumbProps {
  settings: RenderSettings;
  scene?: ThumbScene;
  image?: HTMLImageElement | null;
}

export function StyleThumb({ settings, scene = 'full', image = null }: StyleThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const key = JSON.stringify(sceneSettings(settings, scene));

  useEffect(() => {
    let cancel = () => {};
    let alive = true;
    void document.fonts.ready.then(() => {
      if (!alive) return;
      cancel = schedule(() => {
        const target = canvasRef.current?.getContext('2d');
        if (!target) return;
        if (!stage) {
          stage = document.createElement('canvas');
          stage.width = STAGE_WIDTH;
          stage.height = STAGE_HEIGHT;
        }
        // Blur and glow are in device pixels, so the frame is drawn at full size and then shrunk.
        const ctx = stage.getContext('2d');
        if (!ctx) return;
        renderKaraokeFrame(
          ctx,
          {
            ...createDefaultProject(),
            duration: 12,
            lines: scene === 'full' ? SAMPLE_LINES : [],
            settings: JSON.parse(key) as RenderSettings,
          },
          SAMPLE_TIME,
          { bgImage: image, spectrum: SAMPLE_SPECTRUM }
        );
        target.imageSmoothingQuality = 'high';
        const { x, y, width, height } = visibleArea(settings, scene);
        target.drawImage(stage, x, y, width, height, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
      });
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [key, scene, image]);

  return (
    <canvas
      ref={canvasRef}
      width={THUMB_WIDTH}
      height={THUMB_HEIGHT}
      className="deco-thumb"
      aria-hidden="true"
    />
  );
}
