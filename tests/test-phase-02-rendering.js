/**
 * Test Suite: Phase 02 - Incremental Rendering & RAF Batching
 * File: tests/test-phase-02-rendering.js
 *
 * Verifies:
 * 1. Simulates scheduleRenderRequest with 50 sequential items in the same event loop.
 * 2. Asserts that updates are batched into a single frame queue.
 * 3. Tests createRowElement for correct attributes, classes, and HTML escaping.
 * 4. Verifies incremental append: starting with 5 items, adding 2 items results in 7 items without rebuilding the original 5 items.
 * 5. Tests evicted row removal: ensures the oldest DOM node is removed when buffer wraps around.
 * 6. Tests event delegation target matching logic for both row clicking and checkbox toggling.
 */

const assert = require('assert');

// --- Mock DOM Environment Setup ---
class MockClassList {
  constructor(initial = []) {
    this.classes = new Set(initial.filter(Boolean));
  }
  add(cls) { this.classes.add(cls); }
  remove(cls) { this.classes.delete(cls); }
  toggle(cls, force) {
    if (force !== undefined) {
      if (force) this.classes.add(cls);
      else this.classes.delete(cls);
      return force;
    }
    if (this.classes.has(cls)) {
      this.classes.delete(cls);
      return false;
    }
    this.classes.add(cls);
    return true;
  }
  contains(cls) { return this.classes.has(cls); }
  toString() { return Array.from(this.classes).join(' '); }
}

class MockElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.classList = new MockClassList();
    this.dataset = {};
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this._innerHTML = '';
    this.textContent = '';
    this.eventListeners = {};
    this.type = tag === 'input' ? 'text' : undefined;
    this.checked = false;
  }

  get className() {
    return this.classList.toString();
  }

  set className(val) {
    this.classList = new MockClassList((val || '').split(/\s+/));
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val) {
    this._innerHTML = val;
    // Parse mock children if innerHTML contains row-checkbox or badges
    this.children = [];
    this.childNodes = this.children;
    if (val.includes('row-checkbox')) {
      const cb = new MockElement('input');
      cb.type = 'checkbox';
      cb.classList.add('row-checkbox');
      cb.checked = val.includes('checked');
      cb.parentNode = this;
      this.children.push(cb);
    }
    if (val.includes('col-url')) {
      const urlDiv = new MockElement('div');
      urlDiv.classList.add('col-url');
      urlDiv.parentNode = this;
      this.children.push(urlDiv);
    }
  }

  appendChild(child) {
    if (child instanceof MockDocumentFragment) {
      const moved = [...child.children];
      child.children = [];
      child.childNodes = child.children;
      moved.forEach(c => {
        c.parentNode = this;
        this.children.push(c);
      });
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  querySelector(selector) {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }

  querySelectorAll(selector) {
    const results = [];
    const checkMatch = (node) => {
      let matches = false;
      if (selector.startsWith('.')) {
        matches = node.classList.contains(selector.slice(1));
      } else if (selector.startsWith('#')) {
        matches = node.id === selector.slice(1);
      } else if (selector.startsWith('[data-id="')) {
        const id = selector.slice(10, -2);
        matches = node.dataset && node.dataset.id === id;
      } else if (selector === 'div' || selector === 'input') {
        matches = node.tagName.toLowerCase() === selector;
      }
      if (matches) results.push(node);
      for (const child of node.children) {
        checkMatch(child);
      }
    };

    for (const child of this.children) {
      checkMatch(child);
    }
    return results;
  }

  closest(selector) {
    let curr = this;
    while (curr) {
      if (selector.startsWith('.')) {
        if (curr.classList && curr.classList.contains(selector.slice(1))) return curr;
      } else if (selector.startsWith('[data-id="')) {
        const id = selector.slice(10, -2);
        if (curr.dataset && curr.dataset.id === id) return curr;
      }
      curr = curr.parentNode;
    }
    return null;
  }

  addEventListener(type, handler) {
    if (!this.eventListeners[type]) this.eventListeners[type] = [];
    this.eventListeners[type].push(handler);
  }

  dispatchEvent(event) {
    event.target = event.target || this;
    event.currentTarget = this;
    const handlers = this.eventListeners[event.type] || [];
    for (const h of handlers) {
      h(event);
    }
    if (this.parentNode && !event.propagationStopped) {
      this.parentNode.dispatchEvent(event);
    }
  }
}

class MockDocumentFragment {
  constructor() {
    this.children = [];
    this.childNodes = this.children;
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
}

// Setup Global Mock DOM
const mockDoc = {
  createElement: (tag) => new MockElement(tag),
  createDocumentFragment: () => new MockDocumentFragment(),
  getElementById: (id) => {
    const el = new MockElement('div');
    el.id = id;
    return el;
  },
  querySelector: (sel) => new MockElement('div'),
  querySelectorAll: (sel) => []
};

global.document = mockDoc;
global.window = {
  addEventListener: () => {}
};

// RAF mock for testing
let rafCallbacks = [];
global.requestAnimationFrame = (cb) => {
  rafCallbacks.push(cb);
  return rafCallbacks.length;
};
function triggerNextFrame() {
  const cbs = rafCallbacks;
  rafCallbacks = [];
  cbs.forEach(cb => cb());
}

// Load panel.js
const panel = require('../panel/panel.js');
const {
  state,
  elements,
  addRequestToBuffer,
  scheduleRenderRequest,
  flushRenderQueue,
  createRowElement,
  escapeHtml,
  renderRequestList,
  setActiveRequest,
  toggleSelection,
  updateSelectionUI,
  resetRenderQueue
} = panel;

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
console.log('Running Test Suite: Phase 02 Incremental Rendering & RAF');
console.log('====================================================');

// Reset Helper
function setupTestEnvironment() {
  resetRenderQueue();
  state.status = 'recording';
  state.requests = [];
  state.selectedIds.clear();
  state.activeRequestId = null;
  state.maxRequests = 300;
  state.preserveLog = false;
  state.filter = { url: '', method: 'ALL' };

  elements.requestList = new MockElement('div');
  elements.requestList.id = 'request-list';
  elements.emptyState = new MockElement('div');
  elements.emptyState.id = 'empty-state';
  elements.detailPanel = new MockElement('div');
  elements.captureCount = { textContent: '' };
  elements.selectedCount = { textContent: '' };
  elements.exportBtn = { disabled: true };
  elements.selectAllCheck = { checked: false, indeterminate: false };

  // Attach Delegated Event Listeners to mock requestList
  elements.requestList.addEventListener('click', (e) => {
    const row = e.target.closest('.request-row');
    if (!row) return;
    if (e.target.classList.contains('row-checkbox') || e.target.type === 'checkbox') return;
    setActiveRequest(row.dataset.id);
  });

  elements.requestList.addEventListener('change', (e) => {
    if (e.target.classList.contains('row-checkbox') || e.target.type === 'checkbox') {
      const row = e.target.closest('.request-row');
      if (row) {
        toggleSelection(row.dataset.id, e.target.checked);
        row.classList.toggle('selected', e.target.checked);
      }
    }
  });
}

// 1. Simulates scheduleRenderRequest with 50 sequential items in the same event loop.
// 2. Asserts that updates are batched into a single frame queue.
runTest('1 & 2. Coalesced RAF batch queue: 50 sequential requests coalesced into 1 frame', () => {
  setupTestEnvironment();

  // Ingest 50 requests rapidly in the same synchronous turn
  for (let i = 0; i < 50; i++) {
    const req = {
      id: `batch-${i}`,
      method: 'GET',
      url: `https://api.example.com/items/${i}`,
      status: 200,
      time: 15,
      size: 1024,
      timestamp: new Date().toISOString()
    };
    const evicted = addRequestToBuffer(req);
    scheduleRenderRequest(req, evicted);
  }

  // Verify batch queue accumulated all 50 items
  assert.strictEqual(panel.pendingRenderQueue.length, 50, 'Pending queue must hold 50 unrendered items before paint tick');
  assert.strictEqual(panel.isFrameScheduled, true, 'isFrameScheduled flag must be set to true');
  assert.strictEqual(elements.requestList.children.length, 0, 'No DOM items rendered prior to frame tick');

  // Trigger animation frame
  triggerNextFrame();

  // Verify queue flushed into DOM
  assert.strictEqual(panel.pendingRenderQueue.length, 0, 'Queue must be empty after flush');
  assert.strictEqual(panel.isFrameScheduled, false, 'isFrameScheduled must be reset after flush');
  assert.strictEqual(elements.requestList.children.length, 50, 'All 50 elements must be appended to requestList');
  assert.strictEqual(elements.captureCount.textContent, 'Captured: 50 / 300', 'Capture count updated correctly');
});

// 3. Tests createRowElement for correct attributes, classes, and HTML escaping.
runTest('3. createRowElement produces valid attributes, classes, and robust HTML escaping', () => {
  setupTestEnvironment();

  // Test XSS escape and formatting
  const maliciousReq = {
    id: 'req-xss-1',
    method: 'POST',
    url: 'https://example.com/search?q=<script>alert("xss")</script>&param=\'test\'&amp=1',
    status: 500,
    time: 120,
    size: 2048,
    timestamp: new Date().toISOString()
  };

  const row = createRowElement(maliciousReq);

  assert.strictEqual(row.dataset.id, 'req-xss-1', 'dataset.id matches request id');
  assert.ok(row.classList.contains('request-row'), 'Row must have .request-row class');
  assert.ok(row.innerHTML.includes('status-error'), 'Status 500 must map to status-error');
  assert.ok(row.innerHTML.includes('method-POST'), 'Method POST badge class present');

  // Verify HTML escaping
  assert.ok(!row.innerHTML.includes('<script>'), 'Unescaped <script> tag must NOT be present in innerHTML');
  assert.ok(row.innerHTML.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), 'Script tag must be safely escaped');
  assert.ok(row.innerHTML.includes('&#039;test&#039;'), 'Single quotes must be escaped');
  assert.ok(row.innerHTML.includes('&amp;amp=1'), 'Ampersands must be escaped');

  // Test Active & Selected classes
  state.activeRequestId = 'req-xss-1';
  state.selectedIds.add('req-xss-1');
  const activeRow = createRowElement(maliciousReq);
  assert.ok(activeRow.classList.contains('active'), 'Active request must have .active class');
  assert.ok(activeRow.classList.contains('selected'), 'Selected request must have .selected class');
  assert.ok(activeRow.innerHTML.includes('checked'), 'Checkbox must be checked when selected');
});

// 4. Verifies incremental append: starting with 5 items, adding 2 items results in exactly 7 items without rebuilding the original 5 items.
runTest('4. Incremental DOM append preserves existing DOM nodes without rebuilding', () => {
  setupTestEnvironment();

  // Initial 5 items
  for (let i = 0; i < 5; i++) {
    const req = { id: `init-${i}`, method: 'GET', url: `https://api.example.com/${i}`, status: 200, time: 10, size: 100 };
    const evicted = addRequestToBuffer(req);
    scheduleRenderRequest(req, evicted);
  }
  triggerNextFrame();

  assert.strictEqual(elements.requestList.children.length, 5);
  // Store object identity references to the initial 5 DOM nodes
  const initialNodes = [...elements.requestList.children];

  // Ingest 2 new items
  for (let i = 5; i < 7; i++) {
    const req = { id: `init-${i}`, method: 'GET', url: `https://api.example.com/${i}`, status: 200, time: 10, size: 100 };
    const evicted = addRequestToBuffer(req);
    scheduleRenderRequest(req, evicted);
  }
  triggerNextFrame();

  assert.strictEqual(elements.requestList.children.length, 7, 'DOM must contain 7 rows');

  // Identity check: the original 5 nodes must be strictly identical reference-wise
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(
      elements.requestList.children[i],
      initialNodes[i],
      `DOM Node index ${i} must preserve exact object identity without being recreated or replaced`
    );
  }

  assert.strictEqual(elements.requestList.children[5].dataset.id, 'init-5');
  assert.strictEqual(elements.requestList.children[6].dataset.id, 'init-6');
});

