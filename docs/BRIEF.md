# 💡 BRIEF: Tối Ưu Hóa Hiệu Năng & Bộ Nhớ (Performance Optimization)
**Dự án:** cURL & Response Saver (Chrome DevTools Extension)  
**Ngày tạo:** 21/11/2026  
**Phạm vi:** Điều trị 2 lỗi Critical (RAM sập DevTools & Nghẽn DOM $O(N^2)$) và 3 Cảnh báo Warning (Lazy/LRU body, Quota storage, Freeze Main Thread).  

---

## 1. VẤN ĐỀ CẦN GIẢI QUYẾT (Problem Statement)
Extension cURL & Response Saver hoạt động rất tốt trong các bài test ngắn hoặc ít request. Tuy nhiên, khi đưa vào môi trường thực tế (lướt web liên tục, debug Single Page App, trang thương mại điện tử, polling API):
1. **Tràn bộ nhớ (Memory Leak / RAM Bloat):** Danh sách request lưu vô hạn trong RAM không có ngưỡng chặn (Unbounded array), kèm theo response body dung lượng lớn dẫn đến DevTools bị crash ("Aw, Snap!").
2. **Nghẽn CPU do vẽ lại toàn bộ DOM (DOM Thrashing):** Mỗi gói tin mạng mới về đều xóa sạch danh sách `elements.requestList.innerHTML = ''` và render lại toàn bộ từ đầu, khiến CPU nhảy vọt 100% và giao diện bị đơ cứng.
3. **Phí phạm tài nguyên cho Response Body:** Mọi request đều bị đọc nội dung vào RAM ngay lập tức mà không có cơ chế quản lý vòng đời (LRU/Cap).
4. **Nguy cơ lỗi lưu trữ Storage:** Chưa có quyền `"unlimitedStorage"` và cấu trúc lưu history chưa tối ưu, dễ gây lỗi tràn quota Chrome Storage.
5. **Đơ giao diện khi Parse JSON lớn:** Xử lý `JSON.parse` & `JSON.stringify` đồng bộ trên luồng chính với file JSON nhiều MB gây giật lag (frame drop).

---

## 2. GIẢI PHÁP ĐỀ XUẤT DỰA TRÊN BEST PRACTICES (Proposed Solutions)

### 2.1. Cấp cứu RAM: Bộ đệm tròn (FIFO Ring Buffer) & Quản lý vòng đời trang
* **Giới hạn số lượng Request tối đa:** Áp dụng cơ chế FIFO Ring Buffer (mặc định 200 request, tối đa 500). Khi vượt quá, tự động evict (đẩy) các request cũ nhất ra khỏi mảng và nullify reference để Garbage Collector dọn dẹp.
* **Tích hợp `chrome.devtools.network.onNavigated`:** Bổ sung tùy chọn "Preserve Log" (hoặc dọn dẹp bộ đệm khi chuyển URL mới) tương tự tab Network của Chrome.

### 2.2. Cấp cứu Giao diện: Batching Update & Incremental Append
* **Decoupled Render Queue:** Khi request đổ về dồn dập, đưa vào hàng đợi `requestQueue` và gom cập nhật giao diện thông qua `requestAnimationFrame` (hoặc throttle 50–100ms), không gọi DOM trực tiếp từng gói tin.
* **Incremental Append:** Request mới về chỉ cần tạo 1 phần tử hàng và `appendChild` vào danh sách, **tuyệt đối không xóa sạch danh sách để vẽ lại từ đầu**. Chỉ vẽ lại toàn bộ khi người dùng tìm kiếm (Filter), chuyển tab hoặc Xóa session.
* **Event Delegation:** Chuyển toàn bộ listener `click` và `change` trên từng dòng về đúng 1 listener duy nhất tại container cha `elements.requestList`.

### 2.3. Tối ưu Response Body (LRU Body Cache & Safe Truncate)
* **Giới hạn dung lượng xem trước:** Chỉ lưu body tối đa 500KB cho preview trực tiếp. Với response quá lớn, tạo bản tóm tắt hoặc preview cắt ngắn an toàn.
* **LRU Cache cho Body:** Chỉ lưu giữ đầy đủ body của 50 request gần nhất; các request cũ hơn chỉ giữ metadata + cURL command (tiết kiệm 85% RAM).

### 2.4. Mở rộng Storage & Nén History
* Thêm quyền `"unlimitedStorage"` vào `manifest.json`.
* Nén dữ liệu lưu trữ history: Lược bỏ các trường không cần thiết (cookies, header trùng lặp) và giới hạn 20 phiên gần nhất.

