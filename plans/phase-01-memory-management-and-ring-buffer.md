# Phase 01: Memory Management & Ring Buffer

## Objective
Eliminate the critical memory leak and unbounded heap growth in the DevTools panel by enforcing a bounded FIFO Ring Buffer for captured network requests and handling page navigation lifecycle events.

## Scope
- Enforce a configurable upper capacity limit (`MAX_REQUESTS = 300`) on `state.requests`.
- Implement clean FIFO eviction of excess items with proper memory reclamation (dereferencing from `state.selectedIds` and `state.activeRequestId`).
- Integrate `chrome.devtools.network.onNavigated` with a configurable "Preserve Log" setting to prevent cross-page data accumulation unless explicitly requested.
- Expose clear memory counters and status indicators.

## Requirements
1. **Bounded Buffer:** The total count of requests retained in `state.requests` must never exceed `MAX_REQUESTS` (default: 300).
2. **Deterministic Eviction:** When a new request arrives and the buffer is at capacity, the oldest request (`state.requests[0]`) must be evicted.
3. **Reference Cleanup:** Evicted requests must be purged from `state.selectedIds` and if `state.activeRequestId` matches the evicted request ID, the detail view must be reset.
4. **Navigation Cleanup:** Upon page navigation (`chrome.devtools.network.onNavigated`), if `state.preserveLog` is false (default: false), `state.requests` and UI must be cleared automatically.
5. **Configurable Max Limit:** Store `MAX_REQUESTS` as a state constant or user preference, defaulting to 300.

## HOW to Implement
1. **Modify `panel/panel.js` State:**
   - Add `maxRequests: 300` and `preserveLog: false` to `state`.
   - Implement `addRequestToBuffer(requestData)`:
     ```javascript
     function addRequestToBuffer(requestData) {
       state.requests.push(requestData);
       let evictedItem = null;
       if (state.requests.length > state.maxRequests) {
         evictedItem = state.requests.shift();
         if (evictedItem) {
           state.selectedIds.delete(evictedItem.id);
           if (state.activeRequestId === evictedItem.id) {
             state.activeRequestId = null;
             elements.detailPanel.classList.add('hidden');
           }
         }
       }
       return evictedItem;
     }
     ```
2. **Update Request Ingestion (`captureRequest`):**
   - Replace direct `state.requests.push(requestData)` with `addRequestToBuffer(requestData)`.
   - Update `elements.captureCount` to show current count and max cap (e.g., `Captured: 300 / 300`).
3. **Bind `onNavigated` Listener:**
   - In `panel/panel.js`:
     ```javascript
     if (typeof chrome !== 'undefined' && chrome.devtools && chrome.devtools.network) {
       chrome.devtools.network.onNavigated.addListener((url) => {
         if (!state.preserveLog && state.status === 'recording') {
           state.requests = [];
           state.selectedIds.clear();
           state.activeRequestId = null;
           elements.detailPanel.classList.add('hidden');
           renderRequestList();
         }
       });
     }
     ```
4. **UI Toggle for Preserve Log:**
   - In `panel/panel.html`, add a small checkbox `#preserve-log-check` labeled `Preserve log` in the toolbar.
   - Bind change listener in `panel/panel.js` to update `state.preserveLog`.

## Files to Create/Modify
- `panel/panel.js`: Implement `addRequestToBuffer`, integrate `onNavigated`, add `preserveLog` state and UI sync.
- `panel/panel.html`: Add `#preserve-log-check` input to toolbar.
- `tests/test-phase-01-ring-buffer.js`: Unit test validating FIFO buffer eviction, max limit enforcement, and reference purging.

## Dependencies
- Pre-existing `panel/panel.js` state machine.
- Chrome DevTools Network API (`chrome.devtools.network.onNavigated`).

## Constraints
- Must run in Vanilla ES2020 without third-party data structure libraries.
- Eviction must not trigger unexpected errors if the user has an item selected or checkbox checked.

## Acceptance Criteria
- [x] Ingesting 500 requests results in exactly 300 requests remaining in `state.requests`.
- [x] The oldest 200 items are evicted in exact FIFO sequence.
- [x] If an evicted item was selected in `state.selectedIds`, it is cleanly removed from the set.
- [x] When `preserveLog` is false, triggering `onNavigated` flushes active requests.
- [x] When `preserveLog` is true, triggering `onNavigated` retains active requests.

## Comprehensive File-Based Test (`tests/test-phase-01-ring-buffer.js`)
A standalone Node.js-compatible unit test script that simulates `addRequestToBuffer` logic across edge cases:
1. Pushing requests up to `MAX_REQUESTS` (boundary check).
2. Pushing 100 excess requests and asserting `state.requests.length === MAX_REQUESTS`.
3. Verifying that the first element in `state.requests` corresponds to item index 100 (FIFO order).
4. Verifying that selected IDs for evicted elements are deleted from `state.selectedIds`.
5. Verifying active request cleanup when the currently viewed item is evicted.
6. Simulating navigation with `preserveLog: false` vs `preserveLog: true`.
