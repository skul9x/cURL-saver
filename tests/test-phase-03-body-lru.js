/**
 * Test Suite: Phase 03 - Response Body LRU & Truncation
 * File: tests/test-phase-03-body-lru.js
 *
 * Verifies:
 * 1. Payload truncation for a 2MB dummy text payload and checks that the stored body length is bounded with the truncation suffix.
 * 2. Ingestion of 70 incoming requests with dummy 50KB bodies:
 *    - Asserts that only the latest 50 requests maintain non-evicted bodies in RAM.
 *    - Asserts that the first 20 requests have bodyEvicted === true and their body string has been freed.
 * 3. Preserved cURL and metadata integrity for both evicted and non-evicted requests.
 * 4. Binary content fast-path: binary MIME types (image/png, audio, etc.) bypass .getContent() and set [Binary content - X bytes].
 * 5. Detail Panel UI indicator / banner displays appropriate warnings for evicted and truncated payloads.
 * 6. Sentinel protection and edge cases (JSON array eviction, formatRequestFile output).
 */

const assert = require('assert');
const {
  state,
  elements,
  addRequestToBuffer,
  trackAndEvictBody,
  bodyLruQueue,
  MAX_PREVIEW_BODY_SIZE,
  MAX_BODY_CACHE_COUNT,
  isBinaryContentType,
  captureRequest,
  updateDetailView,
  setActiveRequest,
  toCurl,
  formatBytes,
  resetRenderQueue,
  resetBodyLru
} = require('../panel/panel.js');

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
console.log('Running Test Suite: Phase 03 Body LRU & Truncation');
console.log('====================================================');

// Reset state helper
function resetAll() {
  state.status = 'recording';
  state.requests = [];
  state.selectedIds.clear();
  state.activeRequestId = null;
  state.activeTab = 'curl';
  state.maxRequests = 300;
  state.preserveLog = false;
  state.filter = { url: '', method: 'ALL' };
  resetRenderQueue();
  resetBodyLru();
}

// 1. Payload Truncation at 500KB
runTest('1. Payload truncation for 2MB payload enforces 500KB bound and adds truncation notice', () => {
  resetAll();

  assert.strictEqual(MAX_PREVIEW_BODY_SIZE, 500 * 1024, 'MAX_PREVIEW_BODY_SIZE should be 500KB');

  const twoMBSize = 2 * 1024 * 1024;
  const largePayload = 'A'.repeat(twoMBSize);

  let getContentCalled = false;
  const entry = {
    request: {
      method: 'POST',
      url: 'https://api.example.com/data/large',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      cookies: [],
      postData: { mimeType: 'application/json', text: '{"query":"data"}' }
    },
    response: {
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      content: {
        size: twoMBSize,
        mimeType: 'application/json'
      }
    },
    time: 120,
    getContent(cb) {
      getContentCalled = true;
      cb(largePayload, 'utf-8');
    }
  };

  const captured = captureRequest(entry);

  assert.ok(getContentCalled, 'getContent should be called for non-binary JSON response');
  assert.strictEqual(state.requests.length, 1, 'Request should be in state buffer');

  const req = state.requests[0];
  assert.strictEqual(req.bodyTruncated, true, 'bodyTruncated flag should be true');
  assert.strictEqual(req.bodyEvicted, false, 'New request body should not be evicted yet');

  // Verify bounded size: 500KB text + truncation suffix
  const expectedNotice = `[Truncated at 500KB for preview. Total size: 2 MB]`;
  assert.ok(req.responseBody.includes(expectedNotice), `Stored body must contain expected notice: ${expectedNotice}`);
  assert.strictEqual(req.responseBody.startsWith('A'.repeat(MAX_PREVIEW_BODY_SIZE)), true, 'Stored body must begin with first 500KB');
  assert.ok(req.responseBody.length < MAX_PREVIEW_BODY_SIZE + 200, 'Stored body length must be strictly bounded');
});

