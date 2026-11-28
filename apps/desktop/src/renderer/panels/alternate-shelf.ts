import type { CharacterDocument } from "@irudd/document";

export interface AlternateCover {
  id: string;
  project: string;
  title: string;
  thumbnail: string;
  savedAt: number;
  document: CharacterDocument;
}

let opened: Promise<IDBDatabase> | undefined;
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("irudd-desktop-alternates", 1);
    request.onupgradeneeded = () =>
      request.result
        .createObjectStore("covers", { keyPath: "id" })
        .createIndex("project", "project");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((e: unknown) => {
    opened = undefined;
    throw e;
  }));
}
async function transact<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("covers", mode),
      request = work(tx.objectStore("covers"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () =>
      reject(tx.error ?? new Error("The alternate shelf could not be saved."));
  });
}

export async function listAlternates(project: string): Promise<AlternateCover[]> {
  const records: unknown[] = await transact("readonly", (store) =>
    store.index("project").getAll(project),
  );
  return records.filter(
    (item): item is AlternateCover =>
      !!item &&
      typeof item === "object" &&
      "id" in item &&
      typeof item.id === "string" &&
      "project" in item &&
      item.project === project &&
      "title" in item &&
      typeof item.title === "string" &&
      "thumbnail" in item &&
      typeof item.thumbnail === "string" &&
      "savedAt" in item &&
      typeof item.savedAt === "number" &&
      "document" in item,
  );
}

const listeners = new Set<(project: string) => void>();

export function onAlternatesChange(listener: (project: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function saveAlternate(cover: AlternateCover): Promise<void> {
  await transact("readwrite", (store) => store.put(cover));
  listeners.forEach((listener) => listener(cover.project));
}

export async function removeAlternate(cover: AlternateCover): Promise<void> {
  await transact("readwrite", (store) => store.delete(cover.id));
  listeners.forEach((listener) => listener(cover.project));
}
