// Dải icon bên trái: ứng dụng web mở ngay trong sidebar, kho ứng dụng, lịch sử.
import * as store from './store.js';
import { h, icon, iconBtn, favicon, showMenu, showDialog, textField, toast } from './ui.js';

// 'tab': trang từ chối hiển thị trong khung nên icon chuyển tới tab của trang đó.
const CATALOG = {
  'Trò chuyện': [
    ['Messenger', 'https://www.facebook.com/messages/'], ['Zalo', 'https://chat.zalo.me/'], ['Telegram', 'https://web.telegram.org/k/'],
    ['WhatsApp', 'https://web.whatsapp.com/', 'tab'], ['Discord', 'https://discord.com/app'], ['Slack', 'https://app.slack.com/client'],
  ],
  'Trợ lý AI': [
    ['ChatGPT', 'https://chatgpt.com/'], ['Claude', 'https://claude.ai/', 'tab'], ['Gemini', 'https://gemini.google.com/'],
  ],
  'Công việc': [
    ['Google Dịch', 'https://translate.google.com/', 'tab'], ['Keep', 'https://keep.google.com/', 'tab'], ['Lịch', 'https://calendar.google.com/', 'tab'],
    ['Drive', 'https://drive.google.com/', 'tab'], ['Notion', 'https://www.notion.so/', 'tab'], ['Trello', 'https://trello.com/'],
  ],
  'Giải trí và tin tức': [
    ['YouTube', 'https://www.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['TikTok', 'https://www.tiktok.com/'],
    ['Facebook', 'https://www.facebook.com/', 'tab'], ['VnExpress', 'https://vnexpress.net/'], ['Znews', 'https://znews.vn/'],
  ],
};
const { baseDomain, permFor } = store;
const PRESET_URLS = new Set(Object.values(CATALOG).flat().map((a) => a[1]));
const MAX_FRAMES = 5; // số ứng dụng giữ chạy nền trong sidebar

const $ = (id) => document.getElementById(id);
const views = { work: $('view-work'), add: $('view-add'), history: $('view-history'), app: $('view-app') };
const frames = new Map(); // id ứng dụng → iframe, cái dùng gần nhất nằm cuối
let ctx;
let current = 'work';
let dragId = null;
let floating = false; // kiểu nổi: khung trái chỉ mở khi cần, có nút đóng
let unread = {}; // id ứng dụng → số tin chưa đọc, do background.js đếm

export const hoverMode = window !== top; // sidebar nổi trên trang web
export const popMode = !hoverMode && new URLSearchParams(location.search).has('pop'); // popup hiện khi rê vào icon

const apps = () => ctx.state().apps;
const run = (fn) => async (...a) => {
  try { return await fn(...a); } catch (e) { console.error(e); toast(`Không thực hiện được: ${e.message}`); }
};

// Biểu tượng của ứng dụng có sẵn lấy từ dịch vụ favicon của Google; link bạn tự thêm chỉ dùng bộ nhớ đệm của Chrome.
function appIcon(url) {
  const img = favicon(url);
  if (PRESET_URLS.has(url)) {
    const local = img.src;
    const page = url.includes('/messages') ? 'https://www.messenger.com' : new URL(url).origin;
    img.addEventListener('error', () => { img.src = local; }, { once: true });
    img.src = `https://www.google.com/s2/favicons?sz=64&domain_url=${encodeURIComponent(page)}`;
  }
  return img;
}

// Nhiều trang cấm hiển thị trong khung. Quy tắc này chỉ gỡ lệnh cấm đó cho khung nằm trong sidebar
// (yêu cầu không thuộc tab nào, hoặc do chính extension mở) và chỉ với trang bạn đã cho phép.
async function syncRules() {
  const allowed = [];
  for (const a of apps()) if (/^https?:/.test(a.url) && await chrome.permissions.contains(permFor(a.url))) allowed.push(baseDomain(a.url));
  const requestDomains = [...new Set(allowed)];
  const action = {
    type: 'modifyHeaders',
    responseHeaders: ['x-frame-options', 'content-security-policy'].map((header) => ({ header, operation: 'remove' })),
  };
  const scopes = [{ tabIds: [chrome.tabs.TAB_ID_NONE] }, { initiatorDomains: [chrome.runtime.id] }];
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1, 2],
    addRules: requestDomains.length ? scopes.map((s, i) => ({
      id: i + 1, action, condition: { ...s, requestDomains, resourceTypes: ['sub_frame'] },
    })) : [],
  });
  // Facebook từ chối yêu cầu mang nhãn "trong khung", nên khung Messenger của sidebar gửi nhãn như trang mở thường.
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [3, 4],
    addRules: requestDomains.includes('facebook.com') ? scopes.map((s, i) => ({
      id: i + 3,
      action: { type: 'modifyHeaders', requestHeaders: [['sec-fetch-dest', 'document'], ['sec-fetch-site', 'none']].map(([header, value]) => ({ header, operation: 'set', value })) },
      condition: { ...s, requestDomains: ['facebook.com'], resourceTypes: ['sub_frame'] },
    })) : [],
  });
}

