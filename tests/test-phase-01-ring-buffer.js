/**
 * Test Suite: Phase 01 - Memory Management & Ring Buffer
 * File: tests/test-phase-01-ring-buffer.js
 *
 * Verifies:
 * 1. Pushing requests up to MAX_REQUESTS (boundary check).
 * 2. Pushing 100 excess requests and asserting state.requests.length === MAX_REQUESTS.
 * 3. Verifying that the first element in state.requests corresponds to item index 100 (FIFO order).
 * 4. Verifying that selected IDs for evicted elements are deleted from state.selectedIds.
 * 5. Verifying active request cleanup when the currently viewed item is evicted.
 * 6. Simulating navigation with preserveLog: false vs preserveLog: true and status checks.
 */

const assert = require('assert');
const { state, elements, addRequestToBuffer } = require('../panel/panel.js');

let testsPassed = 0;
let testsFailed = 0;

function runTest(testName, fn) {
  try {
    fn();
    console.log(`[PASS] ${testName}`);
    testsPassed++;
  } catch (err) {
    console.error(`[FAIL] ${testName}: ${err.message}`);
    testsFailed++;
  }
}

console.log('====================================================');
console.log('Running Test Suite: Phase 01 Ring Buffer & Memory');
console.log('====================================================');

// Reset state helper
function resetState() {
  state.status = 'recording';
  state.requests = [];
  state.selectedIds.clear();
  state.activeRequestId = null;
  state.maxRequests = 300;
  state.preserveLog = false;
}

// 1. Boundary Check: Pushing up to MAX_REQUESTS
runTest('1. Pushing requests up to MAX_REQUESTS (boundary check)', () => {
  resetState();
  assert.strictEqual(state.maxRequests, 300, 'Default MAX_REQUESTS should be 300');

  for (let i = 0; i < state.maxRequests; i++) {
    const item = { id: `req-${i}`, url: `https://api.example.com/item/${i}` };
    const evicted = addRequestToBuffer(item);
    assert.strictEqual(evicted, null, `No items should be evicted prior to exceeding capacity (i=${i})`);
  }

  assert.strictEqual(state.requests.length, 300, 'Buffer length should be exactly 300 at boundary');
  assert.strictEqual(state.requests[0].id, 'req-0', 'Oldest request should be req-0');
  assert.strictEqual(state.requests[299].id, 'req-299', 'Newest request should be req-299');
});

// 2. Excess Ingestion: Pushing 100 excess requests (total 400 ingested)
runTest('2. Pushing 100 excess requests enforces MAX_REQUESTS cap', () => {
  resetState();

  // Ingest 400 requests
  for (let i = 0; i < 400; i++) {
    const item = { id: `req-${i}`, url: `https://api.example.com/item/${i}` };
    const evicted = addRequestToBuffer(item);
    if (i >= 300) {
      assert.ok(evicted !== null, `Expected an eviction when ingesting request index ${i}`);
      assert.strictEqual(evicted.id, `req-${i - 300}`, `Evicted item should be req-${i - 300}`);
    } else {
      assert.strictEqual(evicted, null, `Should not evict below capacity at index ${i}`);
    }
  }

  assert.strictEqual(state.requests.length, 300, 'Buffer length must strictly remain capped at 300');
});

// 3. FIFO Ordering Verification
runTest('3. Oldest items are evicted in exact FIFO sequence (head is req-100)', () => {
  assert.strictEqual(state.requests.length, 300);
  assert.strictEqual(state.requests[0].id, 'req-100', 'First element in buffer should be req-100 after 100 evictions');
  assert.strictEqual(state.requests[299].id, 'req-399', 'Last element in buffer should be req-399');

  // Verify all elements in sequence from 100 to 399
  for (let i = 0; i < 300; i++) {
    const expectedId = `req-${i + 100}`;
    assert.strictEqual(state.requests[i].id, expectedId, `Request at index ${i} must be ${expectedId}`);
  }
});

