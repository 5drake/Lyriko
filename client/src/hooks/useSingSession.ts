import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addRecent,
  loadQueue,
  loadRecent,
  saveQueue,
  saveRecent,
  type SingSong,
} from '../services/singList';

interface SingSessionOptions {
  // Resolves to the song as it can be reopened later, or null when a newer request replaced it.
  openSong: (song: SingSong, isCurrent: () => boolean) => Promise<SingSong | null>;
  onReady: () => void;
  onError: (message: string) => void;
}

export function useSingSession({ openSong, onReady, onError }: SingSessionOptions) {
  const [queue, setQueue] = useState(loadQueue);
  const [recent, setRecent] = useState(loadRecent);
  const [loadingSong, setLoadingSong] = useState<SingSong | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => saveQueue(queue), [queue]);
  useEffect(() => saveRecent(recent), [recent]);

  const play = useCallback(
    async (song: SingSong) => {
      const token = ++tokenRef.current;
      const isCurrent = () => tokenRef.current === token;
      setQueue((prev) => prev.filter((s) => s.key !== song.key));
      setLoadingSong(song);
      try {
        const known = recent.find((s) => s.key === song.key);
        const opened = await openSong({ ...song, projectId: known?.projectId }, isCurrent);
        if (!opened || !isCurrent()) return;
        setRecent((prev) => addRecent(prev, opened));
        onReady();
      } catch (err) {
        if (isCurrent()) {
          onError(
            `"${song.title}"을(를) 열지 못했습니다. ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      } finally {
        if (isCurrent()) setLoadingSong(null);
      }
    },
    [recent, openSong, onReady, onError]
  );

  const cancel = useCallback(() => {
    tokenRef.current += 1;
    setLoadingSong(null);
  }, []);

  const enqueue = useCallback((song: SingSong) => {
    setQueue((prev) => (prev.some((s) => s.key === song.key) ? prev : [...prev, song]));
  }, []);

  const dequeue = useCallback((key: string) => {
    setQueue((prev) => prev.filter((s) => s.key !== key));
  }, []);

  const moveToTop = useCallback((key: string) => {
    setQueue((prev) => {
      const song = prev.find((s) => s.key === key);
      return song ? [song, ...prev.filter((s) => s.key !== key)] : prev;
    });
  }, []);

  const playNext = useCallback(() => {
    if (queue[0]) void play(queue[0]);
  }, [queue, play]);

  return {
    queue,
    recent,
    loadingSong,
    play,
    playNext,
    cancel,
    enqueue,
    dequeue,
    moveToTop,
  };
}

export type SingSession = ReturnType<typeof useSingSession>;
