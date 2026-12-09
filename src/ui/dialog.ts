/**
 * 名前の入力と確認のダイアログ（<dialog> 要素）。 window.prompt より大きく、日本語の説明を添えられる。
 */

/**
 * ダイアログの部品。
 */
interface DialogParts {
  cancel: HTMLButtonElement;
  choices: HTMLDivElement;
  dialog: HTMLDialogElement;
  error: HTMLParagraphElement;
  input: HTMLInputElement;
  message: HTMLParagraphElement;
  ok: HTMLButtonElement;
  title: HTMLHeadingElement;
}

/**
 * 一度作ったダイアログを使い回す。
 */
let parts: DialogParts | null = null;

/**
 * ダイアログを（なければ作って）返す。
 */
function getParts(): DialogParts {
  if (parts) {
    return parts;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.innerHTML = `
    <form method="dialog" class="dialog-form">
      <h2 class="dialog-title"></h2>
      <p class="dialog-message"></p>
      <input class="dialog-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
      <div class="dialog-choices" role="radiogroup"></div>
      <p class="dialog-error" role="alert"></p>
      <div class="dialog-buttons">
        <button type="button" class="button dialog-cancel">やめる</button>
        <button type="submit" class="button button-primary dialog-ok">OK</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const query = <T extends Element>(selector: string): T => {
    const element = dialog.querySelector<T>(selector);
    if (!element) {
      throw new Error(`${selector} not found`);
    }
    return element;
  };
  parts = {
    cancel: query('.dialog-cancel'),
    choices: query('.dialog-choices'),
    dialog,
    error: query('.dialog-error'),
    input: query('.dialog-input'),
    message: query('.dialog-message'),
    ok: query('.dialog-ok'),
    title: query('.dialog-title'),
  };
  return parts;
}

/**
 * 選択肢。
 */
export interface Choice {
  /**
   * 選べない理由（選べるなら undefined）
   */
  disabled?: string;
  label: string;
  value: string;
}

/**
 * ダイアログの表示内容。
 */
interface OpenOptions {
  choices?: Choice[];
  danger?: boolean;
  input?: { validate: (value: string) => string | null; value: string };
  message: string;
  ok: string;
  title: string;
}

/**
 * ダイアログを開き、閉じたら結果を返す。
 *
 * @param options - 表示内容
 */
function openDialog(options: OpenOptions): Promise<string | null> {
  const { cancel, choices, dialog, error, input, message, ok, title } =
    getParts();
  title.textContent = options.title;
  message.textContent = options.message;
  ok.textContent = options.ok;
  ok.classList.toggle('button-danger', options.danger === true);
  ok.classList.toggle('button-primary', options.danger !== true);
  error.textContent = '';
  input.hidden = !options.input;
  input.value = options.input?.value ?? '';
  choices.hidden = !options.choices;
  choices.replaceChildren(
    ...(options.choices ?? []).map((choice) => {
      const label = document.createElement('label');
      label.className = 'dialog-choice';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'dialog-choice';
      radio.value = choice.value;
      radio.disabled = choice.disabled !== undefined;
      const text = document.createElement('span');
      text.className = 'dialog-choice-label';
      text.textContent = choice.label;
      label.append(radio, text);
      if (choice.disabled) {
        const note = document.createElement('span');
        note.className = 'dialog-choice-note';
        note.textContent = choice.disabled;
        label.append(note);
      }
      return label;
    }),
  );
  const selectedChoice = (): string | null =>
    choices.querySelector<HTMLInputElement>('input:checked')?.value ?? null;

  return new Promise((resolve) => {
    const finish = (value: string | null): void => {
      dialog.removeEventListener('submit', onSubmit);
      dialog.removeEventListener('cancel', onCancel);
      cancel.removeEventListener('click', onCancel);
      dialog.close();
      resolve(value);
    };
    const onSubmit = (event: Event): void => {
      event.preventDefault();
      if (options.input) {
        const problem = options.input.validate(input.value);
        if (problem) {
          error.textContent = problem;
          input.focus();
          return;
        }
      }
      if (options.choices) {
        const value = selectedChoice();
        if (value === null) {
          error.textContent = '移動先を選んでください。';
          return;
        }
        finish(value);
        return;
      }
      finish(input.value);
    };
    const onCancel = (event: Event): void => {
      event.preventDefault();
      finish(null);
    };
    dialog.addEventListener('submit', onSubmit);
    dialog.addEventListener('cancel', onCancel);
    cancel.addEventListener('click', onCancel);
    dialog.showModal();
    if (options.input) {
      input.focus();
      // 拡張子の前までを選んでおく（名前だけ打ち直しやすい）
      const dot = input.value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
    } else {
      ok.focus();
    }
  });
}

/**
 * 名前を入力してもらう。
 *
 * @param   options          - 表示内容
 * @param   options.title    - 見出し
 * @param   options.message  - 説明
 * @param   options.value    - 最初に入っている文字
 * @param   options.ok       - OK ボタンの文字
 * @param   options.validate - 入力を調べる関数（問題があれば理由を返す）
 *
 * @returns                  入力された名前。やめたら null
 */
export function askName(options: {
  message: string;
  ok: string;
  title: string;
  validate: (value: string) => string | null;
  value: string;
}): Promise<string | null> {
  return openDialog({
    input: { validate: options.validate, value: options.value },
    message: options.message,
    ok: options.ok,
    title: options.title,
  });
}

/**
 * 確認してもらう。
 *
 * @param   options         - 表示内容
 * @param   options.title   - 見出し
 * @param   options.message - 説明
 * @param   options.ok      - OK ボタンの文字
 * @param   options.danger  - 消すなど危ない操作なら true
 *
 * @returns                 OK なら true
 */
export async function confirmAction(options: {
  danger?: boolean;
  message: string;
  ok: string;
  title: string;
}): Promise<boolean> {
  return (await openDialog(options)) !== null;
}

/**
 * 選択肢から1つ選んでもらう。
 *
 * @param   options         - 表示内容
 * @param   options.title   - 見出し
 * @param   options.message - 説明
 * @param   options.ok      - OK ボタンの文字
 * @param   options.choices - 選択肢
 *
 * @returns                 選んだ値。やめたら null
 */
export function choose(options: {
  choices: Choice[];
  message: string;
  ok: string;
  title: string;
}): Promise<string | null> {
  return openDialog(options);
}
