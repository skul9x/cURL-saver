# 🚀 cURL & Response Saver (Chrome DevTools Extension)

Một extension mạnh mẽ tích hợp trực tiếp vào **Chrome DevTools** giúp tự động bắt (capture), xem và xuất các request network (XHR/Fetch) dưới dạng lệnh **cURL** cùng với nội dung phản hồi (Response Body) một cách nhanh chóng và chuyên nghiệp.

## ✨ Tính năng chính

- **Tự động bắt Request:** Theo dõi thời gian thực tất cả các yêu cầu XHR và Fetch.
- **Lọc Request thông minh (Mới):** Tự động bỏ qua các file tĩnh như CSS, Font, Image, Main HTML để tập trung vào các lời gọi API.
- **Chuyển đổi cURL chuẩn:** Tự động tạo mã cURL (Bash) tương ứng cho từng request, bao gồm đầy đủ Headers, Cookies và Body (JSON, Form-data...).
- **Lưu Response Body:** Xem trực tiếp nội dung trả về từ server ngay trong panel (có chế độ xem Json đẹp mắt).
- **Quản lý phiên làm việc:** 
  - Tìm kiếm và lọc request theo từ khóa/URL/Method.
  - Chọn lọc nhiều request để xuất (Export) hàng loạt.
  - Tự động lưu lịch sử tối đa 50 phiên làm việc gần nhất vào bộ nhớ trình duyệt.
- **Giao diện hiện đại:** Thiết kế Dark Theme cao cấp, tối ưu cho lập trình viên, hỗ trợ phím tắt nhanh.
- **Xuất dữ liệu:** Đóng gói tất cả request đã chọn vào file ZIP để chia sẻ hoặc lưu trữ.

## 🛠️ Công nghệ sử dụng

Dự án được xây dựng với các công nghệ web hiện đại, không cần build step phức tạp:

- **Manifest V3:** Tuân thủ tiêu chuẩn mới nhất của Chrome Extension.
- **Chrome DevTools API:** Tương tác trực tiếp với tab Network của trình duyệt.
- **Vanilla JavaScript & Modern CSS:** Logic xử lý mượt mà và giao diện tương thích tốt.
- **JSZip:** Thư viện xử lý nén file trực tiếp trên trình duyệt.
- **Chrome Storage API:** Lưu trữ cấu hình và lịch sử phiên làm việc.

## 📦 Hướng dẫn cài đặt

Vì đây là phiên bản mã nguồn dành cho nhà phát triển, bạn cài đặt theo các bước sau:

1. **Tải mã nguồn:** Download hoặc Clone repository này về máy.
2. **Mở quản lý Extension:** Truy cập `chrome://extensions/` trên trình duyệt Chrome.
3. **Bật Developer Mode:** Gạt công tắc ở góc trên bên phải màn hình.
4. **Cài đặt:** Nhấn nút **"Load unpacked"** (Tải tiện ích đã giải nén) và chọn vào thư mục chứa dự án này.

## 📖 Cách sử dụng

1. Truy cập vào trang web bạn cần debug/lấy dữ liệu.
2. Nhấn `F12` để mở Chrome DevTools.
3. Tìm tab có tên **"cURL Saver"** trên thanh công cụ của DevTools.
4. Đảm bảo trạng thái là `Recording` (màu đỏ). Thực hiện các thao tác trên web để phát sinh request.
5. Danh sách các lời gọi API sẽ hiện lên. Bạn có thể chọn các request cần lấy và nhấn **"Export Selected"**.

## 📂 Cấu trúc thư mục

```text
├── icons/            # Chứa các biểu tượng của extension
├── lib/              # Các thư viện bổ trợ (JSZip...)
├── panel/            # Giao diện chính và logic xử lý của panel DevTools
│   ├── panel.html    # Layout giao diện
│   ├── panel.css     # Style giao diện (Dark theme)
│   └── panel.js      # Logic capture, filter và export
├── manifest.json     # File cấu hình extension (V3)
├── devtools.js       # Script khởi tạo panel trong DevTools
└── README.md         # Tài liệu hướng dẫn sử dụng
```

## 📝 Thông tin bổ sung

- **Quyền riêng tư:** Extension này chỉ hoạt động cục bộ trên máy tính của bạn và truy cập dữ liệu Network khi bạn mở DevTools. Không có dữ liệu nào được gửi về máy chủ bên thứ ba.
- **Hiệu suất:** Được tối ưu để xử lý lượng lớn request mà không làm treo trình duyệt.

## 📄 Bản quyền

Copyright 2026 Nguyễn Duy Trường

---
*Phát triển bởi [skul9x](https://github.com/skul9x)*
