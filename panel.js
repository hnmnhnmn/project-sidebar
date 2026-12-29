import * as store from './store.js';
import { h, icon, iconBtn, favicon, showMenu, showDialog, textField, colorField, toast } from './ui.js';
import { initApps, appsChanged, drawRail, hoverMode, popMode } from './apps.js';

const { mutate, urlKey, fold } = store;
const list = document.getElementById('list');
const search = document.getElementById('search');

let state = { projects: [], apps: [] };
let tabs = [];
let groups = new Map();
let windowId;
let drag = null;        // { type: 'tab' | 'link' | 'project', ... }
let pointerDown = false;
let renderPending = false;

const guard = (fn) => async (...a) => {
  try { return await fn(...a); } catch (e) { console.error(e); toast(`Không thực hiện được: ${e.message}`); }
};
const findProject = (s, id) => s.projects.find((p) => p.id === id);
const myTabs = () => tabs.filter((t) => t.windowId === windowId);
const tabUrl = (t) => t.url || t.pendingUrl || '';
const savable = (t) => /^(https?|file):/.test(tabUrl(t));
const tabToLink = (t) => store.makeLink(tabUrl(t), t.title);
const nextColor = () => store.COLORS[state.projects.length % store.COLORS.length];

// ---------- Thao tác với tab ----------
const focusTab = guard(async (t) => {
  await chrome.tabs.update(t.id, { active: true });
  if (t.windowId !== windowId) await chrome.windows.update(t.windowId, { focused: true });
});

const closeTabs = guard(async (ids) => {
  if (!ids.length) return;
  const gone = new Set(ids);
  // Giữ cửa sổ lại nếu sắp đóng hết tab của nó.
  if (myTabs().every((t) => gone.has(t.id))) await chrome.tabs.create({ windowId });
  await chrome.tabs.remove(ids);
});

const projectGroup = (p) => [...groups.values()].find((g) => g.windowId === windowId && g.title === p.name);

const openLink = guard(async (p, link, background) => {
  const key = urlKey(link.url);
  const match = tabs.filter((t) => urlKey(tabUrl(t)) === key);
  const existing = match.find((t) => t.windowId === windowId) ?? match[0];
  if (existing && !background) return focusTab(existing);
  const tab = await chrome.tabs.create({ url: link.url, active: !background, windowId });
  const g = projectGroup(p);
  if (g) await chrome.tabs.group({ groupId: g.id, tabIds: [tab.id] });
});

const openAll = guard(async (p) => {
  const mine = new Map(myTabs().map((t) => [urlKey(tabUrl(t)), t]));
  const ids = [];
  for (const l of p.links) {
    const t = mine.get(urlKey(l.url));
    if (t?.pinned) continue; // tab đã ghim không vào nhóm được
    ids.push(t ? t.id : (await chrome.tabs.create({ url: l.url, active: false, windowId })).id);
  }
  if (!ids.length) return;
  const g = projectGroup(p);
  const groupId = await chrome.tabs.group(g ? { groupId: g.id, tabIds: ids } : { tabIds: ids, createProperties: { windowId } });
  await chrome.tabGroups.update(groupId, { title: p.name, color: p.color, collapsed: false });
  await chrome.tabs.update(ids[0], { active: true });
});

function confirmOpenAll(p) {
  if (p.links.length <= 15) return openAll(p);
  showDialog(`Mở ${p.links.length} link của “${p.name}”?`, h('p', {}, 'Mở nhiều tab cùng lúc có thể làm máy chậm.'), 'Mở tất cả', () => { openAll(p); });
}

function closeDuplicates() {
  const seen = new Map();
  const extra = [];
  const ordered = [...myTabs()].sort((a, b) => (b.active - a.active) || (b.pinned - a.pinned));
  for (const t of ordered) {
    if (!savable(t)) continue;
    if (seen.has(tabUrl(t)) && !t.pinned) extra.push(t.id);
    else seen.set(tabUrl(t), t);
  }
  closeTabs(extra);
  toast(extra.length ? `Đã đóng ${extra.length} tab trùng` : 'Không có tab trùng');
}

