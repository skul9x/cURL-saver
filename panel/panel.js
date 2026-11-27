/**
 * cURL & Response Saver - Panel Logic
 * Phase 03: Panel UI
 */

// --- Memory Limits ---
const MAX_BODY_CHARS = 5 * 1024 * 1024;         // Per response body; longer bodies are truncated
const MAX_REQUESTS = 1000;                       // Oldest requests are dropped beyond this
const MAX_TOTAL_BODY_CHARS = 100 * 1024 * 1024;  // Total response bodies kept in memory
const MAX_DETAIL_CHARS = 200 * 1024;             // Detail view shows this much until "Show full"
const PRETTY_CACHE_MAX_CHARS = 20 * 1024 * 1024; // Formatted bodies kept for re-viewing

// --- State Management ---
const state = {
  status: 'recording', // 'idle', 'recording' — panel starts recording on open
  exporting: false,    // Export runs alongside recording, it doesn't pause capture
  requests: [],        // Captured requestData objects
  selectedIds: new Set(),
  activeRequestId: null,
  activeTab: 'curl',
  filter: {
    url: '',
    method: 'ALL'
  },
  history: [],         // Lightweight session index loaded from storage
  sessionId: generateId(), // History entry the current list is saved to (updated in place)
  totalBodyChars: 0,   // Sum of responseBody lengths in state.requests
  limitWarned: false,
  startTime: new Date()
};

// --- DOM Elements ---
const elements = {
  recordBtn: document.getElementById('record-btn'),
  stopBtn: document.getElementById('stop-btn'),
  clearBtn: document.getElementById('clear-btn'),
  exportBtn: document.getElementById('export-btn'),
  historyBtn: document.getElementById('history-btn'),
  filterInput: document.getElementById('filter-input'),
  methodFilter: document.getElementById('method-filter'),
  selectAllCheck: document.getElementById('select-all-check'),
  selectedCount: document.getElementById('selected-count'),
  requestList: document.getElementById('request-list'),
  emptyState: document.getElementById('empty-state'),
  detailPanel: document.getElementById('detail-panel'),
  detailView: document.querySelector('#detail-view code'),
  detailTruncated: document.getElementById('detail-truncated'),
  detailTruncatedText: document.getElementById('detail-truncated-text'),
  showFullBtn: document.getElementById('show-full-btn'),
  copyBtn: document.getElementById('copy-btn'),
  closeDetail: document.getElementById('close-detail'),
  tabBtns: document.querySelectorAll('.tab-btn'),
  statusText: document.getElementById('status-text'),
  captureCount: document.getElementById('capture-count'),
  
  // History Elements
  historyOverlay: document.getElementById('history-overlay'),
  closeHistory: document.getElementById('close-history'),
  historySearch: document.getElementById('history-search'),
  clearHistory: document.getElementById('clear-history'),
  historyList: document.getElementById('history-list'),
  
  // New Phase 05 Elements
  progressOverlay: document.getElementById('progress-overlay'),
  progressBar: document.getElementById('progress-bar'),
  progressStatus: document.getElementById('progress-status'),
  toastContainer: document.getElementById('toast-container')
};

// --- Helpers ---
function generateId() {
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
}

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function formatTime(ms) {
  if (ms < 1000) return Math.round(ms) + 'ms';
  return (ms / 1000).toFixed(2) + 's';
}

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

function formatFullDate(date) {
  if (!(date instanceof Date)) date = new Date(date);
  return date.toLocaleString();
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'error') icon = '❌';
  if (type === 'warning') icon = '⚠️';
  
  toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
  elements.toastContainer.appendChild(toast);
  
  setTimeout(() => {
    toast.remove();
  }, 3500);
}

function updateProgress(percent, statusText) {
  elements.progressBar.style.width = `${percent}%`;
  if (statusText) elements.progressStatus.textContent = statusText;
}

function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

/**
 * Escapes a string for use in a Bash cURL command (single-quoted).
 */
function escapeShellArg(arg) {
  if (typeof arg !== 'string') return "''";
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}

// --- cURL Generator ---
function toCurl(requestData) {
  let parts = ['curl'];
  parts.push('-X', requestData.method);
  parts.push(escapeShellArg(requestData.url));
  
  const skipHeaders = new Set(['content-length', 'connection', 'host']);
  requestData.requestHeaders.forEach(header => {
    const name = header.name.toLowerCase();
    if (!skipHeaders.has(name)) {
      parts.push('-H', escapeShellArg(`${header.name}: ${header.value}`));
    }
  });
  
  if (requestData.requestBody) {
    const postData = requestData.requestBody;
    if (postData.text) {
      if (postData.mimeType.includes('application/x-www-form-urlencoded') || 
          postData.mimeType.includes('application/json')) {
        parts.push('--data-raw', escapeShellArg(postData.text));
      } else {
        parts.push('-d', escapeShellArg(postData.text));
      }
    } else if (postData.params && postData.params.length > 0) {
      postData.params.forEach(param => {
        parts.push('--data-urlencode', escapeShellArg(`${param.name}=${param.value}`));
      });
    }
  }

  return parts.join(' \\\n  '); // Multiline for readability
}

