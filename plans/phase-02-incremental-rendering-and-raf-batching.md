# Phase 02: Incremental Rendering & RAF Batching

## Objective
Eliminate DOM thrashing ($O(N^2)$ layout recalculations and reflows) during network streaming by decoupling network ingestion from DOM updates, implementing `requestAnimationFrame` batching, rendering rows incrementally, and hoisting event listeners via Event Delegation.

## Scope
- Replace the blanket `elements.requestList.innerHTML = ''` re-render in `renderRequestList` with an incremental row creation and DOM insertion mechanism.
- Implement an ingestion batch queue scheduled via `requestAnimationFrame` to coalesce rapid packet arrivals into 60fps paint ticks.
- Hoist individual row click and checkbox change event listeners to a single event delegation handler on `#request-list`.
- Retain full re-rendering only when filters (search text, HTTP method) change or when restoring/clearing sessions.

## Requirements
1. **Zero Total DOM Resets on Ingestion:** When a new request arrives that matches active filter criteria, it must be appended as a single DOM node without wiping or re-creating existing DOM rows.
2. **Buffer Eviction DOM Sync:** When an item is evicted by the Ring Buffer, its corresponding DOM row must be removed using `node.remove()` or `removeChild`, rather than wiping the whole table.
3. **RAF Batch Coalescing:** Ingested requests must accumulate in `pendingRenderQueue` and be processed in a single batch during the next animation frame.
4. **Event Delegation:** Remove per-row `addEventListener('click')` and checkbox `addEventListener('change')`. Attach a single delegated listener to `elements.requestList` that inspects `event.target.closest('.request-row')`.
5. **Full Re-render Preservation:** Full re-rendering must be preserved for search filter input, HTTP method dropdown change, session restore, and session clear.

## HOW to Implement
1. **Helper Function to Build a Row Element:**
   Extract row creation logic into `createRowElement(req)`:
   ```javascript
   function createRowElement(req) {
     const row = document.createElement('div');
     row.className = `request-row ${req.id === state.activeRequestId ? 'active' : ''} ${state.selectedIds.has(req.id) ? 'selected' : ''}`;
     row.dataset.id = req.id;
     const statusClass = req.status >= 500 ? 'status-error' : (req.status >= 400 ? 'status-warning' : (req.status >= 200 ? 'status-success' : ''));
     row.innerHTML = `
       <div class="col-check">
         <input type="checkbox" ${state.selectedIds.has(req.id) ? 'checked' : ''} class="row-checkbox">
       </div>
       <div class="col-method method-${req.method} method-badge">${req.method}</div>
       <div class="col-url" title="${escapeHtml(req.url)}">${escapeHtml(req.url)}</div>
       <div class="col-status ${statusClass}">${req.status || '...'}</div>
       <div class="col-time">${formatTime(req.time)}</div>
       <div class="col-size">${formatBytes(req.size)}</div>
     `;
     return row;
   }
   ```
2. **Batch Queue & RAF Flush:**
   ```javascript
   let pendingRenderQueue = [];
   let isFrameScheduled = false;

   function scheduleRenderRequest(req, evictedItem) {
     pendingRenderQueue.push({ req, evictedItem });
     if (!isFrameScheduled) {
       isFrameScheduled = true;
       requestAnimationFrame(flushRenderQueue);
     }
   }

   function flushRenderQueue() {
     isFrameScheduled = false;
     const batch = pendingRenderQueue;
     pendingRenderQueue = [];

     const fragment = document.createDocumentFragment();
     const filterUrl = state.filter.url.toLowerCase();
     const filterMethod = state.filter.method;

     batch.forEach(({ req, evictedItem }) => {
       // Remove evicted row if present
       if (evictedItem) {
         const oldRow = elements.requestList.querySelector(`[data-id="${evictedItem.id}"]`);
         if (oldRow) oldRow.remove();
       }

       // Check filter match
       const matchesUrl = !filterUrl || req.url.toLowerCase().includes(filterUrl);
       const matchesMethod = filterMethod === 'ALL' || req.method === filterMethod;
       if (matchesUrl && matchesMethod) {
         fragment.appendChild(createRowElement(req));
       }
     });

     if (fragment.children.length > 0) {
       elements.requestList.classList.remove('hidden');
       elements.emptyState.classList.add('hidden');
       elements.requestList.appendChild(fragment);
     }

     elements.captureCount.textContent = `Captured: ${state.requests.length} / ${state.maxRequests}`;
     updateSelectionUI();
   }
   ```
3. **Event Delegation on `elements.requestList`:**
   ```javascript
   elements.requestList.addEventListener('click', (e) => {
     const row = e.target.closest('.request-row');
     if (!row) return;
     if (e.target.classList.contains('row-checkbox') || e.target.type === 'checkbox') return;
     setActiveRequest(row.dataset.id);
   });

   elements.requestList.addEventListener('change', (e) => {
     if (e.target.classList.contains('row-checkbox')) {
       const row = e.target.closest('.request-row');
       if (row) {
         toggleSelection(row.dataset.id, e.target.checked);
         row.classList.toggle('selected', e.target.checked);
       }
     }
   });
   ```

## Files to Create/Modify
- `panel/panel.js`: Implement `createRowElement`, `pendingRenderQueue`, `flushRenderQueue`, `scheduleRenderRequest`, and event delegation on `elements.requestList`.
- `tests/test-phase-02-rendering.js`: Unit test verifying batch queuing, DOM row generation, incremental append simulation, and filter conformance.

## Dependencies
- Phase 01 Ring Buffer (`addRequestToBuffer`).

## Constraints
- Must remain compatible with existing CSS classes (`.request-row`, `.active`, `.selected`, `.method-badge`).
- In case a search query is active, incoming requests must only be appended if they match the query.

## Acceptance Criteria
- [x] During rapid stream of 50 requests, `elements.requestList.innerHTML = ''` is not invoked.
- [x] Only 1 click listener and 1 change listener are attached to `#request-list`, regardless of item count.
- [x] Layout thrashing warnings in Chrome DevTools Performance panel drop to 0.
- [x] Filtering via search box or method dropdown re-renders correctly.
- [x] Selecting checkboxes and clicking rows to open detail view remains 100% functional.

## Comprehensive File-Based Test (`tests/test-phase-02-rendering.js`)
A Node.js test script using a mocked DOM environment (or virtual DOM structure) that:
1. Simulates `scheduleRenderRequest` with 50 sequential items in the same event loop.
2. Asserts that updates are batched into a single frame queue.
3. Tests `createRowElement` for correct attributes, classes, and HTML escaping.
4. Verifies incremental append: starting with 5 items, adding 2 items results in exactly 7 items without rebuilding the original 5 items.
5. Tests evicted row removal: ensures the oldest DOM node is removed when buffer wraps around.
6. Tests event delegation target matching logic for both row clicking and checkbox toggling.