// 5. Tests evicted row removal: ensures the oldest DOM node is removed when buffer wraps around.
runTest('5. Buffer eviction sync cleanly removes evicted row node from the DOM', () => {
  setupTestEnvironment();
  state.maxRequests = 5; // Constrain buffer to 5 items for test

  // Fill buffer to capacity (req-0 through req-4)
  for (let i = 0; i < 5; i++) {
    const req = { id: `evict-${i}`, method: 'GET', url: `https://api.com/${i}`, status: 200, time: 10, size: 100 };
    const evicted = addRequestToBuffer(req);
    scheduleRenderRequest(req, evicted);
  }
  triggerNextFrame();

  assert.strictEqual(elements.requestList.children.length, 5);
  assert.strictEqual(elements.requestList.children[0].dataset.id, 'evict-0');

  // Ingest 6th item -> triggers eviction of evict-0
  const req5 = { id: 'evict-5', method: 'GET', url: 'https://api.com/5', status: 200, time: 10, size: 100 };
  const evictedItem = addRequestToBuffer(req5);

  assert.ok(evictedItem !== null, 'Expected an evicted item');
  assert.strictEqual(evictedItem.id, 'evict-0', 'Oldest item evict-0 must be evicted');

  scheduleRenderRequest(req5, evictedItem);
  triggerNextFrame();

  assert.strictEqual(elements.requestList.children.length, 5, 'DOM count must remain 5 after 1 eviction and 1 append');
  assert.strictEqual(elements.requestList.children[0].dataset.id, 'evict-1', 'First DOM item is now evict-1');
  assert.strictEqual(elements.requestList.children[4].dataset.id, 'evict-5', 'Last DOM item is evict-5');

  // Ensure evict-0 is completely gone from the DOM
  const lingeringNode = elements.requestList.querySelector('[data-id="evict-0"]');
  assert.strictEqual(lingeringNode, null, 'Evicted node must not exist in DOM');
});

