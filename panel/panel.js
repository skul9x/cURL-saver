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
  filter: {
    url: '',
    method: 'ALL'
  },
  history: [],         // Sessions loaded from storage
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

function formatRequestFile(req) {
  let responseBody = req.responseBody;
  try {
    if (responseBody) {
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
      
      const progress = 10 + Math.floor((i / total) * 70);
      if (i % 5 === 0) updateProgress(progress, `Processing ${i + 1}/${total}...`);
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

async function saveSessionToHistory(sessionData) {
  if (sessionData.length === 0) return;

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
        url: r.url,
        status: r.status,
        timestamp: r.timestamp,
        curl: r.curl,
        size: r.size,
        responseHeaders: r.responseHeaders,
        requestHeaders: r.requestHeaders
        // Note: responseBody is excluded to save chrome.storage space
      }))
    };

    sessions.unshift(session);
    if (sessions.length > 50) sessions.length = 50;
    
    await chrome.storage.local.set({ sessions });
    state.history = sessions;
  } catch (e) {
    console.error("Failed to save history:", e);
  }
}

async function loadHistory() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      const { sessions = [] } = await chrome.storage.local.get('sessions');
      state.history = sessions;
      renderHistory();
    }
  } catch (e) {
    console.error("Failed to load history:", e);
  }
}

function renderHistory() {
  const searchTerm = elements.historySearch.value.toLowerCase();
  const filtered = state.history.filter(s => 
    s.requests.some(r => r.url.toLowerCase().includes(searchTerm)) ||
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
        <div class="history-item-url">${session.requests[0]?.url.substring(0, 80) || 'Empty Session'}...</div>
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
  if (typeof chrome !== 'undefined' && chrome.storage) {
    await chrome.storage.local.set({ sessions: state.history });
  }
  renderHistory();
}

function restoreSession(session) {
  state.requests = session.requests;
  state.selectedIds = new Set(state.requests.map(r => r.id));
  state.status = 'idle';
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

function renderRequestList() {
  const filtered = state.requests.filter(req => {
    const matchesUrl = req.url.toLowerCase().includes(state.filter.url.toLowerCase());
    const matchesMethod = state.filter.method === 'ALL' || req.method === state.filter.method;
    return matchesUrl && matchesMethod;
  });

  if (filtered.length === 0) {
    elements.requestList.classList.add('hidden');
    elements.emptyState.classList.remove('hidden');
  } else {
    elements.requestList.classList.remove('hidden');
    elements.emptyState.classList.add('hidden');
  }

  elements.requestList.innerHTML = '';
  filtered.forEach(req => {
    const row = document.createElement('div');
    row.className = `request-row ${req.id === state.activeRequestId ? 'active' : ''} ${state.selectedIds.has(req.id) ? 'selected' : ''}`;
    row.dataset.id = req.id;

    const statusClass = req.status >= 500 ? 'status-error' : (req.status >= 400 ? 'status-warning' : (req.status >= 200 ? 'status-success' : ''));
    
    row.innerHTML = `
      <div class="col-check">
        <input type="checkbox" ${state.selectedIds.has(req.id) ? 'checked' : ''} class="row-checkbox">
      </div>
      <div class="col-method method-${req.method} method-badge">${req.method}</div>
      <div class="col-url" title="${req.url}">${req.url}</div>
      <div class="col-status ${statusClass}">${req.status || '...'}</div>
      <div class="col-time">${formatTime(req.time)}</div>
      <div class="col-size">${formatBytes(req.size)}</div>
    `;

    // Add new animation if it's recent
    if (new Date() - new Date(req.timestamp) < 1000) {
      row.classList.add('new');
    }

    // Click to select/view
    row.addEventListener('click', (e) => {
      if (e.target.type === 'checkbox') return;
      setActiveRequest(req.id);
    });

    // Checkbox toggle
    row.querySelector('.row-checkbox').addEventListener('change', (e) => {
      toggleSelection(req.id, e.target.checked);
    });

    elements.requestList.appendChild(row);
  });

  elements.captureCount.textContent = `Captured: ${state.requests.length}`;
  updateSelectionUI();
}

function setActiveRequest(id) {
  state.activeRequestId = id;
  elements.detailPanel.classList.remove('hidden');
  document.querySelectorAll('.request-row').forEach(row => {
    row.classList.toggle('active', row.dataset.id === id);
  });
  updateDetailView();
}

function updateDetailView() {
  if (!state.activeRequestId) return;
  const req = state.requests.find(r => r.id === state.activeRequestId);
  if (!req) return;

  let content = '';
  switch (state.activeTab) {
    case 'curl':
      content = req.curl;
      break;
    case 'response':
      try {
        const parsed = JSON.parse(req.responseBody);
        content = JSON.stringify(parsed, null, 2);
      } catch (e) {
        content = req.responseBody || '[No Response Body]';
      }
      break;
    case 'headers':
      content = '--- Request Headers ---\n' + 
                req.requestHeaders.map(h => `${h.name}: ${h.value}`).join('\n') +
                '\n\n--- Response Headers ---\n' +
                req.responseHeaders.map(h => `${h.name}: ${h.value}`).join('\n');
      break;
  }
  elements.detailView.textContent = content;
}

function toggleSelection(id, selected) {
  if (selected) state.selectedIds.add(id);
  else state.selectedIds.delete(id);
  
  updateSelectionUI();
}

function updateSelectionUI() {
  const count = state.selectedIds.size;
  elements.selectedCount.textContent = count;
  elements.exportBtn.disabled = count === 0;
  
  const visibleCheckboxes = document.querySelectorAll('.row-checkbox');
  const allChecked = visibleCheckboxes.length > 0 && Array.from(visibleCheckboxes).every(cb => cb.checked);
  const someChecked = Array.from(visibleCheckboxes).some(cb => cb.checked);
  
  elements.selectAllCheck.checked = allChecked;
  elements.selectAllCheck.indeterminate = someChecked && !allChecked;
}

// --- Event Handlers ---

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
    if (typeof chrome !== 'undefined' && chrome.storage) {
      await chrome.storage.local.set({ sessions: [] });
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

// --- Network Listener ---
function captureRequest(entry) {
  // Edge Case: Check for large responses first to avoid memory issues
  const size = entry.response.content.size || 0;
  const MAX_SIZE = 5 * 1024 * 1024; // 5MB

  entry.getContent((body, encoding) => {
    let finalBody = body;
    let note = '';

    // Edge Case: Binary Content
    const mimeType = entry.response.content.mimeType || '';
    const isBinary = mimeType.startsWith('image/') || 
                     mimeType.startsWith('video/') || 
                     mimeType.startsWith('audio/') || 
                     mimeType === 'application/pdf' ||
                     mimeType === 'application/octet-stream';

    if (isBinary) {
      finalBody = `[Binary content - ${formatBytes(size)}]`;
    } else if (size > MAX_SIZE) {
      // Edge Case: Large Response
      finalBody = (body || '').substring(0, MAX_SIZE) + `\n\n[Truncated at 5MB, original: ${formatBytes(size)}]`;
    } else if (!body && entry.response.status !== 204) {
      // Edge Case: Empty Body (not 204)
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
      requestHeaders: entry.request.headers,
      requestCookies: entry.request.cookies,
      requestBody: entry.request.postData,
      responseHeaders: entry.response.headers,
      responseBody: finalBody,
      responseEncoding: encoding,
      mimeType: mimeType,
      size: size,
      time: entry.time
    };

    requestData.curl = toCurl(requestData);
    state.requests.push(requestData);
    
    // Performance: If list is too big, maybe we should warn or limit?
    // For now just render.
    renderRequestList();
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