// 2. LRU Body Ingestion of 70 Requests (Threshold: 50)
runTest('2. Ingestion of 70 requests evicts the first 20 bodies and retains the latest 50', () => {
  resetAll();

  assert.strictEqual(MAX_BODY_CACHE_COUNT, 50, 'MAX_BODY_CACHE_COUNT should default to 50');

  // Ingest 70 requests with 50KB bodies
  const bodySize = 50 * 1024;
  for (let i = 0; i < 70; i++) {
    const jsonBody = JSON.stringify({ index: i, chunk: 'x'.repeat(bodySize - 30) });
    const entry = {
      request: {
        method: 'GET',
        url: `https://api.example.com/items/${i}`,
        headers: [{ name: 'Accept', value: 'application/json' }],
        cookies: []
      },
      response: {
        status: 200,
        statusText: 'OK',
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        content: {
          size: jsonBody.length,
          mimeType: 'application/json'
        }
      },
      time: 45,
      getContent(cb) {
        cb(jsonBody, 'utf-8');
      }
    };
    captureRequest(entry);
  }

  assert.strictEqual(state.requests.length, 70, 'State should retain all 70 requests in ring buffer');
  assert.strictEqual(bodyLruQueue.length, 50, 'bodyLruQueue must be capped at 50 items');

  // First 20 requests (indices 0..19) must be evicted
  for (let i = 0; i < 20; i++) {
    const req = state.requests[i];
    assert.strictEqual(req.bodyEvicted, true, `Request ${i} should be flagged as bodyEvicted === true`);
    assert.strictEqual(
      req.responseBody,
      '[Response body evicted from RAM to preserve performance]',
      `Request ${i} body must be replaced with eviction sentinel`
    );
  }

  // Last 50 requests (indices 20..69) must have intact bodies
  for (let i = 20; i < 70; i++) {
    const req = state.requests[i];
    assert.strictEqual(req.bodyEvicted, false, `Request ${i} should have bodyEvicted === false`);
    assert.ok(req.responseBody.includes(`"index":${i}`), `Request ${i} body must contain intact content`);
  }
});

// 3. Preserved cURL and Metadata Integrity on Evicted Requests
runTest('3. Evicted requests retain 100% accurate cURL command, URL, headers, and metadata', () => {
  assert.strictEqual(state.requests.length, 70);

  const evictedReq = state.requests[0];
  assert.strictEqual(evictedReq.bodyEvicted, true);
  assert.strictEqual(evictedReq.method, 'GET');
  assert.strictEqual(evictedReq.url, 'https://api.example.com/items/0');
  assert.strictEqual(evictedReq.status, 200);

  // cURL command verification
  const generatedCurl = toCurl(evictedReq);
  assert.strictEqual(evictedReq.curl, generatedCurl, 'Stored curl command must match generator output');
  assert.ok(generatedCurl.includes("-X \\\n  GET"), 'cURL must contain GET method');
  assert.ok(generatedCurl.includes("'https://api.example.com/items/0'"), 'cURL must contain target URL');
  assert.ok(generatedCurl.includes("-H \\\n  'Accept: application/json'"), 'cURL must contain request header');

  const nonEvictedReq = state.requests[69];
  assert.strictEqual(nonEvictedReq.bodyEvicted, false);
  const activeCurl = toCurl(nonEvictedReq);
  assert.ok(activeCurl.includes("'https://api.example.com/items/69'"), 'Non-evicted request cURL must be intact');
});

// 4. Binary Content Fast-Path Bypass
runTest('4. Binary MIME types bypass .getContent() and set [Binary content - X bytes]', () => {
  resetAll();

  const binaryMimes = [
    { mime: 'image/png', size: 1024 * 1024 * 1.5, label: '1.5 MB' },
    { mime: 'image/jpeg', size: 450 * 1024, label: '450 KB' },
    { mime: 'video/mp4', size: 15 * 1024 * 1024, label: '15 MB' },
    { mime: 'audio/mpeg', size: 3 * 1024 * 1024, label: '3 MB' },
    { mime: 'application/pdf', size: 2 * 1024 * 1024, label: '2 MB' },
    { mime: 'application/octet-stream', size: 500000, label: '488.28 KB' },
    { mime: 'application/zip', size: 8 * 1024 * 1024, label: '8 MB' }
  ];

  binaryMimes.forEach(({ mime, size, label }, idx) => {
    assert.strictEqual(isBinaryContentType(mime), true, `${mime} should be classified as binary`);

    let getContentCalled = false;
    const entry = {
      request: {
        method: 'GET',
        url: `https://static.example.com/assets/asset-${idx}`,
        headers: [],
        cookies: []
      },
      response: {
        status: 200,
        statusText: 'OK',
        headers: [{ name: 'Content-Type', value: mime }],
        content: {
          size: size,
          mimeType: mime
        }
      },
      time: 20,
      getContent() {
        getContentCalled = true;
      }
    };

    const captured = captureRequest(entry);
    assert.strictEqual(getContentCalled, false, `getContent must NOT be called for binary resource: ${mime}`);
    assert.strictEqual(captured.isBinary, true, 'isBinary should be marked true');
    assert.ok(captured.responseBody.startsWith('[Binary content - '), 'Should have binary content notice');
  });

  // Verify non-binary MIME types are not skipped
  assert.strictEqual(isBinaryContentType('application/json'), false);
  assert.strictEqual(isBinaryContentType('text/html'), false);
  assert.strictEqual(isBinaryContentType('application/xml'), false);
  assert.strictEqual(isBinaryContentType('text/plain'), false);
});

