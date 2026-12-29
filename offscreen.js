// Trang ẩn giữ ứng dụng chat chạy khi khung trái đóng; unread.js trong từng khung báo số chưa đọc.
document.addEventListener('DOMContentLoaded', () => {
  for (const url of JSON.parse(decodeURIComponent(location.hash.slice(1)))) {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    f.style.cssText = 'width:420px;height:800px;border:0';
    f.src = url;
    document.body.append(f);
  }
});
