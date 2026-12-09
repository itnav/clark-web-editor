import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createDefaultProject, createFile, createFolder } from './project.ts';
import { ProjectStorage } from './storage.ts';

/**
 * テスト。
 */
describe('ProjectStorage（IndexedDB への保存）', () => {
  it('保存がなければ null', async () => {
    expect(await new ProjectStorage(new IDBFactory()).load()).toBeNull();
  });

  it('保存して、別に開き直しても同じ中身が読める（空のフォルダや画像も）', async () => {
    const factory = new IDBFactory();
    const project = createDefaultProject();
    createFolder(project, '', 'css');
    createFolder(project, '', 'empty');
    createFile(project, 'css', 'style.css', 'h1 { color: red; }');
    createFile(project, '', 'cat.png', new Uint8Array([1, 2, 3]));
    await new ProjectStorage(factory).save(project, 'css/style.css');

    const loaded = await new ProjectStorage(factory).load();
    expect(loaded?.openPath).toBe('css/style.css');
    expect(loaded?.project.files.get('css/style.css')).toBe(
      'h1 { color: red; }',
    );
    expect(loaded?.project.files.get('cat.png')).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect([...(loaded?.project.folders ?? [])].toSorted()).toEqual([
      'css',
      'empty',
    ]);
  });

  it('上書き保存と消去', async () => {
    const storage = new ProjectStorage(new IDBFactory());
    const project = createDefaultProject();
    await storage.save(project, null);
    project.files.set('index.html', 'changed');
    await storage.save(project, 'index.html');
    const loaded = await storage.load();
    expect(loaded?.project.files.get('index.html')).toBe('changed');
    await storage.clear();
    expect(await storage.load()).toBeNull();
  });
});