// 6. Tests event delegation target matching logic for both row clicking and checkbox toggling.
runTest('6. Event delegation correctly handles row activation, checkbox selection, and ignores clicks on checkbox', () => {
  setupTestEnvironment();

  // Populate 3 rows
  for (let i = 0; i < 3; i++) {
    const req = { id: `deleg-${i}`, method: 'GET', url: `https://api.com/${i}`, status: 200, time: 10, size: 100 };
    const evicted = addRequestToBuffer(req);
    scheduleRenderRequest(req, evicted);
  }
  triggerNextFrame();

  const row1 = elements.requestList.children[1]; // deleg-1
  const checkbox1 = row1.querySelector('.row-checkbox');
  const urlCol1 = row1.querySelector('.col-url');

  // A. Click on row body (.col-url) triggers setActiveRequest(deleg-1)
  assert.strictEqual(state.activeRequestId, null, 'Initially no active request');
  urlCol1.dispatchEvent({ type: 'click' });
  assert.strictEqual(state.activeRequestId, 'deleg-1', 'Click on row body must set activeRequestId to deleg-1');
  assert.ok(row1.classList.contains('active'), 'Row 1 must have .active class');

  // B. Click on checkbox does NOT change activeRequestId to deleg-0
  const row0 = elements.requestList.children[0];
  const checkbox0 = row0.querySelector('.row-checkbox');
  checkbox0.dispatchEvent({ type: 'click' });
  assert.strictEqual(state.activeRequestId, 'deleg-1', 'Click on checkbox must NOT change activeRequestId');

  // C. Change event on checkbox toggles selection in state.selectedIds and .selected class on row
  assert.strictEqual(state.selectedIds.has('deleg-0'), false);
  checkbox0.checked = true;
  checkbox0.dispatchEvent({ type: 'change' });

  assert.strictEqual(state.selectedIds.has('deleg-0'), true, 'state.selectedIds must include deleg-0 after checkbox change');
  assert.ok(row0.classList.contains('selected'), 'Row 0 must receive .selected class');

  // D. Uncheck checkbox
  checkbox0.checked = false;
  checkbox0.dispatchEvent({ type: 'change' });
  assert.strictEqual(state.selectedIds.has('deleg-0'), false, 'state.selectedIds must remove deleg-0 when unchecked');
  assert.ok(!row0.classList.contains('selected'), 'Row 0 must remove .selected class');
});

// Extra edge case: Active filter conformance during ingestion & re-render
runTest('7. Filter matching during incremental ingestion & full re-render on filter change', () => {
  setupTestEnvironment();
  state.filter.url = 'users';

  // Request matching filter
  const reqMatch = { id: 'filter-1', method: 'GET', url: 'https://api.example.com/users/profile', status: 200, time: 10, size: 100 };
  scheduleRenderRequest(reqMatch, addRequestToBuffer(reqMatch));

  // Request NOT matching filter
  const reqMismatch = { id: 'filter-2', method: 'GET', url: 'https://api.example.com/orders/list', status: 200, time: 10, size: 100 };
  scheduleRenderRequest(reqMismatch, addRequestToBuffer(reqMismatch));

  triggerNextFrame();

  assert.strictEqual(state.requests.length, 2, 'Both requests exist in buffer state');
  assert.strictEqual(elements.requestList.children.length, 1, 'Only matching request was appended to DOM');
  assert.strictEqual(elements.requestList.children[0].dataset.id, 'filter-1');

  // Now clear filter and trigger full re-render
  state.filter.url = '';
  renderRequestList();

  assert.strictEqual(elements.requestList.children.length, 2, 'Both rows rendered after clearing filter');
});

console.log('----------------------------------------------------');
console.log(`Results: ${testsPassed} passed, ${testsFailed} failed.`);
console.log('====================================================');

if (testsFailed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
