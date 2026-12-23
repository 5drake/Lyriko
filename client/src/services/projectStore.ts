import type { KaraokeProject } from '@shared/types';

const DB_NAME = 'lyriko';
const PROJECTS = 'projects';
const MEDIA = 'media';
const MAX_PROJECTS = 50;
const MAX_SING_ONLY = 30;
const LOCAL_MEDIA_PREFIX = 'local_';

// Songs opened just to sing are kept so they reopen quickly, but they are not the user's work.
export type StoredProject = KaraokeProject & { singOnly?: boolean };

export type SavedProjectSummary = Pick<
  KaraokeProject,
  'id' | 'title' | 'artist' | 'updatedAt' | 'duration'
> & { lineCount: number; artworkUrl?: string };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(PROJECTS, { keyPath: 'id' });
        req.result.createObjectStore(MEDIA);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function readAll(): Promise<StoredProject[]> {
  const all = (await run(PROJECTS, 'readonly', (s) => s.getAll())) as StoredProject[];
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveLocalProject(project: StoredProject): Promise<void> {
  await run(PROJECTS, 'readwrite', (s) =>
    s.put({ ...project, updatedAt: new Date().toISOString() })
  );
}

export async function loadLatestLocalProject(): Promise<StoredProject | null> {
  return (await readAll()).find((p) => !p.singOnly) ?? null;
}

export async function loadLocalProject(id: string): Promise<StoredProject | null> {
  return ((await run(PROJECTS, 'readonly', (s) => s.get(id))) as StoredProject) ?? null;
}

export async function listLocalProjects(): Promise<SavedProjectSummary[]> {
  return (await readAll())
    .filter((p) => !p.singOnly)
    .map((p) => ({
      id: p.id,
      title: p.title,
      artist: p.artist,
      updatedAt: p.updatedAt,
      duration: p.duration,
      lineCount: p.lines.length,
      artworkUrl: p.settings.albumArtUrl,
    }));
}

export async function deleteLocalProject(id: string): Promise<void> {
  await run(PROJECTS, 'readwrite', (s) => s.delete(id));
}

export function isLocalMediaId(id?: string): boolean {
  return Boolean(id?.startsWith(LOCAL_MEDIA_PREFIX));
}

export async function saveLocalMedia(file: File): Promise<{ id: string; url: string }> {
  const id = `${LOCAL_MEDIA_PREFIX}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  await run(MEDIA, 'readwrite', (s) => s.put(file, id));
  return { id, url: URL.createObjectURL(file) };
}

export async function loadLocalMediaUrl(id: string): Promise<string | null> {
  const blob = (await run(MEDIA, 'readonly', (s) => s.get(id))) as Blob | undefined;
  return blob ? URL.createObjectURL(blob) : null;
}

// Called once at startup, before any new background can be added, so nothing in use is unreferenced.
export async function pruneLocalStore(): Promise<void> {
  const projects = await readAll();
  const kept = [
    ...projects.filter((p) => !p.singOnly).slice(0, MAX_PROJECTS),
    ...projects.filter((p) => p.singOnly).slice(0, MAX_SING_ONLY),
  ];
  for (const old of projects) {
    if (!kept.includes(old)) await deleteLocalProject(old.id);
  }
  const used = new Set(kept.map((p) => p.settings.bgFileId));
  const mediaIds = (await run(MEDIA, 'readonly', (s) => s.getAllKeys())) as string[];
  for (const id of mediaIds) {
    if (!used.has(id)) await run(MEDIA, 'readwrite', (s) => s.delete(id));
  }
}
