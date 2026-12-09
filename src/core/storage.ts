import { type FileContent, type Project } from './project.ts';

/**
 * ブラウザー内（IndexedDB）への保存と読み込み。 サーバーには何も送らない。
 */

/**
 * IndexedDB のデータベース名。 github.io では同じ組織の別サイトと保存場所（オリジン）を共有するため、ほかと重ならない名前にする。
 */
const DB_NAME = 'clark-web-editor';
/**
 * 保存場所（オブジェクトストア）の名前。
 */
const STORE_NAME = 'projects';
/**
 * プロジェクトを入れるキー（1つだけ保存する）。
 */
const PROJECT_KEY = 'current';
/**
 * 保存形式の版。形を変えたら上げる。
 */
const FORMAT_VERSION = 1;

/**
 * IndexedDB に入れる形。
 */
interface StoredProject {
  files: [string, FileContent][];
  folders: string[];
  openPath: string | null;
  savedAt: number;
  version: number;
}

/**
 * 読み込んだ内容。
 */
export interface LoadedProject {
  openPath: string | null;
  project: Project;
}

/**
 * IndexedDB の要求を Promise にする。
 *
 * @param request - IndexedDB の要求
 */
function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () =>
      reject(request.error ?? new Error('IndexedDB error')),
    );
  });
}

/**
 * 保存先。テストでは偽物の IndexedDB を渡せる。
 */
export class ProjectStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  /**
   * 保存してあるプロジェクトを読む。
   *
   * @returns 保存がなければ null
   */
  async load(): Promise<LoadedProject | null> {
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const stored = (await requestToPromise(
      transaction.objectStore(STORE_NAME).get(PROJECT_KEY),
    )) as StoredProject | undefined;
    if (!stored || stored.version !== FORMAT_VERSION) {
      return null;
    }
    return {
      openPath: stored.openPath,
      project: {
        files: new Map(stored.files),
        folders: new Set(stored.folders),
      },
    };
  }

  /**
   * プロジェクトを保存する。
   *
   * @param project  - プロジェクト
   * @param openPath - 開いているファイル
   */
  async save(project: Project, openPath: string | null): Promise<void> {
    const db = await this.open();
    const stored: StoredProject = {
      files: [...project.files],
      folders: [...project.folders],
      openPath,
      savedAt: Date.now(),
      version: FORMAT_VERSION,
    };
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(stored, PROJECT_KEY);
    await new Promise<void>((resolve, reject) => {
      transaction.addEventListener('complete', () => resolve());
      transaction.addEventListener('error', () =>
        reject(transaction.error ?? new Error('IndexedDB error')),
      );
      transaction.addEventListener('abort', () =>
        reject(transaction.error ?? new Error('IndexedDB abort')),
      );
    });
  }

  /**
   * 保存を消す。
   */
  async clear(): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    await requestToPromise(
      transaction.objectStore(STORE_NAME).delete(PROJECT_KEY),
    );
  }

  private open(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const request = this.factory.open(DB_NAME, 1);
      request.addEventListener('upgradeneeded', () => {
        request.result.createObjectStore(STORE_NAME);
      });
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () =>
        reject(request.error ?? new Error('IndexedDB error')),
      );
    });
    return this.dbPromise;
  }
}
