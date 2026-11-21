# Phase 05: Async JSON & Export Smoothness

## Objective
Prevent main-thread freezing and UI dropped frames during JSON detail rendering and zip archive export, sanitize toast notifications against XSS, ensure safe Blob URL reclamation, and optimize extension asset footprint.

## Scope
- Implement safe JSON formatting with size threshold checks (avoiding synchronous `JSON.parse` / `JSON.stringify` on payloads > 300KB).
- Introduce micro-yielding (`await new Promise(r => setTimeout(r, 0))`) during multi-item ZIP compilation to keep progress bars animating smoothly.
- Increase `URL.revokeObjectURL` timeout from 100ms to 60,000ms (or revoke on next export) to prevent corrupted downloads on slow disks.
- Sanitize `showToast` using `textContent` instead of raw `innerHTML` concatenation to eliminate XSS risks.
- Optimize icon asset file sizes in `icons/` from ~1MB down to < 30KB.

## Requirements
1. **Safe JSON Formatting:**
   In `updateDetailView`:
   - If payload size is > 300KB, display the raw body string and an advisory tag: `[Previewing Raw Text. Formatted view skipped for performance on large payload (>300KB)]`.
   - Only execute `JSON.parse` and formatted `JSON.stringify(..., null, 2)` if payload is under 300KB.
2. **Export Micro-Yielding:**
   In `exportSelectedRequests`:
   - During the zip file assembly loop, yield execution to the browser event loop every 5 items using `await new Promise(r => setTimeout(r, 0))` to allow the progress bar and status text to repaint.
3. **Safe Blob Revocation:**
   In `downloadBlob`:
   - Extend `URL.revokeObjectURL(url)` lifespan to 60 seconds (or attach to an unload event) so that Chrome has sufficient time to complete file streaming.
4. **Toast XSS Sanitization:**
   Refactor `showToast(message, type)` to create DOM text nodes or assign `textContent` for the user message.
5. **Asset Optimization:**
   Replace the bloated 312KB icon files with properly sized and compressed PNG icons for 16px, 48px, and 128px.

## HOW to Implement
1. **Refactor `updateDetailView` in `panel/panel.js`:**
   ```javascript
   case 'response':
     const body = req.responseBody || '[No Response Body]';
     if (body.length > 300 * 1024) {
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
   ```
2. **Update `exportSelectedRequests` with Micro-Yielding:**
   ```javascript
   for (let i = 0; i < total; i++) {
     const req = selected[i];
     const fileName = generateFileName(req);
     const content = formatRequestFile(req);
     zip.file(fileName, content);
     
     if (i % 5 === 0) {
       const progress = 10 + Math.floor((i / total) * 70);
       updateProgress(progress, `Processing ${i + 1}/${total}...`);
       await new Promise(resolve => setTimeout(resolve, 0)); // Yield to main thread
     }
   }
   ```
3. **Fix `downloadBlob` Revocation:**
   ```javascript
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
   ```
4. **Sanitize `showToast`:**
   ```javascript
   function showToast(message, type = 'info') {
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
   ```

## Files to Create/Modify
- `panel/panel.js`: Implement safe JSON rendering threshold, export micro-yielding, safe blob revocation, and sanitized toast creation.
- `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png`: Resize and compress icon assets.
- `tests/test-phase-05-json-export.js`: Unit test verifying JSON format threshold handling, toast XSS sanitization, and export yielding simulation.

## Dependencies
- Phase 01 through Phase 04.

## Constraints
- JSZip compression level and output archive format must remain 100% compatible with standard unzip utilities.

## Acceptance Criteria
- [x] Payloads > 300KB render immediately without freezing the UI thread.
- [x] Exporting 200 selected items keeps the progress bar animating continuously without UI lockup.
- [x] Toast notification containing `<img src=x onerror=alert(1)>` renders safely as plain text without executing code.
- [x] Icons folder total size is reduced by > 90%.

## Comprehensive File-Based Test (`tests/test-phase-05-json-export.js`)
A Node.js test script that:
1. Tests JSON pretty-printing threshold: validates that a small JSON payload (< 300KB) is formatted with indentation, while a large JSON payload (> 300KB) bypasses `JSON.stringify(..., null, 2)` and includes the performance warning.
2. Tests toast message sanitization: simulates creating a toast with HTML/script characters and asserts that no raw HTML tags are present in the DOM hierarchy.
3. Tests micro-yielding export loop: simulates processing 50 items and asserts that `updateProgress` callbacks fire incrementally.
4. Verifies generated session file summary and naming conventions.
