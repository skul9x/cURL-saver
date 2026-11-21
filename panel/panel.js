/**
 * cURL & Response Saver - Panel Logic
 * Phase 03: Panel UI
 */

// --- State Management ---
const state = {
  status: 'recording', // 'idle', 'recording', 'exporting'
  requests: [],        // Captured requestData objects
  selectedIds: new Set(),
  activeRequestId: null,
  activeTab: 'curl',
  maxRequests: 300,
  preserveLog: false,
  filter: {
    url: '',
    method: 'ALL'
  },
  history: [],         // Sessions loaded from storage
  startTime: new Date()
};

// --- DOM Elements ---
const elements = typeof document !== 'undefined' ? {
  recordBtn: document.getElementById('record-btn'),
  stopBtn: document.getElementById('stop-btn'),
  clearBtn: document.getElementById('clear-btn'),
  exportBtn: document.getElementById('export-btn'),
  historyBtn: document.getElementById('history-btn'),
  preserveLogCheck: document.getElementById('preserve-log-check'),
  filterInput: document.getElementById('filter-input'),
  methodFilter: document.getElementById('method-filter'),
  selectAllCheck: document.getElementById('select-all-check'),
  selectedCount: document.getElementById('selected-count'),
  requestList: document.getElementById('request-list'),
  emptyState: document.getElementById('empty-state'),
  detailPanel: document.getElementById('detail-panel'),
  detailBanner: document.getElementById('detail-banner'),
  detailView: document.querySelector('#detail-view code'),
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
} : {
  detailPanel: { classList: { add: () => {}, remove: () => {}, contains: () => false } },
  detailBanner: { textContent: '', className: '', classList: { add: () => {}, remove: () => {}, contains: () => false } },
  detailView: { textContent: '' },
  captureCount: { textContent: '' }
};

// --- Response Body LRU & Truncation Constants ---
const MAX_PREVIEW_BODY_SIZE = 500 * 1024; // 500 KB
const MAX_BODY_CACHE_COUNT = 50;
const MAX_JSON_PRETTY_SIZE = 300 * 1024; // 300 KB
const bodyLruQueue = []; // Array of request IDs tracking body retention order

function isBinaryContentType(mimeType) {
  if (!mimeType) return false;
  const mime = mimeType.toLowerCase();
  return mime.startsWith('image/') || 
         mime.startsWith('video/') || 
         mime.startsWith('audio/') || 
         mime === 'application/pdf' ||
         mime === 'application/zip' ||
         mime === 'application/x-zip-compressed' ||
         mime === 'application/x-tar' ||
         mime === 'application/x-gzip' ||
         mime === 'application/octet-stream';
}

function trackAndEvictBody(requestId) {
  bodyLruQueue.push(requestId);
  if (bodyLruQueue.length > MAX_BODY_CACHE_COUNT) {
    const evictedId = bodyLruQueue.shift();
    const req = state.requests.find(r => r.id === evictedId);
    if (req && !req.bodyEvicted) {
      const isSentinel = typeof req.responseBody === 'string' && (
        req.responseBody.startsWith('[Binary content') ||
        req.responseBody === '[204 No Content]' ||
        req.responseBody === '[Empty response]'
      );
      if (!isSentinel) {
        req.responseBody = '[Response body evicted from RAM to preserve performance]';
        req.bodyEvicted = true;
        if (state.activeRequestId === evictedId && state.activeTab === 'response') {
          updateDetailView();
        }
      }
    }
  }
}

// --- Ring Buffer Logic ---
function addRequestToBuffer(requestData) {
  state.requests.push(requestData);
  let evictedItem = null;
  if (state.requests.length > state.maxRequests) {
    evictedItem = state.requests.shift();
    if (evictedItem) {
      state.selectedIds.delete(evictedItem.id);
      if (state.activeRequestId === evictedItem.id) {
        state.activeRequestId = null;
        if (elements.detailPanel) {
          elements.detailPanel.classList.add('hidden');
        }
      }
    }
  }
  return evictedItem;
}