function show(view) {
  current = view;
  if (!hoverMode && !popMode) localStorage.setItem('view', view);
  else chrome.storage.local.set({ hoverView: view }).catch(console.error); // khung nổi và popup dùng chung, để rê lại vẫn thấy màn hình cũ
  const app = apps().find((a) => a.id === view);
  const name = app ? 'app' : views[view] ? view : 'work';
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  drawRail();
  if (name === 'add') drawAdd();
  if (name === 'history') drawHistory();
  if (app) showApp(app);
}

const openInTab = run(async (app) => {
  const want = new URL(app.url);
  const chat = want.pathname.startsWith('/messages'); // tab Facebook thường không phải là Messenger
  const t = ctx.tabs().find((x) => { try { const u = new URL(x.url); return u.host === want.host && (!chat || u.pathname.startsWith('/messages')); } catch { return false; } });
  if (t) return ctx.focusTab(t);
  await chrome.tabs.create({ url: app.url, windowId: ctx.windowId() });
});

const showApp = run(async (app) => {
  const stage = $('app-stage');
  const allowed = await chrome.permissions.contains(permFor(app.url));
  if (current !== app.id) return;
  $('app-head').replaceChildren(...[h('h2', { class: 'label' }, app.name),
    allowed && iconBtn('reload', 'Tải lại', () => { dropFrame(app.id); showApp(app); }),
    iconBtn('open', 'Mở trong tab', () => openInTab(app)),
    popMode && iconBtn('pin', 'Ghim vào khung trái', () => pin(app)),
    floating && iconBtn('x', 'Đóng', () => window.close())].filter(Boolean));
  for (const [id, f] of frames) f.hidden = id !== app.id;
  stage.querySelector('.gate')?.remove();
  if (!allowed) {
    stage.append(h('div', { class: 'gate' }, appIcon(app.url),
      h('p', {}, `Để hiện ${app.name} ngay trong sidebar, Chrome cần bạn cho phép extension truy cập ${baseDomain(app.url)}.`),
      h('button', { class: 'btn primary', onclick: run(async () => {
        if (!await chrome.permissions.request(permFor(app.url))) return;
        await syncRules();
        await chrome.runtime.sendMessage({ type: 'sync' }); // để đếm tin ngay từ lần mở đầu
        showApp(app);
      }) }, 'Cho phép và mở'),
      h('button', { class: 'btn', onclick: () => openInTab(app) }, 'Mở trong tab')));
    return;
  }
  const frame = frames.get(app.id) ?? makeFrame(app);
  frame.hidden = false;
  frame.classList.toggle('small', !!app.small);
  frames.delete(app.id);
  frames.set(app.id, frame); // đưa xuống cuối: vừa dùng
  while (frames.size > MAX_FRAMES) dropFrame(frames.keys().next().value);
  saveLive();
});

function makeFrame(app) {
  const frame = h('iframe', {
    title: app.name, src: app.url,
    // Không có allow-top-navigation: trang không thể chiếm cả sidebar.
    sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-storage-access-by-user-activation',
    allow: 'autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
  });
  $('app-stage').append(frame);
  frames.set(app.id, frame);
  return frame;
}

// Để background.js biết ứng dụng nào cần chạy ngầm khi khung đóng
const saveLive = () => chrome.storage.session.set({ live: [...frames.keys()] });
function dropFrame(id) {
  const f = frames.get(id);
  if (!f) return;
  f.remove();
  frames.delete(id);
  saveLive();
  chrome.runtime.sendMessage({ type: 'drop', host: new URL(f.src).host }).catch(console.error); // bỏ số chưa đọc của nó
}

