# Phone access

Phone access lets you use Agent Center from a phone. The desktop app serves the same app it runs, as an installable web app, over [Tailscale](https://tailscale.com), so only devices on your tailnet can reach it, and each phone has to be paired before it can see anything. On a phone-sized screen the app uses its phone layout: one screen at a time, with Projects, Assistant, Email and Settings in a bottom bar.

## Setup

1. Install Tailscale on the Mac and the phone, and sign both in to the same tailnet.
2. In the Tailscale admin console, turn on MagicDNS and HTTPS certificates.
3. In Agent Center, open **Settings → Phone Access** and turn it on. The card shows the address, `https://<mac>.<tailnet>.ts.net:8443`.
4. Choose **Pair a phone** and scan the QR code with the phone's camera to connect automatically.
5. Add the page to the Home Screen (Share → Add to Home Screen on iOS) to use it as an app.

On macOS, ⌘Q closes the windows but leaves Agent Center running in the menu bar, so phone access keeps working. Turn on **Open at login** in the Project Wheel settings to keep it available after a restart.

## What the phone can do

Everything the desktop app can (an approved decision, December 2026). A project shows every section the desktop shows: Chat (the conversation list with features among its rows, D-06), HQ, Browser, Changes, Files, Terminal, Scripts, Analytics, Handoffs, Content Studio and Settings. The Personal Assistant, its Jobs, Email, Debug, notifications and Settings work as on the Mac, including files, terminals, Git, project configuration, feature approvals, decisions and merges, deleting conversations, provider accounts and publishing.

A paired phone is therefore as powerful as the Mac it is paired with. Pair only phones you control, and remove a lost phone in **Settings → Phone Access** right away.

Only these stay on the Mac:

- Host lifecycle calls (`/api/desktop/shutdown`), which would stop the phone's own project server.
- Firing scheduled job, Scheduled agent and post runs (`/api/jobs/scheduled-runs`, `/api/scheduled-agents/scheduled-runs`, `/api/content/publishing/scheduled-runs`); only the desktop scheduler fires them.
- Anything the server guards with the desktop host token: handoff and initiative authorization, approvals in a conversation running a handoff (`assertPersonAnswersHandoffRun`), and native publishing confirmation.
- Electron-only conveniences that have no web equivalent, such as native dialogs and the native preview view; the browser panel falls back to an iframe, which can only load addresses the phone can reach.

When the gateway refuses one of these it answers `403` with the code `MAC_ONLY`, and the app shows its "Finish this on your Mac" notice (`MacOnlyNotice` in `src/components/ui/Ui.tsx`) instead of the raw message.

## Notifications

On the phone, open **Settings** and choose **Turn on** under notifications. On iPhone this works only in the app added to the Home Screen (iOS 16.4 or later). The Mac sends each notification as a Web Push through the phone's push service (Apple's or Google's). The payload is encrypted for the phone, so the push service only relays it, and push delivery doesn't depend on the tailnet. Phones stay quiet while you're at the Mac: an Agent Center window has focus and the Mac has had input in the last two minutes. Settings shows which paired phones have notifications on. Removing a phone stops its notifications.

The Home Screen app icon shows the unread notification count on platforms that support app badging. The app refreshes the count when opened and after notification inbox actions, and each visible push includes the latest available count. On iOS 18.4 and later declarative Web Push can show the notification, badge and destination directly. Older workers can still read the same push payload. While the app is closed a change to unread state on another device is reflected by the next visible push or when the app reopens.

## Mobile app conveniences

- The installed app caches the files it starts with for offline launches, and every other page's files the first time it opens; an update keeps the ones it still uses. Previously paired devices can open saved conversations and other cached pages when the Mac is unavailable, with a connection notice. Reconnecting refreshes the active data. Agent drafts and email drafts, including attachments, are kept on the device until sent.
- Agent messages, conversation links and email attachments can be shared through the system share sheet when the browser supports it. The chat composer offers a camera capture button on phones.
- Phone Settings offers **Keep screen awake in chat** on supporting browsers. The screen lock is released when the chat closes or the app is backgrounded.
- Android launchers that support manifest shortcuts offer Email, New Agent and Projects. On browsers supporting share targets, share text, links or files to Agent Center to review them and create a Personal Assistant conversation with a prefilled draft. The shared content stays on the phone until the person sends it.

## How it works

- **Gateway** (`desktop/phoneGateway/createPhoneGateway`). One HTTP server in the desktop main process on `127.0.0.1:47821`. Agent Center runs `tailscale serve --bg --https=8443` in front of it, which provides the TLS certificate. Turning phone access off removes that serve entry. Port 443 is left alone.
- **Pairing**. The QR code holds a one-time code that expires after ten minutes. Redeeming it creates a device with a random token, which is set as an `HttpOnly; Secure; SameSite=Strict` cookie. The device store (`phone-devices.json` in the global settings root) keeps only the token's SHA-256. Settings lists paired phones, and **Remove** revokes one.
- **Pages**. The app is served at `/p/<project>/` for a project and at `/personal/` for the global pages (Projects, Personal Assistant, Email, Settings); the path names the server the page talks to, and the hash route after it is the desktop app's. `/` shows pairing, or opens the Projects page once paired. Links from the earlier phone app (`/#/p/<project>/c/<conversation>`, `/#/email/…`) open the same place (`legacyPhonePageUrl`). Pages hold no data, so they are served before pairing.
- **Requests**. Every `/gateway/*`, `/p/<project>/api/*` and `/personal/api/*` request needs a valid device cookie. Requests that change something must also be same-origin (`Sec-Fetch-Site`, or `Origin` when that header is missing). Project API requests, including the terminal's WebSocket upgrade, go through `src/modules/phoneAccess/core/phoneApiAccess`: any plain `/api/...` path with a normal HTTP method is forwarded, except the host-only routes above; traversal and encoded dots or slashes are refused. The gateway drops the cookie, `Origin`, `Referer`, forwarded headers, every `X-Agent-Center-*` header and the provider-scope header before forwarding, and it never adds the desktop host token. Approvals for a conversation running a handoff therefore still need the Mac (`assertPersonAnswersHandoffRun`).
- **Capabilities**. `GET /gateway/capabilities` tells a paired phone which areas the UI may offer, per project and for the Personal Assistant. `phoneCapabilities` derives them from the allowlist through one probe request per area (`phoneCapabilityProbes`), so the list can't drift from what the gateway forwards. The UI reads them with `useHostCapabilities` (`src/utils/host`); the desktop app has them all. They only decide what the UI shows: the gateway still enforces `phoneApiAccess`. With the current rules a paired phone has every capability.
- **Project servers**. If a project has an open window, the phone shares that window's server. Otherwise the gateway starts a windowless server for it (`headlessServers`). That server stops after 15 minutes without phone requests, but never while an agent is running there.
- **Push**. `createPhonePushWatcher` runs every four seconds, but only while a phone has notifications on. It reads each project's conversation files for turns that ended, and asks the project's agent supervisor, only if one is already running, which conversations wait on an approval or a question (the `conversationAttention` supervisor read, through `supervisorSocket`). It never starts a supervisor. The first check only records a baseline, so turning notifications on doesn't replay old turns. Pushes are signed with a VAPID key pair created on first use (`phone-push-keys.json`), with the tailnet address as the contact. They go only to known push-service hosts (`isAllowedPushEndpoint`). A subscription the push service reports gone is forgotten.
- **The app on phones**. There are no separate phone screens: `vite build --mode phone` builds the main app (`index.html`, `src/app/main.tsx`) with the web app manifest, service worker and icons from `src/modules/phoneAccess/ui/public` into `desktop/.build/phone`. The host snapshot builds it, and Agent Center Preview rebuilds it on change. The build writes a brotli and a gzip copy beside each asset, and its service worker precaches only the startup files (`phonePrecacheFiles`): the entry, what the entry loads, their imports and styles, and the Latin fonts. At startup `startPhoneGateway` (`src/modules/phoneAccess/ui`) shows pairing, follows old links, points the API helpers at the page's scope (`gatewayScope`, `src/utils/host`), reports presence and registers the service worker. On a phone-sized screen (`usePhoneLayout`) `AppShell` and `GlobalShell` render the phone layout (`src/app/shells/PhoneLayout`) around the same pages. Responses are kept per scope in `localStorage` (`persistedSwrConfig`), so a reopened app shows the last data at once while `useApiResource` refreshes it; the stored copy is rewritten only when an answer changed. The service worker caches only the app shell, never API responses.
- **Conversation list**. The phone reads the rail's list through `GET /api/agents/sidebar`, which returns the same feature and conversation summaries the desktop rail shows.
- **Transfer**. The gateway sends assets in the compressed copy the phone accepts (`acceptedEncoding`) and compresses proxied JSON on the fly, but never event streams. Every `GET` answered with `sendJson` carries an `ETag` of its body: `apiGet` sends it back and reuses its parsed answer on a `304`, so an unchanged poll moves no body. An open conversation polls every 1.5 seconds only while its agent works or waits on the person; otherwise the `agent-conversations-changed` event refetches it, with a 15-second fallback.

Only one build can serve phone access at a time, because Agent Center and Agent Center Preview share the gateway port. The second build shows an error in the settings card.

## Testing

Test runs (`AGENT_CENTER_TEST=1`) never use the Mac's own Tailscale. They use the CLI that `AGENT_CENTER_TEST_TAILSCALE` names, or none. `AGENT_CENTER_TEST_PHONE_GATEWAY_PORT` replaces port 47821, so a test never collides with the installed app's gateway. `e2e/settings/phoneAccess.spec.ts` uses both, with a fake CLI.
