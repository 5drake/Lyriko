import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpToLine, Loader2, X } from 'lucide-react';
import type { LibrarySongSummary } from '@shared/types';
import { formatTime } from '@shared/timing';
import { isYoutubeLink, searchItunesSongs, searchYoutubeTracksApi } from '../api';
import type { SingSession } from '../hooks/useSingSession';
import { listLibrarySongs } from '../services/communityDb';
import { songKey, type SingSong } from '../services/singList';
import { normalizeTitle } from '../services/youtubeAlternates';

const OTHER_VERSION_RE =
  /オルゴール|orgel|music box|カラオケ|karaoke|instrumental|off vocal|\bcover\b|カバー|ピアノ|piano|8bit|\blive\b|歌っちゃ王/i;

function fromLibrary(item: LibrarySongSummary): SingSong {
  return {
    key: item.youtubeVideoId,
    title: item.title,
    artist: item.artist,
    duration: item.duration,
    libraryId: item.youtubeVideoId,
  };
}

function findInLibrary(
  library: LibrarySongSummary[],
  title: string,
  artist: string,
  videoIds: string[] = []
): LibrarySongSummary | undefined {
  const t = normalizeTitle(title);
  const a = normalizeTitle(artist);
  return library.find((item) => {
    if (videoIds.includes(item.youtubeVideoId)) return true;
    const itemArtist = normalizeTitle(item.artist);
    return (
      normalizeTitle(item.title) === t &&
      Boolean(a && itemArtist) &&
      (itemArtist.includes(a) || a.includes(itemArtist))
    );
  });
}

function uniqueByKey(songs: SingSong[]): SingSong[] {
  const seen = new Set<string>();
  return songs.filter((s) => !seen.has(s.key) && Boolean(seen.add(s.key)));
}

interface DeepSearch {
  query: string;
  status: 'loading' | 'done' | 'error';
  song?: SingSong;
  error?: string;
}

interface SongFinderProps {
  query: string;
  submitNonce: number;
  libraryVersion: number;
  currentVideoId?: string;
  session: SingSession;
  onPicked: () => void;
}

