# Implementation Plan: cURL & Response Saver Performance & Stability Optimization

## Overview
This plan outlines the architecture, implementation steps, and verification strategies to resolve the critical memory leak and DOM thrashing bottlenecks, as well as storage quota and main-thread blocking warnings identified during the performance audit. The project is a vanilla JavaScript Chrome DevTools extension (Manifest V3) with zero external compilation requirements.

## Architecture Decisions & Best Practices
1. **Zero External Build Step:** Preserve the vanilla JavaScript architecture so that the extension remains directly loadable via Chrome's "Load unpacked" without Node/npm build dependencies.
2. **Deterministic Memory Cap:** Use a FIFO Ring Buffer capped at 300 requests in `state.requests` to bound RAM consumption and prevent DevTools tab crashes.
3. **Decoupled Render Pipeline:** Separate network ingestion from DOM manipulation. Ingested requests are pushed to a buffer and flushed via `requestAnimationFrame` at 60fps.
4. **Incremental DOM Rendering & Event Delegation:** Append only newly arrived row elements to `#request-list` instead of executing destructive `innerHTML = ''` resets. Event listeners are hoisted to a single listener on `#request-list`.
5. **Bounded Payload & Storage:** Enforce a 500KB cap for in-memory response previews, add `unlimitedStorage` permission to `manifest.json`, and strip redundant headers/cookies when archiving sessions.
6. **Main-Thread Protection:** Guard `JSON.parse` and `JSON.stringify` with payload threshold checks and introduce micro-yielding during zip generation.

## Implementation Phases

| Phase | Title | Primary Target | Output Files |
|---|---|---|---|
| **Phase 01** | Memory Management & Ring Buffer | Critical 1 (RAM bloat / DevTools crash) | `plans/phase-01-memory-management-and-ring-buffer.md`, `tests/test-phase-01-ring-buffer.js` |
| **Phase 02** | Incremental Rendering & RAF Batching | Critical 2 (DOM thrashing / UI freeze) | `plans/phase-02-incremental-rendering-and-raf-batching.md`, `tests/test-phase-02-rendering.js` |
| **Phase 03** | Response Body LRU & Truncation | Warning 1 (Eager body memory waste) | `plans/phase-03-response-body-lru-and-truncation.md`, `tests/test-phase-03-body-lru.js` |
| **Phase 04** | Storage Quota & Session Compaction | Warning 2 (Storage quota overflow) | `plans/phase-04-storage-quota-and-session-compaction.md`, `tests/test-phase-04-storage.js` |
| **Phase 05** | Async JSON & Export Smoothness | Warning 3 (Main-thread blocking & polish) | `plans/phase-05-async-json-and-export-smoothness.md`, `tests/test-phase-05-json-export.js` |

## Progress Tracking
- [x] Phase 01: Memory Management & Ring Buffer
- [x] Phase 02: Incremental Rendering & RAF Batching
- [x] Phase 03: Response Body LRU & Truncation
- [x] Phase 04: Storage Quota & Session Compaction
- [x] Phase 05: Async JSON & Export Smoothness
