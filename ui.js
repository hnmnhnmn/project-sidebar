// Các mảnh giao diện dùng chung: tạo phần tử, icon, menu, hộp thoại, thông báo.
import { COLORS } from './store.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

const PATHS = {
  chev: 'M6 3.5 10.5 8 6 12.5',
  plus: 'M8 3v10M3 8h10',
  more: 'M8 3.5v.01M8 8v.01M8 12.5v.01',
  x: 'M4 4l8 8M12 4l-8 8',
  pin: 'M2.5 3h11v10h-11zM6.5 3v10',
  open: 'M6.5 3H3v10h10V9.5M9.5 3H13v3.5M13 3 7.5 8.5',
  save: 'M4 2.5h8v11L8 10.5l-4 3z',
  edit: 'M3 13l.6-2.8L10.8 3 13 5.2 5.8 12.4z',
  sound: 'M2.5 6.2v3.6h2.3L8 12.5v-9L4.8 6.2zM10.5 6a3 3 0 0 1 0 4M12.3 4.2a5.5 5.5 0 0 1 0 7.6',
  folder: 'M2 4.5h4.2l1.4 1.7H14v6.8H2zM2 4.5V3h3.6',
  reload: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8',
  history: 'M3 8a5 5 0 1 0 1.6-3.7M3 2.6v2.7h2.7M8 5.4V8l1.9 1.3',
  gear: 'M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4M8 1.8v1.9M8 12.3v1.9M1.8 8h1.9M12.3 8h1.9M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4',
  mute: 'M2.5 6.2v3.6h2.3L8 12.5v-9L4.8 6.2zM11 6.3l3 3.4M14 6.3l-3 3.4',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name]);
  if (name === 'more') p.setAttribute('stroke-width', '2.4');
  svg.append(p);
  return svg;
}

export const iconBtn = (name, label, onclick) =>
  h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick }, icon(name));

export function favicon(url) {
  const src = new URL(chrome.runtime.getURL('/_favicon/'));
  src.searchParams.set('pageUrl', url || 'about:blank');
  src.searchParams.set('size', '32');
  return h('img', { class: 'fav', src: src.href, alt: '', draggable: 'false' });
}

let closeMenu = null;
// items: { label, run, danger, color } hoặc '-' để kẻ vạch
export function showMenu(anchor, items) {
  closeMenu?.();
  const back = document.activeElement;
  const close = () => {
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('blur', close);
    closeMenu = null;
  };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const menu = h('div', { class: 'menu', role: 'menu' }, items.map((it) => it === '-' ? h('hr') :
    h('button', { role: 'menuitem', class: it.danger ? 'danger' : null, onclick: () => { close(); it.run(); } },
      it.color && h('span', { class: 'swatch', style: `--c:var(--${it.color})` }),
      h('span', { class: 'label' }, it.label))));
  menu.addEventListener('keydown', (e) => {
    const btns = [...menu.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') btns[(i + 1) % btns.length].focus();
    else if (e.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length].focus();
    else if (e.key === 'Escape') { close(); back?.focus?.(); }
    else return;
    e.preventDefault();
  });
  document.body.append(menu);
  const at = anchor instanceof Element ? anchor.getBoundingClientRect()
    : { right: anchor.x + menu.offsetWidth, bottom: anchor.y, top: anchor.y };
  const top = at.bottom + menu.offsetHeight + 8 > innerHeight ? at.top - menu.offsetHeight : at.bottom;
  menu.style.top = Math.max(8, Math.min(top, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.style.left = Math.max(8, Math.min(at.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('blur', close);
  menu.querySelector('button')?.focus();
  closeMenu = close;
}

// submit(form) trả về chuỗi lỗi để giữ hộp thoại mở, hoặc không trả gì để đóng.
export function showDialog(title, body, okLabel, submit) {
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      let msg;
      try { msg = await submit(new FormData(form)); } catch (ex) { msg = ex.message; }
      if (typeof msg === 'string') { err.textContent = msg; err.hidden = false; } else dlg.close();
    },
  }, h('h3', {}, title), body, err, h('div', { class: 'dlg-actions' },
    h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Hủy'),
    h('button', { class: 'btn primary' }, okLabel)));
  const dlg = h('dialog', { onclose: () => dlg.remove() }, form);
  document.body.append(dlg);
  dlg.showModal();
  const first = form.querySelector('input[type=text], textarea');
  first?.focus();
  first?.select();
}

export function textField(label, name, value = '', { list, multiline, placeholder } = {}) {
  const input = multiline ? h('textarea', { name, placeholder }) :
    h('input', { type: 'text', name, placeholder, autocomplete: 'off', list: list && `${name}-list` });
  input.value = value;
  return h('label', {}, label, input,
    list && h('datalist', { id: `${name}-list` }, list.map((v) => h('option', { value: v }))));
}

const COLOR_NAMES = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', purple: 'Tím', red: 'Đỏ', cyan: 'Xanh ngọc', pink: 'Hồng', yellow: 'Vàng', grey: 'Xám' };
export const colorField = (value) => h('fieldset', { class: 'colors' }, h('legend', {}, 'Màu'),
  COLORS.map((c) => h('label', { style: `--c:var(--${c})`, title: COLOR_NAMES[c] },
    h('input', { type: 'radio', name: 'color', value: c, checked: c === value, 'aria-label': COLOR_NAMES[c] }), h('span'))));

let timer;
export function toast(msg, action) {
  const el = document.getElementById('toast');
  clearTimeout(timer);
  el.replaceChildren(h('span', {}, msg));
  if (action) el.append(h('button', { onclick: () => { el.hidden = true; action.run(); } }, action.label));
  el.hidden = false;
  timer = setTimeout(() => { el.hidden = true; }, action ? 8000 : 3500);
}