// ---------- Thao tác với dự án ----------
const saveTabs = guard(async (projectId, list) => {
  const links = list.filter(savable).map(tabToLink);
  if (!links.length) return toast('Trang này không lưu được thành link');
  let added = 0, name = '';
  await mutate((s) => {
    const p = findProject(s, projectId);
    if (!p) return false;
    name = p.name;
    added = store.addLinks(p, links);
    p.collapsed = false;
  });
  toast(added ? `Đã lưu ${added} link vào “${name}”` : `“${name}” đã có link này`);
});

const removeWithUndo = guard(async (msg, fn) => {
  const before = await mutate(fn);
  toast(msg, { label: 'Hoàn tác', run: guard(() => store.restore(before)) });
});

function projectDialog(p, tabsToSave = [], suggested = '') {
  showDialog(p ? 'Sửa dự án' : tabsToSave.length ? `Tạo dự án từ ${tabsToSave.length} tab` : 'Dự án mới',
    [textField('Tên dự án', 'name', p?.name ?? suggested), colorField(p?.color ?? nextColor())],
    p ? 'Lưu' : 'Tạo dự án', async (f) => {
      const name = f.get('name').trim();
      if (!name) return 'Hãy nhập tên dự án.';
      const g = p && projectGroup(p);
      await mutate((s) => {
        if (p) {
          const target = findProject(s, p.id);
          if (!target) return false;
          Object.assign(target, { name, color: f.get('color') });
        } else {
          const np = store.makeProject(name, f.get('color'));
          store.addLinks(np, tabsToSave.map(tabToLink));
          s.projects.push(np);
        }
      });
      if (g) await chrome.tabGroups.update(g.id, { title: name, color: f.get('color') });
    });
}

const groupNames = (p) => [...new Set(p.links.map((l) => l.group).filter(Boolean))];

function addLinkDialog(p) {
  showDialog(`Thêm link vào “${p.name}”`, [
    textField('Link, mỗi dòng một link', 'urls', '', { multiline: true, placeholder: 'https://…' }),
    textField('Nhóm (không bắt buộc)', 'group', '', { list: groupNames(p), placeholder: 'Ví dụ: Tài liệu, Thiết kế' }),
  ], 'Thêm link', async (f) => {
    const lines = f.get('urls').split('\n').map((x) => x.trim()).filter(Boolean);
    if (!lines.length) return 'Hãy dán ít nhất một link.';
    const urls = lines.map(store.cleanUrl);
    const bad = urls.indexOf(null);
    if (bad >= 0) return `Link không hợp lệ: ${lines[bad]}`;
    const links = urls.map((url) => {
      const t = tabs.find((x) => urlKey(tabUrl(x)) === urlKey(url));
      return store.makeLink(url, t?.title, f.get('group').trim());
    });
    let added = 0;
    await mutate((s) => { const t = findProject(s, p.id); if (!t) return false; added = store.addLinks(t, links); t.collapsed = false; });
    toast(added < links.length ? `Đã thêm ${added} link, bỏ qua ${links.length - added} link trùng` : `Đã thêm ${added} link`);
  });
}

function editLinkDialog(p, link) {
  showDialog('Sửa link', [
    textField('Tên', 'title', link.title),
    textField('Link', 'url', link.url),
    textField('Nhóm (không bắt buộc)', 'group', link.group, { list: groupNames(p) }),
  ], 'Lưu', async (f) => {
    const url = store.cleanUrl(f.get('url'));
    if (!url) return 'Link không hợp lệ.';
    await mutate((s) => {
      const l = findProject(s, p.id)?.links.find((x) => x.id === link.id);
      if (!l) return false;
      const title = f.get('title').trim();
      if (title !== l.title) delete l.auto;
      Object.assign(l, { url, title: title || store.fallbackTitle(url), group: f.get('group').trim() });
    });
  });
}

