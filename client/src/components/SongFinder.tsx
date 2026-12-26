import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpToLine, Loader2, X } from 'lucide-react';
import type { LibrarySongSummary } from '@shared/types';
import { formatTime } from '@shared/timing';
import { isYoutubeLink, searchYoutubeTracksApi, type SongSuggestTrack } from '../api';
import type { SingSession } from '../hooks/useSingSession';
import { listLibrarySongs } from '../services/communityDb';
import { songKey, type SingSong } from '../services/singList';
import {
  findSongs,
  hasHangul,
  leadArtist,
  mainArtist,
  scoreSong,
  toKanaQuery,
  WHOLE_TITLE_SCORE,
} from '../services/songMatch';
import { learnTitleReadings, searchStoreSongs } from '../services/songSearch';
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
  // The store writes some titles twice: "晩餐歌 - Bansanka"
  const [head, reading] = title.split(' - ');
  const a = normalizeTitle(artist);
  return library.find((item) => {
    if (videoIds.includes(item.youtubeVideoId)) return true;
    const itemTitle = normalizeTitle(item.title);
    const itemArtist = normalizeTitle(item.artist);
    return (
      (itemTitle === normalizeTitle(title) ||
        (Boolean(reading) &&
          itemTitle === normalizeTitle(head) &&
          scoreSong(item, reading) === WHOLE_TITLE_SCORE)) &&
      Boolean(a && itemArtist) &&
      (itemArtist.includes(a) || a.includes(itemArtist))
    );
  });
}

function uniqueByKey(songs: SingSong[]): SingSong[] {
  const seen = new Set<string>();
  return songs.filter((s) => !seen.has(s.key) && Boolean(seen.add(s.key)));
}

function fromStore(tracks: SongSuggestTrack[], library: LibrarySongSummary[]): SingSong[] {
  return tracks
    .filter((t) => !OTHER_VERSION_RE.test(`${t.trackName} ${t.artistName}`))
    .map((t) => {
      const shared = findInLibrary(library, t.trackName, t.artistName);
      return shared
        ? fromLibrary(shared)
        : {
            key: songKey(t.trackName, t.artistName),
            title: t.trackName,
            artist: t.artistName,
            duration: t.duration,
          };
    });
}

const STORE_DELAY_MS = 450;
const RELATED_DELAY_MS = 700;
// Each lookup costs the search server several YouTube requests, so typing has to settle first.
const YOUTUBE_DELAY_MS = 1200;
const MAX_STORE_RESULTS = 12;
const MAX_RELATED = 8;

interface DeepSearch {
  query: string;
  status: 'loading' | 'done' | 'error';
  song?: SingSong;
  error?: string;
}

type Category = 'popular' | 'latest' | 'recent';
const CATEGORIES: Array<[Category, string]> = [
  ['popular', '인기'],
  ['latest', '새로 올라온 곡'],
  ['recent', '최근 부른 곡'],
];

interface SongFinderProps {
  view: 'find' | 'queue';
  query: string;
  submitNonce: number;
  libraryVersion: number;
  currentVideoId?: string;
  session: SingSession;
  onPicked: () => void;
  onFind: () => void;
}