// --- Helpers ---
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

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
  if (typeof document === 'undefined' || !elements || !elements.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  const iconSpan = document.createElement('span');
  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'error') icon = '❌';
  if (type === 'warning') icon = '⚠️';
  iconSpan.textContent = icon;
  
  const msgSpan = document.createElement('span');
  msgSpan.textContent = message; // Safe textContent prevents XSS
  
  toast.appendChild(iconSpan);
  toast.appendChild(msgSpan);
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

function formatRequestFile(req) {
  let responseBody = req.responseBody;
  try {
    if (responseBody && !req.bodyEvicted && !responseBody.startsWith('[') && responseBody.length <= MAX_JSON_PRETTY_SIZE) {
      const parsed = JSON.parse(responseBody);
      responseBody = JSON.stringify(parsed, null, 2);
    }
  } catch (e) {}

  return `═══════════════════════════════════════════
REQUEST: ${req.method} ${req.url}
TIME: ${formatFullDate(req.timestamp)}
STATUS: ${req.status} ${req.statusText || ''}
═══════════════════════════════════════════

── CURL COMMAND ──────────────────────────

${req.curl}

── RESPONSE BODY ─────────────────────────

${responseBody || '[No Response Body]'}`;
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

async function exportSelectedRequests() {
  const selected = state.requests.filter(r => state.selectedIds.has(r.id));
  if (selected.length === 0) {
    showToast("Please select at least one request", "warning");
    return;
  }

  const originalStatus = state.status;
  state.status = 'exporting';
  updateRecordingUI();
  
  elements.progressOverlay.classList.remove('hidden');
  updateProgress(10, "Preparing files...");

  try {
    const zip = new JSZip();
    zip.file("_session_info.txt", generateSessionInfo(selected));

    const total = selected.length;
    for (let i = 0; i < total; i++) {
      const req = selected[i];
      const fileName = generateFileName(req);
      const content = formatRequestFile(req);
      zip.file(fileName, content);
      
      if (i % 5 === 0 || i === total - 1) {
        const progress = 10 + Math.floor((i / total) * 70);
        updateProgress(progress, `Processing ${i + 1}/${total}...`);
        await new Promise(resolve => setTimeout(resolve, 0)); // Yield to main thread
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
    
    // Save to history automatically after export
    await saveSessionToHistory(state.requests);
    
  } catch (err) {
    console.error("Export failed:", err);
    showToast("Export failed: " + err.message, "error");
  } finally {
    state.status = originalStatus;
    updateRecordingUI();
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
  }, 60000); // 60s safe margin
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
const MAX_HISTORY_SESSIONS = 25;

async function saveSessionToHistory(sessionData) {
  if (!sessionData || sessionData.length === 0) return;
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

  try {
    const { sessions = [] } = await chrome.storage.local.get('sessions');
    
    const startTime = sessionData[0].timestamp;
    const endTime = sessionData[sessionData.length - 1].timestamp;

    const session = {
      id: generateId(),
      date: new Date().toISOString(),
      startTime: startTime,
      endTime: endTime,
      requestCount: sessionData.length,
      requests: sessionData.map(r => ({
        id: r.id,
        method: r.method,
        url: r.url && r.url.length > 500 ? r.url.substring(0, 500) + '...' : r.url,
        status: r.status,
        timestamp: r.timestamp,
        curl: r.curl,
        size: r.size,
        time: r.time
      }))
    };

    sessions.unshift(session);
    if (sessions.length > MAX_HISTORY_SESSIONS) {
      sessions.length = MAX_HISTORY_SESSIONS;
    }
    
    await chrome.storage.local.set({ sessions });
    state.history = sessions;
  } catch (e) {
    console.error("Storage save failed:", e);
    showToast("Failed to save history: Storage full or quota exceeded", "warning");
  }
}

async function loadHistory() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const { sessions = [] } = await chrome.storage.local.get('sessions');
      state.history = sessions;
      renderHistory();
    }
  } catch (e) {
    console.error("Failed to load history:", e);
  }
}