### 2.5. Xử lý JSON bất đồng bộ & Safe Pretty-Print
* Đặt ngưỡng kích thước cho `JSON.parse` / `JSON.stringify` (nếu body > 300KB thì render dạng raw kèm nút "Format lớn", hoặc format lát cắt) để tránh treo Main Thread.
* Tối ưu hàm ZIP Export: Sử dụng micro-yield (`setTimeout(..., 0)`) giữa các chu kỳ nén file để thanh Progress Bar và UI luôn mượt mà.

---

## 3. NGHIÊN CỨU & ĐỐI CHIẾU BEST PRACTICES (Research Findings)

| Vấn đề | Thực trạng hiện tại | Chrome DevTools Best Practice | Giải pháp áp dụng |
|:---|:---|:---|:---|
| **V8 Heap Memory** | Mảng `state.requests` tăng không giới hạn | Ring Buffer (200–500 items), giải phóng closure | Áp dụng `MAX_REQUESTS = 300` FIFO Eviction |
| **DOM Updates** | `innerHTML = ''` sau mỗi request | Decouple Data Stream + Batch RAF / Incremental | Batch buffer + `appendChild` đơn lẻ |
| **Event Listeners** | Gắn `addEventListener` trên từng thẻ | Event Delegation trên Container cha | 1 Event Listener duy nhất trên `#request-list` |
| **Storage API** | Chỉ có `"storage"` (5MB limit) | Cần `"unlimitedStorage"` cho extensions | Thêm vào `manifest.json` + compact payload |
| **Page Reload** | Dữ liệu dồn đống qua nhiều trang | Lắng nghe `onNavigated` để reset hoặc phân tách | Lắng nghe `chrome.devtools.network.onNavigated` |

---

## 4. PHÂN KỲ TRIỂN KHAI (Feature Breakdown)

### 🚀 Giai đoạn 1: MVP Core Performance (Ưu tiên giải quyết 2 lỗi Critical)
- [ ] **Task 1.1:** Triển khai Ring Buffer (FIFO Cap) giới hạn tối đa 300 requests trong `state.requests`.
- [ ] **Task 1.2:** Triển khai cơ chế Incremental Append cho danh sách (chỉ thêm dòng mới, không hủy toàn bộ DOM).
- [ ] **Task 1.3:** Áp dụng Batch Update qua `requestAnimationFrame` / Throttle để gom các request bắn đồng thời.
- [ ] **Task 1.4:** Chuyển sang Event Delegation trên container `#request-list`.

### ⚡ Giai đoạn 2: Điều trị 3 Cảnh báo (Warnings Optimization)
- [ ] **Task 2.1:** Thêm quyền `"unlimitedStorage"` vào `manifest.json` và tối giản cấu trúc lưu Session History.
- [ ] **Task 2.2:** Tối ưu hóa bộ nhớ Response Body (cắt ngắn an toàn cho các payload > 500KB, lưu trữ tinh gọn).
- [ ] **Task 2.3:** Bảo vệ Main Thread khi format JSON (Safe JSON Pretty-print với kiểm tra độ dài).
- [ ] **Task 2.4:** Thêm xử lý `chrome.devtools.network.onNavigated` kèm cờ `preserveLog` để dọn rác khi chuyển trang.

### 🎁 Giai đoạn 3: Tối ưu bổ sung (Nice-to-have / Polish)
- [ ] **Task 3.1:** Nén và resize lại bộ icon trong `icons/` (giảm từ 1MB xuống < 30KB).
- [ ] **Task 3.2:** Vá lỗi XSS tiềm ẩn trong `showToast` (dùng `textContent`).

---

## 5. ƯỚC TÍNH & ĐÁNH GIÁ KỸ THUẬT
- **Độ phức tạp:** Trung bình (Code thuần Vanilla JS, không cần cài thư viện bên ngoài).
- **Rủi ro hồi quy (Regression Risk):** Thấp, các tính năng cốt lõi (Export ZIP, tạo cURL, Xem chi tiết, History) vẫn giữ nguyên API và logic nghiệp vụ.
- **Tác động hiệu năng dự kiến:**
  - Tiêu thụ RAM giảm: **~70% - 85%**.
  - CPU khi nhận luồng request giảm: **~90%** (không còn Layout Thrashing).
  - Tình trạng crash tab DevTools: **Triệt tiêu hoàn toàn**.

---

## 6. BƯỚC TIẾP THEO
→ Chuyển sang workflow `/plan` để lập kế hoạch chi tiết từng bước code, hàm cần sửa và checklist kiểm thử.