const removeLink = (p, link) => removeWithUndo(`Đã xóa “${link.title}”`, (s) => {
  const t = findProject(s, p.id);
  if (t) t.links = t.links.filter((l) => l.id !== link.id);
});

function projectMenu(p, anchor) {
  const keys = new Set(p.links.map((l) => urlKey(l.url)));
  const openTabs = myTabs().filter((t) => !t.pinned && keys.has(urlKey(tabUrl(t))));
  showMenu(anchor, [
    { label: 'Thêm link…', run: () => addLinkDialog(p) },
    { label: 'Lưu mọi tab của cửa sổ này', run: () => saveTabs(p.id, myTabs()) },
    '-',
    p.links.length && { label: 'Mở tất cả thành nhóm tab', run: () => confirmOpenAll(p) },
    openTabs.length && { label: `Đóng ${openTabs.length} tab của dự án`, run: () => closeTabs(openTabs.map((t) => t.id)) },
    '-',
    { label: 'Sửa tên và màu…', run: () => projectDialog(p) },
    { label: 'Xóa dự án', danger: true, run: () => removeWithUndo(`Đã xóa dự án “${p.name}”`, (s) => { s.projects = s.projects.filter((x) => x.id !== p.id); }) },
  ].filter(Boolean).filter((x, i, a) => x !== '-' || a[i - 1] !== '-'));
}

const saveMenu = (t, anchor) => showMenu(anchor, [
  ...state.projects.map((p) => ({ label: p.name, color: p.color, run: () => saveTabs(p.id, [t]) })),
  ...(state.projects.length ? ['-'] : []),
  { label: 'Dự án mới…', run: () => projectDialog(null, [t]) },
]);

function linkMenu(p, l, at) {
  showMenu(at, [
    { label: 'Mở trong tab nền', run: () => openLink(p, l, true) },
    { label: 'Sao chép link', run: guard(async () => { await navigator.clipboard.writeText(l.url); toast('Đã sao chép link'); }) },
    { label: 'Sửa…', run: () => editLinkDialog(p, l) },
    '-',
    { label: 'Xóa', danger: true, run: () => removeLink(p, l) },
  ]);
}

function tabMenu(t, at) {
  showMenu(at, [
    ...(savable(t) ? [{ label: 'Lưu vào dự án…', run: () => saveMenu(t, at) }] : []),
    { label: t.pinned ? 'Bỏ ghim' : 'Ghim tab', run: guard(() => chrome.tabs.update(t.id, { pinned: !t.pinned })) },
    { label: 'Nhân đôi', run: guard(() => chrome.tabs.duplicate(t.id)) },
    '-',
    { label: 'Đóng các tab khác', run: () => closeTabs(tabs.filter((x) => x.windowId === t.windowId && x.id !== t.id && !x.pinned).map((x) => x.id)) },
    { label: 'Đóng tab', run: () => closeTabs([t.id]) },
  ]);
}

// ---------- Nhập / xuất ----------
const importBookmarks = guard(async () => {
  if (!await chrome.permissions.request({ permissions: ['bookmarks'] })) return;
  const [root] = await chrome.bookmarks.getTree();
  const collect = (node, group) => node.children.flatMap((c) => {
    if (c.children) return collect(c, group ? `${group} / ${c.title}` : c.title);
    const url = /^(https?|file):/.test(c.url) && store.cleanUrl(c.url);
    return url ? [store.makeLink(url, c.title, group)] : [];
  });
  const folders = root.children.flatMap((r) => [
    ...r.children.filter((c) => c.children).map((c) => ({ name: c.title || 'Không tên', links: collect(c, '') })),
    { name: r.title, links: collect({ children: r.children.filter((c) => !c.children) }, '') },
  ]).filter((f) => f.links.length);
  if (!folders.length) return toast('Không có dấu trang nào để nhập');
  showDialog('Nhập từ dấu trang', [
    h('p', {}, 'Mỗi thư mục được chọn thành một dự án. Dấu trang gốc giữ nguyên.'),
    h('div', { class: 'checks' }, folders.map((f, i) => h('label', {},
      h('input', { type: 'checkbox', name: 'f', value: i }), h('span', { class: 'label' }, f.name), h('span', { class: 'count' }, f.links.length)))),
  ], 'Nhập', async (f) => {
    const picked = f.getAll('f').map((i) => folders[i]);
    if (!picked.length) return 'Hãy chọn ít nhất một thư mục.';
    await mutate((s) => picked.forEach((x) => {
      const p = store.makeProject(x.name, store.COLORS[s.projects.length % store.COLORS.length]);
      store.addLinks(p, x.links);
      p.collapsed = true;
      s.projects.push(p);
    }));
    toast(`Đã nhập ${picked.length} dự án`);
  });
});