function renderHistory() {
  if (typeof document === 'undefined' || !elements.historySearch || !elements.historyList) return;
  const searchTerm = elements.historySearch.value.toLowerCase();
  const filtered = state.history.filter(s => 
    s.requests.some(r => r.url && r.url.toLowerCase().includes(searchTerm)) ||
    s.date.includes(searchTerm)
  );

  elements.historyList.innerHTML = '';
  
  if (filtered.length === 0) {
    elements.historyList.innerHTML = '<div class="empty-state">No history sessions found</div>';
    return;
  }

  filtered.forEach(session => {
    const item = document.createElement('div');
    item.className = 'history-item';
    
    item.innerHTML = `
      <div class="history-item-info">
        <div class="history-item-url">${escapeHtml(session.requests[0]?.url.substring(0, 80) || 'Empty Session')}...</div>
        <div class="history-item-meta">
          <span>📅 ${formatFullDate(session.date)}</span>
          <span>📦 ${session.requestCount} requests</span>
        </div>
      </div>
      <div class="history-item-actions">
        <button class="btn btn-sm btn-primary restore-btn">Restore</button>
        <button class="btn btn-sm delete-btn">Delete</button>
      </div>
    `;

    item.querySelector('.restore-btn').addEventListener('click', () => {
      restoreSession(session);
      elements.historyOverlay.classList.add('hidden');
    });

    item.querySelector('.delete-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteSession(session.id);
    });

    elements.historyList.appendChild(item);
  });
}

async function deleteSession(id) {
  state.history = state.history.filter(s => s.id !== id);
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    try {
      await chrome.storage.local.set({ sessions: state.history });
    } catch (e) {
      console.error("Storage delete failed:", e);
      showToast("Failed to update history", "warning");
    }
  }
  renderHistory();
}

function restoreSession(session) {
  if (!session || !session.requests) return;
  pendingRenderQueue = [];
  isFrameScheduled = false;
  bodyLruQueue.length = 0;
  state.requests = session.requests.map(r => ({
    ...r,
    requestHeaders: r.requestHeaders || [],
    responseHeaders: r.responseHeaders || [],
    requestCookies: r.requestCookies || [],
    responseBody: r.responseBody || '[Archived session - Response body not stored]',
    bodyEvicted: false,
    bodyTruncated: false
  }));
  state.selectedIds = new Set(state.requests.map(r => r.id));
  state.status = 'idle';
  updateRecordingUI();
  renderRequestList();
}

// --- UI Logic ---

function updateRecordingUI() {
  if (!elements || !elements.recordBtn) return;
  if (state.status === 'recording') {
    elements.recordBtn.classList.add('recording');
    elements.recordBtn.disabled = true;
    if (elements.stopBtn) elements.stopBtn.disabled = false;
    if (elements.statusText) elements.statusText.textContent = 'Recording...';
  } else {
    elements.recordBtn.classList.remove('recording');
    elements.recordBtn.disabled = false;
    if (elements.stopBtn) elements.stopBtn.disabled = true;
    if (elements.statusText) elements.statusText.textContent = 'Idle';
  }
}

// --- Rendering & Batch Queue Logic ---
let pendingRenderQueue = [];
let isFrameScheduled = false;

function scheduleRenderRequest(req, evictedItem) {
  pendingRenderQueue.push({ req, evictedItem });
  if (!isFrameScheduled) {
    isFrameScheduled = true;
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(flushRenderQueue);
    } else {
      setTimeout(flushRenderQueue, 0);
    }
  }
}

