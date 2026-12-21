import type { TabDebugger } from '../../../createTabDebugger/createTabDebugger'
import { callOnNode, resolveElementPoint } from '../resolveElement/resolveElement'
import {
  insertText,
  pressKey,
  type MouseButton,
  clickAt,
} from '../dispatchInput/dispatchInput'

/** Selects an editable element's content so typed text replaces it; empties it when there is nothing to type. */
const SELECT_CONTENT = `function () {
  this.focus();
  if (this instanceof HTMLInputElement || this instanceof HTMLTextAreaElement) {
    try { this.select(); return 'selected'; } catch (error) {}
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(this), 'value')?.set;
    if (setter) setter.call(this, ''); else this.value = '';
    this.dispatchEvent(new Event('input', { bubbles: true }));
    return 'cleared';
  }
  if (this.isContentEditable) {
    const range = document.createRange();
    range.selectNodeContents(this);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return 'selected';
  }
  return 'focused';
}`

const FOCUS_ELEMENT = `function () { this.focus(); return true; }`

export const READ_CHECKED = `function () {
  if ('checked' in this) return Boolean(this.checked);
  return this.getAttribute('aria-checked') === 'true';
}`

export const SELECT_OPTIONS = `function (values) {
  if (!(this instanceof HTMLSelectElement)) throw new Error('The element is not a <select>. Click it and pick the option instead.');
  const picked = [];
  Array.from(this.options).forEach((option) => {
    const matches = values.some((value) => value === option.value || value === option.label || value === option.textContent.trim());
    if (this.multiple) option.selected = matches;
    else if (matches && !picked.length) option.selected = true;
    if (matches && (this.multiple || picked.length === 0)) picked.push(option.value);
  });
  if (!picked.length) throw new Error('No option matches: ' + values.join(', '));
  this.dispatchEvent(new Event('input', { bubbles: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
  return picked;
}`

export async function typeInto(props: {
  tab: TabDebugger
  element: { backendNodeId: number; label: string }
  text: string
  clear: boolean
}): Promise<void> {
  const state = await callOnNode({
    tab: props.tab,
    backendNodeId: props.element.backendNodeId,
    label: props.element.label,
    functionDeclaration: props.clear ? SELECT_CONTENT : FOCUS_ELEMENT,
  })
  if (props.text) await insertText({ tab: props.tab, text: props.text })
  else if (props.clear && state === 'selected')
    await pressKey({ tab: props.tab, key: 'Backspace' })
}

export async function clickElement(props: {
  tab: TabDebugger
  element: { backendNodeId: number; label: string }
  button: MouseButton
  clickCount: number
}): Promise<{ x: number; y: number }> {
  const point = await resolveElementPoint({
    tab: props.tab,
    backendNodeId: props.element.backendNodeId,
    label: props.element.label,
  })
  await clickAt({
    tab: props.tab,
    x: point.x,
    y: point.y,
    button: props.button,
    clickCount: props.clickCount,
  })
  return point
}
