import type { ActiveSession, RecordingMarker, RecordingMeta, StorageInfo } from '../types/audio';

const DB_NAME = 'fieldmic-offline-db';
const DB_VERSION = 1;
const STORE_RECORDINGS = 'recordings';
const STORE_CHUNKS = 'chunks';
const STORE_SESSIONS = 'sessions';

interface ChunkRecord {
  recordingId: string;
  index: number;
  blob: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
        const recStore = db.createObjectStore(STORE_RECORDINGS, { keyPath: 'id' });
        recStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, {
          keyPath: ['recordingId', 'index'],
        });
        chunkStore.createIndex('byRecording', 'recordingId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Unable to open local audio database.'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export async function createSession(session: ActiveSession): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_SESSIONS, 'readwrite');
  tx.objectStore(STORE_SESSIONS).put(session);
  await txDone(tx);
}

export async function appendChunk(
  recordingId: string,
  index: number,
  blob: Blob,
  sessionUpdate: Partial<ActiveSession>
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_CHUNKS, STORE_SESSIONS], 'readwrite');
  const chunkRecord: ChunkRecord = { recordingId, index, blob };
  tx.objectStore(STORE_CHUNKS).put(chunkRecord);

  const sessionStore = tx.objectStore(STORE_SESSIONS);
  const getReq = sessionStore.get(recordingId);
  getReq.onsuccess = () => {
    const existing = getReq.result as ActiveSession | undefined;
    if (existing) {
      sessionStore.put({
        ...existing,
        ...sessionUpdate,
        updatedAt: Date.now(),
      });
    }
  };

  await txDone(tx);
}

export async function updateSessionMeta(
  recordingId: string,
  update: Partial<ActiveSession>
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_SESSIONS, 'readwrite');
  const store = tx.objectStore(STORE_SESSIONS);
  const getReq = store.get(recordingId);
  getReq.onsuccess = () => {
    const existing = getReq.result as ActiveSession | undefined;
    if (existing) {
      store.put({ ...existing, ...update, updatedAt: Date.now() });
    }
  };
  await txDone(tx);
}

export async function finalizeSession(meta: RecordingMeta): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_RECORDINGS, STORE_SESSIONS], 'readwrite');
  tx.objectStore(STORE_RECORDINGS).put(meta);
  tx.objectStore(STORE_SESSIONS).delete(meta.id);
  await txDone(tx);
}

export async function getOrphanedSessions(): Promise<ActiveSession[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_SESSIONS, 'readonly');
  const all = (await reqToPromise(tx.objectStore(STORE_SESSIONS).getAll())) as ActiveSession[];
  return all.filter((s) => s.chunkCount > 0 || s.sizeBytes > 0).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteChunksForRecording(db: IDBDatabase, recordingId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readwrite');
    const index = tx.objectStore(STORE_CHUNKS).index('byRecording');
    const range = IDBKeyRange.only(recordingId);
    const cursorReq = index.openKeyCursor(range);
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        tx.objectStore(STORE_CHUNKS).delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed deleting chunks.'));
  });
}

export async function discardSession(sessionId: string): Promise<void> {
  const db = await openDB();
  await deleteChunksForRecording(db, sessionId);
  const tx = db.transaction(STORE_SESSIONS, 'readwrite');
  tx.objectStore(STORE_SESSIONS).delete(sessionId);
  await txDone(tx);
}

export async function listRecordings(): Promise<RecordingMeta[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_RECORDINGS, 'readonly');
  const items = (await reqToPromise(tx.objectStore(STORE_RECORDINGS).getAll())) as RecordingMeta[];
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRecordingBlob(recordingId: string, mimeType: string): Promise<Blob> {
  const db = await openDB();
  const tx = db.transaction(STORE_CHUNKS, 'readonly');
  const index = tx.objectStore(STORE_CHUNKS).index('byRecording');
  const records = (await reqToPromise(index.getAll(IDBKeyRange.only(recordingId)))) as ChunkRecord[];
  records.sort((a, b) => a.index - b.index);
  const blobs = records.map((r) => r.blob);
  const resolvedType = mimeType || blobs[0]?.type || 'audio/webm';
  return new Blob(blobs, { type: resolvedType });
}

export async function renameRecording(id: string, title: string): Promise<RecordingMeta | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
  const store = tx.objectStore(STORE_RECORDINGS);
  const existing = (await reqToPromise(store.get(id))) as RecordingMeta | undefined;
  if (!existing) return null;
  const updated: RecordingMeta = { ...existing, title: title.trim() || existing.title };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function updateRecordingMarkers(
  id: string,
  markers: RecordingMarker[]
): Promise<RecordingMeta | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
  const store = tx.objectStore(STORE_RECORDINGS);
  const existing = (await reqToPromise(store.get(id))) as RecordingMeta | undefined;
  if (!existing) return null;
  const updated: RecordingMeta = {
    ...existing,
    markers: [...markers].sort((a, b) => a.timeMs - b.timeMs),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function updateRecordingNotes(
  id: string,
  notes: string
): Promise<RecordingMeta | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
  const store = tx.objectStore(STORE_RECORDINGS);
  const existing = (await reqToPromise(store.get(id))) as RecordingMeta | undefined;
  if (!existing) return null;
  const updated: RecordingMeta = { ...existing, notes };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await openDB();
  await deleteChunksForRecording(db, id);
  const tx = db.transaction(STORE_RECORDINGS, 'readwrite');
  tx.objectStore(STORE_RECORDINGS).delete(id);
  await txDone(tx);
}

export async function getStorageInfo(): Promise<StorageInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageBytes: 0, quotaBytes: 0, freeBytes: 0, persisted: false, supported: false };
  }
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    ]);
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    return {
      usageBytes,
      quotaBytes,
      freeBytes: Math.max(0, quotaBytes - usageBytes),
      persisted,
      supported: true,
    };
  } catch {
    return { usageBytes: 0, quotaBytes: 0, freeBytes: 0, persisted: false, supported: false };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Generates a downsampled preview peak array for an imported or recovered blob.
 */
export async function computeWaveformPeaks(blob: Blob, barCount = 96): Promise<number[]> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const arrayBuf = await blob.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      const channel = audioBuf.getChannelData(0);
      const blockSize = Math.max(1, Math.floor(channel.length / barCount));
      const peaks: number[] = [];
      let maxPeak = 0.01;
      for (let i = 0; i < barCount; i++) {
        const start = i * blockSize;
        const end = Math.min(channel.length, start + blockSize);
        let peak = 0;
        const step = Math.max(1, Math.floor((end - start) / 256));
        for (let j = start; j < end; j += step) {
          const v = Math.abs(channel[j]);
          if (v > peak) peak = v;
        }
        peaks.push(peak);
        if (peak > maxPeak) maxPeak = peak;
      }
      return peaks.map((p) => Number((p / maxPeak).toFixed(3)));
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch {
    return Array.from({ length: barCount }, () => 0.18);
  }
}
