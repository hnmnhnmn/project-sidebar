// Chạy cùng trang: bắt con số chưa đọc mà trang tự công bố. Không đọc nội dung tin nhắn.
(() => {
  if (window.__sidebarUnread) return;
  Object.defineProperty(window, '__sidebarUnread', { value: true });
  const tell = (n) => document.dispatchEvent(new CustomEvent('sidebar-unread', { detail: String(n) }));

  // Telegram và các trang dùng Badging API
  for (const [name, val] of [['setAppBadge', (n) => (n === undefined ? 1 : n)], ['clearAppBadge', () => 0]]) {
    const orig = navigator[name];
    Object.defineProperty(navigator, name, { configurable: true, writable: true, value: (...a) => {
      tell(val(...a));
      return orig && window === top ? orig.apply(navigator, a) : Promise.resolve();
    } });
  }

  // Zalo vẽ con số lên favicon rồi gán vào <link id="favico">
  if (location.hostname === 'chat.zalo.me') {
    const text = new WeakMap();
    const urls = new Map();
    const { fillText } = CanvasRenderingContext2D.prototype;
    const { toDataURL } = HTMLCanvasElement.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (s, ...a) {
      if (/^\d{1,3}\+?$/.test(s)) text.set(this.canvas, String(s));
      return fillText.call(this, s, ...a);
    };
    HTMLCanvasElement.prototype.toDataURL = function (...a) {
      const url = toDataURL.apply(this, a);
      if (text.has(this)) {
        urls.set(url, text.get(this));
        if (urls.size > 30) urls.delete(urls.keys().next().value);
      }
      return url;
    };
    let last;
    const check = () => {
      const href = document.getElementById('favico')?.getAttribute('href');
      if (!href || href === last) return;
      last = href;
      tell(urls.get(href) ?? 0);
    };
    new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });
  }
})();
