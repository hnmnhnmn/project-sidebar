// Kiểu nổi: rê chuột vào mép trái trang thì sidebar trượt ra, đè lên trang và không chiếm chỗ.
(async () => {
  if (window !== top || !document.documentElement || document.contentType !== 'text/html') return;
  try { if (!await chrome.runtime.sendMessage({ type: 'hover-token', check: true })) return; } catch { return; }
  document.querySelectorAll('sidebar-du-an').forEach((e) => e.remove()); // bản cũ trước khi cập nhật

  const host = document.createElement('sidebar-du-an');
  host.style.cssText = 'all:initial;position:fixed;inset:0 auto 0 0;width:0;z-index:2147483647';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .edge { position: absolute; left: 0; top: 0; bottom: 0; width: 6px; }
    .grip { position: absolute; left: 0; top: 50%; width: 4px; height: 72px; margin-top: -36px; border-radius: 0 4px 4px 0; background: #1f5fd0; opacity: .55; }
    .n { position: absolute; left: 0; top: 50%; margin-top: -64px; padding: 0 6px 0 4px; border-radius: 0 9px 9px 0; background: #c5221f; color: #fff; font: 700 11px/18px system-ui, sans-serif; }
    .panel { position: absolute; left: 0; top: 0; bottom: 0; width: min(400px, 92vw); transform: translateX(-102%); visibility: hidden; transition: transform .16s ease-out, visibility 0s .16s; box-shadow: 0 0 28px rgb(20 35 60 / .3); background: Canvas; }
    .panel.open { transform: none; visibility: visible; transition: transform .16s ease-out; }
    iframe { width: 100%; height: 100%; border: 0; display: block; }
    @media (prefers-reduced-motion: reduce) { .panel, .panel.open { transition: none; } }
    @media print { .edge, .panel { display: none; } }
  </style><div class="edge"><div class="grip"></div><div class="n" hidden></div></div><div class="panel"></div>`;
  const [edge, badge, panel] = ['.edge', '.n', '.panel'].map((s) => root.querySelector(s));
  let openTimer, closeTimer, dropTimer, loading;

  const stop = () => { host.remove(); clearTimeout(openTimer); };
  async function open() {
    if (!chrome.runtime?.id) return stop(); // extension vừa được cập nhật
    clearTimeout(closeTimer); clearTimeout(dropTimer);
    if (loading) return;
    // Luôn hỏi background: lần trước đang xem ứng dụng thì nó mở lại popup của ứng dụng đó thay cho khung này.
    loading = true;
    const token = await chrome.runtime.sendMessage({ type: 'hover-token' }).catch(() => null);
    loading = false;
    if (!token) return;
    if (!panel.firstChild) {
      const f = document.createElement('iframe');
      f.src = chrome.runtime.getURL(`panel.html?hover=${token}`);
      f.title = 'Sidebar Dự Án';
      panel.append(f);
    }
    panel.classList.add('open');
  }
  function close() {
    clearTimeout(closeTimer);
    if (!panel.classList.contains('open')) return;
    panel.classList.remove('open');
    if (document.activeElement === host) host.blur();
    clearTimeout(dropTimer);
    dropTimer = setTimeout(() => panel.replaceChildren(), 30000); // trả lại bộ nhớ
  }
  edge.addEventListener('mouseenter', () => { openTimer = setTimeout(open, 120); });
  edge.addEventListener('mouseleave', () => clearTimeout(openTimer));
  panel.addEventListener('mouseenter', () => clearTimeout(closeTimer));
  // Đang gõ hoặc thao tác trong sidebar thì giữ mở; bấm ra trang để đóng.
  panel.addEventListener('mouseleave', () => { closeTimer = setTimeout(() => { if (document.activeElement !== host) close(); }, 350); });
  document.addEventListener('pointerdown', (e) => { if (e.target !== host) close(); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== host) close(); }));

  // Ứng dụng vừa mở trong khung trái: thu sidebar nổi lại ngay.
  chrome.runtime.onMessage.addListener((m) => { if (m.type === 'hover-close') { close(); panel.replaceChildren(); } });

  const setBadge = (n) => { badge.hidden = !n; badge.textContent = n > 99 ? '99+' : n || ''; };
  setBadge((await chrome.storage.local.get('unreadTotal')).unreadTotal);
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.unreadTotal) setBadge(c.unreadTotal.newValue);
    if (c.mode) { if (c.mode.newValue === 'hover') document.documentElement.append(host); else stop(); }
  });
  if ((await chrome.storage.local.get('mode')).mode === 'hover') document.documentElement.append(host);
})();
