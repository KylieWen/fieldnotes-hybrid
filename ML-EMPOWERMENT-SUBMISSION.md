# FieldNotes Hybrid — ML Empowerment Build Challenge 4.0 Submission Draft

## Project title
FieldNotes Hybrid — Offline-first AI notes with explicit cloud consent

## Short description
FieldNotes Hybrid turns private field and meeting notes into source-grounded summaries, decisions, and action items. It works offline by default, keeps notes in the current browser, and requires explicit per-note consent before any cloud route can be used.

## Problem statement
Students, researchers, volunteers, and field workers often capture important notes on unstable networks or in shared computing environments. Conventional cloud note assistants can expose sensitive material, require accounts, and stop working when connectivity drops. People need a note assistant that is useful offline and makes any cloud processing visible, optional, and revocable.

## Solution overview
FieldNotes Hybrid is a self-contained web application with three layers:

1. A local workspace for creating, editing, persisting, and exporting notes.
2. An on-device analysis path that uses Chrome's built-in LanguageModel Prompt API when it is genuinely available, with a deterministic extractive fallback for unsupported devices.
3. a fail-closed hybrid routing policy that requires per-note consent, a configured adapter, and redaction before cloud processing can occur.

The default cloud adapter is a clearly labeled local mock. No request is sent. The project also includes the official Firebase AI Logic modular SDK, Firebase App Check initialization, and a real adapter boundary, but the adapter remains inactive until a user supplies and reviews their own configuration.

## Key features
- Offline-first application shell with service-worker caching.
- Source-grounded briefing, decisions, and action-item extraction.
- Progressive rendering and cancellation.
- Per-note cloud consent with revocation.
- Heuristic redaction for common emails, phone numbers, URLs, IPv4 addresses, labeled secrets, known key formats, and Luhn-valid card numbers.
- Capability status that distinguishes `available`, `downloadable`, `downloading`, unsupported, insecure, and failed states.
- Deterministic local fallback when browser AI is unavailable.
- Local persistence, export, responsive mobile layout, and accessible dialogs.
- Dependency-free Node test suite and HTTP smoke tests.

## Technologies used
- Vanilla JavaScript, HTML, and CSS
- Node.js built-in test runner and HTTP server
- Service Worker API and localStorage
- Chrome LanguageModel Prompt API boundary
- Firebase AI Logic 13.4.0 modular SDK and Firebase App Check, bundled locally under Apache-2.0
- Playwright/Chrome DevTools Protocol for the optional browser smoke test

## Target users
- Students and researchers handling private notes
- Field volunteers and community workers with intermittent connectivity
- Privacy-conscious users who want explicit control over cloud processing
- Developers learning how to design hybrid on-device/cloud AI applications

## Demo and repository
- Public repository: https://github.com/KylieWen/fieldnotes-hybrid
- Live demo: https://kyliewen.github.io/fieldnotes-hybrid/
- English demo video: `media/fieldnotes-hybrid-demo-english.mp4`
- Desktop screenshot: `evidence/fieldnotes-desktop.png`
- Mobile screenshot: `evidence/fieldnotes-mobile.png`
- Demo contact sheet: `evidence/fieldnotes-demo-contact-sheet.png`

## Verified evidence
- 47/47 unit tests passed.
- HTTP smoke passed across 17 shell assets.
- Real Chrome browser smoke passed for local generation, persistence, consent/redaction gates, cloud-mock routing, offline reload/analysis, mobile overflow, external requests, and runtime exceptions.
- Mobile viewport: 390px; no horizontal overflow.
- External requests during browser smoke: 0.
- Runtime exceptions during browser smoke: 0.
- Demo video: 35.0 seconds, 1280×720, H.264/AAC, full decode passed.
- Project license: MIT. Bundled Firebase SDK remains Apache-2.0 with third-party notices.

## Honest limitations
- The tested Chrome profile reported Gemini Nano as `downloadable`, not `available`; the project did not start a model download.
- Real Chrome on-device streaming still requires a compatible profile, hardware, storage, and secure context.
- Real Firebase AI Logic requests still require user-supplied configuration, an App Check reCAPTCHA v3 site key or registered debug token, CSP review, billing/quota review, and a real consented request test.
- Heuristic redaction is not a guarantee that all sensitive information is detected.
- localStorage is not encrypted; users should avoid shared devices for sensitive material and export important notes.
- The deterministic fallback is extractive rather than generative and may miss implicit actions.

## Why this project fits ML Empowerment
FieldNotes Hybrid applies AI to a real-world privacy and connectivity problem while keeping the core experience accessible to beginners. It includes a working prototype, clear documentation, reproducible tests, and an honest account of which integrations are verified and which remain environment-dependent.
