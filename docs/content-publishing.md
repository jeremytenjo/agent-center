# Content Studio publishing

Open **Content Studio → Publishing** to review approved entries, upcoming jobs, connected accounts and publication history. The view can filter by registered project, feature ID, destination, account, status and date. In an editor, open **Inspector → Publishing**, choose the destination and account, select attachments and prepare the preview. Each destination has its own authorization and publication record. The existing generation actions can prepare an adaptation for another strategy.

## Destination capabilities

| Destination | Connected account | Supported operations | Manual workflow |
| --- | --- | --- | --- |
| X | User-context OAuth 2.0 via browser and PKCE, or a user token in Keychain | Short posts, links, ordered threads, up to four JPEG/PNG/WebP images or one MP4, image alt text, returned post references and authenticated post lookup | Copy a post or thread, open the X composer, use exported media and record the published reference |
| LinkedIn | Personal OAuth access token in Keychain | Text and inline links via Share on LinkedIn, with a returned post identifier and reference | Open LinkedIn and post text, links and media using the account's available features |
| GitHub Releases | Repository-scoped credential in Keychain | Create a release or release draft from a verified approved merge, with an explicit tag, exact commit, title, Markdown notes, prerelease flag and release lookup | Use GitHub's release flow and record the result |
| Project website | Existing project deployment or CMS account | Repository Markdown and media handoff, local Git status, optional public site link, user-confirmed public URL | Use the project's release process and check the resulting page |
| Manual export | No connection required | Copy exact text or individual posts, export Markdown or plain text, and download a ZIP with selected media and a manifest | Confirm the URL or external identifier and publication time after publishing |

All connected API destinations use the local scheduler. The current adapters expose capabilities through the registry. Account access can further limit what the providers accept.

## Accounts and API access

