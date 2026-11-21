# Phase 04: Storage Quota & Session Compaction

## Objective
Prevent `QUOTA_BYTES_PER_ITEM` and `QUOTA_BYTES` exceptions in `chrome.storage.local` by acquiring `"unlimitedStorage"` in `manifest.json`, reducing history retention to a sustainable limit, compacting archived request data, and implementing resilient error handling for storage operations.

## Scope
- Add `"unlimitedStorage"` to `"permissions"` in `manifest.json`.
- Restructure `saveSessionToHistory` to strip high-volume, low-utility data (e.g., raw cookies, long query string repeats, verbose response headers).
- Adjust maximum stored sessions in `chrome.storage.local` from 50 to 25 to guarantee lightweight reads and fast popup loads.
- Wrap all `chrome.storage` set operations with catch handlers to detect quota or serialization failures and show friendly user notifications.

## Requirements
1. **Manifest Permission:** Add `"unlimitedStorage"` alongside `"storage"` in `manifest.json`.
2. **Compact Session Schema:**
   The archived request object must only store essential fields:
   ```typescript
   interface CompactSessionRequest {
     id: string;
     method: string;
     url: string;           // Truncated if > 500 chars
     status: number;
     timestamp: string;
     curl: string;          // Full Bash cURL
     size: number;
     time: number;
   }
   ```
   Omit `requestHeaders`, `responseHeaders`, and `requestCookies` from historical storage since the generated `curl` already embeds essential headers.
3. **Session Retention Limit:** Keep the latest 25 sessions (reduced from 50) using FIFO eviction.
4. **Resilient Error Handling:** If `chrome.storage.local.set` fails due to quota or extension context invalidation, catch the error, log a diagnostic message, and display a non-disruptive toast.

## HOW to Implement
1. **Update `manifest.json`:**
   ```json
   {
     "manifest_version": 3,
     "name": "cURL & Response Saver",
     "version": "1.1",
     "description": "Automatically capture cURL and response body from DevTools with high-performance buffer.",
     "permissions": ["storage", "unlimitedStorage"],
     ...
   }
   ```
2. **Refactor `saveSessionToHistory` in `panel/panel.js`:**
   ```javascript
   async function saveSessionToHistory(sessionData) {
     if (!sessionData || sessionData.length === 0) return;
     if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

     try {
       const { sessions = [] } = await chrome.storage.local.get('sessions');
       const startTime = sessionData[0].timestamp;
       const endTime = sessionData[sessionData.length - 1].timestamp;

       const session = {
         id: generateId(),
         date: new Date().toISOString(),
         startTime: startTime,
         endTime: endTime,
         requestCount: sessionData.length,
         requests: sessionData.map(r => ({
           id: r.id,
           method: r.method,
           url: r.url.length > 500 ? r.url.substring(0, 500) + '...' : r.url,
           status: r.status,
           timestamp: r.timestamp,
           curl: r.curl,
           size: r.size,
           time: r.time
         }))
       };

       sessions.unshift(session);
       if (sessions.length > 25) sessions.length = 25;

       await chrome.storage.local.set({ sessions });
       state.history = sessions;
     } catch (e) {
       console.error("Storage save failed:", e);
       showToast("Failed to save history: Storage full or quota exceeded", "warning");
     }
   }
   ```
3. **Handle Session Restoration with Compact Schema:**
   Update `restoreSession(session)` so that missing detailed headers default to empty arrays without causing undefined property errors in `updateDetailView()`.

## Files to Create/Modify
- `manifest.json`: Add `"unlimitedStorage"` to permissions.
- `panel/panel.js`: Update `saveSessionToHistory` and `restoreSession` for the compacted schema and quota safety.
- `tests/test-phase-04-storage.js`: Unit test verifying session compaction, size reduction calculation, and boundary retention of 25 sessions.

## Dependencies
- Phase 01 & Phase 03 state management.

## Constraints
- Existing saved sessions in user browser storage must not crash when loaded; missing fields in older or newer schemas must be safely normalized.

## Acceptance Criteria
- [x] `manifest.json` contains `"unlimitedStorage"`.
- [x] Stored session payload size is reduced by > 60% compared to previous raw schema.
- [x] History panel retains a maximum of 25 sessions.
- [x] Restoring an archived session allows viewing its cURL command and copying it without errors.

## Comprehensive File-Based Test (`tests/test-phase-04-storage.js`)
A Node.js test script with a mocked `chrome.storage.local` that:
1. Generates 30 mock sessions and verifies that only the latest 25 sessions are preserved after sequential `saveSessionToHistory` calls.
2. Compares byte size of legacy session object vs compacted session object, asserting a > 50% byte savings.
3. Tests URL truncation at 500 characters.
4. Verifies restoration of compact session objects into `state.requests` and tests `updateDetailView` with restored data.
5. Simulates a simulated storage rejection error and asserts that the function catches gracefully without throwing an uncaught exception.
