# 🚀 cURL & Response Saver (Chrome DevTools Extension)

Một extension mạnh mẽ tích hợp trực tiếp vào **Chrome DevTools** giúp tự động bắt (capture), xem và xuất các request network (XHR/Fetch) dưới dạng lệnh **cURL** cùng với nội dung phản hồi (Response Body) một cách nhanh chóng.

## ✨ Tính năng chính

- **Tự động bắt Request:** Theo dõi thời gian thực tất cả các yêu cầu XHR và Fetch.
- **Chuyển đổi cURL chuẩn:** Tự động tạo mã cURL (Bash) tương ứng cho từng request, bao gồm đầy đủ Headers, Cookies và Body (JSON, Form-data...).
- **Lưu Response Body:** Xem trực tiếp nội dung trả về từ server ngay trong panel.
- **Quản lý danh sách:** 
  - Tìm kiếm và lọc request theo từ khóa.
  - Chọn lọc nhiều request để xuất (Export) hàng loạt.
  - Tự động lưu lịch sử phiên làm việc (có giới hạn dung lượng tối ưu).
- **Giao diện hiện đại:** Thiết kế Dark Theme chuyên nghiệp, tối ưu cho lập trình viên.
- **Tiện lợi:** Copy nhanh cURL chỉ với một click.

## 🛠️ Công nghệ sử dụng

- **Core:** Manifest V3, Chrome DevTools API.
- **UI:** Vanilla HTML, CSS (Modern UI/UX), JavaScript.
- **Library:** [JSZip](https://stuk.github.io/jszip/) (để đóng gói file khi xuất hàng loạt).

## 📦 Hướng dẫn cài đặt (Developer Mode)

Vì đây là phiên bản mã nguồn, bạn có thể cài đặt trực tiếp vào Chrome theo các bước:

1. Tải toàn bộ mã nguồn về máy tính.
2. Mở trình duyệt Chrome và truy cập địa chỉ: `chrome://extensions/`
3. Bật **"Developer mode"** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
4. Nhấn nút **"Load unpacked"** (Tải tiện ích đã giải nén).
5. Chọn thư mục chứa mã nguồn này.

## 📖 Cách sử dụng

1. Mở bất kỳ trang web nào bạn muốn theo dõi.
2. Nhấn `F12` để mở Chrome DevTools.
3. Chuyển sang tab **"cURL Saver"** (hoặc tên tương đương trong thanh menu DevTools).
4. Các request sẽ bắt đầu xuất hiện khi trang web thực hiện cuộc gọi API.
5. Click vào từng request để xem chi tiết hoặc nhấn **"Export"** để tải về dưới dạng ZIP.

## 📄 Giấy phép

Mã nguồn được cung cấp cho mục đích nghiên cứu và phát triển cá nhân.

---
*Phát triển bởi [skul9x](https://github.com/skul9x)*