function flushRenderQueue() {
  isFrameScheduled = false;
  const batch = pendingRenderQueue;
  pendingRenderQueue = [];

  if (!elements.requestList || typeof document === 'undefined') return;

  const fragment = document.createDocumentFragment();
  const filterUrl = (state.filter.url || '').toLowerCase();
  const filterMethod = state.filter.method || 'ALL';

  batch.forEach(({ req, evictedItem }) => {
    // 1. Remove evicted row if present in DOM
    if (evictedItem) {
      const oldRow = elements.requestList.querySelector(`[data-id="${evictedItem.id}"]`);
      if (oldRow) {
        oldRow.remove();
      }
    }

    // 2. Check filter match for new request
    if (req) {
      const matchesUrl = !filterUrl || (req.url && req.url.toLowerCase().includes(filterUrl));
      const matchesMethod = filterMethod === 'ALL' || req.method === filterMethod;
      if (matchesUrl && matchesMethod) {
        fragment.appendChild(createRowElement(req));
      }
    }
  });

  const hasNewNodes = fragment.children ? fragment.children.length > 0 : (fragment.childNodes && fragment.childNodes.length > 0);
  if (hasNewNodes) {
    elements.requestList.appendChild(fragment);
  }

  // Update visibility of requestList vs emptyState
  const rows = elements.requestList.querySelectorAll('.request-row');
  if (rows.length === 0) {
    elements.requestList.classList.add('hidden');
    if (elements.emptyState && elements.emptyState.classList) elements.emptyState.classList.remove('hidden');
  } else {
    elements.requestList.classList.remove('hidden');
    if (elements.emptyState && elements.emptyState.classList) elements.emptyState.classList.add('hidden');
  }

  if (elements.captureCount) {
    elements.captureCount.textContent = `Captured: ${state.requests.length} / ${state.maxRequests}`;
  }
  updateSelectionUI();
}

function createRowElement(req) {
  const row = document.createElement('div');
  row.className = `request-row ${req.id === state.activeRequestId ? 'active' : ''} ${state.selectedIds.has(req.id) ? 'selected' : ''}`;
  row.dataset.id = req.id;

  const statusClass = req.status >= 500 ? 'status-error' : (req.status >= 400 ? 'status-warning' : (req.status >= 200 ? 'status-success' : ''));

  if (req.timestamp && (new Date() - new Date(req.timestamp) < 1000)) {
    row.classList.add('new');
  }

  const escapedUrl = escapeHtml(req.url);
  row.innerHTML = `
    <div class="col-check">
      <input type="checkbox" ${state.selectedIds.has(req.id) ? 'checked' : ''} class="row-checkbox">
    </div>
    <div class="col-method method-${req.method} method-badge">${req.method}</div>
    <div class="col-url" title="${escapedUrl}">${escapedUrl}</div>
    <div class="col-status ${statusClass}">${req.status || '...'}</div>
    <div class="col-time">${formatTime(req.time)}</div>
    <div class="col-size">${formatBytes(req.size)}</div>
  `;

  return row;
}

function renderRequestList() {
  if (!elements.requestList || typeof document === 'undefined') return;

  // Clear any scheduled incremental batch since we are performing a full re-render
  pendingRenderQueue = [];
  isFrameScheduled = false;

  const filterUrl = (state.filter.url || '').toLowerCase();
  const filterMethod = state.filter.method || 'ALL';

  const filtered = state.requests.filter(req => {
    const matchesUrl = !filterUrl || (req.url && req.url.toLowerCase().includes(filterUrl));
    const matchesMethod = filterMethod === 'ALL' || req.method === filterMethod;
    return matchesUrl && matchesMethod;
  });

  if (filtered.length === 0) {
    elements.requestList.classList.add('hidden');
    if (elements.emptyState && elements.emptyState.classList) elements.emptyState.classList.remove('hidden');
  } else {
    elements.requestList.classList.remove('hidden');
    if (elements.emptyState && elements.emptyState.classList) elements.emptyState.classList.add('hidden');
  }

  elements.requestList.innerHTML = '';
  const fragment = document.createDocumentFragment();
  filtered.forEach(req => {
    fragment.appendChild(createRowElement(req));
  });
  elements.requestList.appendChild(fragment);

  if (elements.captureCount) {
    elements.captureCount.textContent = `Captured: ${state.requests.length} / ${state.maxRequests}`;
  }
  updateSelectionUI();
}