// --- Export Logic ---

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

// --- Response Formatting ---
// Pretty-printed bodies are cached (LRU, bounded by total size) so re-opening a request
// or switching tabs doesn't parse + stringify the same JSON again.

const prettyCache = new Map(); // request id -> formatted body; Map order = least recently used first
let prettyCacheChars = 0;

function formatBody(body) {
  if (!body) return '[No Response Body]';
  if (!/^\s*[[{]/.test(body)) return body; // not JSON-like: skip a parse that would just throw
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (e) {
    return body;
  }
}

function getPrettyBody(req, { cache = true } = {}) {
  const hit = prettyCache.get(req.id);
  if (hit !== undefined) {
    prettyCache.delete(req.id); // mark as most recently used
    prettyCache.set(req.id, hit);
    return hit;
  }
  const pretty = formatBody(req.responseBody);
  if (cache && pretty.length <= PRETTY_CACHE_MAX_CHARS) {
    prettyCache.set(req.id, pretty);
    prettyCacheChars += pretty.length;
    for (const [id, value] of prettyCache) {
      if (prettyCacheChars <= PRETTY_CACHE_MAX_CHARS) break;
      prettyCache.delete(id);
      prettyCacheChars -= value.length;
    }
  }
  return pretty;
}

function dropPrettyBody(id) {
  const value = prettyCache.get(id);
  if (value === undefined) return;
  prettyCache.delete(id);
  prettyCacheChars -= value.length;
}

function clearPrettyCache() {
  prettyCache.clear();
  prettyCacheChars = 0;
}

function formatRequestFile(req) {
  // Reuse a cached result if the user already viewed it, but don't fill the cache during export
  const responseBody = getPrettyBody(req, { cache: false });

  return `═══════════════════════════════════════════
REQUEST: ${req.method} ${req.url}
TIME: ${formatFullDate(req.timestamp)}
STATUS: ${req.status} ${req.statusText || ''}
═══════════════════════════════════════════

── CURL COMMAND ──────────────────────────

${req.curl}

── RESPONSE BODY ─────────────────────────

${responseBody}`;
}

function generateSessionInfo(selected) {
  const now = new Date();
  const fileNames = selected.map((r, i) => `${i + 1}. ${generateFileName(r)}`).join('\n');
  
  return `══════════════════════════════════════
cURL & Response Saver - Session Export
══════════════════════════════════════

Exported: ${formatFullDate(now)}
Total Requests in Session: ${state.requests.length}
Selected for Export: ${selected.length}
Duration: ${formatDuration(state.startTime, now)}

Files in this archive:
${fileNames}`;
}

function formatDuration(start, end) {
  const diff = Math.floor((end - start) / 1000);
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}m ${s}s`;
}

// Lets the browser paint and handle input before continuing a long task.
function yieldToBrowser() {
  if (globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
    return globalThis.scheduler.yield();
  }
  return new Promise(resolve => setTimeout(resolve, 0));
}

const EXPORT_SLICE_MS = 30; // max work between yields, keeps the panel responsive

async function exportSelectedRequests() {
  if (state.exporting) return;
  const selected = state.requests.filter(r => state.selectedIds.has(r.id));
  if (selected.length === 0) {
    showToast("Please select at least one request", "warning");
    return;
  }

  // Recording keeps going during export; only the export button is locked.
  state.exporting = true;
  updateSelectionUI();

  elements.progressOverlay.classList.remove('hidden');
  updateProgress(10, "Preparing files...");
  await yieldToBrowser(); // paint the overlay before the heavy work starts

  try {
    const zip = new JSZip();
    zip.file("_session_info.txt", generateSessionInfo(selected));

    const total = selected.length;
    let sliceStart = performance.now();
    for (let i = 0; i < total; i++) {
      const req = selected[i];
      zip.file(generateFileName(req), formatRequestFile(req));

      // Formatting big JSON bodies is slow: pause every ~30ms so the progress bar
      // actually moves and clicks still work, instead of freezing until the loop ends.
      if (performance.now() - sliceStart > EXPORT_SLICE_MS) {
        updateProgress(10 + Math.floor(((i + 1) / total) * 70), `Processing ${i + 1}/${total}...`);
        await yieldToBrowser();
        sliceStart = performance.now();
      }
    }

    updateProgress(85, "Generating ZIP archive...");
    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 }
    }, (metadata) => {
      const zipProgress = 85 + Math.floor(metadata.percent * 0.1);
      updateProgress(zipProgress, `Compressing... ${Math.floor(metadata.percent)}%`);
    });

    updateProgress(100, "Done!");
    downloadBlob(blob, `curl_capture_${formatTimestamp(new Date())}.zip`);
    
    showToast(`Exported ${selected.length} requests successfully`, "success");
    
    // Save to history automatically after export (updates the same entry, no duplicates)
    await saveSessionToHistory();
    
  } catch (err) {
    console.error("Export failed:", err);
    showToast("Export failed: " + err.message, "error");
  } finally {
    state.exporting = false;
    updateSelectionUI();
    setTimeout(() => {
      elements.progressOverlay.classList.add('hidden');
      updateProgress(0, "Ready");
    }, 500);
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

function isXhrOrFetch(entry) {
  const type = (entry._resourceType || '').toLowerCase();
  
  // 1. Strict Whitelist by Resource Type (Chrome DevTools standard types)
  if (type === 'xhr' || type === 'fetch') return true;
  
  // 2. Fallback: Check headers if type is not clearly identified (some edge cases)
  const headers = entry.request.headers;
  const hasXhrHeader = headers.some(h => 
    h.name.toLowerCase() === 'x-requested-with' && 
    h.value.toLowerCase() === 'xmlhttprequest'
  );
  if (hasXhrHeader) return true;

  // 3. Fallback: Check MIME type for JSON/XML which are almost always API responses
  const mimeType = (entry.response.content.mimeType || '').toLowerCase();
  const apiMimes = ['application/json', 'application/xml', 'text/xml', 'application/ld+json'];
  if (apiMimes.some(mime => mimeType.includes(mime))) return true;

  // 4. Everything else (CSS, JS, Fonts, Images, HTML, etc.) is ignored by default
  return false; 
}

// --- History Logic ---
// Storage layout (chrome.storage.local, 10MB quota):
//   sessionIndex   -> [{ id, date, startTime, endTime, requestCount, firstUrl }]  small, read on open
//   session:<id>   -> { id, requests: [...] }                                     read only on Restore/search
// The old format (one big `sessions` array) is migrated on first load.

const MAX_SESSIONS = 50;
const INDEX_KEY = 'sessionIndex';
const LEGACY_KEY = 'sessions';
const sessionKey = (id) => `session:${id}`;
const hasStorage = typeof chrome !== 'undefined' && !!chrome.storage;

const urlCache = new Map(); // session id -> lowercased URLs, filled lazily for history search
let historyRenderToken = 0;

// Run storage read-modify-write tasks one at a time, so two saves can't overwrite each other.
let storageQueue = Promise.resolve();
function runExclusive(task) {
  const run = storageQueue.then(task, task);
  storageQueue = run.catch(() => {});
  return run;
}

function isQuotaError(e) {
  return /quota/i.test((e && e.message) || '');
}

function toStoredRequest(r) {
  return {
    id: r.id,
    method: r.method,
    url: r.url,
    status: r.status,
    statusText: r.statusText,
    timestamp: r.timestamp,
    time: r.time,
    size: r.size,
    requestHeaders: r.requestHeaders,
    requestBody: r.requestBody || null,
    responseHeaders: r.responseHeaders
    // curl is NOT stored: it duplicates headers + body and is rebuilt with toCurl() on restore.
    // responseBody is NOT stored: too large for chrome.storage.
  };
}

function buildIndexEntry(id, requests) {
  return {
    id,
    date: new Date().toISOString(),
    startTime: requests[0]?.timestamp,
    endTime: requests[requests.length - 1]?.timestamp,
    requestCount: requests.length,
    firstUrl: requests[0]?.url || ''
  };
}

let legacyChecked = false; // old `sessions` blob migrated (or found absent) in this panel

// Reads the session index. The first call also migrates the old storage format, so
// history doesn't have to be loaded at startup. Call only inside runExclusive().
async function readIndex() {
  if (!legacyChecked) {
    const data = await chrome.storage.local.get([INDEX_KEY, LEGACY_KEY]);
    let index = data[INDEX_KEY] || [];
    if (Array.isArray(data[LEGACY_KEY])) {
      index = await migrateLegacySessions(data[LEGACY_KEY], index);
    }
    legacyChecked = true;
    return index;
  }
  const { [INDEX_KEY]: index = [] } = await chrome.storage.local.get(INDEX_KEY);
  return index;
}

/**
 * Saves the current request list to history. The list keeps one history entry
 * (state.sessionId) that is overwritten on every save, so Stop + Export no longer
 * create duplicate sessions.
 */
function saveSessionToHistory() {
  if (!hasStorage || state.requests.length === 0) return Promise.resolve();

  // Snapshot now, the list may keep changing while the save waits in the queue.
  const id = state.sessionId;
  const requests = state.requests.map(toStoredRequest);

  return runExclusive(async () => {
    try {
      const stored = await readIndex();
      const index = [buildIndexEntry(id, requests), ...stored.filter(s => s.id !== id)];
      const overflow = index.splice(MAX_SESSIONS);
      if (overflow.length > 0) {
        await chrome.storage.local.remove(overflow.map(s => sessionKey(s.id)));
      }

      // If the quota is full, drop the oldest sessions (never the current one) until it fits.
      let droppedForQuota = 0;
      for (;;) {
        try {
          await chrome.storage.local.set({
            [sessionKey(id)]: { id, requests },
            [INDEX_KEY]: index
          });
          break;
        } catch (e) {
          if (!isQuotaError(e) || index.length <= 1) throw e;
          const oldest = index.pop();
          await chrome.storage.local.remove(sessionKey(oldest.id));
          urlCache.delete(oldest.id);
          droppedForQuota++;
        }
      }

      urlCache.delete(id);
      state.history = index;
      if (droppedForQuota > 0) {
        showToast(`History storage full: removed ${droppedForQuota} oldest session(s)`, 'warning');
      }
    } catch (e) {
      console.error("Failed to save history:", e);
      showToast(isQuotaError(e)
        ? 'History not saved: this session is too large for browser storage'
        : 'History not saved: ' + e.message, 'error');
    }
  });
}

async function migrateLegacySessions(legacy, index) {
  const items = {};
  const newIndex = index.slice(0, MAX_SESSIONS);
  for (const s of legacy) {
    if (newIndex.length >= MAX_SESSIONS) break;
    if (!s || !s.id || !Array.isArray(s.requests) || s.requests.length === 0) continue;
    items[sessionKey(s.id)] = { id: s.id, requests: s.requests };
    newIndex.push({ ...buildIndexEntry(s.id, s.requests), date: s.date });
  }

  // Remove the old blob first so the copy fits in the quota; put it back if the write fails.
  await chrome.storage.local.remove(LEGACY_KEY);
  try {
    await chrome.storage.local.set({ ...items, [INDEX_KEY]: newIndex });
  } catch (e) {
    await chrome.storage.local.set({ [LEGACY_KEY]: legacy });
    throw e;
  }
  return newIndex;
}

// Called when the History overlay opens (not at startup). Only the small index is read;
// it is re-read each time so sessions saved from another DevTools window show up.
function loadHistory() {
  if (!hasStorage) return Promise.resolve();
  return runExclusive(async () => {
    try {
      state.history = await readIndex();
    } catch (e) {
      console.error("Failed to load history:", e);
    }
  }).then(renderHistory);
}

// Loads each session's URLs once, only when the user actually searches history.
async function ensureUrlCache() {
  const missing = state.history.filter(s => !urlCache.has(s.id));
  if (!hasStorage || missing.length === 0) return;
  const data = await chrome.storage.local.get(missing.map(s => sessionKey(s.id)));
  for (const s of missing) {
    const stored = data[sessionKey(s.id)];
    const urls = stored ? stored.requests.map(r => r.url.toLowerCase()) : [];
    urlCache.set(s.id, [...new Set(urls)]);
  }
}

function createHistoryItem(session) {
  const item = document.createElement('div');
  item.className = 'history-item';
  item.innerHTML = `
    <div class="history-item-info">
      <div class="history-item-url"></div>
      <div class="history-item-meta">
        <span class="history-item-date"></span>
        <span class="history-item-count"></span>
      </div>
    </div>
    <div class="history-item-actions">
      <button class="btn btn-sm btn-primary restore-btn">Restore</button>
      <button class="btn btn-sm delete-btn">Delete</button>
    </div>
  `;
  // textContent: URLs come from the inspected page and must not be parsed as HTML
  item.querySelector('.history-item-url').textContent =
    `${session.firstUrl ? session.firstUrl.substring(0, 80) : 'Empty Session'}...`;
  item.querySelector('.history-item-date').textContent = `📅 ${formatFullDate(session.date)}`;
  item.querySelector('.history-item-count').textContent = `📦 ${session.requestCount} requests`;

  item.querySelector('.restore-btn').addEventListener('click', () => {
    restoreSession(session);
    elements.historyOverlay.classList.add('hidden');
  });

  item.querySelector('.delete-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    await deleteSession(session.id);
  });
  return item;
}

async function renderHistory() {
  const token = ++historyRenderToken;
  const searchTerm = elements.historySearch.value.toLowerCase();
  let filtered = state.history;

  if (searchTerm) {
    try {
      await ensureUrlCache();
    } catch (e) {
      console.error("Failed to load history for search:", e);
    }
    if (token !== historyRenderToken) return; // a newer render started while loading
    filtered = filtered.filter(s =>
      (urlCache.get(s.id) || []).some(url => url.includes(searchTerm)) ||
      s.date.includes(searchTerm)
    );
  }

  if (filtered.length === 0) {
    elements.historyList.innerHTML = '<div class="empty-state">No history sessions found</div>';
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach(session => fragment.appendChild(createHistoryItem(session)));
  elements.historyList.replaceChildren(fragment);
}

function deleteSession(id) {
  return runExclusive(async () => {
    try {
      urlCache.delete(id);
      if (!hasStorage) {
        state.history = state.history.filter(s => s.id !== id);
        return;
      }
      const index = (await readIndex()).filter(s => s.id !== id);
      await chrome.storage.local.remove(sessionKey(id));
      await chrome.storage.local.set({ [INDEX_KEY]: index });
      state.history = index;
    } catch (e) {
      console.error("Failed to delete session:", e);
      showToast('Delete failed: ' + e.message, 'error');
    }
  }).then(renderHistory);
}

function clearAllHistory() {
  return runExclusive(async () => {
    try {
      state.history = [];
      urlCache.clear();
      if (!hasStorage) return;
      // get(null) also catches orphaned session keys left by an interrupted save.
      const all = await chrome.storage.local.get(null);
      const keys = Object.keys(all).filter(k =>
        k === INDEX_KEY || k === LEGACY_KEY || k.startsWith('session:'));
      await chrome.storage.local.remove(keys);
      legacyChecked = true; // the old blob is gone too
    } catch (e) {
      console.error("Failed to clear history:", e);
      showToast('Clear history failed: ' + e.message, 'error');
    }
  }).then(renderHistory);
}

async function restoreSession(session) {
  let requests = [];
  if (hasStorage) {
    try {
      const key = sessionKey(session.id);
      const data = await chrome.storage.local.get(key);
      requests = data[key]?.requests || [];
    } catch (e) {
      console.error("Failed to restore session:", e);
      showToast('Restore failed: ' + e.message, 'error');
      return;
    }
  }

  // Sessions saved by the old format still carry `curl`; new ones rebuild it.
  state.requests = requests.map(r => ({ ...r, curl: r.curl || toCurl(r) }));
  state.selectedIds = new Set(state.requests.map(r => r.id));
  state.sessionId = session.id; // saving again updates this entry instead of copying it
  state.totalBodyChars = 0;     // restored requests have no response bodies
  state.limitWarned = false;
  clearPrettyCache();
  state.status = 'idle';
  closeDetailPanel();
  updateRecordingUI();
  renderRequestList();
}

// --- UI Logic ---

function updateRecordingUI() {
  if (state.status === 'recording') {
    elements.recordBtn.classList.add('recording');
    elements.recordBtn.disabled = true;
    elements.stopBtn.disabled = false;
    elements.statusText.textContent = 'Recording...';
  } else {
    elements.recordBtn.classList.remove('recording');
    elements.recordBtn.disabled = false;
    elements.stopBtn.disabled = true;
    elements.statusText.textContent = 'Idle';
  }
}

// --- Request List Rendering ---
// New requests are appended as single rows (batched once per frame) instead of
// rebuilding the whole list, which made capturing N requests cost O(N²) DOM work.

const rowById = new Map(); // request id -> row element currently in the DOM
let pendingRows = [];
let renderScheduled = false;

function matchesFilter(req) {
  const term = state.filter.url.toLowerCase();
  const matchesUrl = !term || req.url.toLowerCase().includes(term);
  const matchesMethod = state.filter.method === 'ALL' || req.method === state.filter.method;
  return matchesUrl && matchesMethod;
}

function getStatusClass(status) {
  if (status >= 500) return 'status-error';
  if (status >= 400) return 'status-warning';
  if (status >= 200) return 'status-success';
  return '';
}

function createCell(className, text) {
  const cell = document.createElement('div');
  cell.className = className;
  cell.textContent = text; // textContent: URLs come from the inspected page
  return cell;
}

function createRow(req) {
  const selected = state.selectedIds.has(req.id);
  const row = document.createElement('div');
  row.className = 'request-row';
  if (req.id === state.activeRequestId) row.classList.add('active');
  if (selected) row.classList.add('selected');
  row.dataset.id = req.id;

  const checkCell = document.createElement('div');
  checkCell.className = 'col-check';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'row-checkbox';
  checkbox.checked = selected;
  checkCell.appendChild(checkbox);

  const urlCell = createCell('col-url', req.url);
  urlCell.title = req.url;

  row.append(
    checkCell,
    createCell(`col-method method-${req.method} method-badge`, req.method),
    urlCell,
    createCell(`col-status ${getStatusClass(req.status)}`, req.status || '...'),
    createCell('col-time', formatTime(req.time)),
    createCell('col-size', formatBytes(req.size))
  );
  return row;
}

function updateListChrome() {
  const hasRows = rowById.size > 0;
  elements.requestList.classList.toggle('hidden', !hasRows);
  elements.emptyState.classList.toggle('hidden', hasRows);
  elements.captureCount.textContent = `Captured: ${state.requests.length}`;
  updateSelectionUI();
}

// Full rebuild — only when the whole list changes (filter, clear, restore).
function renderRequestList() {
  pendingRows = [];
  rowById.clear();
  const fragment = document.createDocumentFragment();
  for (const req of state.requests) {
    if (!matchesFilter(req)) continue;
    const row = createRow(req);
    rowById.set(req.id, row);
    fragment.appendChild(row);
  }
  elements.requestList.replaceChildren(fragment);
  updateListChrome();
}

// Incremental — queue a newly captured request; all queued rows are added in one frame.
function queueRow(req) {
  pendingRows.push(req);
  if (renderScheduled) return;
  renderScheduled = true;
  requestAnimationFrame(flushPendingRows);
}

function flushPendingRows() {
  renderScheduled = false;
  if (pendingRows.length === 0) return;
  const batch = pendingRows;
  pendingRows = [];
  const fragment = document.createDocumentFragment();
  for (const req of batch) {
    if (req.evicted || !matchesFilter(req)) continue;
    const row = createRow(req);
    row.classList.add('new'); // slide-in plays once, only for rows that are really new
    rowById.set(req.id, row);
    fragment.appendChild(row);
  }
  elements.requestList.appendChild(fragment);
  updateListChrome();
}

function setActiveRequest(id) {
  const prevRow = rowById.get(state.activeRequestId);
  if (prevRow) prevRow.classList.remove('active');
  state.activeRequestId = id;
  const row = rowById.get(id);
  if (row) row.classList.add('active');
  elements.detailPanel.classList.remove('hidden');
  updateDetailView();
}

function closeDetailPanel() {
  const row = rowById.get(state.activeRequestId);
  if (row) row.classList.remove('active');
  state.activeRequestId = null;
  elements.detailPanel.classList.add('hidden');
  detailContent = '';
  detailKey = '';
  elements.detailView.textContent = '';
  elements.detailTruncated.classList.add('hidden');
}

// --- Detail View ---
let detailContent = '';  // full text of the current tab (Copy uses this, not the truncated view)
let detailKey = '';      // `${requestId}:${tab}` currently shown
let detailShowFull = false;

function updateDetailView() {
  if (!state.activeRequestId) return;
  const req = state.requests.find(r => r.id === state.activeRequestId);
  if (!req) return;

  const key = `${req.id}:${state.activeTab}`;
  if (key !== detailKey) {
    detailKey = key;
    detailShowFull = false; // a different request/tab starts truncated again
  }

  switch (state.activeTab) {
    case 'curl':
      detailContent = req.curl;
      break;
    case 'response':
      detailContent = getPrettyBody(req); // cached: no re-parse when coming back
      break;
    case 'headers':
      detailContent = '--- Request Headers ---\n' +
                req.requestHeaders.map(h => `${h.name}: ${h.value}`).join('\n') +
                '\n\n--- Response Headers ---\n' +
                req.responseHeaders.map(h => `${h.name}: ${h.value}`).join('\n');
      break;
  }
  renderDetailContent();
}

// Very long text in a wrapping <pre> makes layout slow, so show the first part only.
function renderDetailContent() {
  const truncated = !detailShowFull && detailContent.length > MAX_DETAIL_CHARS;
  elements.detailView.textContent = truncated
    ? detailContent.slice(0, MAX_DETAIL_CHARS)
    : detailContent;
  elements.detailTruncated.classList.toggle('hidden', !truncated);
  if (truncated) {
    elements.detailTruncatedText.textContent =
      `Showing first ${formatBytes(MAX_DETAIL_CHARS)} of ${formatBytes(detailContent.length)} (Copy still copies everything)`;
  }
}

function toggleSelection(id, selected) {
  if (selected) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  
  updateSelectionUI();
}

function updateSelectionUI() {
  const count = state.selectedIds.size;
  elements.selectedCount.textContent = count;
  elements.exportBtn.disabled = count === 0 || state.exporting;
  
  // Computed from state instead of querying every checkbox in the DOM
  let visibleSelected = 0;
  for (const id of rowById.keys()) {
    if (state.selectedIds.has(id)) visibleSelected++;
  }
  const allChecked = rowById.size > 0 && visibleSelected === rowById.size;

  elements.selectAllCheck.checked = allChecked;
  elements.selectAllCheck.indeterminate = visibleSelected > 0 && !allChecked;
}

// --- Event Handlers ---

function startRecording() {
  if (state.status === 'recording') return;
  state.status = 'recording';
  state.startTime = new Date();
  updateRecordingUI();
}

async function stopRecording() {
  if (state.status !== 'recording') return;
  state.status = 'idle';
  updateRecordingUI();
  // Auto-save session current state on stop (button and Ctrl+S alike)
  await saveSessionToHistory();
}

elements.recordBtn.addEventListener('click', startRecording);
elements.stopBtn.addEventListener('click', stopRecording);

elements.clearBtn.addEventListener('click', () => {
  if (state.requests.length > 0 && confirm('Clear current session?')) {
    state.requests = [];
    state.selectedIds.clear();
    state.totalBodyChars = 0;
    state.limitWarned = false;
    state.sessionId = generateId(); // next save starts a new history entry
    clearPrettyCache();
    closeDetailPanel();
    renderRequestList();
  }
});

// One listener for all rows instead of two per row
elements.requestList.addEventListener('click', (e) => {
  if (e.target.classList.contains('row-checkbox')) return;
  const row = e.target.closest('.request-row');
  if (row) setActiveRequest(row.dataset.id);
});

elements.requestList.addEventListener('change', (e) => {
  if (!e.target.classList.contains('row-checkbox')) return;
  const row = e.target.closest('.request-row');
  if (!row) return;
  row.classList.toggle('selected', e.target.checked);
  toggleSelection(row.dataset.id, e.target.checked);
});

elements.exportBtn.addEventListener('click', async () => {
  await exportSelectedRequests();
});

elements.historyBtn.addEventListener('click', () => {
  elements.historyOverlay.classList.toggle('hidden');
  if (!elements.historyOverlay.classList.contains('hidden')) {
    loadHistory();
  }
});

elements.closeHistory.addEventListener('click', () => {
  elements.historyOverlay.classList.add('hidden');
});

// Wait until the user pauses typing instead of searching on every keystroke
elements.historySearch.addEventListener('input', debounce(() => {
  renderHistory();
}, 250));

elements.clearHistory.addEventListener('click', async () => {
  if (confirm('Delete all history sessions?')) {
    await clearAllHistory();
  }
});

elements.filterInput.addEventListener('input', debounce((e) => {
  state.filter.url = e.target.value;
  renderRequestList();
}, 300));

elements.methodFilter.addEventListener('change', (e) => {
  state.filter.method = e.target.value;
  renderRequestList();
});

elements.selectAllCheck.addEventListener('change', (e) => {
  const checked = e.target.checked;
  flushPendingRows(); // include rows captured this frame that aren't drawn yet
  for (const [id, row] of rowById) {
    row.querySelector('.row-checkbox').checked = checked;
    row.classList.toggle('selected', checked);
    if (checked) state.selectedIds.add(id);
    else state.selectedIds.delete(id);
  }
  updateSelectionUI();
});

elements.tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    elements.tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeTab = btn.dataset.tab;
    updateDetailView();
  });
});

elements.closeDetail.addEventListener('click', closeDetailPanel);

elements.showFullBtn.addEventListener('click', () => {
  detailShowFull = true;
  renderDetailContent();
});

elements.copyBtn.addEventListener('click', () => {
  const text = detailContent; // full content, even when the view is truncated
  navigator.clipboard.writeText(text).then(() => {
    showToast("Copied to clipboard", "success");
    const originalText = elements.copyBtn.textContent;
    elements.copyBtn.textContent = '✅ Copied!';
    setTimeout(() => elements.copyBtn.textContent = originalText, 2000);
  }).catch(err => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
    
    showToast("Copied to clipboard", "success");
    const originalText = elements.copyBtn.textContent;
    elements.copyBtn.textContent = '✅ Copied!';
    setTimeout(() => elements.copyBtn.textContent = originalText, 2000);
  });
});

// --- Network Listener ---

function isBinaryMime(mimeType) {
  return mimeType.startsWith('image/') ||
         mimeType.startsWith('video/') ||
         mimeType.startsWith('audio/') ||
         mimeType === 'application/pdf' ||
         mimeType === 'application/octet-stream';
}

/**
 * Returns an independent copy of `str`. V8's substring() returns a "sliced string"
 * that keeps the whole original alive, so truncating a 50MB body would still hold 50MB.
 */
function detachString(str) {
  return new TextDecoder().decode(new TextEncoder().encode(str));
}

function bodyLength(req) {
  return typeof req.responseBody === 'string' ? req.responseBody.length : 0;
}

// Drops the oldest requests once the count or total body size goes over the limits.
function enforceMemoryLimits() {
  let dropped = 0;
  while (state.requests.length > MAX_REQUESTS ||
         (state.totalBodyChars > MAX_TOTAL_BODY_CHARS && state.requests.length > 1)) {
    const old = state.requests.shift();
    old.evicted = true; // may still be waiting in pendingRows
    state.totalBodyChars -= bodyLength(old);
    state.selectedIds.delete(old.id);
    dropPrettyBody(old.id);
    if (state.activeRequestId === old.id) closeDetailPanel();
    const row = rowById.get(old.id);
    if (row) {
      row.remove();
      rowById.delete(old.id);
    }
    dropped++;
  }
  if (dropped > 0 && !state.limitWarned) {
    state.limitWarned = true;
    showToast(`Memory limit reached: oldest requests are being dropped (keeping up to ${MAX_REQUESTS})`, 'warning');
  }
}

function addCapturedRequest(entry, responseBody, encoding) {
  const requestData = {
    id: generateId(),
    timestamp: new Date().toISOString(),
    method: entry.request.method,
    url: entry.request.url,
    status: entry.response.status,
    statusText: entry.response.statusText,
    requestHeaders: entry.request.headers,
    requestBody: entry.request.postData,
    responseHeaders: entry.response.headers,
    responseBody: responseBody,
    responseEncoding: encoding,
    mimeType: entry.response.content.mimeType || '',
    size: entry.response.content.size || 0,
    time: entry.time
  };
  requestData.curl = toCurl(requestData);

  state.requests.push(requestData);
  state.totalBodyChars += bodyLength(requestData);
  enforceMemoryLimits();
  queueRow(requestData);
}

function captureRequest(entry) {
  const size = entry.response.content.size || 0;
  const mimeType = entry.response.content.mimeType || '';

  // Binary content: decide BEFORE getContent(), so the body is never transferred into the panel.
  if (isBinaryMime(mimeType)) {
    addCapturedRequest(entry, `[Binary content - ${formatBytes(size)}]`, undefined);
    return;
  }

  entry.getContent((body, encoding) => {
    let finalBody = body;

    if (entry.response.status === 204) {
      finalBody = '[204 No Content]';
    } else if (!body) {
      finalBody = '[Empty response]';
    } else if (body.length > MAX_BODY_CHARS) {
      // Check the real length too: content.size can be 0 or unknown.
      finalBody = detachString(body.substring(0, MAX_BODY_CHARS)) +
        `\n\n[Truncated at 5MB, original: ${formatBytes(Math.max(size, body.length))}]`;
    }

    addCapturedRequest(entry, finalBody, encoding);
  });
}

if (typeof chrome !== 'undefined' && chrome.devtools && chrome.devtools.network) {
  chrome.devtools.network.onRequestFinished.addListener((entry) => {
    if (state.status !== 'recording') return;
    if (!isXhrOrFetch(entry)) return;
    captureRequest(entry);
  });
}

// --- Keyboard Shortcuts ---
window.addEventListener('keydown', (e) => {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const modifier = isMac ? e.metaKey : e.ctrlKey;

  if (modifier && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    startRecording();
  } else if (modifier && e.key.toLowerCase() === 's') {
    e.preventDefault();
    stopRecording();
  } else if (modifier && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    elements.selectAllCheck.click();
  } else if (e.key === 'Escape') {
    if (!elements.historyOverlay.classList.contains('hidden')) {
      elements.closeHistory.click();
    } else {
      elements.closeDetail.click();
    }
  }
});

// Initialize — history is loaded only when the History overlay is opened
updateRecordingUI();
renderRequestList();

console.log("cURL Saver UI initialized");

