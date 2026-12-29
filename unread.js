// Chuyển con số chưa đọc của trang cho extension.
(() => {
  if (globalThis.sidebarUnread) return;
  globalThis.sidebarUnread = true;
  const nested = window !== top && !!location.ancestorOrigins[0]?.startsWith('chrome-extension://');
  let last;
  const send = (n) => {
    if (n === last || !chrome.runtime?.id) return;
    last = n;
    chrome.runtime.sendMessage({ type: 'unread', host: location.host, n, side: nested }).catch(() => {});
  };
  let exact = false; // trang đã báo số trực tiếp thì không đoán theo tiêu đề nữa
  document.addEventListener('sidebar-unread', (e) => {
    if (!/^\d{1,5}\+?$/.test(e.detail)) return;
    exact = true;
    send(e.detail);
  });
  // Khung trong sidebar không có tiêu đề tab để đọc, nên đọc tại đây.
  if (nested) {
    let zero; // Messenger nháy tiêu đề giữa "(1)" và "… đã nhắn tin", nên chỉ về 0 khi số mất hẳn
    const title = () => {
      if (exact) return;
      const n = document.title.match(/^\((\d+\+?)\)/)?.[1];
      if (n) { clearTimeout(zero); zero = 0; send(n); } else zero ||= setTimeout(() => { zero = 0; if (!exact) send('0'); }, 4000);
    };
    new MutationObserver(title).observe(document, { subtree: true, childList: true, characterData: true });
  }
  // Khung trong sidebar chuyển chỗ (popup, khung trái, chạy ngầm) thì giữ số cũ tới khi chỗ mới báo.
  if (!nested) addEventListener('pagehide', () => { if (last !== undefined) { send(null); last = undefined; } });
})();