// 4. Reference Cleanup: Selected IDs purging
runTest('4. Evicted items are cleanly deleted from state.selectedIds', () => {
  resetState();

  // Fill up to 300
  for (let i = 0; i < 300; i++) {
    addRequestToBuffer({ id: `req-${i}`, url: `https://api.example.com/${i}` });
  }

  // Select some items: req-0, req-50 (will be evicted) and req-250 (will remain)
  state.selectedIds.add('req-0');
  state.selectedIds.add('req-50');
  state.selectedIds.add('req-250');
  assert.strictEqual(state.selectedIds.size, 3, 'Should have 3 selected items before evictions');

  // Ingest 75 more requests -> evicts req-0 through req-74
  for (let i = 300; i < 375; i++) {
    addRequestToBuffer({ id: `req-${i}`, url: `https://api.example.com/${i}` });
  }

  assert.strictEqual(state.selectedIds.has('req-0'), false, 'Evicted req-0 must be removed from selectedIds');
  assert.strictEqual(state.selectedIds.has('req-50'), false, 'Evicted req-50 must be removed from selectedIds');
  assert.strictEqual(state.selectedIds.has('req-250'), true, 'Retained req-250 must remain in selectedIds');
  assert.strictEqual(state.selectedIds.size, 1, 'Only 1 selected item should remain');
});

// 5. Active Request Detail Cleanup
runTest('5. Detail view and activeRequestId reset when active request is evicted', () => {
  resetState();

  // Fill up to 300
  for (let i = 0; i < 300; i++) {
    addRequestToBuffer({ id: `req-${i}`, url: `https://api.example.com/${i}` });
  }

  // Set active request to req-0 (the oldest item)
  state.activeRequestId = 'req-0';
  assert.strictEqual(state.activeRequestId, 'req-0');

  // Ingest 1 new request -> triggers eviction of req-0
  const evicted = addRequestToBuffer({ id: 'req-300', url: 'https://api.example.com/300' });
  assert.strictEqual(evicted.id, 'req-0');
  assert.strictEqual(state.activeRequestId, null, 'state.activeRequestId must be reset to null when evicted');

  // Set active request to an item that is NOT evicted (e.g. req-250)
  state.activeRequestId = 'req-250';
  addRequestToBuffer({ id: 'req-301', url: 'https://api.example.com/301' }); // evicts req-1
  assert.strictEqual(state.activeRequestId, 'req-250', 'state.activeRequestId must remain unchanged when another item is evicted');
});

// 6. Navigation Lifecycle & Preserve Log Verification
runTest('6. Page navigation cleanup with preserveLog: false vs preserveLog: true', () => {
  resetState();

  // Simulate onNavigated listener logic
  function simulateNavigation(url) {
    if (!state.preserveLog && state.status === 'recording') {
      state.requests = [];
      state.selectedIds.clear();
      state.activeRequestId = null;
      if (elements.detailPanel && elements.detailPanel.classList) {
        elements.detailPanel.classList.add('hidden');
      }
    }
  }

  // Setup state with 10 requests, 1 selection, 1 active request
  for (let i = 0; i < 10; i++) {
    addRequestToBuffer({ id: `nav-req-${i}`, url: `https://api.example.com/${i}` });
  }
  state.selectedIds.add('nav-req-1');
  state.activeRequestId = 'nav-req-2';

  // Case A: preserveLog is false -> navigation flushes data
  state.preserveLog = false;
  state.status = 'recording';
  simulateNavigation('https://new-page.example.com');

  assert.strictEqual(state.requests.length, 0, 'state.requests must be cleared when preserveLog is false');
  assert.strictEqual(state.selectedIds.size, 0, 'state.selectedIds must be cleared when preserveLog is false');
  assert.strictEqual(state.activeRequestId, null, 'state.activeRequestId must be cleared when preserveLog is false');

  // Case B: preserveLog is true -> navigation retains data
  for (let i = 0; i < 5; i++) {
    addRequestToBuffer({ id: `nav-req-b-${i}`, url: `https://api.example.com/${i}` });
  }
  state.selectedIds.add('nav-req-b-1');
  state.activeRequestId = 'nav-req-b-2';
  state.preserveLog = true;

  simulateNavigation('https://another-page.example.com');

  assert.strictEqual(state.requests.length, 5, 'state.requests must be preserved when preserveLog is true');
  assert.strictEqual(state.selectedIds.has('nav-req-b-1'), true, 'state.selectedIds must be preserved when preserveLog is true');
  assert.strictEqual(state.activeRequestId, 'nav-req-b-2', 'state.activeRequestId must be preserved when preserveLog is true');

  // Case C: status is 'idle' -> navigation does not flush even if preserveLog is false
  state.preserveLog = false;
  state.status = 'idle';
  simulateNavigation('https://yet-another-page.example.com');

  assert.strictEqual(state.requests.length, 5, 'state.requests must NOT be cleared when status is idle');
});

console.log('----------------------------------------------------');
console.log(`Results: ${testsPassed} passed, ${testsFailed} failed.`);
console.log('====================================================');

if (testsFailed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