// 5. Detail Panel UI Indicator & Eviction Banner
runTest('5. Detail Panel displays informative eviction or truncation banners in Response tab', () => {
  resetAll();

  // Mock document and banner elements for detail panel testing
  const mockBanner = {
    textContent: '',
    className: '',
    classList: {
      _classes: new Set(['hidden']),
      add(cls) { this._classes.add(cls); },
      remove(cls) { this._classes.delete(cls); },
      contains(cls) { return this._classes.has(cls); }
    }
  };

  const mockDetailView = { textContent: '' };
  elements.detailBanner = mockBanner;
  elements.detailView = mockDetailView;

  // Add 1 evicted request and 1 truncated request
  const evictedReq = {
    id: 'req-evicted',
    method: 'GET',
    url: 'https://api.example.com/evicted',
    curl: "curl 'https://api.example.com/evicted'",
    status: 200,
    size: 250000,
    requestHeaders: [{ name: 'User-Agent', value: 'Test' }],
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    responseBody: '[Response body evicted from RAM to preserve performance]',
    bodyEvicted: true,
    bodyTruncated: false
  };

  const truncatedReq = {
    id: 'req-truncated',
    method: 'GET',
    url: 'https://api.example.com/truncated',
    curl: "curl 'https://api.example.com/truncated'",
    status: 200,
    size: 1500000,
    requestHeaders: [{ name: 'User-Agent', value: 'Test' }],
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    responseBody: '{"data":"preview"}\n\n[Truncated at 500KB for preview. Total size: 1.43 MB]',
    bodyEvicted: false,
    bodyTruncated: true
  };

  const normalReq = {
    id: 'req-normal',
    method: 'GET',
    url: 'https://api.example.com/normal',
    curl: "curl 'https://api.example.com/normal'",
    status: 200,
    size: 120,
    requestHeaders: [{ name: 'User-Agent', value: 'Test' }],
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    responseBody: '{"status":"ok"}',
    bodyEvicted: false,
    bodyTruncated: false
  };

  state.requests = [evictedReq, truncatedReq, normalReq];

  // A. View evicted request in 'response' tab
  state.activeRequestId = 'req-evicted';
  state.activeTab = 'response';
  updateDetailView();

  assert.strictEqual(mockBanner.classList.contains('hidden'), false, 'Banner must be visible for evicted body');
  assert.ok(mockBanner.textContent.includes('Response body was evicted from RAM'), 'Banner must indicate eviction');
  assert.strictEqual(mockDetailView.textContent, '[Response body evicted from RAM to preserve performance]');

  // B. Switch to 'curl' tab
  state.activeTab = 'curl';
  updateDetailView();
  assert.strictEqual(mockBanner.classList.contains('hidden'), true, 'Banner must be hidden in curl tab');
  assert.strictEqual(mockDetailView.textContent, evictedReq.curl);

  // C. View truncated request in 'response' tab
  state.activeRequestId = 'req-truncated';
  state.activeTab = 'response';
  updateDetailView();
  assert.strictEqual(mockBanner.classList.contains('hidden'), false, 'Banner must be visible for truncated body');
  assert.ok(mockBanner.textContent.includes('truncated for preview'), 'Banner must indicate truncation');

  // D. View normal request in 'response' tab
  state.activeRequestId = 'req-normal';
  state.activeTab = 'response';
  updateDetailView();
  assert.strictEqual(mockBanner.classList.contains('hidden'), true, 'Banner must be hidden for normal body');
  assert.strictEqual(mockDetailView.textContent, '{\n  "status": "ok"\n}', 'JSON should be formatted');
});

// 6. JSON Arrays & Sentinel Protection Edge Cases
runTest('6. JSON array payloads are safely evicted without false-positive sentinel bypass', () => {
  resetAll();

  // Create an array JSON response e.g. [{"id":1}, ...]
  const arrayPayload = JSON.stringify([{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }]);
  const req = {
    id: 'req-array',
    method: 'GET',
    url: 'https://api.example.com/users',
    curl: "curl 'https://api.example.com/users'",
    status: 200,
    size: arrayPayload.length,
    requestHeaders: [],
    responseHeaders: [],
    responseBody: arrayPayload,
    isBinary: false,
    bodyEvicted: false
  };

  state.requests.push(req);

  // Fill LRU queue with 50 subsequent dummy requests to force eviction of req-array
  trackAndEvictBody(req.id);
  for (let i = 0; i < 50; i++) {
    const dummyReq = {
      id: `dummy-${i}`,
      responseBody: '{"ok":true}',
      bodyEvicted: false,
      isBinary: false
    };
    state.requests.push(dummyReq);
    trackAndEvictBody(dummyReq.id);
  }

  // req-array must be evicted despite initially starting with '['
  assert.strictEqual(req.bodyEvicted, true, 'JSON array starting with [ must be evicted correctly');
  assert.strictEqual(req.responseBody, '[Response body evicted from RAM to preserve performance]');
});

console.log('====================================================');
console.log(`Results: ${testsPassed} passed, ${testsFailed} failed.`);
console.log('====================================================');

if (testsFailed > 0) {
  process.exit(1);
} else {
  console.log('Phase 03 Body LRU & Truncation verification completed successfully.');
}
