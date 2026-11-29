# Inventory Manager 2.1.1 — optional AI providers

This separate release candidate starts from full-access 2.1.0. The original full-access branch, installed programs, installers, inventory/database schema and Limited Access edition are unchanged.

## Customer controls

Open Settings → AI provider. Choose Local AI or OpenAI API. Local remains the upgrade default. With OpenAI, enter a customer-owned API key and select Save AI provider. The app makes a small billable Responses request to check access, then saves the key in macOS Keychain (Windows Credential Manager on Windows). An empty key field keeps the existing key. No API key is shipped in installers, saved in settings/database backups, or returned by settings_get.

Provider choice survives restart. API mode stops the owned local inference and voice processes and does not launch the large models. Switching back restarts the bundled local model in the background. It never silently falls back between cloud and local processing. AI on/off remains available.

OpenAI mode requires internet and available API credits. Customer accounts and subscription-linked credits must be activated separately on OpenAI's website. This app does not purchase credits or enable automatic recharge.

## Scope and data

Both modes use the same validated inventory planner and application response engine. The planner has an enumerated schema, no SQL/OS/web/write tools, and cannot return arbitrary prose as a user answer. Database totals, quantities, CR contents, cost and profit are calculated by the application from an approved fresh read-only snapshot. Requests to change inventory receive manual workflow instructions. Friendly greetings and application guidance are allowed; unrelated requests such as weather receive an inventory-scope response. Context and references remain session-local and reset on provider changes.

Only the planning prompt, current question and bounded recent conversation/context are sent to the Responses API, with store=false. This context can contain product names, codes, CR references and brief previous answers. The complete database and its connection token are never uploaded to OpenAI. Voice mode additionally sends microphone audio and application-approved reply text to OpenAI. OpenAI's service retention policies still apply; store=false is not a guarantee of zero retention.

## Voice

OpenAI voice uses WebRTC with semantic end-of-turn detection, echo cancellation and noise suppression. Speech does not trigger a free-form automatic answer: each transcript goes through the same approved inventory assistant first. Audio generation receives only the resulting brief approved reply in an out-of-band response, with no previous user-audio context. Speech-start cancels generated output, clears buffered playback and invalidates a pending reply. End Conversation/navigation/AI-off/provider change/unmount close the microphone, audio and peer connection. Sessions are capped at 15 minutes; start another conversation to continue. The voice is disclosed as AI-generated.

Current API models: gpt-6.1-terra with reasoning disabled for structured planning; gpt-realtime-2.1-mini with marin voice; gpt-live-transcribe for input transcripts. Model availability, Arabic speech quality and account permissions need live evaluation. No claim of equivalence to the ChatGPT application's voice quality is made.

For a restricted project key, enable Responses creation and Realtime call/session access, including transcription/model access required by the chosen models. Other tools such as Files, Agents, vector stores, fine-tuning and web search are unused. The exact permission labels should be confirmed in the customer's current dashboard.

## Validation and release limits

Local native tests cover the existing read-only conversation engine, English/Arabic context, empty inventory, scoped refusals, quantities and business rules. New tests cover structured-output validation, refusal/incomplete/error handling, persistent provider preferences without plaintext keys, voice routing, duplicate turns, stale replies, barge-in, microphone cleanup and session limits. Browser integration uses a fake API key and simulated backend, not paid OpenAI access.

Live authenticated OpenAI chat/voice, Arabic/English microphones and speakers on a physical Mac, and the customer's own account credits remain untested until a funded key is entered locally. Native Intel Mac packaging and installed launch evidence must be reported separately. Do not label this release fully verified for customer deployment until those checks pass.

### Candidate verification, 2026-11-29

Runtime source: `6d6e4170326e27cb53a1a0585bdcc1dbab42bfcc`.
Native Intel Mac build: https://github.com/mhddd171171-byte/Inventory/actions/runs/46292735096 (successful).

- Windows native backend: 83 passed, 2 optional hardware/model tests ignored.
- Intel Mac native backend: 83 passed, 5 optional tests ignored in the default run; the two credential-storage tests were then explicitly run in an isolated unlocked keychain and passed.
- Frontend unit tests: 33 passed on Windows and Mac.
- Browser integration: 31 checks passed on Windows with a simulated IPC backend, including local voice sequencing, provider selection/restart, masked/cleared key entry, themes and existing business workflows. No real OpenAI key was used.
- Mounted DMG: signature, Intel executable architecture, 17 bundled model-file checksums and offline voice-worker initialization passed.
- Installed Intel Mac app: automatic local-AI ready in 18.39 seconds on the runner; normal exit and owned-helper cleanup passed; the existing local fixture database remained byte-identical.
- A second installed launch with a saved OpenAI provider and no API key remained running without spawning llama-server or the local voice worker; provider preference and fixture database were preserved.

The native runner and simulated browser checks do not establish live OpenAI compatibility, real microphone/speaker performance, or behavior on the customer's physical Mac. Those remain acceptance-test requirements. No stock schema/calculation, Gateway or Turso implementation changed relative to full-access 2.1.0. Original installed Windows/full-access and Limited Access editions were not replaced.

Official references consulted on 2026-11-29:
- https://developers.openai.com/api/docs/guides/structured-outputs
- https://developers.openai.com/api/docs/models/gpt-6.1-terra
- https://developers.openai.com/api/docs/guides/voice-webrtc?api=realtime
- https://developers.openai.com/api/reference/resources/realtime/subresources/calls/methods/create
- https://developers.openai.com/api/docs/guides/realtime-vad
- https://developers.openai.com/api/docs/guides/realtime-transcription
