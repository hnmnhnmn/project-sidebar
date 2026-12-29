// Dữ liệu dự án: { version, projects: [{ id, name, color, collapsed, links: [{ id, title, url, group, auto? }] }] }
export const COLORS = ['blue', 'green', 'orange', 'purple', 'red', 'cyan', 'pink', 'yellow', 'grey'];
const KEY = 'workspace';
const DEFAULT_APPS = [
  { id: 'messenger', name: 'Messenger', url: 'https://www.facebook.com/messages/' },
  { id: 'zalo', name: 'Zalo', url: 'https://chat.zalo.me/', small: true },
  { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/k/' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
];
// Bổ sung phần còn thiếu cho dữ liệu lưu từ bản cũ
const complete = (s) => {
  const full = { version: 1, projects: [], apps: structuredClone(DEFAULT_APPS), ...s };
  // Bản /a/ của Telegram tự lưu lại lệnh cấm nhúng nên bị chặn từ lần mở thứ hai; bản /k/ thì không.
  for (const a of full.apps) if (a.url === 'https://web.telegram.org/a/') a.url = 'https://web.telegram.org/k/';
  // Messenger nay hiện được trong khung; chỉ giữ "mở trong tab" nếu bạn tự chọn.
  for (const a of full.apps) if (isMessenger(a.url) && !a.asked) a.inTab = false;
  return full;
};
export const isMessenger = (url) => url.startsWith('https://www.facebook.com/messages');
export const uid = () => crypto.randomUUID();

export async function load() {
  return complete((await chrome.storage.local.get(KEY))[KEY]);
}

// Luôn đọc bản mới nhất trước khi ghi, có khóa, để hai cửa sổ không ghi đè nhau.
export function mutate(fn) {
  return navigator.locks.request(KEY, async () => {
    const before = await load();
    const next = structuredClone(before);
    if (fn(next) === false) return before;
    await chrome.storage.local.set({ [KEY]: next });
    return before;
  });
}

export const restore = (snapshot) =>
  navigator.locks.request(KEY, () => chrome.storage.local.set({ [KEY]: snapshot }));

export function onChange(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) cb(complete(changes[KEY].newValue));
  });
}

// 'fixed': nằm trong sidebar của Chrome. 'hover': trượt ra khi rê chuột vào mép trái trang.
export const getMode = async () => (await chrome.storage.local.get('mode')).mode ?? 'fixed';
export const setMode = (mode) => chrome.storage.local.set({ mode });

// facebook.com cho www.facebook.com; giữ ba phần với đuôi như .com.vn
export function baseDomain(url) {
  const host = new URL(url).hostname;
  if (/^[\d.]+$|^\[|^[^.]+$/.test(host)) return host;
  const parts = host.split('.');
  const n = /^(com|net|org|edu|gov|co|ac)$/.test(parts.at(-2)) && parts.at(-1).length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}
// Ứng dụng chat được giữ chạy ngầm để đếm tin chưa đọc
const CHAT = new Set(['chat.zalo.me', 'web.telegram.org', 'discord.com', 'app.slack.com']);
export const isChat = (url) => isMessenger(url) || CHAT.has(new URL(url).host);
export function permFor(url) {
  const d = baseDomain(url);
  const { protocol } = new URL(url); // ghi rõ http/https: Chrome không khớp “*://” với quyền tùy chọn
  return { origins: [`${protocol}//${/^[\d.]+$|^\[|^[^.]+$/.test(d) ? '' : '*.'}${d}/*`] };
}

export function cleanUrl(input) {
  let s = String(input ?? '').trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    s = (/^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(s) ? 'http://' : 'https://') + s;
  }
  try {
    const u = new URL(s);
    return ['http:', 'https:', 'file:', 'chrome:', 'chrome-extension:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

// Khóa so khớp "link này đang mở ở tab nào". Google Docs/Sheets/Slides so theo ID tài liệu.
export function urlKey(url) {
  try {
    const u = new URL(url);
    const doc = u.hostname === 'docs.google.com' && u.pathname.match(/^\/(\w+)\/(?:u\/\d+\/)?d\/([\w-]{20,})/);
    if (doc) return `gdoc:${doc[1]}:${doc[2]}`;
    const hash = /^#[/!]/.test(u.hash) ? u.hash : '';
    return u.origin + u.pathname.replace(/\/+$/, '') + u.search + hash + (u.origin === 'null' ? u.protocol + u.host : '');
  } catch { return url; }
}

export function fallbackTitle(url) {
  try {
    const u = new URL(url);
    return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/$/, '')) || url;
  } catch { return url; }
}

export const fold = (s) =>
  String(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

export function makeProject(name, color, links = []) {
  return { id: uid(), name, color, collapsed: false, links };
}

export function makeLink(url, title, group = '') {
  const link = { id: uid(), title: title || fallbackTitle(url), url, group };
  if (!title) link.auto = true; // tên tạm, tự thay khi trang được mở
  return link;
}

// Thêm link, bỏ qua link đã có. Trả về số link thật sự được thêm.
export function addLinks(project, links) {
  const seen = new Set(project.links.map((l) => urlKey(l.url)));
  let added = 0;
  for (const l of links) {
    const k = urlKey(l.url);
    if (seen.has(k)) continue;
    seen.add(k);
    project.links.push(l);
    added++;
  }
  return added;
}

export function parseApps(text) {
  const { apps } = JSON.parse(text);
  return (Array.isArray(apps) ? apps : []).flatMap((a) => {
    const url = cleanUrl(a?.url);
    return url ? [{ id: uid(), name: String(a.name || fallbackTitle(url)), url, inTab: a.inTab === true, small: a.small === true }] : [];
  });
}

// Đọc tệp sao lưu; chỉ giữ dữ liệu hợp lệ và cấp ID mới.
export function parseBackup(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.projects)) throw new Error('Tệp này không phải bản sao lưu của Sidebar Dự Án.');
  return data.projects.map((p) => makeProject(
    String(p?.name || 'Không tên'),
    COLORS.includes(p?.color) ? p.color : 'grey',
    (Array.isArray(p?.links) ? p.links : []).flatMap((l) => {
      const url = cleanUrl(l?.url);
      return url ? [makeLink(url, String(l.title || ''), String(l.group || ''))] : [];
    }),
  ));
}