function setActiveRequest(id) {
  state.activeRequestId = id;
  if (elements.detailPanel) {
    elements.detailPanel.classList.remove('hidden');
  }
  if (elements.requestList) {
    elements.requestList.querySelectorAll('.request-row').forEach(row => {
      row.classList.toggle('active', row.dataset.id === id);
    });
  }
  updateDetailView();
}

function updateDetailView() {
  if (!state.activeRequestId) return;
  const req = state.requests.find(r => r.id === state.activeRequestId);
  if (!req) return;

  if (elements.detailBanner) {
    if (state.activeTab === 'response') {
      if (req.bodyEvicted) {
        elements.detailBanner.textContent = '⚠️ Response body was evicted from RAM to preserve performance. Full headers and cURL command remain intact.';
        elements.detailBanner.className = 'detail-banner warning';
        elements.detailBanner.classList.remove('hidden');
      } else if (req.bodyTruncated) {
        elements.detailBanner.textContent = `ℹ️ Large response payload (> 500KB) was truncated for preview. Total size: ${formatBytes(req.size || (req.responseBody ? req.responseBody.length : 0))}.`;
        elements.detailBanner.className = 'detail-banner info';
        elements.detailBanner.classList.remove('hidden');
      } else {
        elements.detailBanner.classList.add('hidden');
      }
    } else {
      elements.detailBanner.classList.add('hidden');
    }
  }

  let content = '';
  switch (state.activeTab) {
    case 'curl':
      content = req.curl;
      break;
    case 'response':
      const body = req.responseBody || '[No Response Body]';
      if (req.bodyEvicted) {
        content = body;
      } else if (body.length > MAX_JSON_PRETTY_SIZE) {
        content = `[Notice: Payload is ${formatBytes(body.length)}. Formatted JSON indentation skipped to prevent UI freeze.]\n\n` + body;
      } else {
        try {
          const parsed = JSON.parse(body);
          content = JSON.stringify(parsed, null, 2);
        } catch (e) {
          content = body;
        }
      }
      break;
    case 'headers':
      content = '--- Request Headers ---\n' + 
                (req.requestHeaders || []).map(h => `${h.name}: ${h.value}`).join('\n') +
                '\n\n--- Response Headers ---\n' +
                (req.responseHeaders || []).map(h => `${h.name}: ${h.value}`).join('\n');
      break;
  }
  if (elements.detailView) {
    elements.detailView.textContent = content;
  }
}

function toggleSelection(id, selected) {
  if (selected) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  
  updateSelectionUI();
}

function updateSelectionUI() {
  if (!elements || !elements.selectedCount) return;
  const count = state.selectedIds.size;
  elements.selectedCount.textContent = count;
  if (elements.exportBtn) elements.exportBtn.disabled = count === 0;
  
  if (typeof document === 'undefined') return;
  const visibleCheckboxes = document.querySelectorAll('.row-checkbox');
  const allChecked = visibleCheckboxes.length > 0 && Array.from(visibleCheckboxes).every(cb => cb.checked);
  const someChecked = Array.from(visibleCheckboxes).some(cb => cb.checked);
  
  if (elements.selectAllCheck) {
    elements.selectAllCheck.checked = allChecked;
    elements.selectAllCheck.indeterminate = someChecked && !allChecked;
  }
}

