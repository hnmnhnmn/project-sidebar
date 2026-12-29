# Sidebar Dự Án

[English](README.md) | Tiếng Việt

Tiện ích Chrome thêm một thanh bên để quản lý tab, link của từng dự án và các ứng dụng chat, theo kiểu thanh bên của Cốc Cốc. Viết bằng JavaScript thuần, không cần build.

![Thanh bên nổi trên trang web](docs/sidebar.png)

## Tính năng

- **Kho link theo dự án:** mỗi dự án có tên, màu và các nhóm link riêng. Kéo tab vào để lưu, mở cả dự án thành một nhóm tab, nhập từ dấu trang.
- **Tab dọc:** xem, tìm, sắp xếp, ghim, đóng tab và đóng các tab trùng.
- **Ứng dụng trong thanh bên:** Messenger, Zalo, Telegram, Discord, Slack, ChatGPT, Gemini, YouTube… hoặc link bất kỳ bạn thêm.
- **Số tin chưa đọc** hiện trên icon của Messenger, Zalo, Telegram, Discord và Slack.
- **Sao lưu** dự án và link ra tệp, rồi nhập lại khi cần.

## Cài đặt

Cần Chrome 120 trở lên.

1. Bấm **Code → Download ZIP** rồi giải nén, hoặc `git clone` repo này. Đặt thư mục ở chỗ cố định vì Chrome chạy trực tiếp từ đó.
2. Mở `chrome://extensions` và bật **Developer mode** (Chế độ dành cho nhà phát triển).
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục vừa tải.
4. Bấm icon tiện ích, hoặc nhấn `Ctrl+S` trên Mac, `Alt+S` trên Windows và Linux.

Để thanh bên nằm bên trái, vào cài đặt Chrome, phần **Giao diện**, và chọn vị trí bảng điều khiển bên là **trái**.

## Hai kiểu hiển thị

Đổi kiểu trong menu bánh răng ở góc dưới.

| Kiểu | Cách hoạt động |
| --- | --- |
| **Cố định** | Thanh bên chiếm một phần cửa sổ và luôn hiện. |
| **Nổi khi rê chuột** | Rê chuột vào mép trái trang web để mở thanh bên. Rê vào icon ứng dụng để mở popup. Nút ghim trên popup chuyển ứng dụng vào thanh bên cố định. |

Kiểu nổi cần quyền truy cập mọi trang web, vì thanh bên được chèn vào trang đang xem. Chrome sẽ hỏi khi bạn bật.

## Quyền riêng tư

- Dự án, link và cài đặt chỉ lưu trong Chrome trên máy bạn. Tiện ích không có máy chủ và không thu thập dữ liệu.
- Với ứng dụng chat, tiện ích chỉ lấy con số chưa đọc mà trang tự công bố (tiêu đề, favicon hoặc Badging API), không lấy nội dung tin nhắn.
- Icon của các ứng dụng có sẵn được tải từ dịch vụ favicon của Google.
- Quyền dấu trang, lịch sử và truy cập trang web là tùy chọn, chỉ được hỏi khi bạn dùng tính năng cần đến.

## Nên biết trước khi dùng

- Nhiều trang cấm hiển thị trong khung. Để mở được chúng, tiện ích gỡ header `X-Frame-Options` và `Content-Security-Policy`, chỉ cho khung do tiện ích mở và chỉ với trang bạn đã cho phép. Trong các khung đó, trang mất lớp bảo vệ mà hai header này mang lại.
- Facebook từ chối yêu cầu đến từ khung, nên với Messenger tiện ích đổi thêm header `Sec-Fetch-Dest` và `Sec-Fetch-Site` để giống trang mở bình thường.
- Một số trang như WhatsApp, Claude và Google Drive không chạy được trong khung, nên icon của chúng mở tab.
- Các trang có thể thay đổi bất cứ lúc nào và làm hỏng phần hiển thị hoặc số chưa đọc.
- Đây là dự án cá nhân, không liên kết với Cốc Cốc, Meta, Zalo, Telegram hay các dịch vụ khác được nhắc tới.

## Cấu trúc mã

| Tệp | Vai trò |
| --- | --- |
| `panel.html`, `panel.js`, `panel.css` | Giao diện chính: dự án và tab |
| `apps.js` | Dải icon, khung ứng dụng, lịch sử |
| `store.js`, `ui.js` | Lưu dữ liệu; các thành phần giao diện dùng chung |
| `background.js` | Popup, số chưa đọc, chèn script |
| `hover.js` | Mép nổi trên trang web |
| `unread.js`, `unread-main.js` | Lấy số chưa đọc từ trang chat |
| `offscreen.html`, `offscreen.js` | Giữ ứng dụng chat chạy ngầm để đếm tin |

## Giấy phép

[MIT](LICENSE)
