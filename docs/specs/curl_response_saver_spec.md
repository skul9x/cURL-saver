# Spec: cURL & Response Saver - Chrome DevTools Extension

**Version:** 1.0
**Created:** 2026-04-18
**Author:** AI + User Brainstorm

---

## 1. Executive Summary

Chrome Extension tạo một panel riêng trong DevTools (F12) cho phép developer/tester ghi lại (record) các HTTP request loại XHR/Fetch, tự động chuyển đổi sang lệnh cURL (Bash), capture response body, và export tất cả thành file ZIP.

---

## 2. User Stories

| # | As a... | I want to... | So that... |
|---|---------|-------------|-----------|
| 1 | Developer | Nhấn Record để bắt đầu ghi request | Không cần copy thủ công từng cái |
| 2 | Developer | Xem danh sách request real-time | Biết có bao nhiêu request đã capture |
| 3 | Developer | Chọn request cụ thể cần lưu | Không lưu rác (ảnh, css, js) |
| 4 | Developer | Click vào request xem cURL + Response | Review trước khi export |
| 5 | Developer | Export ZIP khi nhấn Stop | Có 1 file duy nhất chứa tất cả |
| 6 | Tester | Search/filter request theo URL | Tìm đúng API cần báo bug |
| 7 | Developer | Xem lại history phiên cũ | Không mất data khi lỡ đóng DevTools |

---

## 3. Data Model

### 3.1. Request Entry (In-memory)

```typescript
interface CapturedRequest {
  id: string;                    // UUID
  timestamp: string;             // ISO 8601
  method: string;                // GET, POST, PUT, DELETE, PATCH
  url: string;                   // Full URL with query params
  status: number;                // HTTP status code
  statusText: string;            // "OK", "Not Found", etc.
  time: number;                  // Request duration in ms
  size: number;                  // Response size in bytes
  mimeType: string;              // Response MIME type

  // Request details
  requestHeaders: Header[];      // [{name, value}]
  requestCookies: Cookie[];      // [{name, value, ...}]
  requestBody: PostData | null;  // {mimeType, text, params}

  // Response details
  responseHeaders: Header[];     // [{name, value}]
  responseBody: string;          // Raw response text
  responseEncoding: string;      // 'base64' if binary

  // Generated
  curlCommand: string;           // Generated Bash cURL
  selected: boolean;             // User checkbox state
}
```

### 3.2. Session (Storage)

```typescript
interface Session {
  id: string;
  date: string;
  pageUrl: string;
  requestCount: number;
  duration: number;              // Recording duration in seconds
  requests: SessionRequest[];    // Lightweight (no response body)
}

interface SessionRequest {
  id: string;
  method: string;
  url: string;
  status: number;
  timestamp: string;
  curlCommand: string;
  responseSize: number;
}
```

---

## 4. Logic Flowchart

```mermaid
flowchart TD
    A[User opens DevTools] --> B[cURL Saver panel loads]
    B --> C[Show empty state]
    C --> D{User clicks Record}
    D --> E[Status: RECORDING]
    E --> F[Listen to network.onRequestFinished]

    F --> G{New request arrived}
    G --> H{Is XHR/Fetch?}
    H -- No --> G
    H -- Yes --> I[Capture request data]
    I --> J[Get response body via getContent]
    J --> K[Generate cURL command]
    K --> L[Add to request list UI]
    L --> M[Auto-check checkbox]
    M --> G

    D --> N{User clicks Stop}
    N --> O[Status: EXPORTING]
    O --> P{Any requests selected?}
    P -- No --> Q[Show warning toast]
    Q --> R[Status: IDLE]
    P -- Yes --> S[Generate ZIP with JSZip]
    S --> T[Create session info file]
    T --> U[Create .txt file per request]
    U --> V[Trigger download]
    V --> W[Save session to History]
    W --> R

    L --> X{User clicks request row}
    X --> Y[Show detail panel]
    Y --> Z[Tabs: cURL / Response / Headers]
```

---

## 5. API Contract

### Chrome DevTools APIs Used

| API | Purpose |
|-----|---------|
| `chrome.devtools.panels.create()` | Tạo panel "cURL Saver" trong DevTools |
| `chrome.devtools.network.onRequestFinished` | Listener cho mỗi request hoàn thành |
| `entry.getContent(callback)` | Lấy response body |
| `chrome.devtools.inspectedWindow.url` | Lấy URL trang đang inspect |
| `chrome.storage.local.get/set` | Lưu/đọc history sessions |

### Permissions Required

```json
{
  "permissions": ["storage"],
  "devtools_page": "devtools.html"
}
```

