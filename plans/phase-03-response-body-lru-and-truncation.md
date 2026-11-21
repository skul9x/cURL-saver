# Phase 03: Response Body LRU & Truncation

## Objective
Optimize memory utilization by avoiding redundant storage of multi-megabyte response payloads in RAM, implementing a safe truncation limit for in-memory previews, and introducing an LRU eviction strategy for body strings while preserving cURL commands and metadata.

## Scope
- Enforce a strict 500KB safe size cap for raw string bodies retained in memory (`MAX_PREVIEW_BODY_SIZE = 500 * 1024`).
- Maintain an LRU/bounded cache for response bodies (retaining bodies for up to the 50 most recent requests).
- Older requests retain full headers, URL, timestamp, status, size, and the generated cURL command, but release their raw `responseBody` string to free heap memory.
- Provide a clear UI badge/indicator in the Detail Panel if an older request's body was pruned or truncated.

## Requirements
1. **Payload Safe Truncation:** If `entry.response.content.size > MAX_PREVIEW_BODY_SIZE`, store only the first 500KB and append an explicit truncation notification `[Truncated at 500KB for preview. Total size: X MB]`.
2. **LRU Body Buffer:** Store full `responseBody` strings for only the most recent `MAX_BODY_CACHE_COUNT` (default: 50) requests.
3. **Graceful Body Eviction:** When a request's body is evicted from the LRU cache, set its `responseBody` to `null` or a sentinel string `[Response body evicted from memory buffer to save RAM]`. Its cURL command and headers must remain completely intact.
4. **Binary Content Fast-Path:** Binary MIME types (images, videos, archives, octet-stream, audio) must immediately bypass body retention and set `[Binary content - X bytes]`.

## HOW to Implement
1. **Define Constants & Body Management in `panel/panel.js`:**
   ```javascript
   const MAX_PREVIEW_BODY_SIZE = 500 * 1024; // 500 KB
   const MAX_BODY_CACHE_COUNT = 50;
   const bodyLruQueue = []; // Array of request IDs tracking body retention order
   ```
2. **Implement Body Eviction Helper:**
   ```javascript
   function trackAndEvictBody(requestId) {
     bodyLruQueue.push(requestId);
     if (bodyLruQueue.length > MAX_BODY_CACHE_COUNT) {
       const evictedId = bodyLruQueue.shift();
       const req = state.requests.find(r => r.id === evictedId);
       if (req && req.responseBody && !req.responseBody.startsWith('[')) {
         req.responseBody = '[Response body evicted from RAM to preserve performance]';
         req.bodyEvicted = true;
       }
     }
   }
   ```
3. **Refactor `captureRequest` Ingestion:**
   - In `captureRequest`, before assigning `requestData.responseBody`, check `size > MAX_PREVIEW_BODY_SIZE`.
   - After pushing `requestData` to state, call `trackAndEvictBody(requestData.id)`.
4. **Update `updateDetailView` UI Indicator:**
   - In the Response tab of the Detail Panel, if `req.bodyEvicted` is true, display an informative banner explaining that the body was released to prevent browser crash, while cURL and Headers remain viewable.

## Files to Create/Modify
- `panel/panel.js`: Implement `MAX_PREVIEW_BODY_SIZE`, `MAX_BODY_CACHE_COUNT`, `trackAndEvictBody`, and update `captureRequest` & `updateDetailView`.
- `tests/test-phase-03-body-lru.js`: Unit test verifying body truncation at 500KB, binary detection fast-path, and LRU body eviction after 50 items while keeping cURL intact.

## Dependencies
- Phase 01 Ring Buffer.

## Constraints
- Generating the cURL command must NOT be affected by response body eviction because cURL commands only depend on request data (method, URL, request headers, request postData).
- ZIP export will export the retained text or the clear eviction notice for archived items.

## Acceptance Criteria
- [x] Large response payloads (> 500KB) are truncated safely at 500KB without throwing out-of-memory errors.
- [x] When 80 requests are captured, only the most recent 50 requests maintain their full body strings in memory.
- [x] Requests whose bodies have been evicted still have their cURL commands and headers fully accessible.
- [x] Binary resources (e.g. image/png) are flagged immediately without calling `.getContent()`.

## Comprehensive File-Based Test (`tests/test-phase-03-body-lru.js`)
A Node.js test script that:
1. Simulates payload truncation for a 2MB dummy text payload and checks that the stored body length is bounded with the truncation suffix.
2. Simulates 70 incoming requests with dummy 50KB bodies.
3. Asserts that only the latest 50 requests have non-evicted bodies.
4. Asserts that the first 20 requests have `bodyEvicted === true` and their body string has been freed.
5. Verifies that `toCurl(req)` continues to return the exact cURL command for both evicted and non-evicted requests.