function exportBackup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `sidebar-du-an-${new Date().toLocaleDateString('sv')}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function importBackup() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', guard(async () => {
    const text = await input.files[0].text();
    const projects = store.parseBackup(text);
    const apps = store.parseApps(text);
    await mutate((s) => {
      s.projects.push(...projects);
      s.apps.push(...apps.filter((a) => !s.apps.some((x) => x.url === a.url)));
    });
    toast(`Đã nhập thêm ${projects.length} dự án`);
  }));
  input.click();
}

// ---------- Kéo thả ----------
const clearDrop = () => document.querySelectorAll('.drop-before,.drop-after,.drop-into')
  .forEach((e) => e.classList.remove('drop-before', 'drop-after', 'drop-into'));

function draggable(el, data, url, title) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    drag = data;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', url || title);
    if (url) e.dataTransfer.setData('text/uri-list', url);
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => { drag = null; el.classList.remove('dragging'); clearDrop(); flush(); });
}

// accept(type) → 'into' | 'edge' | null. type là 'external' khi kéo link từ trang web vào.
function droppable(el, accept, ondrop) {
  const mode = (e) => accept(drag?.type ?? (e.dataTransfer.types.includes('text/uri-list') ? 'external' : ''));
  const after = (e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
  el.addEventListener('dragover', (e) => {
    const m = mode(e);
    if (!m) return;
    e.preventDefault();
    e.stopPropagation();
    clearDrop();
    el.classList.add(m === 'into' ? 'drop-into' : after(e) ? 'drop-after' : 'drop-before');
  });
  el.addEventListener('dragleave', clearDrop);
  el.addEventListener('drop', (e) => {
    if (!mode(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const data = drag ?? { type: 'external', url: e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find((x) => x && !x.startsWith('#')) };
    clearDrop();
    guard(ondrop)(data, after(e));
  });
}

async function dropOnProject(p, d, target, after) {
  if (d.type === 'link') {
    return mutate((s) => {
      const from = findProject(s, d.projectId), to = findProject(s, p.id);
      const i = from?.links.findIndex((l) => l.id === d.id) ?? -1;
      if (i < 0 || !to || target?.id === d.id) return false;
      const [link] = from.links.splice(i, 1);
      let at = to.links.length;
      if (target) {
        const ti = to.links.findIndex((l) => l.id === target.id);
        if (ti >= 0) at = ti + (after ? 1 : 0);
        link.group = target.group;
      } else if (from !== to) link.group = '';
      to.links.splice(at, 0, link);
    });
  }
  if (d.type === 'tab') return saveTabs(p.id, tabs.filter((t) => t.id === d.id));
  const url = store.cleanUrl(d.url);
  if (!url) return toast('Link không hợp lệ');
  let added = 0;
  await mutate((s) => { const t = findProject(s, p.id); if (!t) return false; added = store.addLinks(t, [store.makeLink(url)]); });
  toast(added ? `Đã lưu link vào “${p.name}”` : `“${p.name}” đã có link này`);
}

const moveProject = (id, targetId, after) => mutate((s) => {
  if (id === targetId) return false;
  const i = s.projects.findIndex((p) => p.id === id);
  if (i < 0) return false;
  const [p] = s.projects.splice(i, 1);
  const ti = s.projects.findIndex((x) => x.id === targetId);
  s.projects.splice(ti < 0 ? s.projects.length : ti + (after ? 1 : 0), 0, p);
});

async function moveTab(id, target, after) {
  if (id === target.id) return;
  const src = await chrome.tabs.get(id);
  if (src.pinned !== target.pinned) return toast('Hãy ghim hoặc bỏ ghim tab trước khi chuyển');
  if (src.groupId !== target.groupId && src.windowId === target.windowId) {
    if (target.groupId >= 0) await chrome.tabs.group({ groupId: target.groupId, tabIds: [id] });
    else await chrome.tabs.ungroup([id]);
  }
  const [s, t] = await Promise.all([chrome.tabs.get(id), chrome.tabs.get(target.id)]);
  let index = t.index + (after ? 1 : 0);
  if (s.windowId === t.windowId && s.index < index) index--;
  await chrome.tabs.move(id, { index, windowId: t.windowId });
}

// ---------- Vẽ ----------
const query = () => fold(search.value.trim()).split(/\s+/).filter(Boolean);
const hit = (q, ...texts) => { const t = fold(texts.join(' ')); return q.every((w) => t.includes(w)); };

function linkRow(p, l, openKeys) {
  const row = h('div', {
    class: 'row' + (openKeys.has(urlKey(l.url)) ? ' is-open' : ''),
    oncontextmenu: (e) => { e.preventDefault(); linkMenu(p, l, { x: e.clientX, y: e.clientY }); },
  },
  h('button', {
    class: 'go', title: `${l.title}\n${l.url}`, 'data-key': `l:${l.id}`,
    onclick: (e) => openLink(p, l, e.metaKey || e.ctrlKey),
    onauxclick: (e) => { if (e.button === 1) openLink(p, l, true); },
  }, h('span', { class: 'fav-wrap' }, favicon(l.url)), h('span', { class: 'label' }, l.title)),
  h('div', { class: 'actions' },
    iconBtn('edit', 'Sửa link', () => editLinkDialog(p, l)),
    iconBtn('x', 'Xóa link', () => removeLink(p, l))));
  draggable(row, { type: 'link', id: l.id, projectId: p.id }, l.url, l.title);
  droppable(row, (t) => t === 'link' ? 'edge' : null, (d, after) => dropOnProject(p, d, l, after));
  return row;
}

function projectNode(p, q, openKeys) {
  const nameHit = q.length && hit(q, p.name);
  const links = q.length && !nameHit ? p.links.filter((l) => hit(q, p.name, l.title, l.url, l.group)) : p.links;
  if (q.length && !nameHit && !links.length) return null;
  const isOpen = q.length ? true : !p.collapsed;
  const row = h('div', { class: 'row', oncontextmenu: (e) => { e.preventDefault(); projectMenu(p, { x: e.clientX, y: e.clientY }); } },
    h('button', {
      class: 'go', title: p.name, 'aria-expanded': String(isOpen), 'data-key': `p:${p.id}`,
      onclick: guard(() => mutate((s) => { const t = findProject(s, p.id); if (!t) return false; t.collapsed = !t.collapsed; })),
    }, h('span', { class: 'chev' }, icon('chev')), h('span', { class: 'swatch' }), h('span', { class: 'label' }, p.name)),
    h('span', { class: 'count' }, links.length),
    h('div', { class: 'actions' },
      p.links.length > 0 && iconBtn('open', 'Mở tất cả thành nhóm tab', () => confirmOpenAll(p)),
      iconBtn('plus', 'Lưu tab đang xem vào dự án', () => saveTabs(p.id, myTabs().filter((t) => t.active))),
      iconBtn('more', 'Tùy chọn dự án', (e) => projectMenu(p, e.currentTarget))));
  draggable(row, { type: 'project', id: p.id }, null, p.name);
  droppable(row, (t) => t === 'project' ? 'edge' : t ? 'into' : null,
    (d, after) => d.type === 'project' ? moveProject(d.id, p.id, after) : dropOnProject(p, d));
  const node = h('section', { class: 'project' + (isOpen ? ' open' : ''), style: `--c:var(--${p.color})` }, row);
  if (isOpen) {
    const byGroup = Map.groupBy(links, (l) => l.group);
    const names = [...byGroup.keys()].sort((a, b) => (a !== '') - (b !== '')); // link chưa phân nhóm đứng đầu
    node.append(h('div', { class: 'links' }, names.length ? names.map((g) => [
      g && h('div', { class: 'subhead' }, g), byGroup.get(g).map((l) => linkRow(p, l, openKeys))]).flat(2)
      : h('div', { class: 'empty' }, 'Kéo tab vào đây, hoặc bấm + để lưu tab đang xem.')));
  }
  return node;
}

function tabRow(t) {
  const row = h('div', {
    class: 'row tab' + (t.active ? ' active' : '') + (t.discarded ? ' discarded' : ''),
    oncontextmenu: (e) => { e.preventDefault(); tabMenu(t, { x: e.clientX, y: e.clientY }); },
  },
  h('button', {
    class: 'go', title: `${t.title}\n${tabUrl(t)}`, 'data-key': `t:${t.id}`, 'aria-current': t.active ? 'true' : null,
    onclick: () => focusTab(t),
    onauxclick: (e) => { if (e.button === 1) closeTabs([t.id]); },
  }, favicon(tabUrl(t)), h('span', { class: 'label' }, t.title || tabUrl(t))),
  (t.audible || t.mutedInfo?.muted) && iconBtn(t.mutedInfo?.muted ? 'mute' : 'sound', t.mutedInfo?.muted ? 'Bật tiếng' : 'Tắt tiếng',
    guard(() => chrome.tabs.update(t.id, { muted: !t.mutedInfo?.muted }))),
  h('div', { class: 'actions' },
    savable(t) && iconBtn('save', 'Lưu vào dự án', (e) => saveMenu(t, e.currentTarget)),
    iconBtn('x', 'Đóng tab', () => closeTabs([t.id]))));
  draggable(row, { type: 'tab', id: t.id }, savable(t) ? tabUrl(t) : null, t.title);
  droppable(row, (x) => x === 'tab' ? 'edge' : null, (d, after) => moveTab(d.id, t, after));
  return row;
}

function tabList(items, q) {
  const out = [];
  let current = null;
  for (const t of items) {
    if (t.groupId < 0) { current = null; out.push(tabRow(t)); continue; }
    if (current?.id !== t.groupId) {
      const g = groups.get(t.groupId) ?? { id: t.groupId, color: 'grey' };
      const all = tabs.filter((x) => x.groupId === g.id);
      const isOpen = q.length > 0 || !g.collapsed;
      const body = h('div', { class: 'links' });
      out.push(h('section', { class: 'tabgroup' + (isOpen ? ' open' : ''), style: `--c:var(--${g.color})` },
        h('div', { class: 'row' },
          h('button', {
            class: 'go', 'aria-expanded': String(isOpen), 'data-key': `g:${g.id}`,
            onclick: guard(() => chrome.tabGroups.update(g.id, { collapsed: !g.collapsed })),
          }, h('span', { class: 'chev' }, icon('chev')), h('span', { class: 'swatch' }), h('span', { class: 'label' }, g.title || 'Nhóm chưa đặt tên')),
          h('span', { class: 'count' }, all.length),
          h('div', { class: 'actions' },
            iconBtn('save', 'Lưu nhóm tab vào dự án', () => {
              const same = state.projects.find((p) => p.name === g.title);
              if (same) saveTabs(same.id, all); else projectDialog(null, all.filter(savable), g.title);
            }),
            iconBtn('x', 'Đóng cả nhóm', () => closeTabs(all.map((x) => x.id))))),
        isOpen && body));
      current = { id: g.id, body };
    }
    current.body.append(tabRow(t));
  }
  return out;
}

const sectionHead = (title, count, ...btns) => h('div', { class: 'section' }, h('h2', {}, title, count != null && h('small', {}, String(count))), btns);

function render() {
  if (drag || pointerDown) { renderPending = true; return; }
  renderPending = false;
  const q = query();
  const openKeys = new Set(tabs.map((t) => urlKey(tabUrl(t))));
  const projects = state.projects.map((p) => projectNode(p, q, openKeys)).filter(Boolean);
  const shown = tabs.filter((t) => !q.length || hit(q, t.title, tabUrl(t)));
  const mine = shown.filter((t) => t.windowId === windowId);
  const others = shown.filter((t) => t.windowId !== windowId);
  const focusKey = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const scroll = list.scrollTop;

  const nodes = [];
  if (!q.length || projects.length) {
    nodes.push(sectionHead('Dự án', state.projects.length || null, iconBtn('plus', 'Dự án mới', () => projectDialog())), ...projects);
  }
  if (!state.projects.length && !q.length) {
    nodes.push(h('div', { class: 'empty' },
      h('p', {}, 'Mỗi dự án là một kho link riêng. Tạo dự án rồi kéo tab vào để lưu.'),
      h('div', { class: 'btns' },
        h('button', { class: 'btn primary', onclick: () => projectDialog() }, 'Tạo dự án'),
        h('button', { class: 'btn', onclick: importBookmarks }, 'Nhập từ dấu trang'))));
  }
  if (mine.length) {
    nodes.push(sectionHead('Tab đang mở', mine.length,
      iconBtn('plus', 'Tab mới', guard(() => chrome.tabs.create({ windowId }))),
      iconBtn('more', 'Tùy chọn tab', (e) => showMenu(e.currentTarget, [
        { label: 'Tạo dự án từ các tab này…', run: () => projectDialog(null, myTabs().filter(savable)) },
        { label: 'Đóng tab trùng', run: closeDuplicates },
      ]))), ...tabList(mine, q));
  }
  if (others.length) nodes.push(sectionHead('Cửa sổ khác', others.length), ...tabList(others, q));
  if (!nodes.length) nodes.push(h('div', { class: 'empty', style: 'padding-top:16px' }, 'Không tìm thấy tab hay link nào.'));

  list.replaceChildren(...nodes);
  list.scrollTop = scroll;
  if (focusKey) list.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
}
const flush = () => { if (renderPending) render(); };

// ---------- Đồng bộ với Chrome ----------
// Link dán vào chưa có tên: lấy tiêu đề thật khi trang được mở.
function fillTitles() {
  const autos = state.projects.flatMap((p) => p.links).filter((l) => l.auto);
  if (!autos.length) return;
  const titles = new Map(tabs.filter((t) => t.status === 'complete' && t.title && !tabUrl(t).endsWith(t.title)).map((t) => [urlKey(tabUrl(t)), t.title]));
  if (!autos.some((l) => titles.has(urlKey(l.url)))) return;
  guard(mutate)((s) => {
    for (const l of s.projects.flatMap((p) => p.links)) {
      const title = l.auto && titles.get(urlKey(l.url));
      if (title) { l.title = title; delete l.auto; }
    }
  });
}

const refresh = guard(async () => {
  const [t, g] = await Promise.all([chrome.tabs.query({ windowType: 'normal' }), chrome.tabGroups.query({})]);
  tabs = t.sort((a, b) => a.windowId - b.windowId || a.index - b.index);
  groups = new Map(g.map((x) => [x.id, x]));
  render();
  if (ready) drawRail();
  fillTitles();
});
let ready = false;
let refreshTimer;
const queueRefresh = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 60); };

for (const ev of ['onCreated', 'onUpdated', 'onRemoved', 'onMoved', 'onActivated', 'onAttached', 'onDetached', 'onReplaced']) chrome.tabs[ev].addListener(queueRefresh);
for (const ev of ['onCreated', 'onUpdated', 'onRemoved', 'onMoved']) chrome.tabGroups[ev].addListener(queueRefresh);
store.onChange((s) => { state = s; render(); if (ready) appsChanged(); });

// Không vẽ lại giữa lúc đang bấm chuột, để cú bấm không bị mất.
addEventListener('pointerdown', () => { pointerDown = true; }, true);
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => { pointerDown = false; setTimeout(flush); }, true);

search.addEventListener('input', () => { list.scrollTop = 0; render(); });
search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && search.value.trim()) list.querySelector('[data-key^="l:"], [data-key^="t:"]')?.click();
  if (e.key === 'Escape') { search.value = ''; render(); }
});

const ALL_SITES = { origins: ['https://*/*', 'http://*/*'] };
const setHover = guard(async () => {
  if (!await chrome.permissions.request(ALL_SITES)) return;
  await store.setMode('hover');
  toast('Đã bật kiểu nổi. Rê chuột vào mép trái của trang web để mở.');
  setTimeout(() => window.close(), 3500);
});
const setFixed = guard(async () => {
  await chrome.sidePanel.open({ windowId }); // phải gọi trước, ngay trong cú bấm
  await store.setMode('fixed');
});

const settingsMenu = async (anchor) => showMenu(anchor, [
  await store.getMode() === 'hover'
    ? { label: 'Chuyển sang kiểu cố định', run: hoverMode ? setFixed : guard(() => store.setMode('fixed')) }
    : { label: 'Chuyển sang kiểu nổi khi rê chuột', run: setHover },
  '-',
  { label: 'Dự án mới…', run: () => projectDialog() },
  { label: 'Nhập từ dấu trang…', run: importBookmarks },
  '-',
  { label: 'Sao lưu ra tệp', run: exportBackup },
  { label: 'Nhập từ tệp sao lưu…', run: importBackup },
]);

// Tệp trên máy đã là bản mới hơn bản Chrome đang chạy: tự nạp lại.
const onDisk = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
if (onDisk && onDisk.version !== chrome.runtime.getManifest().version) {
  chrome.runtime.reload();
  await new Promise(() => {});
}
if (hoverMode) {
  const token = new URLSearchParams(location.search).get('hover');
  const { tokens = [] } = await chrome.storage.session.get('tokens');
  if (!tokens.includes(token)) { document.body.replaceChildren(); throw new Error('Khung không hợp lệ'); }
  await chrome.storage.session.set({ tokens: tokens.filter((t) => t !== token) });
}
const ownWindow = (await chrome.windows.getCurrent()).id;
windowId = popMode ? Number(new URLSearchParams(location.search).get('w')) : ownWindow;
if (popMode) {
  // Bấm về trang thì popup nằm khuất sau cửa sổ chính, giữ 2 phút để rê lại là có ngay, rồi tự đóng.
  let touched = false, idle, leave;
  chrome.windows.onFocusChanged.addListener((id) => {
    if (id === ownWindow) { clearTimeout(idle); touched = false; }
    else if (id === windowId) { clearTimeout(idle); idle = setTimeout(() => window.close(), 120000); }
    else if (id !== chrome.windows.WINDOW_ID_NONE) window.close();
  });
  chrome.windows.onRemoved.addListener((id) => { if (id === windowId) window.close(); });
  // Mở tab hay link từ popup: đưa cửa sổ chính lên để thấy tab đó.
  chrome.tabs.onActivated.addListener((t) => { if (t.windowId === windowId) chrome.windows.update(windowId, { focused: true }); });
  addEventListener('pointerdown', () => { touched = true; }, true);
  document.documentElement.addEventListener('mouseenter', () => clearTimeout(leave));
  document.documentElement.addEventListener('mouseleave', () => {
    clearTimeout(leave);
    // Đang gõ hoặc đã bấm vào trong thì không tự ẩn.
    leave = setTimeout(() => {
      if (!touched && document.hasFocus() && document.activeElement?.tagName !== 'IFRAME') chrome.windows.update(windowId, { focused: true });
    }, 450);
  });
}
state = await store.load();
await refresh();
await initApps({ state: () => state, tabs: () => tabs, windowId: () => windowId, focusTab, settingsMenu });
ready = true;
