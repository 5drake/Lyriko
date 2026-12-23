import { useEffect, useRef } from 'react';
import type { KaraokeProject } from '@shared/types';
import {
  renderKaraokeFrame,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type RenderResources,
} from '../engine/karaokeRenderer';

interface StageCanvasProps {
  project: KaraokeProject;
  time: number;
  resources: RenderResources;
}

export function StageCanvas({ project, time, resources }: StageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) renderKaraokeFrame(ctx, project, time, resources);
  }, [project, time, resources]);

  // Ensure re-render once Google Fonts finish loading
  useEffect(() => {
    let alive = true;
    void document.fonts.ready.then(() => {
      const ctx = canvasRef.current?.getContext('2d');
      if (alive && ctx) renderKaraokeFrame(ctx, project, time, resources);
    });
    return () => {
      alive = false;
    };
  }, [project, time, resources]);

  return (
    <canvas
      ref={canvasRef}
      width={STAGE_WIDTH}
      height={STAGE_HEIGHT}
      className="h-full w-full object-contain"
    />
  );
}
