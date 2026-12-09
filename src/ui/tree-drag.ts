/**
 * ファイル一覧のドラッグ＆ドロップ（移動）。
 *
 * iOS Safari では HTML5 の drag イベントが不安定なので、Pointer Events で自前に作る。
 *
 * - タッチ：長押し（{@link LONG_PRESS_MS}）でつかむ。長押しの前に指が動いたら、ふつうのスクロールとして扱う
 * - マウス：押したまま少し動かすとつかむ
 * - つかんでいる間は、落とし先のフォルダを強調する。移せない場所なら理由を出す
 * - Esc（マウス）・画面の外へ出す・指をもう1本置く、でやめられる
 */

import { dirname as parentOf } from '../core/path.ts';
import { folderLabel } from '../core/project.ts';

/**
 * 長押しとみなす時間（ミリ秒）。
 */
const LONG_PRESS_MS = 400;
/**
 * 長押しの間に、これより指が動いたらスクロールとみなす（px）。
 */
const TOUCH_SLOP = 10;
/**
 * マウスでこれより動かしたらつかむ（px）。
 */
const MOUSE_SLOP = 6;
/**
 * 一覧の上下の端からこの距離に来たら自動でスクロールする（px）。
 */
const EDGE = 40;

/**
 * 呼ぶ側に任せる処理。
 */
export interface TreeDragHandlers {
  /**
   * 移せるか調べる（今と同じ場所のときは呼ばない）。移せなければ理由、移せれば null。
   */
  check: (path: string, folder: string) => string | null;
  /**
   * 落としたときの処理（移せない場所に落としたときも呼ぶ。理由を知らせるのは呼ぶ側）。
   */
  drop: (path: string, folder: string) => void;
}

/**
 * つかみ始める前の状態。
 */
interface Pending {
  item: HTMLElement;
  path: string;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * つかんでいる状態。
 */
interface Dragging {
  folder: string | null;
  /**
   * つかんでから動かしたか（動かさずに離したら、ふつうのタップとして扱う）
   */
  moved: boolean;
  startX: number;
  startY: number;
  ghost: HTMLElement;
  item: HTMLElement;
  path: string;
  pointerId: number;
  x: number;
  y: number;
}

/**
 * ファイル一覧のドラッグ＆ドロップ。
 */
export class TreeDrag {
  private dragging: Dragging | null = null;
  private pending: Pending | null = null;
  private scrollFrame = 0;
  private suppressClickUntil = 0;