function openApp(app) {
  if (!/^https?:/.test(app.url)) openInTab(app);
  else if (app.inTab) openInTab(app);
  else if (hoverMode) chrome.runtime.sendMessage({ type: 'pop', id: app.id }).catch(console.error);
  else if (floating && !popMode && current === app.id) window.close(); // bấm lần nữa để thu lại
  else show(app.id);
}

// Chuyển ứng dụng từ popup sang khung trái, khung này đứng yên cạnh trang.
const pin = run(async (app) => {
  const opened = chrome.sidePanel.open({ windowId: ctx.windowId() }); // phải gọi ngay trong cú bấm
  await chrome.storage.session.set({ openApp: { id: app.id, windowId: ctx.windowId() } });
  await opened;
  window.close();
});
async function takeOpenApp(req) {
  if (hoverMode || req?.windowId !== ctx.windowId() || !!req.pop !== popMode) return false;
  await chrome.storage.session.remove('openApp');
  const app = apps().find((a) => a.id === req.id);
  if (app) show(app.id);
  return !!app;
}

const addApp = run(async (name, url, inTab = false) => {
  let dup = false;
  await store.mutate((s) => {
    dup = s.apps.some((a) => a.url === url);
    if (dup) return false;
    s.apps.push({ id: store.uid(), name, url, inTab });
  });
  toast(dup ? `“${name}” đã có trên thanh bên` : `Đã thêm “${name}” vào thanh bên${inTab ? '. Trang này mở trong tab.' : ''}`);
});

const removeApp = run(async (app) => {
  const at = apps().findIndex((a) => a.id === app.id);
  await store.mutate((s) => { s.apps = s.apps.filter((a) => a.id !== app.id); });
  toast(`Đã bỏ “${app.name}” khỏi thanh bên`, { label: 'Hoàn tác', run: run(() => store.mutate((s) => {
    if (s.apps.some((a) => a.id === app.id)) return false;
    s.apps.splice(at, 0, app);
  })) });
});

function editApp(app) {
  showDialog('Sửa ứng dụng', [textField('Tên', 'name', app.name), textField('Link', 'url', app.url)], 'Lưu', async (f) => {
    const url = store.cleanUrl(f.get('url'));
    const name = f.get('name').trim();
    if (!name) return 'Hãy nhập tên.';
    if (!url) return 'Link không hợp lệ.';
    if (url !== app.url) dropFrame(app.id);
    await store.mutate((s) => { const a = s.apps.find((x) => x.id === app.id); if (!a) return false; Object.assign(a, { name, url }); });
  });
}

const appMenu = (app, at) => showMenu(at, [
  { label: 'Mở trong tab', run: () => openInTab(app) },
  { label: app.inTab ? 'Luôn mở trong sidebar khi bấm' : 'Luôn mở trong tab khi bấm', run: run(() => store.mutate((s) => { const a = s.apps.find((x) => x.id === app.id); if (!a) return false; a.inTab = !a.inTab; a.asked = true; })) },
  !hoverMode && !app.inTab && { label: app.small ? 'Hiện cỡ bình thường' : 'Thu nhỏ trang cho vừa', run: run(async () => {
    await store.mutate((s) => { const a = s.apps.find((x) => x.id === app.id); if (!a) return false; a.small = !a.small; });
    frames.get(app.id)?.classList.toggle('small', !app.small);
  }) },
  frames.has(app.id) && { label: 'Tắt ứng dụng đang chạy', run: () => { dropFrame(app.id); if (current === app.id) show('work'); else drawRail(); } },
  { label: 'Sửa…', run: () => editApp(app) },
  '-',
  { label: 'Bỏ khỏi thanh bên', danger: true, run: () => removeApp(app) },
].filter(Boolean));

function railBtn(view, label, content, onclick) {
  return h('button', { class: 'rail-btn' + (current === view ? ' on' : ''), title: label, 'aria-label': label, 'aria-current': current === view ? 'true' : null, 'data-view': view, onclick }, content);
}