export function SongFinder({
  view,
  query,
  submitNonce,
  libraryVersion,
  currentVideoId,
  session,
  onPicked,
  onFind,
}: SongFinderProps) {
  const [category, setCategory] = useState<Category>('popular');
  const [library, setLibrary] = useState<LibrarySongSummary[] | null>(null);
  const [store, setStore] = useState<{
    query: string;
    tracks: SongSuggestTrack[];
    unavailable: boolean;
  }>({ query: '', tracks: [], unavailable: false });
  const [artistTracks, setArtistTracks] = useState<{
    artist: string;
    tracks: SongSuggestTrack[];
  }>({ artist: '', tracks: [] });
  const [readingsVersion, setReadingsVersion] = useState(0);
  const [deep, setDeep] = useState<DeepSearch | null>(null);
  // A half-typed Korean syllable ("카이ㅂ") would search for something nobody meant.
  const q = query.trim().replace(/[ㄱ-ㅎㅏ-ㅣ]+$/, '').trim();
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

  const hasQuery = q.length > 0 && !isLink;
  useEffect(() => {
    if (!hasQuery || !library) return;
    let cancelled = false;
    void learnTitleReadings(library).then((learned) => {
      if (learned && !cancelled) setReadingsVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [hasQuery, library]);

  useEffect(() => {
    if (q.length < 2 || isLink) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchStoreSongs(q).then((res) => {
        if (!cancelled) setStore({ query: q, ...res });
      });
    }, STORE_DELAY_MS);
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

  // A pasted link has exactly one answer, so it is looked up right away.
  useEffect(() => {
    if (q && isLink) void searchYoutube(q);
  }, [q, isLink]);
  useEffect(() => {
    if (submitNonce > 0 && q && !isLink) void searchYoutube(q);
  }, [submitNonce]);

  const shared = useMemo(
    () => (q ? findSongs(library ?? [], q).map(fromLibrary) : []),
    [q, library, readingsVersion]
  );
  const storeDone = hasQuery && store.query === q;
  const results = useMemo(() => {
    if (!q) return [];
    const deepSong = deep?.query === q && deep.song ? [deep.song] : [];
    const fromStoreSongs = storeDone
      ? uniqueByKey(fromStore(store.tracks, library ?? [])).slice(0, MAX_STORE_RESULTS)
      : [];
    return uniqueByKey([...deepSong, ...shared, ...fromStoreSongs]);
  }, [q, library, shared, store, storeDone, deep]);

  // The store guesses badly at translated titles and loanwords; YouTube uploads carry both names.
  const needsYoutube =
    storeDone &&
    !store.unavailable &&
    shared.length === 0 &&
    (results.length === 0 || (hasHangul(q) && toKanaQuery(q) === null));
  const youtubeAsked = deep?.query === q;
  useEffect(() => {
    if (!needsYoutube || youtubeAsked) return;
    const timer = window.setTimeout(() => void searchYoutube(q), YOUTUBE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [needsYoutube, youtubeAsked, q]);

  const topArtist = leadArtist(results[0]?.artist ?? '');
  const topArtistKey = mainArtist(topArtist);
  const byTopArtist = (song: { artist: string }) => mainArtist(song.artist) === topArtistKey;
  const sameArtistCount =
    results.filter(byTopArtist).length + (library ?? []).filter(byTopArtist).length;
  const needsArtistTracks = storeDone && Boolean(topArtistKey) && sameArtistCount < MAX_RELATED;
  useEffect(() => {
    if (!needsArtistTracks || artistTracks.artist === topArtistKey) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchStoreSongs(topArtist).then(({ tracks }) => {
        if (!cancelled) setArtistTracks({ artist: topArtistKey, tracks });
      });
    }, RELATED_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsArtistTracks, topArtistKey]);

  const related = useMemo(() => {
    if (!topArtistKey) return [];
    const listed = new Set(results.map((s) => s.key));
    const more = [
      ...(storeDone ? store.tracks : []),
      ...(artistTracks.artist === topArtistKey ? artistTracks.tracks : []),
    ];
    return uniqueByKey([
      ...(library ?? []).map(fromLibrary),
      ...fromStore(more, library ?? []),
    ])
      .filter((s) => byTopArtist(s) && !listed.has(s.key))
      .slice(0, MAX_RELATED);
  }, [results, topArtistKey, library, store, storeDone, artistTracks]);

  const row = (song: SingSong, detail: ReactNode, actions: ReactNode, index?: number) => (
    <li key={song.key} className="sing-row">
      {index !== undefined && <span className="sing-row-no">{index + 1}</span>}
      <div className="sing-row-text">
        <b title={song.title}>{song.title}</b>
        <small title={song.artist}>{song.artist}</small>
        {detail && <small>{detail}</small>}
      </div>
      {actions}
    </li>
  );

  const start = (song: SingSong) => {
    void session.play(song);
    onPicked();
  };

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
          aria-label={`${song.title} 시작`}
          onClick={() => start(song)}
        >
          시작
        </button>
      </>
    );
  };

  if (view === 'queue') {
    return session.queue.length === 0 ? (
      <div className="sing-list">
        <div className="sing-none">
          <p>예약한 곡이 없습니다. 노래를 찾아 예약하면 이어서 나옵니다.</p>
          <button type="button" className="sing-add" onClick={onFind}>
            노래 찾기
          </button>
        </div>
      </div>
    ) : (
      <div className="sing-list">
        <ul>
          {session.queue.map((song, i) =>
            row(
              song,
              null,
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
                <button
                  type="button"
                  className="sing-go"
                  aria-label={`${song.title} 시작`}
                  onClick={() => start(song)}
                >
                  시작
                </button>
              </>,
              i
            )
          )}
        </ul>
      </div>
    );
  }

  if (q) {
    const deepNow = deep?.query === q ? deep : null;
    const resultRow = (song: SingSong) =>
      row(
        song,
        <>
          {formatTime(song.duration)}
          {song.libraryId && <span className="sing-synced">싱크 맞춤</span>}
        </>,
        pickActions(song)
      );
    const searching = !isLink && q.length >= 2 && !storeDone;
    return (
      <div className="sing-list">
        <h2>
          검색 결과 <span role="status">{searching ? '찾는 중' : `${results.length}곡`}</span>
        </h2>
        <ul>{results.map(resultRow)}</ul>
        {storeDone && store.unavailable && (
          <p className="sing-none" role="alert">
            새 곡 검색이 잠시 막혔습니다. 1분쯤 뒤에 다시 찾거나 YouTube에서 찾아보세요.
          </p>
        )}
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
          !deepNow &&
          !searching && (
            <div className="sing-none">
              <p>찾는 곡이 없으면 제목과 가수를 넣고 YouTube에서 찾아보세요.</p>
              <button type="button" className="sing-add" onClick={() => void searchYoutube(q)}>
                YouTube에서 찾기
              </button>
            </div>
          )
        )}
        {related.length > 0 && (
          <>
            <h2>{topArtist}의 다른 곡</h2>
            <ul>{related.map(resultRow)}</ul>
          </>
        )}
      </div>
    );
  }

  const recent = session.recent;
  const listed =
    category === 'recent'
      ? recent
      : library &&
        [...library]
          .sort((a, b) =>
            category === 'popular'
              ? (b.upvotes ?? 0) - (a.upvotes ?? 0)
              : (b.updatedAt || '').localeCompare(a.updatedAt || '')
          )
          .map(fromLibrary);

  return (
    <>
      <div className="sing-cats" role="group" aria-label="곡 목록">
        {CATEGORIES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={category === id}
            onClick={() => setCategory(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="sing-list" key={category}>
        {!listed ? (
          <p className="sing-none sing-inline">
            <Loader2 className="animate-spin" />
            목록을 불러오는 중입니다.
          </p>
        ) : listed.length === 0 ? (
          <p className="sing-none">
            {category === 'recent' ? '아직 부른 곡이 없습니다.' : '공유 라이브러리를 불러오지 못했습니다.'}
          </p>
        ) : (
          <ul>
            {listed.map((song, i) =>
              row(song, null, pickActions(song), category === 'popular' ? i : undefined)
            )}
          </ul>
        )}
      </div>
    </>
  );
}
