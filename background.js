// Chạy nền: đếm tin chưa đọc, giữ ứng dụng chat chạy ngầm, bật/tắt kiểu "nổi khi rê chuột".
import * as store from './store.js';

const ALL = ['https://*/*', 'http://*/*'];
const log = (e) => console.error(e);
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn).catch(log)); // từng việc một, để không ghi đè nhau

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(log);

// ---------- Tin chưa đọc ----------
// reports: { nguồn: { host, n, t } } do unread.js gửi từ tab hoặc khung trong sidebar
const getReports = async () => (await chrome.storage.session.get('reports')).reports ?? {};

function fromTitles(app, tabs) {
  const want = new URL(app.url);
  const chat = want.pathname.startsWith('/messages');
  for (const t of tabs) {
    let u;
    try { u = new URL(t.url); } catch { continue; }
    if (chat ? !(u.host === want.host && u.pathname.startsWith('/messages')) && !/(^|\.)messenger\.com$/.test(u.host) : u.host !== want.host) continue;
    const m = t.title?.match(/^\((\d+\+?)\)/);
    if (m) return m[1];
  }
  return '';
}

async function count() {
  const [{ apps }, reports, tabs] = await Promise.all([store.load(), getReports(), chrome.tabs.query({})]);
  const unread = {};
  let total = 0;
  for (const app of apps) {
    if (!/^https?:/.test(app.url)) continue;
    const { host } = new URL(app.url);
    // Nơi báo gần nhất là nơi đang hoạt động (Zalo chỉ cho một nơi hoạt động).
    const last = Object.values(reports).filter((r) => r.host === host).sort((a, b) => b.t - a.t)[0];
    const n = last ? last.n : fromTitles(app, tabs);
    if (parseInt(n)) { unread[app.id] = n; total += parseInt(n); }
  }
  const before = await chrome.storage.session.get('unread');
  if (JSON.stringify(before.unread) === JSON.stringify(unread)) return;
  await chrome.storage.session.set({ unread });
  await chrome.storage.local.set({ unreadTotal: total }); // cho mép nổi trên trang
  await chrome.action.setBadgeBackgroundColor({ color: '#c5221f' });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setBadgeText({ text: total ? (total > 99 ? '99+' : String(total)) : '' });
}
const recount = () => serial(count);

const report = (src, value) => serial(async () => {
  const reports = await getReports();
  if (value) reports[src] = value; else delete reports[src];
  await chrome.storage.session.set({ reports });
  await count();
});

chrome.tabs.onUpdated.addListener((id, info) => { if (info.title || info.url) recount(); });
chrome.tabs.onRemoved.addListener((id) => serial(async () => {
  const reports = await getReports();
  for (const k of Object.keys(reports)) if (k.startsWith(`${id}:`)) delete reports[k];
  await chrome.storage.session.set({ reports });
  await count();
}));

// ---------- Mã chạy trong trang ----------
async function granted(url) {
  const p = store.permFor(url);
  return await chrome.permissions.contains(p) ? p.origins : [];
}

async function inject(matches, scripts) {
  if (!matches.length) return;
  for (const t of await chrome.tabs.query({ url: matches })) {
    if (t.discarded) continue;
    for (const s of scripts) chrome.scripting.executeScript({ target: { tabId: t.id }, files: s.js, world: s.world, injectImmediately: true }).catch(() => {});
  }
}

const sync = () => serial(async () => {
  const { apps } = await store.load();
  const mode = await store.getMode();
  const matches = [...new Set((await Promise.all(apps.filter((a) => /^https?:/.test(a.url)).map((a) => granted(a.url)))).flat())];
  const want = [];
  if (matches.length) {
    want.push({ id: 'unread-main', js: ['unread-main.js'], world: 'MAIN', matches, allFrames: true, runAt: 'document_start' });
    want.push({ id: 'unread', js: ['unread.js'], world: 'ISOLATED', matches, allFrames: true, runAt: 'document_start' });
  }
  if (mode === 'hover' && await chrome.permissions.contains({ origins: ALL })) {
    want.push({ id: 'hover', js: ['hover.js'], world: 'ISOLATED', matches: ALL, runAt: 'document_idle' });
  }
  const have = await chrome.scripting.getRegisteredContentScripts();
  const sig = (l) => JSON.stringify(l.map((s) => [s.id, [...s.matches].sort()]).sort());
  const { injected } = await chrome.storage.session.get('injected');
  if (sig(have) !== sig(want)) {
    if (have.length) await chrome.scripting.unregisterContentScripts();
    if (want.length) await chrome.scripting.registerContentScripts(want);
  }
  if (injected === sig(want)) return;
  await chrome.storage.session.set({ injected: sig(want) });
  await inject(matches, want.filter((s) => s.id !== 'hover')); // các tab đã mở sẵn
  if (want.some((s) => s.id === 'hover')) await inject(ALL, want.filter((s) => s.id === 'hover'));
});

chrome.permissions.onAdded.addListener(sync);
chrome.permissions.onRemoved.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
chrome.runtime.onStartup.addListener(sync);
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && (c.workspace || c.mode)) { sync(); recount(); }
});

