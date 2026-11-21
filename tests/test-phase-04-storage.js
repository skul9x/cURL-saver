/**
 * Test Suite: Phase 04 - Storage Quota & Session Compaction
 * File: tests/test-phase-04-storage.js
 *
 * Verifies:
 * 1. manifest.json contains "unlimitedStorage" alongside "storage".
 * 2. Sequential saving of 30 mock sessions enforces retention limit of exactly 25 sessions (FIFO).
 * 3. Byte size reduction: Compaction eliminates > 50% byte overhead compared to raw legacy session objects.
 * 4. URL truncation: URLs exceeding 500 characters are safely truncated to 500 + '...'.
 * 5. Session restoration: Restoring compact session correctly populates state.requests, normalizes headers, and supports updateDetailView() without exceptions.
 * 6. Storage error resilience: Gracefully catches quota/rejection errors without uncaught promise rejection.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let testsPassed = 0;
let testsFailed = 0;

function runTest(testName, fn) {
  return (async () => {
    try {
      await fn();
      console.log(`[PASS] ${testName}`);
      testsPassed++;
    } catch (err) {
      console.error(`[FAIL] ${testName}: ${err.message}`);
      testsFailed++;
    }
  })();
}

// 1. Setup Mock Chrome Storage Environment
let mockStorage = {};
let storageShouldReject = false;

global.chrome = {
  storage: {
    local: {
      get: async (key) => {
        if (storageShouldReject) {
          throw new Error('QUOTA_BYTES quota exceeded');
        }
        if (typeof key === 'string') {
          return { [key]: mockStorage[key] ? JSON.parse(JSON.stringify(mockStorage[key])) : undefined };
        }
        return JSON.parse(JSON.stringify(mockStorage));
      },
      set: async (items) => {
        if (storageShouldReject) {
          throw new Error('QUOTA_BYTES quota exceeded');
        }
        for (const [k, v] of Object.entries(items)) {
          mockStorage[k] = JSON.parse(JSON.stringify(v));
        }
      }
    }
  }
};

const {
  state,
  elements,
  MAX_HISTORY_SESSIONS,
  saveSessionToHistory,
  restoreSession,
  deleteSession,
  setActiveRequest,
  updateDetailView,
  resetRenderQueue,
  resetBodyLru
} = require('../panel/panel.js');

function resetAll() {
  mockStorage = {};
  storageShouldReject = false;
  state.status = 'idle';
  state.requests = [];
  state.selectedIds.clear();
  state.activeRequestId = null;
  state.activeTab = 'curl';
  state.history = [];
  resetRenderQueue();
  resetBodyLru();
}

function createDummyRequest(id, url, size = 1024) {
  return {
    id: `req_${id}`,
    method: 'GET',
    url: url || `https://api.example.com/items/${id}`,
    status: 200,
    statusText: 'OK',
    timestamp: new Date().toISOString(),
    curl: `curl -X GET '${url || `https://api.example.com/items/${id}`}' -H 'Authorization: Bearer token123'`,
    size: size,
    time: 42,
    requestHeaders: [
      { name: 'Authorization', value: 'Bearer token123' },
      { name: 'Accept', value: 'application/json, text/plain, */*' },
      { name: 'User-Agent', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      { name: 'Referer', value: 'https://app.example.com/dashboard/analytics/overview' },
      { name: 'Accept-Language', value: 'en-US,en;q=0.9' }
    ],
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json; charset=utf-8' },
      { name: 'Content-Length', value: '1024' },
      { name: 'Cache-Control', value: 'max-age=0, private, must-revalidate' },
      { name: 'X-RateLimit-Limit', value: '1000' },
      { name: 'X-RateLimit-Remaining', value: '998' },
      { name: 'X-Request-Id', value: `req_uuid_${id}` }
    ],
    requestCookies: [
      { name: 'session_token', value: 'abc123xyz456_super_long_cookie_data' },
      { name: 'preferences', value: 'theme=dark;lang=en' }
    ]
  };
}

