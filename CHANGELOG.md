# Changelog

All notable changes to the **cURL & Response Saver** project will be documented in this file.

## [Unreleased] - 2026-11-21
### Completed Optimizations
- **Phase 01:** Bounded FIFO Ring Buffer (`MAX_REQUESTS = 300`), reference purging on eviction (`state.selectedIds`, `state.activeRequestId`), `chrome.devtools.network.onNavigated` listener, and Preserve Log UI toggle. Verified with `tests/test-phase-01-ring-buffer.js` (6/6 passing).
- **Phase 02:** Incremental Rendering & RAF Batching. Coalesced render queue (`pendingRenderQueue`) scheduled via `requestAnimationFrame` at 60fps, incremental row appending using `DocumentFragment` without destructive `innerHTML = ''` resets, buffer eviction DOM sync, and hoisted event delegation on `#request-list`. Verified with `tests/test-phase-02-rendering.js` (6/6 passing).
- **Phase 03:** Response Body LRU & Truncation. Enforced 500KB preview cap (`MAX_PREVIEW_BODY_SIZE = 500 * 1024`) with explicit truncation notices, LRU body cache retaining up to 50 active payloads (`MAX_BODY_CACHE_COUNT = 50`), binary MIME fast-path bypassing `.getContent()` IPC transfer, and responsive Detail Panel warning/info banners while maintaining 100% cURL command and header availability. Verified with `tests/test-phase-03-body-lru.js` (6/6 passing).
- **Phase 04:** Storage Quota & Session Compaction. Added `"unlimitedStorage"` permission alongside `"storage"` in `manifest.json`. Compaction of archived session requests (stripping high-volume raw headers/cookies as cURL embeds them; truncating URLs > 500 chars) resulting in > 75% storage byte savings. Capped session history retention at 25 sessions (FIFO). Normalized session restoration with empty header fallbacks, and resilient `try...catch` storage error handling with diagnostic toast alerts. Verified with `tests/test-phase-04-storage.js` (6/6 passing).
- **Phase 05:** Async JSON & Export Smoothness. Safe JSON pretty-print threshold (`MAX_JSON_PRETTY_SIZE = 300 * 1024`) bypassing expensive formatting on payloads > 300KB to prevent UI thread lockup. Micro-yielding export loop (`await new Promise(r => setTimeout(r, 0))`) every 5 items allowing progress bar animation during batch ZIP packaging. Extended `URL.revokeObjectURL` lifetime from 100ms to 60,000ms in `downloadBlob` to prevent corrupt downloads on slow I/O. Sanitized `showToast` via safe `textContent` to eliminate XSS risks. Compressed icon assets from ~938KB down to 16KB (>98% footprint reduction). Verified with `tests/test-phase-05-json-export.js` (7/7 passing).

### Documentation & Architecture
- Generated comprehensive Performance & Security Audit report (`docs/reports/audit_2026-11-21.md`).
- Researched and authored optimization brief based on Chrome DevTools architecture best practices (`docs/BRIEF.md`).
- Generated 5-phase implementation plan with test specifications (`plans/`).
- Initialized `.brain` structured context storage (`.brain/brain.json`, `.brain/session.json`).

---

## [1.0.0] - 2026-04-18
### Initial Release
- Automatic XHR & Fetch request capturing via Chrome DevTools Network API.
- Bash cURL generation with method, headers, cookies, and body.
- Response body preview with JSON formatting.
- URL and HTTP Method search filtering.
- Multi-request selection and ZIP file export using JSZip.
- Session history persistence using `chrome.storage.local`.