// --- Network Listener & Ingestion ---
function captureRequest(entry) {
  const size = (entry.response && entry.response.content && entry.response.content.size) || 0;
  const mimeType = (entry.response && entry.response.content && entry.response.content.mimeType) || '';

  // Edge Case: Fast-path for binary content - immediately bypass body retention without calling .getContent()
  if (isBinaryContentType(mimeType)) {
    const requestData = {
      id: generateId(),
      timestamp: new Date().toISOString(),
      method: entry.request.method,
      url: entry.request.url,
      status: entry.response.status,
      statusText: entry.response.statusText,
      requestHeaders: entry.request.headers || [],
      requestCookies: entry.request.cookies || [],
      requestBody: entry.request.postData,
      responseHeaders: entry.response.headers || [],
      responseBody: `[Binary content - ${formatBytes(size)}]`,
      responseEncoding: '',
      mimeType: mimeType,
      size: size,
      time: entry.time,
      isBinary: true,
      bodyEvicted: false,
      bodyTruncated: false
    };

    requestData.curl = toCurl(requestData);
    const evictedItem = addRequestToBuffer(requestData);
    scheduleRenderRequest(requestData, evictedItem);
    return requestData;
  }

  // Text/JSON/API responses: call getContent
  let capturedRequest = null;
  entry.getContent((body, encoding) => {
    let finalBody = body;
    let bodyTruncated = false;

    const actualSize = size || (body ? body.length : 0);
    if (actualSize > MAX_PREVIEW_BODY_SIZE || (body && body.length > MAX_PREVIEW_BODY_SIZE)) {
      const truncated = body ? (' ' + body.substring(0, MAX_PREVIEW_BODY_SIZE)).slice(1) : '';
      finalBody = truncated + `\n\n[Truncated at 500KB for preview. Total size: ${formatBytes(actualSize)}]`;
      bodyTruncated = true;
    } else if (!body && entry.response.status !== 204) {
      finalBody = '[Empty response]';
    } else if (entry.response.status === 204) {
      finalBody = '[204 No Content]';
    }

    const requestData = {
      id: generateId(),
      timestamp: new Date().toISOString(),
      method: entry.request.method,
      url: entry.request.url,
      status: entry.response.status,
      statusText: entry.response.statusText,
      requestHeaders: entry.request.headers || [],
      requestCookies: entry.request.cookies || [],
      requestBody: entry.request.postData,
      responseHeaders: entry.response.headers || [],
      responseBody: finalBody,
      responseEncoding: encoding,
      mimeType: mimeType,
      size: size,
      time: entry.time,
      isBinary: false,
      bodyEvicted: false,
      bodyTruncated: bodyTruncated
    };

    requestData.curl = toCurl(requestData);
    const evictedItem = addRequestToBuffer(requestData);
    trackAndEvictBody(requestData.id);
    scheduleRenderRequest(requestData, evictedItem);
    capturedRequest = requestData;
  });

  return capturedRequest;
}

// --- Event Handlers ---
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Event Delegation for request list (click row to activate, change checkbox to toggle selection)
  if (elements.requestList) {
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

  if (elements.preserveLogCheck) {
    elements.preserveLogCheck.addEventListener('change', (e) => {
      state.preserveLog = e.target.checked;
    });
  }

  elements.recordBtn.addEventListener('click', () => {
  state.status = 'recording';
  state.startTime = new Date();
  updateRecordingUI();
});

elements.stopBtn.addEventListener('click', async () => {
  state.status = 'idle';
  updateRecordingUI();
  // Auto-save session current state on stop
  if (state.requests.length > 0) {
    await saveSessionToHistory(state.requests);
  }
});

elements.clearBtn.addEventListener('click', () => {
  if (state.requests.length > 0 && confirm('Clear current session?')) {
    pendingRenderQueue = [];
    isFrameScheduled = false;
    bodyLruQueue.length = 0;
    state.requests = [];
    state.selectedIds.clear();
    state.activeRequestId = null;
    elements.detailPanel.classList.add('hidden');
    renderRequestList();
  }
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

elements.historySearch.addEventListener('input', () => {
  renderHistory();
});

elements.clearHistory.addEventListener('click', async () => {
  if (confirm('Delete all history sessions?')) {
    state.history = [];
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        await chrome.storage.local.set({ sessions: [] });
      } catch (e) {
        console.error("Storage clear failed:", e);
        showToast("Failed to clear history", "warning");
      }
    }
    renderHistory();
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
  const visibleRows = document.querySelectorAll('.request-row');
  visibleRows.forEach(row => {
    const id = row.dataset.id;
    const cb = row.querySelector('.row-checkbox');
    if (cb) {
      cb.checked = checked;
      if (checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
    }
  });
  updateSelectionUI();
  // Visual update for rows
  visibleRows.forEach(row => {
    row.classList.toggle('selected', checked);
  });
});

elements.tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    elements.tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeTab = btn.dataset.tab;
    updateDetailView();
  });
});