> **Note:** Không cần `webRequest`, `tabs`, `activeTab`, hay `host_permissions`. DevTools API có access tự nhiên từ panel context.

---

## 6. UI Components

### 6.1. Component Tree

```
Panel
├── Toolbar
│   ├── RecordButton (toggle)
│   ├── ClearButton
│   ├── ExportButton
│   ├── SearchInput
│   └── MethodFilter (dropdown)
├── RequestList
│   ├── SelectAllCheckbox
│   └── RequestRow[] (virtual scroll nếu > 100)
│       ├── Checkbox
│       ├── MethodBadge (color-coded)
│       ├── PathLabel
│       ├── StatusBadge
│       ├── TimeLabel
│       └── SizeLabel
├── DetailPanel (split bottom)
│   ├── TabBar (cURL / Response / Headers)
│   ├── CodeBlock (syntax highlighted)
│   └── CopyButton
├── HistoryView (toggle từ toolbar)
│   └── SessionList
│       └── SessionCard[]
└── ToastContainer
    └── Toast[] (notifications)
```

### 6.2. Color Palette

| Element | Color | Hex |
|---------|-------|-----|
| Background | Dark charcoal | `#1e1e1e` |
| Surface | Slightly lighter | `#252526` |
| Border | Subtle gray | `#3c3c3c` |
| Text primary | Light gray | `#cccccc` |
| Record button | Red | `#e74c3c` |
| GET method | Blue | `#61affe` |
| POST method | Green | `#49cc90` |
| PUT method | Orange | `#fca130` |
| DELETE method | Red | `#f93e3e` |
| Status 2xx | Green | `#4caf50` |
| Status 4xx | Yellow | `#ff9800` |
| Status 5xx | Red | `#f44336` |

---

## 7. cURL Generation Rules

### 7.1. Format Template

```bash
curl '{URL}' \
  -X {METHOD} \
  -H '{Header-Name}: {Header-Value}' \
  -H '{Header-Name}: {Header-Value}' \
  -d '{request-body}'
```

### 7.2. Escaping Rules (Bash)

| Character | Escape to | Context |
|-----------|----------|---------|
| `'` (single quote) | `'\''` | Anywhere in single-quoted string |
| Newline in body | `\n` literal or split with `\` | Body content |
| Binary body | Skip, add comment | POST with binary |

### 7.3. Body Handling

| Content-Type | cURL Flag |
|-------------|-----------|
| `application/json` | `-d '{...}'` |
| `application/x-www-form-urlencoded` | `--data-urlencode 'key=value'` |
| `multipart/form-data` | `-F 'key=value'` |
| `text/plain` | `-d 'text content'` |
| Binary | `# Binary body (X bytes) - omitted` |

---

## 8. Export File Format

### 8.1. ZIP Structure

```
curl_capture_20260418_143000.zip
├── _session_info.txt
├── 20260418_142000_POST_api_login.txt
├── 20260418_142015_GET_api_users.txt
└── 20260418_142100_PUT_api_user_1.txt
```

### 8.2. Individual File Content

```
═══════════════════════════════════════════════════
 REQUEST: {METHOD} {FULL_URL}
 TIME: {Readable Timestamp}
 STATUS: {Code} {StatusText}
 DURATION: {time}ms | SIZE: {size} bytes
═══════════════════════════════════════════════════

── CURL COMMAND ─────────────────────────────────

{Generated cURL command}

── RESPONSE BODY ────────────────────────────────

{Response body, pretty-printed if JSON}
```

---

## 9. Storage Strategy

| Data | Storage | Limit | Cleanup |
|------|---------|-------|---------|
| Active requests (recording) | In-memory (JS array) | None (RAM) | Clear on new session |
| Session metadata + cURL | `chrome.storage.local` | Max 50 sessions | FIFO (oldest removed) |
| Response body | NOT stored | N/A | Only available during active session |

---

## 10. Tech Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| Manifest | Chrome Extension Manifest V3 | V3 |
| Language | Vanilla JavaScript (ES2020+) | - |
| Styling | Vanilla CSS with CSS Variables | - |
| ZIP Library | JSZip | 3.10.x |
| Storage | chrome.storage.local | - |
| Icons | Generated PNG | 16/48/128px |

---

## 11. Build Checklist

- [ ] Phase 01: manifest.json + devtools entry + empty panel
- [ ] Phase 02: Network listener + cURL generator + state machine
- [ ] Phase 03: Full panel UI with dark theme + interactions
- [ ] Phase 04: JSZip integration + export + history storage
- [ ] Phase 05: Testing on real sites + edge cases + polish
- [ ] Final: Ready for unpacked distribution or Chrome Web Store