- **X.** Configure an official X app as a public OAuth 2.0 client. Register `http://127.0.0.1:39178/agent-center-publishing` as the exact callback. Provide the public client ID in Publishing and choose whether to grant media uploads. The flow requests `tweet.read`, `tweet.write`, `users.read` and `offline.access`, with optional `media.write`. A manually provisioned credential must be a user token with the relevant scopes. X bills per request or resource. The documented rates reviewed for this change include $0.015 for an ordinary post create, $0.200 for a post containing a URL and $0.005 for a post read. Identity checks and media operations can also consume credits. Threads submit each segment separately. The Developer Console shows current endpoint prices and access. [OAuth 2.0](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) · [Create or edit a post](https://docs.x.com/x-api/posts/create-post) · [Pricing](https://docs.x.com/x-api/getting-started/pricing)
- **LinkedIn.** Provision a personal member token from an application with Share on LinkedIn and Sign In with LinkedIn using OpenID Connect. Use `openid profile w_member_social`. The account connector calls userinfo. Publishing uses the documented self-service UGC endpoint and reads its returned identifier. Provision and renew the token through the provider's OAuth flow. The self-service documentation describes product and scope requirements. This connector uses the self-service product scope. [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) · [LinkedIn OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2)
- **GitHub.** Use a fine-grained token or GitHub App token limited to the intended repository with Contents write access. GitHub may also require Workflows write access for some target commits. The project needs a matching GitHub remote and indexed evidence for the approved merged revision. Choose a tag explicitly. GitHub's create-release endpoint can create a tag if one is missing at submission, so the preview requires explicit permission for that effect. The adapter checks an existing tag against the requested commit. [GitHub Releases REST API](https://docs.github.com/en/rest/releases/releases)

On macOS, open Keychain Access to provision a token manually. Use the service name `Agent Center Publishing x`, `Agent Center Publishing linkedin` or `Agent Center Publishing github-releases`. Choose a short account name and enter that name in Content Studio. The password can be the token or the provider's access token packaged as JSON with `accessToken`, optional `scopes` and optional `expiresAt` in Unix milliseconds. The supplied scope and expiration metadata should come from the provider. A connected identity check confirms account identity and any permissions the identity endpoint reports. Write access is ultimately enforced by the provider.

The X OAuth flow uses a state-bound loopback callback and PKCE and stores its access and refresh tokens in Keychain. The worker serializes X refreshes per credential reference. Connecting the same destination, external identity and ownership refreshes its credential reference while preserving the local account ID. Manually provisioned credentials can also be renewed by replacing the Keychain item and checking the account again. Disconnecting an account invalidates its ability to run queued jobs. Revoking the OAuth grant or removing its Keychain item is done through the account provider or Keychain.

Personal publishing accounts can be selected across registered projects. Project publishing accounts are scoped to the project in which they were connected. GitHub Releases connections always have project scope. Writing profiles, content strategies and their versions stay on the repository entry.

## Website configuration

Projects can optionally declare a website workflow in their existing static `agent-center.config.ts`.

```ts
export default {
  publishing: {
    website: {
      workflow: 'repository',
      publicBaseUrl: 'https://example.com',
    },
  },
}
```

The available workflows are `repository`, `deployment`, `cms` and `manual`. A site consumer can read existing `content/posts/<entry>/index.md` and `content/changelog/<entry>/index.md` conventions, including their feature-owned equivalents. Preserve colocated assets and use your existing deploy permissions. The adapter reports the current file's saved, committed and last-observed upstream status. An upstream match is based on local Git tracking refs. A user checks the deployed URL and confirms publication separately. The configured base URL opens through an explicit user action. Deployment stays with the project's workflow.

## Authorization, execution and recovery

- The preview reads the saved repository revision, exact selected text and media, writing provenance, and available development evidence. It reuses existing claim and release assertion checks. Editing an approved entry through Content Studio sends material changes back to review unless the new edit explicitly sets a status. Evidence from permanently deleted or invalidated sources is blocked. Changelogs require release or deployment evidence.
- The fingerprint binds repository identity, content ID and revision, adapter version, local and external account IDs, text and ordered attachments with SHA-256 fingerprints, options and the selected schedule. A renderer request alone cannot authorize publishing. For a mutation, Electron shows a native confirmation based on the server preview and routes the operation through a per-window host-only credential. Feature-scoped sessions cannot use the publishing operations.
- Queue jobs, credential references, attempts, leases, deadlines and media upload references live in the existing SQLite database. Content Markdown and media stay in their repository. Once a provider receipt is available, SQLite saves it before updating Markdown publication metadata. Portable records identify the destination and account, exact authorized preview, duplicate fingerprint, timestamps, references, thread parts and evidence level.
- Workers claim a job transactionally and verify the current revision, selected attachments and account before submission. A confirmed remote result is written locally. A timeout after possible submission enters reconciliation. Only known retryable failures retry automatically, with at most three automatic attempts, bounded backoff and provider guidance. An interrupted remote write enters reconciliation. A successful remote write with a repository write failure can retry recording locally without resending.
- A partial thread keeps each successful post identifier. If submission of a segment is uncertain, find the result on the destination and record that reference before continuing. X checks the approved text, account and reply reference before continuing from a user-supplied parent. A known partial thread can continue from the last recorded segment. Execution uses the authorized account throughout.
- An explicitly authorized schedule becomes eligible at its selected time, with a 15-minute execution window. Cancelling or replacing a pending schedule requires desktop confirmation. Replacement atomically cancels the earlier job and authorizes the same saved payload for its new time. Local scheduling requires a signed-in host, an available Keychain, network access and an enabled scheduler. When the desktop is closed, it uses the existing macOS activity schedule. Install or repair that schedule from the intended Agent Center CLI and profile using `ac activity external schedule install --confirm-schedule` or `ac activity external schedule repair --confirm-schedule`.

X video uses the official chunked upload and processing status endpoints. Agent Center caps selected X video at 32 MB and images at 5 MB each, fingerprints colocated files and preserves ready upload references until expiry. X applies its own encoding and account limits. The client uploads the selected repository media as-is. The X weighted length in validation is an estimate, and provider rejection remains possible. [X character counting](https://docs.x.com/fundamentals/counting-characters) · [X media initialization](https://docs.x.com/x-api/media/initialize-media-upload) · [X media processing status](https://docs.x.com/x-api/media/get-media-upload-status)

## Adding an adapter

Implement the [versioned adapter contract](../src/core/publishing/publishingAdapters/publishingAdapters.ts) in an isolated module and register it in the [default registry](../src/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry.ts). The manual export adapter is a minimal example. X demonstrates configurable OAuth, media preparation and verification.

- Choose a stable destination identifier. Declare only the operations you implement and describe supported options in the adapter so the editor can render them.
- Put destination validation and protocol translation in the adapter. Keep pre-publication media preparation separate from the public write. Reuse the shared transport for bounded responses, provider error classification, rate limits and retry guidance.
- Return a validated receipt with a public reference or external ID. Classify an ambiguous public write as uncertain. Keep private diagnostic details out of receipts and renderer responses.
- Run the [adapter compatibility and queue suite](../tests/publishing.test.ts), including its hypothetical destination fixture. Add mocked official-contract fixtures for the adapter's supported operations. Add real authenticated verification only with an expressly authorized test account, payload and cost.

## Verification and remaining work

Automated coverage exercises adapter discovery, account isolation and expiry, scheduled execution, racing workers, retries, stale media, unknown remote writes, partial threads, repository write recovery, manual confirmation, PKCE callback state and daylight saving time. A separate process exercises the existing scheduler command with the desktop closed. Browser fixtures cover the editor preview and queue details. The packaged macOS smoke opens Publishing, prepares a manual preview and checks that an ordinary browser request cannot authorize a send.

The local benchmark uses 20 short fixture entries and a mocked destination. Run it with `node --import tsx scripts/benchmarkPublishing/benchmarkPublishing.ts`. The measurements include SQLite and repository work and exclude provider latency.

| Operation | Median | P95 |
| --- | ---: | ---: |
| Preview assembly | 2.14 ms | 4.62 ms |
| Schedule insertion | 0.13 ms | 0.35 ms |
| Idle scheduling scan | 0.13 ms | 0.34 ms |
| Due job processing | 9.86 ms | 18.07 ms |
| Local metadata recovery | 8.56 ms | 14.98 ms |

Authenticated live integration and public test publication were outside this verification run. The macOS background command was exercised without installing a LaunchAgent. Outstanding integrations include LinkedIn media and organization publishing, GitHub release assets, project-specific automated CMS and deployment drivers, native provider scheduling, and authorized remote edits and deletions. The queue can compare a local saved revision with its published snapshot and display publication references. External changes currently use the destination's own interface.
