/**
 * Test Suite: Phase 05 - Async JSON & Export Smoothness
 * File: tests/test-phase-05-json-export.js
 *
 * Verifies:
 * 1. Safe JSON formatting threshold in updateDetailView: payloads < 300KB are pretty-printed with 2-space indentation; payloads > 300KB bypass JSON.stringify indentation and prepend advisory notice.
 * 2. Safe JSON formatting in formatRequestFile: payload > 300KB bypasses formatting to prevent thread lockup during zip export.
 * 3. Toast XSS sanitization: showToast uses safe DOM textContent, preventing HTML/script injection.
 * 4. Micro-yielding export loop: exportSelectedRequests yields execution to event loop and updates progress incrementally.
 * 5. Session export info and naming conventions: cleanUrlPath, generateFileName, and generateSessionInfo produce clean, consistent output.
 * 6. Safe Blob URL revocation: downloadBlob uses extended 60,000ms delay to prevent corrupted downloads.
 * 7. Asset footprint: icon assets in icons/ are optimized and total under 30KB.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let testsPassed = 0;
let testsFailed = 0;

async function runTest(testName, fn) {
  try {
    await fn();
    console.log(`[PASS] ${testName}`);
    testsPassed++;
  } catch (err) {
    console.error(`[FAIL] ${testName}: ${err.message}`);
    testsFailed++;
  }
}

// --- Mock DOM Environment ---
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
    this.children = [];
    this.parentNode = null;
    this.textContent = '';
    this.style = {};
    this.disabled = false;
    this.href = '';
    this.download = '';
    this._clicked = false;
    this.eventListeners = {};
  }

  get className() {
    return this.classList.toString();
  }

  set className(val) {
    this.classList = new MockClassList((val || '').split(/\s+/));
  }

  appendChild(child) {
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

  click() {
    this._clicked = true;
  }

  addEventListener(event, handler) {
    if (!this.eventListeners[event]) this.eventListeners[event] = [];
    this.eventListeners[event].push(handler);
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

// Global Document and Window Mocking
const mockBody = new MockElement('body');
const mockToastContainer = new MockElement('div');
mockToastContainer.className = 'toast-container';
mockBody.appendChild(mockToastContainer);

const mockProgressBar = new MockElement('div');
const mockProgressStatus = new MockElement('div');
const mockProgressOverlay = new MockElement('div');
mockProgressOverlay.classList.add('hidden');

const mockDetailBanner = new MockElement('div');
mockDetailBanner.classList.add('hidden');
const mockDetailView = new MockElement('code');
const mockDetailPanel = new MockElement('div');
const mockCaptureCount = new MockElement('div');
const mockExportBtn = new MockElement('button');
const mockRecordBtn = new MockElement('button');
const mockStopBtn = new MockElement('button');
const mockStatusText = new MockElement('div');
const mockRequestList = new MockElement('div');
const mockEmptyState = new MockElement('div');
const mockHistoryOverlay = new MockElement('div');
const mockHistoryList = new MockElement('div');

global.document = {
  createElement: (tag) => new MockElement(tag),
  createDocumentFragment: () => new MockDocumentFragment(),
  body: mockBody,
  getElementById: (id) => {
    switch (id) {
      case 'toast-container': return mockToastContainer;
      case 'progress-overlay': return mockProgressOverlay;
      case 'progress-bar': return mockProgressBar;
      case 'progress-status': return mockProgressStatus;
      case 'detail-banner': return mockDetailBanner;
      case 'detail-panel': return mockDetailPanel;
      case 'detail-view': return mockDetailView;
      case 'capture-count': return mockCaptureCount;
      case 'export-btn': return mockExportBtn;
      case 'record-btn': return mockRecordBtn;
      case 'stop-btn': return mockStopBtn;
      case 'status-text': return mockStatusText;
      case 'request-list': return mockRequestList;
      case 'empty-state': return mockEmptyState;
      case 'history-overlay': return mockHistoryOverlay;
      case 'history-list': return mockHistoryList;
      default: {
        const el = new MockElement('div');
        el.id = id;
        return el;
      }
    }
  },
  querySelector: (sel) => {
    if (sel === '#detail-view code') return mockDetailView;
    return new MockElement('div');
  },
  querySelectorAll: () => []
};

global.window = {
  addEventListener: () => {}
};

let lastCreatedBlobUrl = null;
let lastRevokedBlobUrl = null;
global.URL.createObjectURL = (blob) => {
  lastCreatedBlobUrl = `blob:chrome-extension://mock-id/${Date.now()}`;
  return lastCreatedBlobUrl;
};
global.URL.revokeObjectURL = (url) => {
  lastRevokedBlobUrl = url;
};

// Mock JSZip
global.JSZip = class MockJSZip {
  constructor() {
    this.files = {};
  }
  file(name, content) {
    this.files[name] = content;
  }
  async generateAsync(options, onUpdate) {
    if (onUpdate) {
      onUpdate({ percent: 50 });
      onUpdate({ percent: 100 });
    }
    return { size: 1024, type: 'application/zip' };
  }
};

// Import panel module after mocking environment
const {
  state,
  elements,
  MAX_JSON_PRETTY_SIZE,
  updateDetailView,
  formatRequestFile,
  showToast,
  exportSelectedRequests,
  downloadBlob,
  cleanUrlPath,
  generateFileName,
  generateSessionInfo,
  updateProgress
} = require('../panel/panel.js');

// Helper to reset test state
function resetTestState() {
  state.status = 'idle';
  state.requests = [];
  state.selectedIds.clear();
  state.activeRequestId = null;
  state.activeTab = 'curl';
  mockToastContainer.children = [];
  mockDetailView.textContent = '';
  mockDetailBanner.textContent = '';
  mockDetailBanner.className = 'hidden';
  mockProgressOverlay.className = 'hidden';
  mockProgressBar.style = {};
  mockProgressStatus.textContent = '';
}

// --- Main Test Suite Execution ---
(async () => {
  console.log('--- Running Phase 05: Async JSON & Export Smoothness Test Suite ---');

  // Test 1: Safe JSON Formatting Threshold in updateDetailView
  await runTest('Safe JSON Pretty-Printing Threshold (< 300KB formatted, > 300KB bypassed)', async () => {
    resetTestState();
    state.activeTab = 'response';

    // 1A. Small payload (< 300KB)
    const smallObj = { id: 1, name: "Test API Item", active: true };
    const smallJson = JSON.stringify(smallObj);
    const smallReq = {
      id: 'req_small',
      url: 'https://api.example.com/item/1',
      method: 'GET',
      responseBody: smallJson,
      bodyEvicted: false,
      bodyTruncated: false
    };
    state.requests = [smallReq];
    state.activeRequestId = 'req_small';

    updateDetailView();

    // Check that small JSON is pretty-printed with 2 spaces
    const expectedPretty = JSON.stringify(smallObj, null, 2);
    assert.strictEqual(elements.detailView.textContent, expectedPretty, 'Small JSON payload must be formatted with indentation');
    assert.ok(!elements.detailView.textContent.includes('[Notice: Payload is'), 'Small JSON should not contain performance notice');

    // 1B. Large payload (> 300KB)
    // Create payload larger than 300KB (e.g. 320KB of JSON data)
    const largeObj = {
      description: "Large payload",
      data: "x".repeat(310 * 1024)
    };
    const largeJson = JSON.stringify(largeObj);
    assert.ok(largeJson.length > MAX_JSON_PRETTY_SIZE, 'Payload length must exceed 300KB');

    const largeReq = {
      id: 'req_large',
      url: 'https://api.example.com/large',
      method: 'GET',
      responseBody: largeJson,
      bodyEvicted: false,
      bodyTruncated: false
    };
    state.requests = [largeReq];
    state.activeRequestId = 'req_large';

    updateDetailView();

    // Check that large payload includes notice and retains raw body without freezing
    assert.ok(elements.detailView.textContent.startsWith('[Notice: Payload is'), 'Detail view must prepend notice on >300KB payloads');
    assert.ok(elements.detailView.textContent.includes('Formatted JSON indentation skipped to prevent UI freeze.'), 'Notice text must explain indentation skip');
    assert.ok(elements.detailView.textContent.endsWith(largeJson), 'Detail view must append the full raw body');
  });

  // Test 2: formatRequestFile Pretty-Print Threshold
  await runTest('formatRequestFile skips pretty-printing on payloads > 300KB', async () => {
    // 2A. Small JSON inside request file
    const smallJson = JSON.stringify({ key: "value", count: 10 });
    const reqSmall = {
      id: 'req_1',
      url: 'https://api.example.com/data',
      method: 'GET',
      timestamp: new Date().toISOString(),
      status: 200,
      statusText: 'OK',
      curl: "curl 'https://api.example.com/data'",
      responseBody: smallJson,
      bodyEvicted: false
    };

    const formattedSmall = formatRequestFile(reqSmall);
    assert.ok(formattedSmall.includes('  "key": "value"'), 'formatRequestFile should pretty-print small JSON');

    // 2B. Large JSON inside request file (> 300KB)
    const largeJson = JSON.stringify({ payload: 'A'.repeat(305 * 1024) });
    const reqLarge = {
      id: 'req_2',
      url: 'https://api.example.com/large-data',
      method: 'POST',
      timestamp: new Date().toISOString(),
      status: 200,
      statusText: 'OK',
      curl: "curl -X POST 'https://api.example.com/large-data'",
      responseBody: largeJson,
      bodyEvicted: false
    };

    const formattedLarge = formatRequestFile(reqLarge);
    assert.ok(formattedLarge.includes(largeJson), 'formatRequestFile should preserve large JSON without hanging');
  });

  // Test 3: Toast XSS Sanitization
  await runTest('Toast notifications sanitize malicious HTML/script injections via textContent', async () => {
    resetTestState();

    const maliciousPayload = '<img src="x" onerror="alert(1)">Hello <script>window.pwned=true</script>';
    showToast(maliciousPayload, 'error');

    assert.strictEqual(mockToastContainer.children.length, 1, 'Toast container must have 1 toast');
    const toastElem = mockToastContainer.children[0];
    assert.ok(toastElem.className.includes('toast-error'), 'Toast class must reflect error type');

    // Verify children: icon span + message span
    assert.strictEqual(toastElem.children.length, 2, 'Toast should have icon span and msg span');
    const iconSpan = toastElem.children[0];
    const msgSpan = toastElem.children[1];

    assert.strictEqual(iconSpan.textContent, '❌', 'Error toast icon should be cross mark');
    assert.strictEqual(msgSpan.textContent, maliciousPayload, 'Message span textContent must match malicious payload string exactly');

    // Critical assertion: Ensure no child elements (like <img> or <script>) were parsed inside msgSpan
    assert.strictEqual(msgSpan.children.length, 0, 'Message span must have 0 child elements (no executable DOM nodes)');
  });

  // Test 4: Export Micro-Yielding Loop and Progress Updates
  await runTest('Export loop yields execution to event loop and updates progress smoothly', async () => {
    resetTestState();

    const progressUpdates = [];
    const originalUpdateProgress = updateProgress;

    // Track calls to updateProgress
    elements.progressBar = mockProgressBar;
    elements.progressStatus = mockProgressStatus;
    elements.progressOverlay = mockProgressOverlay;

    // Generate 25 mock requests to export
    const totalRequests = 25;
    for (let i = 0; i < totalRequests; i++) {
      const id = `req_export_${i}`;
      state.requests.push({
        id: id,
        url: `https://api.example.com/items/${i}`,
        method: 'GET',
        timestamp: new Date().toISOString(),
        status: 200,
        statusText: 'OK',
        curl: `curl 'https://api.example.com/items/${i}'`,
        responseBody: `{"item": ${i}}`,
        bodyEvicted: false
      });
      state.selectedIds.add(id);
    }

    // Monitor event loop yields during export
    let yieldCount = 0;
    const originalSetTimeout = global.setTimeout;
    global.setTimeout = (fn, delay) => {
      if (delay === 0) yieldCount++;
      return originalSetTimeout(fn, delay);
    };

    try {
      await exportSelectedRequests();

      // Check that yielding occurred
      // For 25 items yielding every 5 items (i=0, 5, 10, 15, 20, 24), yieldCount should be >= 5
      assert.ok(yieldCount >= 5, `Export loop must yield to event loop periodically. Yield count: ${yieldCount}`);

      // Check progress status text completed
      assert.strictEqual(elements.progressStatus.textContent, 'Done!', 'Progress status should indicate completion');
      assert.strictEqual(elements.progressBar.style.width, '100%', 'Progress bar width should reach 100%');
    } finally {
      global.setTimeout = originalSetTimeout;
    }
  });

  // Test 5: Clean URL Path, File Naming, and Session Info Summary
  await runTest('URL cleaning, file naming, and session info formatting', async () => {
    const rawUrl = 'https://api.example.com/v1/users/profile?token=xyz#section';
    const clean = cleanUrlPath(rawUrl);
    assert.strictEqual(clean, 'v1_users_profile', 'cleanUrlPath should strip leading slash, query, and hash');

    const dummyReq = {
      id: 'req_url_test',
      url: 'https://example.com/orders/summary?id=999',
      method: 'POST',
      timestamp: '2026-11-21T10:30:00.000Z',
      curl: 'curl -X POST https://example.com/orders/summary',
      responseBody: '{"success":true}'
    };

    const fileName = generateFileName(dummyReq);
    assert.ok(fileName.endsWith('_POST_orders_summary.txt'), `Generated file name must match pattern: ${fileName}`);

    const sessionInfo = generateSessionInfo([dummyReq]);
    assert.ok(sessionInfo.includes('cURL & Response Saver - Session Export'), 'Session info header present');
    assert.ok(sessionInfo.includes('Selected for Export: 1'), 'Selected count present in summary');
    assert.ok(sessionInfo.includes(fileName), 'Filename listed in archive index');
  });

  // Test 6: Safe Blob URL Revocation with 60,000ms Margin
  await runTest('downloadBlob schedules URL.revokeObjectURL with 60,000ms timeout', async () => {
    let scheduledDelay = null;
    let scheduledCallback = null;

    const originalSetTimeout = global.setTimeout;
    global.setTimeout = (fn, delay) => {
      if (delay >= 1000) {
        scheduledDelay = delay;
        scheduledCallback = fn;
      }
      return originalSetTimeout(fn, 1);
    };

    try {
      const mockBlob = { size: 1024, type: 'application/zip' };
      downloadBlob(mockBlob, 'test_export.zip');

      assert.strictEqual(scheduledDelay, 60000, `Revocation timeout must be exactly 60,000ms (60s), got: ${scheduledDelay}`);

      // Execute revocation callback and verify URL.revokeObjectURL is called
      if (scheduledCallback) {
        scheduledCallback();
        assert.strictEqual(lastRevokedBlobUrl, lastCreatedBlobUrl, 'URL.revokeObjectURL must revoke the created object URL');
      }
    } finally {
      global.setTimeout = originalSetTimeout;
    }
  });

  // Test 7: Icon Assets Footprint Check
  await runTest('Optimized icon files in icons/ folder total under 30KB', async () => {
    const iconFiles = ['icon16.png', 'icon48.png', 'icon128.png'];
    let totalBytes = 0;

    for (const f of iconFiles) {
      const fullPath = path.join(__dirname, '..', 'icons', f);
      assert.ok(fs.existsSync(fullPath), `Icon file ${f} must exist`);
      const stat = fs.statSync(fullPath);
      totalBytes += stat.size;
      assert.ok(stat.size > 0, `Icon file ${f} must not be empty`);
    }

    const totalKB = totalBytes / 1024;
    console.log(`    Total icon footprint: ${totalKB.toFixed(2)} KB (${totalBytes} bytes)`);
    assert.ok(totalBytes < 30 * 1024, `Total icon size must be < 30KB, found: ${totalKB.toFixed(2)} KB`);
  });

  console.log('\n=============================================');
  console.log(`Phase 05 Results: ${testsPassed} passed, ${testsFailed} failed`);
  console.log('=============================================');

  process.exit(testsFailed > 0 ? 1 : 0);
})();