(async () => {
  console.log('====================================================');
  console.log('Running Test Suite: Phase 04 Storage & Compaction');
  console.log('====================================================');

  // Test 1: manifest.json permissions
  await runTest('1. manifest.json declares "unlimitedStorage" and "storage" permissions', () => {
    const manifestPath = path.resolve(__dirname, '../manifest.json');
    const manifestRaw = fs.readFileSync(manifestPath, 'utf-8');
    const manifest = JSON.parse(manifestRaw);

    assert.ok(Array.isArray(manifest.permissions), 'permissions must be an array');
    assert.ok(manifest.permissions.includes('storage'), 'manifest must include "storage"');
    assert.ok(manifest.permissions.includes('unlimitedStorage'), 'manifest must include "unlimitedStorage"');
  });

  // Test 2: Boundary retention: 30 sessions capped at 25 FIFO
  await runTest('2. 30 sequential sessions are bounded to exactly 25 history sessions (FIFO)', async () => {
    resetAll();
    assert.strictEqual(MAX_HISTORY_SESSIONS, 25, 'MAX_HISTORY_SESSIONS constant must equal 25');

    // Save 30 sessions sequentially
    for (let s = 1; s <= 30; s++) {
      const sessionRequests = [
        createDummyRequest(`s${s}_1`),
        createDummyRequest(`s${s}_2`)
      ];
      await saveSessionToHistory(sessionRequests);
    }

    assert.strictEqual(mockStorage.sessions.length, 25, 'Storage must contain exactly 25 sessions');
    assert.strictEqual(state.history.length, 25, 'state.history must contain exactly 25 sessions');

    // Verify FIFO ordering: index 0 is session 30, index 24 is session 6 (sessions 1-5 evicted)
    const newestSession = mockStorage.sessions[0];
    const oldestSession = mockStorage.sessions[24];

    assert.strictEqual(newestSession.requests[0].id, 'req_s30_1', 'Newest session at index 0 must be session 30');
    assert.strictEqual(oldestSession.requests[0].id, 'req_s6_1', 'Oldest session at index 24 must be session 6');
  });

  // Test 3: Byte size savings > 50%
  await runTest('3. Compact session schema reduces stored payload size by > 50% compared to legacy raw schema', async () => {
    resetAll();

    // Generate 20 typical requests
    const rawRequests = [];
    for (let i = 0; i < 20; i++) {
      rawRequests.push(createDummyRequest(i));
    }

    // Legacy uncompacted representation
    const legacySession = {
      id: 'legacy_session_1',
      date: new Date().toISOString(),
      startTime: rawRequests[0].timestamp,
      endTime: rawRequests[rawRequests.length - 1].timestamp,
      requestCount: rawRequests.length,
      requests: rawRequests.map(r => ({
        id: r.id,
        method: r.method,
        url: r.url,
        status: r.status,
        timestamp: r.timestamp,
        curl: r.curl,
        size: r.size,
        responseHeaders: r.responseHeaders,
        requestHeaders: r.requestHeaders,
        requestCookies: r.requestCookies
      }))
    };

    // Compact session produced by saveSessionToHistory
    await saveSessionToHistory(rawRequests);
    const compactSession = mockStorage.sessions[0];

    const legacyBytes = Buffer.byteLength(JSON.stringify(legacySession), 'utf-8');
    const compactBytes = Buffer.byteLength(JSON.stringify(compactSession), 'utf-8');
    const reductionPercent = ((legacyBytes - compactBytes) / legacyBytes) * 100;

    console.log(`   [Info] Legacy Session Size: ${legacyBytes} B | Compact Session Size: ${compactBytes} B | Reduction: ${reductionPercent.toFixed(1)}%`);
    assert.ok(reductionPercent > 50, `Size reduction (${reductionPercent.toFixed(1)}%) must exceed 50%`);
  });

  // Test 4: URL truncation at 500 characters
  await runTest('4. URLs exceeding 500 characters are safely truncated to 500 chars + "..."', async () => {
    resetAll();

    const longQuery = 'param=' + 'A'.repeat(600);
    const longUrl = `https://api.example.com/search?${longQuery}`;
    const normalUrl = 'https://api.example.com/items/short';

    const reqs = [
      createDummyRequest('long', longUrl),
      createDummyRequest('normal', normalUrl)
    ];

    await saveSessionToHistory(reqs);

    const savedSession = mockStorage.sessions[0];
    const savedLongReq = savedSession.requests.find(r => r.id === 'req_long');
    const savedNormalReq = savedSession.requests.find(r => r.id === 'req_normal');

    assert.ok(savedLongReq, 'Truncated request must be saved');
    assert.strictEqual(savedLongReq.url.length, 503, 'Truncated URL must be 500 chars + 3 dot suffix');
    assert.ok(savedLongReq.url.endsWith('...'), 'Truncated URL must end with "..."');
    assert.strictEqual(savedLongReq.url.startsWith('https://api.example.com/search?param='), true);

    assert.strictEqual(savedNormalReq.url, normalUrl, 'Normal URL (< 500 chars) must remain untouched');
  });

  // Test 5: Session Restoration & Detail View compatibility
  await runTest('5. Restoring compact session populates state, normalizes headers, and updates detail views without error', async () => {
    resetAll();

    const originalReqs = [
      createDummyRequest('restore_1'),
      createDummyRequest('restore_2')
    ];

    await saveSessionToHistory(originalReqs);
    const storedSession = mockStorage.sessions[0];

    // Verify stored requests do not carry raw header/cookie arrays
    assert.strictEqual(storedSession.requests[0].requestHeaders, undefined, 'Stored request should not have requestHeaders');
    assert.strictEqual(storedSession.requests[0].responseHeaders, undefined, 'Stored request should not have responseHeaders');

    // Restore the session
    restoreSession(storedSession);

    assert.strictEqual(state.requests.length, 2, 'state.requests must contain restored requests');
    assert.strictEqual(state.selectedIds.size, 2, 'state.selectedIds must contain restored requests');
    assert.strictEqual(state.status, 'idle', 'state.status should be idle after restoration');

    // Check normalization
    const restoredReq = state.requests[0];
    assert.ok(Array.isArray(restoredReq.requestHeaders), 'restored requestHeaders should normalize to an array');
    assert.ok(Array.isArray(restoredReq.responseHeaders), 'restored responseHeaders should normalize to an array');
    assert.ok(typeof restoredReq.responseBody === 'string', 'restored responseBody should be normalized string');

    // Verify detail views for curl, headers, and response tabs
    setActiveRequest(restoredReq.id);

    state.activeTab = 'curl';
    updateDetailView();
    assert.strictEqual(elements.detailView.textContent, restoredReq.curl, 'Detail view should display cURL command');

    state.activeTab = 'headers';
    updateDetailView();
    assert.ok(elements.detailView.textContent.includes('--- Request Headers ---'), 'Headers tab renders header layout safely');

    state.activeTab = 'response';
    updateDetailView();
    assert.ok(elements.detailView.textContent.includes('Archived session'), 'Response tab safely explains body omission');
  });

  // Test 6: Storage failure and quota rejection resilience
  await runTest('6. Storage quota rejection and deletion errors are caught gracefully without uncaught exceptions', async () => {
    resetAll();

    const reqs = [createDummyRequest('quota_test')];
    storageShouldReject = true;

    // saveSessionToHistory should catch without throwing
    let errorThrown = false;
    try {
      await saveSessionToHistory(reqs);
    } catch (e) {
      errorThrown = true;
    }
    assert.strictEqual(errorThrown, false, 'saveSessionToHistory must catch quota errors gracefully');

    // deleteSession should catch without throwing
    errorThrown = false;
    try {
      await deleteSession('non_existent_id');
    } catch (e) {
      errorThrown = true;
    }
    assert.strictEqual(errorThrown, false, 'deleteSession must catch storage errors gracefully');
  });

  console.log('====================================================');
  console.log(`Results: ${testsPassed} passed, ${testsFailed} failed`);
  console.log('====================================================');

  if (testsFailed > 0) {
    process.exit(1);
  }
})();
