# Phone access

Phone access lets you read and reply to agent conversations from a phone. The desktop app serves a small PWA over [Tailscale](https://tailscale.com), so only devices on your tailnet can reach it, and each phone has to be paired before it can see anything.

## Setup

1. Install Tailscale on the Mac and the phone, and sign both in to the same tailnet.
2. In the Tailscale admin console, turn on MagicDNS and HTTPS certificates.
3. In Agent Center, open **Settings → Phone Access** and turn it on. The card shows the address, `https://<mac>.<tailnet>.ts.net:8443`.
4. Choose **Pair a phone** and scan the QR code with the phone's camera to connect automatically.
5. Add the page to the Home Screen (Share → Add to Home Screen on iOS) to use it as an app.

On macOS, ⌘Q closes the windows but leaves Agent Center running in the menu bar, so phone access keeps working. Turn on **Open at login** in the Project Wheel settings to keep it available after a restart.

## What the phone can do

- List registered projects, and each project's conversations and features.
- Open a conversation or a feature agent's chat, follow the agent's work live, send messages, and stop a turn.
- Answer an agent's questions and permission prompts.
- Start a conversation with any startable agent type.
- Open a feature to check its status, tasks, and agents.
- Open a project's HQ: read its journal entries and pages, edit and save a page, and create one. Charts show a placeholder; analytics, images, deleting pages and PostHog settings stay on the Mac (an approved decision, see `docs/hq.md`).
- Get notifications when a conversation or feature agent's turn finishes or stops with an error, when an agent asks for an approval or has a question, or when a desktop feature notification arrives. Tapping one opens the conversation, feature, or feature agent chat.

Everything else stays on the Mac: files, terminals, Git, project configuration, feature approvals, decisions, and merges, provider accounts, publishing, and handoff and initiative decisions.

## Notifications

On the phone app's Projects screen, choose **Turn on** under notifications. On iPhone this works only in the app added to the Home Screen (iOS 16.4 or later). The Mac sends each notification as a Web Push through the phone's push service (Apple's or Google's). The payload is encrypted for the phone, so the push service only relays it, and push delivery doesn't depend on the tailnet. Phones stay quiet while you're at the Mac: an Agent Center window has focus and the Mac has had input in the last two minutes. Settings shows which paired phones have notifications on. Removing a phone stops its notifications.

## How it works

- **Gateway** (`desktop/phoneGateway/createPhoneGateway`). One HTTP server in the desktop main process on `127.0.0.1:47821`. Agent Center runs `tailscale serve --bg --https=8443` in front of it, which provides the TLS certificate. Turning phone access off removes that serve entry. Port 443 is left alone.
- **Pairing**. The QR code holds a one-time code that expires after ten minutes. Redeeming it creates a device with a random token, which is set as an `HttpOnly; Secure; SameSite=Strict` cookie. The device store (`phone-devices.json` in the global settings root) keeps only the token's SHA-256. Settings lists paired phones, and **Remove** revokes one.
- **Requests**. Every `/gateway/*` and `/p/<project>/*` request needs a valid device cookie. Requests that change something must also be same-origin (`Sec-Fetch-Site`, or `Origin` when that header is missing). Project API requests must match the allowlist in `src/modules/phoneAccess/core/phoneApiAccess`, which denies everything else. The gateway drops the cookie, `Origin`, `Referer`, forwarded headers and the provider-scope header before forwarding, and it never adds the desktop host token. Approvals for a conversation running a handoff therefore still need the Mac (`assertPersonAnswersHandoffRun`).
- **Capabilities**. `GET /gateway/capabilities` tells a paired phone which areas the UI may offer, per project and for the Personal Assistant. `phoneCapabilities` derives them from the allowlist through one probe request per area (`phoneCapabilityProbes`), so the list can't drift from what the gateway forwards. The UI reads them with `useHostCapabilities` (`src/lib/host`); the desktop app has them all. They only decide what the UI shows: the gateway still enforces the allowlist.
- **Project servers**. If a project has an open window, the phone shares that window's server. Otherwise the gateway starts a windowless server for it (`headlessServers`). That server stops after 15 minutes without phone requests, but never while an agent is running there.
- **Push**. `createPhonePushWatcher` runs every four seconds, but only while a phone has notifications on. It reads each project's conversation files for turns that ended, and asks the project's agent supervisor, only if one is already running, which conversations wait on an approval or a question (the `conversationAttention` supervisor read, through `supervisorSocket`). It never starts a supervisor. The first check only records a baseline, so turning notifications on doesn't replay old turns. Pushes are signed with a VAPID key pair created on first use (`phone-push-keys.json`), with the tailnet address as the contact. They go only to known push-service hosts (`isAllowedPushEndpoint`). A subscription the push service reports gone is forgotten.
- **Phone app** (`src/modules/phoneAccess/ui`). Built with `vite build --mode phone` into `desktop/.build/phone`. The host snapshot builds it, and Agent Center Preview rebuilds it on change. The service worker caches only the app shell, never API responses.

Only one build can serve phone access at a time, because Agent Center and Agent Center Preview share the gateway port. The second build shows an error in the settings card.

## Testing

Test runs (`AGENT_CENTER_TEST=1`) never use the Mac's own Tailscale. They use the CLI that `AGENT_CENTER_TEST_TAILSCALE` names, or none. `AGENT_CENTER_TEST_PHONE_GATEWAY_PORT` replaces port 47821, so a test never collides with the installed app's gateway. `e2e/settings/phoneAccess.spec.ts` uses both, with a fake CLI.
