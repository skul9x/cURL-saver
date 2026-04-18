/**
 * Unit test for Phase 04 helper functions
 */

// Mocking some environment for the functions if needed
const state = {
    startTime: new Date('2026-04-18T10:00:00Z')
};

function formatTimestamp(date) {
  if (!(date instanceof Date)) date = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  const Y = date.getFullYear();
  const M = pad(date.getMonth() + 1);
  const D = pad(date.getDate());
  const h = pad(date.getHours());
  const m = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `${Y}${M}${D}_${h}${m}${s}`;
}

function cleanUrlPath(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.pathname
      .replace(/^\//, '')       // Remove leading slash
      .replace(/\//g, '_')     // Replace slashes with underscores
      .replace(/[^a-zA-Z0-9_.-]/g, '') // Remove special chars
      .substring(0, 50) || 'root';
  } catch (e) {
    return 'invalid_url';
  }
}

function generateFileName(req) {
  const ts = formatTimestamp(req.timestamp);
  const method = req.method;
  const cleanPath = cleanUrlPath(req.url);
  return `${ts}_${method}_${cleanPath}.txt`;
}

// Test cases
function runTests() {
    console.log("Running Unit Tests for Phase 04 Helper Functions...");

    // Test formatTimestamp
    const date = new Date('2026-04-18T14:18:00Z');
    const ts = formatTimestamp(date);
    console.log(`[TEST] formatTimestamp: ${ts} === '20260418_141800' ? ${ts === '20260418_141800' ? 'PASS' : 'FAIL'}`);

    // Test cleanUrlPath
    const url1 = "https://api.example.com/v1/users/list?active=true";
    const path1 = cleanUrlPath(url1);
    console.log(`[TEST] cleanUrlPath (normal): ${path1} === 'v1_users_list' ? ${path1 === 'v1_users_list' ? 'PASS' : 'FAIL'}`);

    const url2 = "https://example.com/";
    const path2 = cleanUrlPath(url2);
    console.log(`[TEST] cleanUrlPath (empty path): ${path2} === 'root' ? ${path2 === 'root' ? 'PASS' : 'FAIL'}`);

    const url3 = "invalid-url";
    const path3 = cleanUrlPath(url3);
    console.log(`[TEST] cleanUrlPath (invalid): ${path3} === 'invalid_url' ? ${path3 === 'invalid_url' ? 'PASS' : 'FAIL'}`);

    // Test generateFileName
    const req = {
        timestamp: new Date('2026-04-18T15:00:00Z'),
        method: 'POST',
        url: 'https://api.com/v2/auth/login'
    };
    const fileName = generateFileName(req);
    const expected = "20260418_150000_POST_v2_auth_login.txt";
    console.log(`[TEST] generateFileName: ${fileName} === '${expected}' ? ${fileName === expected ? 'PASS' : 'FAIL'}`);
}

runTests();