function appBtn(app) {
  const n = unread[app.id];
  const btn = railBtn(app.id, n ? `${app.name}, ${n} chưa đọc` : app.name, [appIcon(app.url), n && h('span', { class: 'badge' }, parseInt(n) > 99 ? '99+' : n)], () => openApp(app));
  btn.addEventListener('contextmenu', (e) => { e.preventDefault(); appMenu(app, { x: e.clientX, y: e.clientY }); });
  if (hoverMode || popMode) {
    let timer;
    // Chỉ tính khi chuột thật sự di chuyển, không tính lúc icon vẽ lại dưới con trỏ đứng yên.
    btn.addEventListener('mousemove', (e) => { if (timer || !(e.movementX || e.movementY)) return; timer = setTimeout(() => { if (!dragId && !app.inTab && /^https?:/.test(app.url) && current !== app.id) openApp(app); }, 250); });
    for (const ev of ['mouseleave', 'pointerdown']) btn.addEventListener(ev, () => { clearTimeout(timer); timer = 0; });
  }
  btn.draggable = true;
  const after = (e) => { const r = btn.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
  const clear = () => btn.classList.remove('drop-before', 'drop-after');
  btn.addEventListener('dragstart', (e) => { dragId = app.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', app.name); });
  btn.addEventListener('dragend', () => { dragId = null; drawRail(); });
  btn.addEventListener('dragover', (e) => { if (!dragId) return; e.preventDefault(); clear(); btn.classList.add(after(e) ? 'drop-after' : 'drop-before'); });
  btn.addEventListener('dragleave', clear);
  btn.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const id = dragId, below = after(e);
    clear();
    if (id === app.id) return;
    run(store.mutate)((s) => {
      const i = s.apps.findIndex((a) => a.id === id);
      if (i < 0) return false;
      const [a] = s.apps.splice(i, 1);
      s.apps.splice(s.apps.findIndex((x) => x.id === app.id) + (below ? 1 : 0), 0, a);
    });
  });
  return btn;
}

let railKey = '';
export function drawRail(force) {
  if (dragId) return;
  const key = JSON.stringify([current, apps(), unread]);
  if (key === railKey && !force) return; // tránh vẽ lại (và nháy icon) mỗi khi tab thay đổi
  railKey = key;
  const focused = $('rail').contains(document.activeElement) ? document.activeElement.dataset.view : null;
  $('rail').replaceChildren(
    railBtn('add', 'Thêm trang web vào thanh bên', icon('plus'), () => show('add')),
    railBtn('work', 'Dự án và tab', icon('folder'), () => show('work')),
    h('div', { class: 'rail-apps' }, apps().map(appBtn)),
    railBtn('history', 'Lịch sử', icon('history'), () => show('history')),
    railBtn('settings', 'Cài đặt và sao lưu', icon('gear'), (e) => ctx.settingsMenu(e.currentTarget)));
  if (focused) $('rail').querySelector(`[data-view="${focused}"]`)?.focus();
}

function drawAdd() {
  const have = new Map(apps().map((a) => [a.url, a]));
  const input = h('input', { type: 'text', placeholder: 'Nhập URL', 'aria-label': 'URL trang web', autocomplete: 'off', spellcheck: 'false' });
  const typed = views.add.querySelector('input')?.value;
  if (typed) input.value = typed;
  const active = ctx.tabs().find((t) => t.active && t.windowId === ctx.windowId() && /^https?:/.test(t.url));
  views.add.replaceChildren(
    h('header', {}, h('h2', { class: 'label' }, 'Thêm trang web vào thanh bên')),
    h('div', { class: 'scroll' },
      h('form', { class: 'add-form', onsubmit: (e) => {
        e.preventDefault();
        const url = store.cleanUrl(input.value);
        if (!url) return toast('Link không hợp lệ');
        input.value = '';
        const t = ctx.tabs().find((x) => x.url === url);
        addApp(t?.title || new URL(url).hostname.replace(/^www\./, ''), url);
      } }, input, h('button', { class: 'btn primary' }, 'Thêm')),
      active && h('button', { class: 'btn wide', onclick: () => addApp(active.title || active.url, active.url) }, favicon(active.url), h('span', { class: 'label' }, `Thêm trang đang xem: ${active.title}`)),
      Object.entries(CATALOG).map(([group, items]) => [h('h3', {}, group), h('div', { class: 'grid' }, items.map(([name, url, mode]) => {
        const app = have.get(url);
        return h('button', { class: 'tile' + (app ? ' added' : ''), 'aria-pressed': String(!!app), title: app ? `Bỏ ${name}` : `Thêm ${name}${mode === 'tab' ? ' (mở trong tab)' : ''}`, onclick: () => app ? removeApp(app) : addApp(name, url, mode === 'tab') },
          appIcon(url), h('span', { class: 'label' }, name));
      }))]).flat()));
}

const drawHistory = run(async () => {
  const body = h('div', { class: 'scroll' });
  const input = h('input', { type: 'search', placeholder: 'Tìm trong lịch sử', 'aria-label': 'Tìm trong lịch sử' });
  views.history.replaceChildren(h('header', {}, input), body);
  if (!await chrome.permissions.contains({ permissions: ['history'] })) {
    input.disabled = true;
    body.append(h('div', { class: 'gate' }, h('p', {}, 'Để hiện các trang bạn đã xem, Chrome cần bạn cho phép extension đọc lịch sử.'),
      h('button', { class: 'btn primary', onclick: run(async () => { if (await chrome.permissions.request({ permissions: ['history'] })) drawHistory(); }) }, 'Cho phép')));
    return;
  }
  let seq = 0;
  const fill = run(async () => {
    const mine = ++seq;
    const items = await chrome.history.search({ text: input.value, maxResults: 150, startTime: 0 });
    if (mine !== seq) return;
    let day = '';
    body.replaceChildren(...items.flatMap((it) => {
      const d = new Date(it.lastVisitTime);
      const label = d.toLocaleDateString('vi', { weekday: 'long', day: 'numeric', month: 'numeric' });
      const row = h('div', { class: 'row' }, h('button', { class: 'go', title: `${it.title}\n${it.url}`, onclick: run(() => chrome.tabs.create({ url: it.url, windowId: ctx.windowId() })) },
        favicon(it.url), h('span', { class: 'label' }, it.title || it.url), h('span', { class: 'time' }, d.toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit' }))));
      if (label === day) return [row];
      day = label;
      return [h('div', { class: 'subhead' }, label), row];
    }));
    if (!items.length) body.append(h('div', { class: 'empty' }, 'Không có trang nào.'));
  });
  input.addEventListener('input', fill);
  await fill();
});

export async function initApps(context) {
  ctx = context;
  unread = (await chrome.storage.session.get('unread')).unread ?? {};
  chrome.storage.session.onChanged.addListener((c) => { if (c.unread) { unread = c.unread.newValue ?? {}; drawRail(); }
    if (c.openApp?.newValue) run(takeOpenApp)(c.openApp.newValue);
  });
  floating = await store.getMode() === 'hover';
  chrome.storage.local.onChanged.addListener((c) => { if (c.mode) { floating = c.mode.newValue === 'hover'; if (!hoverMode && c.mode.oldValue !== c.mode.newValue) show(current); } });
  await syncRules();
  await chrome.runtime.sendMessage({ type: 'sync' }).catch(console.error);
  if (hoverMode) {
    const restore = (v) => { if (v !== 'app' && views[v] && v !== current) show(v); };
    chrome.storage.local.onChanged.addListener((c) => { if (c.hoverView) restore(c.hoverView.newValue); });
    const { hoverView } = await chrome.storage.local.get('hoverView');
    return show(hoverView !== 'app' && views[hoverView] ? hoverView : 'work');
  }
  const { live = [] } = await chrome.storage.session.get('live');
  // Tắt bản chạy ngầm rồi chạy tiếp các ứng dụng chat đó ở đây (ẩn), để số chưa đọc không bị đứt.
  const only = await chrome.runtime.sendMessage({ type: 'panel-open' }).catch(console.error);
  if (only) for (const a of apps()) {
    if (live.includes(a.id) && store.isChat(a.url) && await chrome.permissions.contains(permFor(a.url))) makeFrame(a).hidden = true;
  }
  const connect = () => chrome.runtime.connect({ name: popMode ? 'pop' : `panel:${ctx.windowId()}` }).onDisconnect.addListener(() => setTimeout(connect, 100));
  connect(); // khung đóng thì background.js nhận ra nhờ kết nối này đứt
  const { openApp: req } = await chrome.storage.session.get('openApp');
  if (!await takeOpenApp(req)) show(localStorage.getItem('view') || 'work');
}

// Gọi khi dữ liệu thay đổi (kể cả từ cửa sổ khác)
export function appsChanged() {
  const ids = new Set(apps().map((a) => a.id));
  for (const id of [...frames.keys()]) if (!ids.has(id)) dropFrame(id);
  run(syncRules)();
  if (!views[current] && !ids.has(current)) return show('work');
  drawRail();
  if (current === 'add') drawAdd();
}