  constructor(
    private readonly tree: HTMLElement,
    private readonly handlers: TreeDragHandlers,
  ) {
    tree.addEventListener('pointerdown', (event) => this.onDown(event));
    // つかんでいる間は、指を動かしてもスクロールしないようにする（passive: false が必要）
    tree.addEventListener(
      'touchmove',
      (event) => {
        if (this.dragging) {
          event.preventDefault();
        }
      },
      { passive: false },
    );
    tree.addEventListener('touchstart', (event) => {
      // 指が2本になったらやめる（拡大・縮小など）
      if (event.touches.length > 1) {
        this.cancel();
      }
    });
    // 長押しで出るメニュー（Android の Chrome など）を出さない
    tree.addEventListener('contextmenu', (event) => {
      if (this.pending || this.dragging) {
        event.preventDefault();
      }
    });
    // ドラッグのあとの click で、ファイルが開かないようにする
    tree.addEventListener(
      'click',
      (event) => {
        if (performance.now() < this.suppressClickUntil) {
          event.stopPropagation();
          event.preventDefault();
        }
      },
      true,
    );
    globalThis.addEventListener('pointermove', (event) => this.onMove(event));
    globalThis.addEventListener('pointerup', (event) => this.onUp(event));
    globalThis.addEventListener('pointercancel', (event) => {
      if (
        event.pointerId === this.pending?.pointerId ||
        event.pointerId === this.dragging?.pointerId
      ) {
        this.cancel();
      }
    });
    globalThis.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.dragging) {
        event.preventDefault();
        this.cancel();
      }
    });
    globalThis.addEventListener('blur', () => this.cancel());
  }

  /**
   * つかんでいるか。
   */
  get active(): boolean {
    return this.dragging !== null;
  }

  private onDown(event: PointerEvent): void {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button)) {
      return;
    }
    this.cancel();
    // 新しく押したら、前のドラッグのあとの click を無視するのはやめる
    this.suppressClickUntil = 0;
    const item = (event.target as HTMLElement).closest<HTMLElement>(
      '.tree-item[data-path]',
    );
    const path = item?.dataset.path;
    if (!item || !path) {
      // いちばん上のフォルダはつかめない
      return;
    }
    const pending: Pending = {
      item,
      path,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      timer: undefined,
    };
    if (event.pointerType === 'mouse') {
      // 文字が選ばれないようにする
      event.preventDefault();
    } else {
      pending.timer = setTimeout(() => {
        if (this.pending === pending) {
          this.start(pending, pending.startX, pending.startY);
        }
      }, LONG_PRESS_MS);
    }
    this.pending = pending;
  }

  private onMove(event: PointerEvent): void {
    const { pending } = this;
    if (pending && event.pointerId === pending.pointerId) {
      const distance = Math.hypot(
        event.clientX - pending.startX,
        event.clientY - pending.startY,
      );
      if (pending.pointerType === 'mouse') {
        if (distance > MOUSE_SLOP) {
          this.start(pending, event.clientX, event.clientY);
        }
      } else if (distance > TOUCH_SLOP) {
        // 長押しの前に動いた＝スクロール
        this.cancel();
      }
      return;
    }
    const { dragging } = this;
    if (dragging && event.pointerId === dragging.pointerId) {
      event.preventDefault();
      this.moveTo(event.clientX, event.clientY);
    }
  }

  private onUp(event: PointerEvent): void {
    if (event.pointerId === this.pending?.pointerId) {
      this.cancel();
      return;
    }
    const { dragging } = this;
    if (!dragging || event.pointerId !== dragging.pointerId) {
      return;
    }
    this.moveTo(event.clientX, event.clientY);
    const { folder, path } = dragging;
    this.finish();
    if (folder !== null && parentOf(path) !== folder) {
      this.handlers.drop(path, folder);
    }
  }

  private start(pending: Pending, x: number, y: number): void {
    clearTimeout(pending.timer);
    this.pending = null;
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'drag-ghost-name';
    name.textContent = `${pending.item.querySelector('.tree-icon')?.textContent ?? ''} ${pending.path.slice(pending.path.lastIndexOf('/') + 1)}`;
    const note = document.createElement('span');
    note.className = 'drag-ghost-note';
    ghost.append(name, note);
    document.body.append(ghost);
    pending.item.classList.add('is-dragging');
    this.tree.classList.add('is-drag-active');
    document.body.classList.add('is-dragging-file');
    this.dragging = {
      folder: null,
      ghost,
      moved: false,
      startX: x,
      startY: y,
      item: pending.item,
      path: pending.path,
      pointerId: pending.pointerId,
      x,
      y,
    };
    navigator.vibrate?.(15);
    this.moveTo(x, y);
    this.autoScroll();
  }

  /**
   * 指（マウス）の位置に合わせて、落とし先を決めて強調する。
   *
   * @param x - 画面上の x
   * @param y - 画面上の y
   */
  private moveTo(x: number, y: number): void {
    const { dragging } = this;
    if (!dragging) {
      return;
    }
    dragging.x = x;
    dragging.y = y;
    if (Math.hypot(x - dragging.startX, y - dragging.startY) > TOUCH_SLOP) {
      dragging.moved = true;
    }
    dragging.ghost.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y - 52)}px)`;
    const folder = this.folderAt(x, y);
    dragging.folder = folder;
    for (const element of this.tree.querySelectorAll(
      '.is-drop-target, .is-drop-invalid',
    )) {
      element.classList.remove('is-drop-target', 'is-drop-invalid');
    }
    const note = dragging.ghost.querySelector('.drag-ghost-note');
    if (folder === null) {
      dragging.ghost.dataset.state = 'none';
      if (note) {
        note.textContent = 'ここでは移動しません';
      }
      return;
    }
    const target = this.tree.querySelector<HTMLElement>(
      `.tree-item[data-path="${CSS.escape(folder)}"]`,
    );
    if (parentOf(dragging.path) === folder) {
      dragging.ghost.dataset.state = 'none';
      if (note) {
        note.textContent = '今と同じ場所です';
      }
      return;
    }
    const problem = this.handlers.check(dragging.path, folder);
    target?.classList.add(problem ? 'is-drop-invalid' : 'is-drop-target');
    dragging.ghost.dataset.state = problem ? 'invalid' : 'ok';
    if (note) {
      note.textContent = problem
        ? 'ここには移動できません'
        : `${folderLabel(folder)}へ移動`;
    }
  }

  /**
   * 画面上の位置にある、落とし先のフォルダ。ファイルの上ならそのファイルのあるフォルダ。
   *
   * @param   x - 画面上の x
   * @param   y - 画面上の y
   *
   * @returns   フォルダのパス（ルートは `''`）。一覧の外なら null
   */
  private folderAt(x: number, y: number): string | null {
    const under = document.elementFromPoint(x, y);
    if (!under || !this.tree.contains(under)) {
      return null;
    }
    const item = under.closest<HTMLElement>('.tree-item');
    if (!item) {
      // 一覧の下の空いているところ＝いちばん上のフォルダ
      return '';
    }
    const path = item.dataset.path ?? '';
    return item.dataset.kind === 'file' ? parentOf(path) : path;
  }

  /**
   * つかんでいる間、一覧の上下の端に来たら自動でスクロールする。
   */
  private autoScroll(): void {
    cancelAnimationFrame(this.scrollFrame);
    const step = (): void => {
      const { dragging } = this;
      if (!dragging) {
        return;
      }
      const rect = this.tree.getBoundingClientRect();
      let delta = 0;
      if (dragging.y < rect.top + EDGE) {
        delta = -Math.ceil((rect.top + EDGE - dragging.y) / 4);
      } else if (dragging.y > rect.bottom - EDGE) {
        delta = Math.ceil((dragging.y - (rect.bottom - EDGE)) / 4);
      }
      if (delta !== 0) {
        const before = this.tree.scrollTop;
        this.tree.scrollTop += Math.max(-12, Math.min(12, delta));
        if (this.tree.scrollTop !== before) {
          this.moveTo(dragging.x, dragging.y);
        }
      }
      this.scrollFrame = requestAnimationFrame(step);
    };
    this.scrollFrame = requestAnimationFrame(step);
  }

  private finish(): void {
    const { dragging } = this;
    cancelAnimationFrame(this.scrollFrame);
    if (!dragging) {
      return;
    }
    this.dragging = null;
    dragging.ghost.remove();
    dragging.item.classList.remove('is-dragging');
    this.tree.classList.remove('is-drag-active');
    document.body.classList.remove('is-dragging-file');
    for (const element of this.tree.querySelectorAll(
      '.is-drop-target, .is-drop-invalid',
    )) {
      element.classList.remove('is-drop-target', 'is-drop-invalid');
    }
    // 動かしたあと、指（マウス）を離したときに来る click を無視する
    if (dragging.moved) {
      this.suppressClickUntil = performance.now() + 400;
    }
  }

  /**
   * つかむのをやめる（何も移さない）。
   */
  cancel(): void {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending = null;
    }
    this.finish();
  }
}