elements.closeDetail.addEventListener('click', () => {
  state.activeRequestId = null;
  elements.detailPanel.classList.add('hidden');
  document.querySelectorAll('.request-row').forEach(row => row.classList.remove('active'));
});

elements.copyBtn.addEventListener('click', () => {
  const text = elements.detailView.textContent;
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

if (typeof chrome !== 'undefined' && chrome.devtools && chrome.devtools.network) {
  chrome.devtools.network.onRequestFinished.addListener((entry) => {
    if (state.status !== 'recording') return;
    if (!isXhrOrFetch(entry)) return;
    captureRequest(entry);
  });

  chrome.devtools.network.onNavigated.addListener((url) => {
    if (!state.preserveLog && state.status === 'recording') {
      pendingRenderQueue = [];
      isFrameScheduled = false;
      bodyLruQueue.length = 0;
      state.requests = [];
      state.selectedIds.clear();
      state.activeRequestId = null;
      if (elements.detailPanel) {
        elements.detailPanel.classList.add('hidden');
      }
      renderRequestList();
    }
  });
}

// --- Keyboard Shortcuts ---
window.addEventListener('keydown', (e) => {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const modifier = isMac ? e.metaKey : e.ctrlKey;

  if (modifier && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    state.status = 'recording';
    updateRecordingUI();
  } else if (modifier && e.key.toLowerCase() === 's') {
    e.preventDefault();
    state.status = 'idle';
    updateRecordingUI();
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

// Initialize
updateRecordingUI();
renderRequestList();
loadHistory();

console.log("cURL Saver UI initialized");
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    state,
    elements,
    addRequestToBuffer,
    trackAndEvictBody,
    bodyLruQueue,
    MAX_PREVIEW_BODY_SIZE,
    MAX_BODY_CACHE_COUNT,
    MAX_HISTORY_SESSIONS,
    isBinaryContentType,
    captureRequest,
    scheduleRenderRequest,
    flushRenderQueue,
    createRowElement,
    escapeHtml,
    renderRequestList,
    setActiveRequest,
    updateDetailView,
    toggleSelection,
    updateSelectionUI,
    toCurl,
    formatBytes,
    formatTime,
    formatTimestamp,
    saveSessionToHistory,
    loadHistory,
    renderHistory,
    deleteSession,
    restoreSession,
    showToast,
    MAX_JSON_PRETTY_SIZE,
    exportSelectedRequests,
    downloadBlob,
    formatRequestFile,
    generateFileName,
    generateSessionInfo,
    cleanUrlPath,
    updateProgress,
    get pendingRenderQueue() { return pendingRenderQueue; },
    get isFrameScheduled() { return isFrameScheduled; },
    resetRenderQueue: () => { pendingRenderQueue = []; isFrameScheduled = false; },
    resetBodyLru: () => { bodyLruQueue.length = 0; }
  };
}

