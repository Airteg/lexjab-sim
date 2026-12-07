// Saving run JSON files into a folder chosen once (File System Access API, Chrome / Edge on a PC).
// File names: YYYY-MM-DD_NN.json — local date of the browser and the next number for that date.
// In the folder the number comes from the files already there; for plain downloads (tablet) from a counter in localStorage.

/** Minimal typings: the File System Access API is not fully in lib.dom. */
interface PermissionedHandle extends FileSystemDirectoryHandle {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
  keys(): AsyncIterableIterator<string>;
}
type DirPicker = (o?: { id?: string; mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;

const DB = 'lexjab-sim';
const STORE = 'handles';
const KEY = 'run-folder';
const COUNTER_KEY = 'lexjab-sim/download-counter';

/** True where the site can write into a chosen folder. */
export function folderSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** Local date of the browser, YYYY-MM-DD. */
export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const fileName = (date: string, n: number) => `${date}_${String(n).padStart(2, '0')}.json`;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = op(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** The folder chosen earlier, if any (no permission check). */
export async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return ((await idb<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get(KEY))) ?? null);
  } catch {
    return null;
  }
}

/** Asks the user for a folder and remembers it. Must run from a click. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  const picker = (window as unknown as { showDirectoryPicker: DirPicker }).showDirectoryPicker;
  const h = await picker({ id: 'lexjab-runs', mode: 'readwrite' });
  await idb('readwrite', (s) => s.put(h, KEY));
  return h;
}

/** Write permission for the folder; asks once per browser session. Must run from a click. */
async function canWrite(h: FileSystemDirectoryHandle): Promise<boolean> {
  const p = h as PermissionedHandle;
  if ((await p.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await p.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Next free name for today in the folder: one more than the largest number already there. */
async function nextNameIn(h: FileSystemDirectoryHandle, date: string): Promise<string> {
  const re = new RegExp(`^${date}_(\\d+)\\.json$`);
  let max = 0;
  for await (const name of (h as PermissionedHandle).keys()) {
    const m = re.exec(name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return fileName(date, max + 1);
}

/** Writes the text as the next file of today. Returns the file name. */
export async function saveToFolder(h: FileSystemDirectoryHandle, text: string): Promise<string> {
  if (!(await canWrite(h))) throw new Error('немає дозволу на запис у теку');
  const name = await nextNameIn(h, today());
  const file = await h.getFileHandle(name, { create: true });
  const w = await file.createWritable();
  await w.write(text);
  await w.close();
  return name;
}

/** Name for a plain download: today's date and the next number of this browser's counter. */
export function nextDownloadName(): string {
  const date = today();
  let n = 1;
  try {
    const c = JSON.parse(localStorage.getItem(COUNTER_KEY) ?? 'null') as { date: string; n: number } | null;
    if (c && c.date === date) n = c.n + 1;
    localStorage.setItem(COUNTER_KEY, JSON.stringify({ date, n }));
  } catch {
    // storage unavailable: always _01
  }
  return fileName(date, n);
}
