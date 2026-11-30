# FieldNotes Hybrid

A self-contained #BuildHybridAI 2026 prototype for private, offline-first field and meeting notes. It creates a source-grounded summary, decisions, and action items with progressive output. No package installation, account, API key, model download, or network connection is needed for the default experience.

## Run locally

Requires Node.js 20 or newer. From this directory:

```bash
npm start
```

Open **http://127.0.0.1:4173**. Stop the server with `Ctrl+C`.

No `npm install` is required; the project has no dependencies. Use localhost or HTTPS when testing Chrome's built-in AI because browser secure-context rules apply.

## Test

```bash
npm test
npm run smoke
```

- `npm test` runs Node's built-in test runner across routing, redaction, deterministic fallback, Nano API shape, Firebase adapter contract/mock, persistence, action extraction, and service-worker assets.
- `npm run smoke` starts an ephemeral local HTTP server, checks every cached shell asset, and verifies security headers, HEAD requests, traversal protection, and 404 behavior.
- `npm run smoke:browser` optionally drives an installed Chrome/Edge through the local DevTools protocol. Start `npm start` first. It checks local generation, persistence, consent/redaction gates, cloud-mock routing, offline reload/analysis, mobile overflow, external requests, and runtime exceptions. Set `CHROME_PATH` if the browser is not in a standard location.

For a direct test command without npm:

```bash
node --test
node scripts/smoke.mjs
```

## Demo video

`media/fieldnotes-hybrid-demo-english.mp4` is a 35-second, 1280×720 H.264/AAC submission cut with English title cards and captions. It shows local briefing generation, capability status, cloud-consent gating, action items, and offline analysis. The underlying capture is the real local app, with no external requests and no runtime exceptions. The original silent 27.8-second cut remains as `media/fieldnotes-hybrid-demo.mp4`.

## Privacy and routing

- **Default:** on-device. `localStorage` stores notes in the current browser profile; the service worker caches the application shell for offline reloads.
- **Auto local engine:** uses the official Chrome `LanguageModel` Prompt API only when `LanguageModel.availability()` reports `available`. It never starts a model download. `downloadable`, `downloading`, unsupported, insecure, or failed states use the deterministic extractive fallback.
- **Extractive fallback:** ranks source sentences and applies deterministic rules for checkboxes, TODO lines, commitments, owners, and dates. It is not a generative model and may miss implicit actions.
- **Cloud demo:** the default cloud adapter is a deterministic local mock. Consent is still required to exercise the route, but no request is sent.
- **Firebase AI Logic:** the real adapter initializes Firebase App Check before calling the official modular `firebase/app`, `firebase/app-check`, and `firebase/ai` APIs, then uses `GoogleAIBackend`, `getGenerativeModel`, and `generateContentStream`. It supports a reCAPTCHA v3 site key or a locally supplied debug token and remains inactive with the supplied placeholders.
- **Fail closed:** cloud routing requires per-note consent, a configured adapter, and redaction. Missing any condition keeps processing local. Consent can be revoked.
- **Redaction:** heuristic protection for common emails, phone numbers, URLs, IPv4 addresses, labeled secrets, known key formats, and Luhn-valid card numbers. It is not a guarantee that all PII is detected; review sensitive notes before enabling cloud.

`localStorage` is not encrypted. Use a private browser profile, export important notes, and avoid shared devices for sensitive material.

## Honest integration checklist

### Chrome Gemini Nano

- [ ] Use a Chrome version/profile that exposes the current global `LanguageModel` Prompt API.
- [ ] Meet Chrome's documented OS, hardware, storage, and secure-context requirements. Unsupported hardware is not emulated.
- [ ] Make Gemini Nano available through Chrome's own model/settings workflow. This prototype does not download or install models.
- [ ] Confirm `LanguageModel.availability()` reports `available`; test `create`, `promptStreaming`, cancellation, and session cleanup on the target device.
- [ ] Treat `downloadable` and `downloading` as not ready. Auto mode remains fully functional through the local extractive engine.

### Firebase AI Logic

- [ ] Create/use a Firebase project and web app; enable the Gemini API through Firebase AI Logic and choose a supported model.
- [ ] Supply the web configuration in `src/config.js`: `apiKey`, `authDomain`, `projectId`, `appId`, `model`, and either `appCheckSiteKey` or `appCheckDebugToken`; change `cloudAdapter` from `mock` to `firebase`.
- [x] The official Firebase JavaScript SDK 13.4.0 modular `firebase/app`, `firebase/app-check`, and `firebase/ai` exports are bundled locally in `vendor/firebase-ai-logic.js`; no CDN is fetched at runtime. Verify the bundle hash/license notice and rebuild it when updating the SDK.
- [ ] Restrict the web API key and configure appropriate Firebase/App Check controls. Never put service-account credentials or privileged secrets in client code.
- [ ] Review the development server's `connect-src 'self'` CSP. A real cloud integration must explicitly allow only the documented Firebase/Google AI endpoints required by the chosen backend; this secure default blocks outbound connections.
- [ ] Review billing, quotas, data handling, retention, and organizational policy before enabling real requests.
- [ ] Re-test consent, revocation, redaction, network failure, malformed responses, offline behavior, and the local fallback using a real account.

The included Firebase adapter targets the **Google AI backend** via `GoogleAIBackend`. Vertex AI configuration is not implemented or claimed.

## Files

- `index.html`, `styles.css`: responsive vanilla UI and accessible dialogs/controls.
- `src/app.js`: note workspace, autosave, progressive rendering, consent, export, and capability status.
- `src/local-engine.js`, `src/capabilities.js`: Chrome Nano boundary and deterministic fallback.
- `src/cloud-adapter.js`, `src/config.js`: mock/real Firebase adapter boundary and safe placeholders.
- `vendor/firebase-ai-logic.js`: locally bundled official Firebase 13.4.0 modular SDK, with Apache-2.0 license and third-party notice.
- `src/routing.js`, `src/redaction.js`: fail-closed policy and outbound redaction.
- `src/actions.js`, `src/prompts.js`: extraction, result contract, and prompt-injection boundaries.
- `src/persistence.js`: versioned `localStorage` schema and recovery.
- `sw.js`, `manifest.webmanifest`: offline shell and install metadata.
- `tests/`, `scripts/`: dependency-free tests, static server, and HTTP smoke test.

When adding a shell asset, update `APP_SHELL` in `sw.js` and bump `CACHE_NAME`.

## License

FieldNotes Hybrid is MIT licensed; see [LICENSE](LICENSE). The bundled Firebase SDK remains Apache-2.0; see [vendor/THIRD_PARTY_NOTICES.txt](vendor/THIRD_PARTY_NOTICES.txt) and [vendor/APACHE-2.0.txt](vendor/APACHE-2.0.txt).

## Official API references

- Chrome Prompt API: https://developer.chrome.com/docs/ai/prompt-api
- Chrome built-in AI availability: https://developer.chrome.com/docs/ai/get-started
- Firebase AI Logic text generation: https://firebase.google.com/docs/ai-logic/generate-text
- Firebase AI Logic hybrid web guide: https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
- Firebase AI Logic JavaScript reference: https://firebase.google.com/docs/reference/js/ai