export function SongFinder({
  query,
  submitNonce,
  libraryVersion,
  currentVideoId,
  session,
  onPicked,
}: SongFinderProps) {
  const [library, setLibrary] = useState<LibrarySongSummary[] | null>(null);
  const [suggested, setSuggested] = useState<{ query: string; songs: SingSong[] }>({
    query: '',
    songs: [],
  });
  const [deep, setDeep] = useState<DeepSearch | null>(null);
  const q = query.trim();
  const isLink = isYoutubeLink(q);

  useEffect(() => {
    let cancelled = false;
    void listLibrarySongs({ sort: 'recommended', limit: 300 }).then((res) => {
      if (!cancelled) setLibrary(res.items);
    });
    return () => {
      cancelled = true;
    };
  }, [libraryVersion]);

  useEffect(() => {
    if (q.length < 2 || isLink) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchItunesSongs(q, 25)
        .catch(() => [])
        .then((tracks) => {
          if (cancelled) return;
          setSuggested({
            query: q,
            songs: tracks
              .filter((t) => !OTHER_VERSION_RE.test(`${t.trackName} ${t.artistName}`))
              .map((t) => ({
                key: songKey(t.trackName, t.artistName),
                title: t.trackName,
                artist: t.artistName,
                duration: t.duration,
              })),
          });
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, isLink]);

  const searchYoutube = async (text: string) => {
    setDeep({ query: text, status: 'loading' });
    const settle = (next: DeepSearch) =>
      setDeep((prev) => (prev?.query === text ? next : prev));
    try {
      const res = await searchYoutubeTracksApi(text);
      const original = res.recommended.original;
      if (!original) throw new Error('재생할 영상을 찾지 못했습니다.');
      const title = res.resolvedSong?.title || original.title;
      const artist = res.resolvedSong?.artist || original.channel;
      const shared = findInLibrary(library ?? [], title, artist, [original.videoId]);
      settle({
        query: text,
        status: 'done',
        song: shared
          ? fromLibrary(shared)
          : {
              key: isYoutubeLink(text) ? original.videoId : songKey(title, artist),
              title,
              artist,
              duration: original.duration,
              pick: {
                original,
                mr: res.recommended.mr,
                karaoke: res.recommended.karaoke,
                resolvedSong: res.resolvedSong,
              },
            },
      });
    } catch (err) {
      settle({
        query: text,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // A pasted link has exactly one answer, so it is looked up right away; words wait for Enter
  // because each lookup costs the search server several YouTube requests.
  useEffect(() => {
    if (q && isLink) void searchYoutube(q);
  }, [q, isLink]);
  useEffect(() => {
    if (submitNonce > 0 && q && !isLink) void searchYoutube(q);
  }, [submitNonce]);

  const results = useMemo(() => {
    if (!q) return [];
    const words = q.toLowerCase().split(/\s+/);
    const fromShared = (library ?? [])
      .filter((item) => {
        const hay = `${item.title} ${item.artist}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .map(fromLibrary);
    const fromSuggest = (suggested.query === q ? suggested.songs : []).map((song) => {
      const shared = findInLibrary(library ?? [], song.title, song.artist);
      return shared ? fromLibrary(shared) : song;
    });
    const deepSong = deep?.query === q && deep.song ? [deep.song] : [];
    return uniqueByKey([...deepSong, ...fromShared, ...fromSuggest]);
  }, [q, library, suggested, deep]);

  const row = (song: SingSong, detail: string, actions: ReactNode, index?: number) => (
    <li key={song.key} className="sing-row">
      {index !== undefined && <span className="sing-row-no">{index + 1}</span>}
      <div className="sing-row-text">
        <b title={song.title}>{song.title}</b>
        <small title={song.artist}>{song.artist}</small>
        {detail && (
          <small className={song.libraryId ? 'sing-synced' : undefined}>{detail}</small>
        )}
      </div>
      {actions}
    </li>
  );

  const playingKey =
    currentVideoId &&
    session.recent.find((s) => (s.libraryId ?? s.videoId) === currentVideoId)?.key;

  const pickActions = (song: SingSong) => {
    if (session.loadingSong?.key === song.key) {
      return (
        <span className="sing-hint sing-inline">
          <Loader2 className="animate-spin" />
          여는 중
        </span>
      );
    }
    if (playingKey === song.key) return <span className="sing-hint">부르는 중</span>;
    const queued = session.queue.some((s) => s.key === song.key);
    return (
      <>
        <button
          type="button"
          className="sing-add"
          aria-label={`${song.title} 예약`}
          disabled={queued}
          onClick={() => session.enqueue(song)}
        >
          {queued ? '예약됨' : '예약'}
        </button>
        <button
          type="button"
          className="sing-go"
          aria-label={`${song.title} 부르기`}
          onClick={() => {
            void session.play(song);
            onPicked();
          }}
        >
          부르기
        </button>
      </>
    );
  };

  if (q) {
    const deepNow = deep?.query === q ? deep : null;
    return (
      <div className="sing-list">
        <h2>
          검색 결과 <span role="status">{results.length}곡</span>
        </h2>
        <ul>
          {results.map((song) =>
            row(
              song,
              `${song.libraryId ? '싱크 맞춤' : '가사 자동 입력'} · ${formatTime(song.duration)}`,
              pickActions(song)
            )
          )}
        </ul>
        {deepNow?.status === 'loading' ? (
          <p className="sing-none sing-inline" role="status">
            <Loader2 className="animate-spin" />
            YouTube에서 찾는 중입니다.
          </p>
        ) : deepNow?.status === 'error' ? (
          <p className="sing-none" role="alert">
            {deepNow.error}
          </p>
        ) : (
          !deepNow && (
            <div className="sing-none">
              <p>찾는 곡이 없으면 제목과 가수를 넣고 YouTube에서 찾아보세요.</p>
              <button type="button" className="sing-add" onClick={() => void searchYoutube(q)}>
                YouTube에서 찾기
              </button>
            </div>
          )
        )}
      </div>
    );
  }

  return (
    <div className="sing-list">
      <h2>
        다음 곡 <span>{session.queue.length > 0 ? `${session.queue.length}곡 예약` : ''}</span>
      </h2>
      {session.queue.length === 0 ? (
        <p className="sing-none">예약한 곡이 없습니다. 노래를 찾아 예약하세요.</p>
      ) : (
        <ul>
          {session.queue.map((song, i) =>
            row(
              song,
              '',
              <>
                {i > 0 && (
                  <button
                    type="button"
                    className="sing-icon"
                    aria-label={`${song.title} 맨 앞으로`}
                    title="맨 앞으로"
                    onClick={() => session.moveToTop(song.key)}
                  >
                    <ArrowUpToLine />
                  </button>
                )}
                <button
                  type="button"
                  className="sing-icon"
                  aria-label={`${song.title} 예약 취소`}
                  title="예약 취소"
                  onClick={() => session.dequeue(song.key)}
                >
                  <X />
                </button>
              </>,
              i
            )
          )}
        </ul>
      )}
      {session.recent.length > 0 && (
        <>
          <h2>최근에 부른 곡</h2>
          <ul>{session.recent.map((song) => row(song, '', pickActions(song)))}</ul>
        </>
      )}
      <h2>
        공유 라이브러리 <span>{library ? `${library.length}곡` : ''}</span>
      </h2>
      {library === null ? (
        <p className="sing-none sing-inline">
          <Loader2 className="animate-spin" />
          목록을 불러오는 중입니다.
        </p>
      ) : (
        <ul>{library.map((item) => row(fromLibrary(item), '', pickActions(fromLibrary(item))))}</ul>
      )}
    </div>
  );
}