// ---------- Chạy ngầm ----------
// Khung trái đóng thì Zalo, Telegram… chuyển sang trang ẩn để số chưa đọc vẫn cập nhật; mở lại thì trang ẩn tắt.
const isPop = (c) => c.documentUrl?.includes('/panel.html?pop');
const contexts = () => chrome.runtime.getContexts({});
const panels = async () => (await contexts()).filter((c) => c.contextType === 'SIDE_PANEL' || isPop(c)); // khung trái và popup
const ports = new Map(); // khung trái đang mở → id cửa sổ; getContexts không cho biết cửa sổ
const stopHidden = () => chrome.offscreen.closeDocument().catch(() => {}); // không có thì thôi

const startHidden = () => serial(async () => {
  if ((await panels()).length || await chrome.offscreen.hasDocument()) return;
  const { live = [] } = await chrome.storage.session.get('live');
  const urls = [];
  for (const a of (await store.load()).apps) {
    if (live.includes(a.id) && store.isChat(a.url) && await chrome.permissions.contains(store.permFor(a.url))) urls.push(a.url);
  }
  if (!urls.length) return;
  await chrome.offscreen.createDocument({
    url: `offscreen.html#${encodeURIComponent(JSON.stringify(urls))}`,
    reasons: ['IFRAME_SCRIPTING'], justification: 'Giữ số tin chưa đọc cập nhật khi sidebar đóng',
  });
});
chrome.runtime.onConnect.addListener((port) => {
  const [kind, windowId] = port.name.split(':');
  if (kind !== 'pop' && (kind !== 'panel' || port.sender.tab)) return; // không tính panel.html mở trong tab
  if (kind === 'panel') ports.set(port, Number(windowId));
  port.onDisconnect.addListener(() => { ports.delete(port); setTimeout(startHidden, 300); });
});

// ---------- Popup khi rê vào icon ----------
// Chỉ một popup dùng chung, nằm đè đúng chỗ sidebar nổi. panel.js tự lo việc ẩn và đóng.
const closePops = async () => {
  for (const c of (await contexts()).filter(isPop)) await chrome.windows.remove(c.windowId).catch(() => {});
};
const openPop = (id, tab) => serial(async () => {
  const w = await chrome.windows.get(tab.windowId);
  const bar = 28; // thanh tiêu đề của popup
  const box = { left: w.left, top: Math.max(0, w.top + w.height - tab.height - bar), width: 460, height: tab.height + bar };
  await chrome.storage.session.set({ openApp: { id, windowId: w.id, pop: true } });
  const url = `panel.html?pop=1&w=${w.id}`;
  const old = (await contexts()).find((c) => isPop(c) && c.documentUrl.endsWith(url));
  if (old) await chrome.windows.update(old.windowId, { ...box, focused: true }).catch(() => chrome.windows.update(old.windowId, { focused: true }));
  else {
    await closePops();
    const make = { url, type: 'popup', focused: true };
    await chrome.windows.create({ ...make, ...box })
      .catch(() => chrome.windows.create({ ...make, width: box.width, height: box.height })); // lệch khỏi màn hình thì để Chrome tự đặt
  }
  await chrome.tabs.sendMessage(tab.id, { type: 'hover-close' }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const mine = sender.url?.startsWith(chrome.runtime.getURL('')); // trang của extension, không phải trang web
  if (msg.type === 'unread') {
    report(msg.side ? `side:${msg.host}` : `${sender.tab?.id}:${sender.frameId}:${msg.host}`, msg.n == null ? null : { host: msg.host, n: msg.n, t: Date.now() });
  } else if (msg.type === 'hover-token') {
    // Chỉ khung do hover.js tạo mới có mã dùng một lần này, nên trang web không tự nhúng được sidebar.
    (async () => {
      const w = await chrome.windows.get(sender.tab.windowId);
      if (w.type !== 'normal') return reply(null);
      // Khung trái đang mở ở cửa sổ này thì không cần sidebar nổi nữa.
      if (!msg.check && [...ports.values()].includes(w.id)) return reply(null);
      if (msg.check) return reply(true);
      // Màn hình xem gần nhất là một ứng dụng: mở lại đúng ứng dụng đó.
      const { hoverView } = await chrome.storage.local.get('hoverView');
      const last = (await store.load()).apps.find((a) => a.id === hoverView);
      if (last && !last.inTab && /^https?:/.test(last.url)) { openPop(last.id, sender.tab); return reply(null); }
      const token = crypto.randomUUID();
      await serial(async () => {
        const { tokens = [] } = await chrome.storage.session.get('tokens');
        await chrome.storage.session.set({ tokens: [...tokens.slice(-20), token] });
      });
      reply(token);
    })().catch((e) => { log(e); reply(null); });
    return true;
  } else if (mine && msg.type === 'drop') {
    report(`side:${msg.host}`, null);
  } else if (mine && msg.type === 'pop' && sender.tab) {
    openPop(msg.id, sender.tab);
  } else if (mine && msg.type === 'panel-open') {
    // Trả lời: đây có phải khung duy nhất đang mở không
    serial(async () => { await stopHidden(); if (!sender.tab) await closePops(); }).then(panels).then((p) => reply(p.length < 2), () => reply(false));
    return true;
  } else if (mine && msg.type === 'sync') {
    sync().then(() => reply(true));
    return true;
  }
});

recount();
