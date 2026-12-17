# Content Studio publishing

Publishing is part of each post. Open a post from the **Posts** homepage and expand **Publishing** in its inspector. It shows the post's status at each destination and its publishing jobs, and it prepares a new publication: choose the destination and account, select attachments and prepare the preview. Each destination has its own authorization and publication record. Connect and check accounts in **Content Studio Settings → Publishing Accounts**. The existing generation actions can prepare an adaptation for another strategy.

Publishing owns the **Scheduled** and **Published** editorial statuses. A post with a published destination becomes `published`. A post with a pending job (scheduled, ready, preparing or publishing) becomes `scheduled`. When neither applies, for example after a scheduled job is cancelled or every live publication is deleted, it returns to `approved`. People move posts between the other statuses themselves; from Scheduled or Published a post can only be archived.

## Destination capabilities

| Destination          | Connected account                                                        | Supported operations                                                                                                                                                                                    | Manual workflow                                                                                   |
| -------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| X                    | User-context OAuth 2.0 via browser and PKCE, or a user token in Keychain | Short posts, links, ordered threads, up to four JPEG/PNG/WebP images or one MP4, image alt text, returned post references, authenticated post lookup and deletion of a post or whole thread             | Copy a post or thread, open the X composer, use exported media and record the published reference |
| LinkedIn             | Personal or organization OAuth access token in Keychain                  | Text and inline links, up to nine JPEG/PNG/GIF images or one MP4 with alt text, as the member or an organization page, with a returned post identifier, reference and deletion                          | Open LinkedIn and post text, links and media using the account's available features               |
| Project website      | Existing project deployment or CMS account                               | Repository Markdown and media handoff, local Git status, optional public site link, user-confirmed public URL                                                                                           | Use the project's release process and check the resulting page                                    |
| MDX website (GitHub) | Website repository credential in Keychain                                | Commit the entry as validated MDX, with selected images, to a Git-based website that has a `publishing.json` manifest; edit, move to a new slug with a redirect, unpublish, and check the deployed page | Use the project website or manual export workflow                                                 |
| Manual export        | No connection required                                                   | Copy exact text or individual posts, export Markdown or plain text, and download a ZIP with selected media and a manifest                                                                               | Confirm the URL or external identifier and publication time after publishing                      |

All connected API destinations use the local scheduler. The current adapters expose capabilities through the registry. Account access can further limit what the providers accept.

## Accounts and API access

- **X.** Configure an official X app as a public OAuth 2.0 client. Register `http://127.0.0.1:39178/agent-center-publishing` as the exact callback. Provide the public client ID in Publishing and choose whether to grant media uploads. The flow requests `tweet.read`, `tweet.write`, `users.read` and `offline.access`, with optional `media.write`. A manually provisioned credential must be a user token with the relevant scopes. X bills per request or resource. The documented rates reviewed for this change include $0.015 for an ordinary post create, $0.200 for a post containing a URL and $0.005 for a post read. Identity checks and media operations can also consume credits. Threads submit each segment separately. The Developer Console shows current endpoint prices and access. [OAuth 2.0](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) · [Create or edit a post](https://docs.x.com/x-api/posts/create-post) · [Pricing](https://docs.x.com/x-api/getting-started/pricing)
- **LinkedIn.** Provision a personal member token from an application with Share on LinkedIn and Sign In with LinkedIn using OpenID Connect. Use `openid profile w_member_social`. The account connector calls userinfo. Publishing uses the documented self-service UGC endpoint and reads its returned identifier. Media registers through the Assets API (`feedshare-image` or `feedshare-video`), uploads to the LinkedIn-hosted URL it returns and waits until the asset is available. Agent Center refuses an upload URL outside `linkedin.com`. To post as a page, enter `urn:li:organization:<id>` as the account target. That requires the Community Management API product with `w_organization_social` and `r_organization_admin`. The connector confirms an approved `ADMINISTRATOR` or `CONTENT_ADMINISTRATOR` role through organization access control. Deleting a post uses the UGC delete route and works for the post's author. The media upload flow follows [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin). Provision and renew the token through the provider's OAuth flow. The self-service documentation describes product and scope requirements. This connector uses the self-service product scope. [Share on LinkedIn](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin) · [LinkedIn OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2)

On macOS, open Keychain Access to provision a token manually. Use the service name `Agent Center Publishing x`, or `Agent Center Publishing linkedin`. Choose a short account name and enter that name in Content Studio. The password can be the token or the provider's access token packaged as JSON with `accessToken`, optional `scopes` and optional `expiresAt` in Unix milliseconds. The supplied scope and expiration metadata should come from the provider. A connected identity check confirms account identity and any permissions the identity endpoint reports. Write access is ultimately enforced by the provider.

The X OAuth flow uses a state-bound loopback callback and PKCE and stores its access and refresh tokens in Keychain. The worker serializes X refreshes per credential reference. Connecting the same destination, external identity and ownership refreshes its credential reference while preserving the local account ID. Manually provisioned credentials can also be renewed by replacing the Keychain item and checking the account again. Disconnecting an account invalidates its ability to run queued jobs. Revoking the OAuth grant or removing its Keychain item is done through the account provider or Keychain.

Personal publishing accounts can be selected across registered projects. Project publishing accounts are scoped to the project in which they were connected. Writing profiles, content strategies and their versions stay on the repository entry.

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

The available workflows are `repository`, `deployment`, `cms` and `manual`. A site consumer can read existing `content/posts/<entry>/index.md` convention, including their feature-owned equivalents. Preserve colocated assets and use your existing deploy permissions. The adapter reports the current file's saved, committed and last-observed upstream status. An upstream match is based on local Git tracking refs. A user checks the deployed URL and confirms publication separately. The configured base URL opens through an explicit user action. Deployment stays with the project's workflow.

## MDX website destination

`mdx-website` publishes to a website whose content lives in its own GitHub repository as MDX, such as jeremytenjo.com. The website repository declares where content goes in `publishing.json` at its root: site URL, branch, content root, author, collections with their routes and types, the image directory and limits, and its search index. The website's build validates every document, so an invalid commit fails that build rather than going live.

- **Account.** Use a fine-grained token limited to the website repository with Contents read and write access. Provision it as `Agent Center Publishing mdx-website` and enter the repository as `owner/repo`. Connecting checks push access and reads the manifest. The account can be used from any project.
- **Options.** `category` is required. `type` defaults to the entry type when the website defines it, otherwise `article`. `slug` defaults to the title. `tags` default to the entry's tags. `projects` and `plugins` take website ids, which are checked against the repository when publishing. `thumbnail` names the attachment used as the listing image; the first image is the default.
- **Body.** The Markdown is converted to the MDX subset the website accepts. `{`, `}` and `<` in text are escaped, autolinks become links, indented code becomes fenced code, headings move down a level when the body uses `#`, comments are removed and `<br>` becomes `<br />`. Inline HTML in prose, such as `Array<string>`, is shown as text with a warning. HTML blocks, image references, images without alt text, images that are not selected attachments and remote images are errors in the preview.
- **Media.** Selected images are committed next to the document under the manifest's image directory with content-hashed names, within its size limit. Videos are not committed; host them in media storage and link them. An edit can only use images that were published before.
- **Publishing.** The document and images land in one commit on the manifest's branch through the GitHub Git Data API; Agent Center never runs `git` for this. Republishing unchanged content creates no commit. If the branch moves during publishing, the job retries. The receipt holds the commit SHA and the page URL, confirmed by GitHub. Related posts are linked only when the website's search index already lists them.
- **Verification.** Run Verify after the website deploys. It loads the page and requires its canonical URL and title to match.
- **Edits and removal.** An edit rewrites the same entry, keeps `publishedAt` and sets `updatedAt`. Changing the slug moves the file and adds the old slug to `redirectFrom`. Changing between sections is refused. Deleting sets `status: unpublished` in the document, which removes the page on the next deploy and keeps the file and its id.

## Portfolio website

**Agent Center settings → Content Studio → Portfolio** links one personal portfolio website. It is published to alongside the social accounts and has its own page, so it can hold more settings later. **Link folder** opens a folder picker. The folder must be a website repository with a `publishing.json` at its root that has a `siteUrl` and its collections (see [MDX website destination](#mdx-website-destination)). Linking reads only that manifest, uses the same native desktop confirmation as other account changes, and saves the folder as a `portfolio` publishing account with `mode: 'local'`. Linking another folder replaces the current one. **Unlink** disconnects it.

When you click **Publish** on a post, the message to its Content Agent includes the portfolio. The agent reads the repository's `publishing.json`, `AGENTS.md` and content docs and writes the post there in the format they require, using the closest listed type when the post's type is not one of the site's. It never commits videos: it uploads them to the media host the site's docs describe and links the uploaded URL with a poster. It runs the repository's content validation and tests, commits only its own files and pushes to the manifest's branch so the site deploys. Once the page loads, it records a `portfolio` publication with the page URL in the post's front matter. The portfolio is not an API destination, so it does not appear in **Publish everywhere** or in the per-post account picker.

## Authorization, execution and recovery

- The preview reads the saved repository revision, exact selected text and media, writing provenance, and available development evidence. It reuses existing claim and release assertion checks; a post that claims a release or deployment gets a warning to confirm it before publishing. Editing an approved entry through Content Studio sends material changes back to review unless the new edit explicitly sets a status. Evidence from permanently deleted or invalidated sources is blocked.
- The fingerprint binds repository identity, content ID and revision, adapter version, local and external account IDs, text and ordered attachments with SHA-256 fingerprints, options and the selected schedule. A renderer request alone cannot authorize publishing. For a mutation, Electron shows a native confirmation based on the server preview and routes the operation through a per-window host-only credential. Feature-scoped sessions cannot use the publishing operations.
- Queue jobs, credential references, attempts, leases, deadlines and media upload references live in the existing SQLite database. Content Markdown and media stay in their repository. Once a provider receipt is available, SQLite saves it before updating Markdown publication metadata. Portable records identify the destination and account, exact authorized preview, duplicate fingerprint, timestamps, references, thread parts and evidence level.
- Workers claim a job transactionally and verify the current revision, selected attachments and account before submission. A confirmed remote result is written locally. A timeout after possible submission enters reconciliation. Only known retryable failures retry automatically, with at most three automatic attempts, bounded backoff and provider guidance. An interrupted remote write enters reconciliation. A successful remote write with a repository write failure can retry recording locally without resending.
- A partial thread keeps each successful post identifier. If submission of a segment is uncertain, find the result on the destination and record that reference before continuing. X checks the approved text, account and reply reference before continuing from a user-supplied parent. A known partial thread can continue from the last recorded segment. Execution uses the authorized account throughout.
- An explicitly authorized schedule becomes eligible at its selected time, with a 15-minute execution window. Cancelling or replacing a pending schedule requires desktop confirmation. Replacement atomically cancels the earlier job and authorizes the same saved payload for its new time. Local scheduling requires a signed-in host, an available Keychain, network access and an enabled scheduler. When the desktop is closed, it uses the existing macOS activity schedule. Install or repair that schedule from the intended Agent Center CLI and profile using `ac activity external schedule install --confirm-schedule` or `ac activity external schedule repair --confirm-schedule`.

X video uses the official chunked upload and processing status endpoints. Agent Center caps selected X video at 32 MB and images at 5 MB each, fingerprints colocated files and preserves ready upload references until expiry. X applies its own encoding and account limits. The client uploads the selected repository media as-is. The X weighted length in validation is an estimate, and provider rejection remains possible. [X character counting](https://docs.x.com/fundamentals/counting-characters) · [X media initialization](https://docs.x.com/x-api/media/initialize-media-upload) · [X media processing status](https://docs.x.com/x-api/media/get-media-upload-status)

## Editing and deleting live publications

Open a published job from the post's **Publishing** section to manage it at its destination. Each action uses the same native desktop confirmation as publishing.

- **Apply saved changes.** Available for single-part publications on destinations that declare `update` (currently DEV, Mastodon, Reddit and the MDX website). Save and re-approve the edited entry first. The action prepares a fresh preview of the same entry, destination and account without a schedule, then replaces the remote content. The job keeps its identity and records the new approved fingerprint and reference in the Markdown publication history. **Publish remote draft** does the same with the draft option cleared.
- **Delete live publication.** Available on destinations that declare `delete` (see each adapter's capabilities). Threads are deleted from the last reply back to the first post. Each deleted part is saved as it is confirmed, so a failure partway through reports progress and can be retried. A post that is already missing counts as deleted. When every part is gone, the job becomes **Deleted**, its Markdown record becomes `withdrawn`, and an entry left with no published destination returns to `approved`. The same payload can then be approved and published again.
- Edits and deletions are idempotent provider calls, so an interrupted or uncertain attempt returns the job to its prior state with a diagnostic and can safely be repeated.

X post edits are not offered. X allows API edits only for eligible accounts within a short window after posting. LinkedIn post edits are not offered either, because the self-service UGC API exposes no supported update.

## Adding an adapter

Implement the [versioned adapter contract](../src/modules/content/core/publishing/publishingAdapters/publishingAdapters.ts) in an isolated module and register it in the [default registry](../src/modules/content/core/publishing/defaultPublishingRegistry/defaultPublishingRegistry.ts). The manual export adapter is a minimal example. X demonstrates configurable OAuth, media preparation and verification.

- Choose a stable destination identifier. Declare only the operations you implement and describe supported options in the adapter so the editor can render them. The registry requires `publish`, `verify`, `connect`, `update` and `remove` to match the `immediate`, `verification`, `identity`, `update` and `delete` capabilities. `update` and `remove` must be safe to repeat.
- Put destination validation and protocol translation in the adapter. Keep pre-publication media preparation separate from the public write. Reuse the shared transport for bounded responses, provider error classification, rate limits and retry guidance.
- Return a validated receipt with a public reference or external ID. Classify an ambiguous public write as uncertain. Keep private diagnostic details out of receipts and renderer responses.
- Run the [adapter compatibility and queue suite](../tests/publishing.test.ts), including its hypothetical destination fixture. Add mocked official-contract fixtures for the adapter's supported operations. Add real authenticated verification only with an expressly authorized test account, payload and cost.

## Verification and remaining work

Automated coverage exercises adapter discovery, account isolation and expiry, scheduled execution, racing workers, retries, stale media, unknown remote writes, partial threads, repository write recovery, manual confirmation, PKCE callback state and daylight saving time. A separate process exercises the existing scheduler command with the desktop closed. Browser fixtures cover the editor preview and queue details. The packaged macOS smoke opens Publishing, prepares a manual preview and checks that an ordinary browser request cannot authorize a send.

The local benchmark uses 20 short fixture entries and a mocked destination. Run it with `node --import tsx scripts/benchmarkPublishing/benchmarkPublishing.ts`. The measurements include SQLite and repository work and exclude provider latency.

| Operation               |  Median |      P95 |
| ----------------------- | ------: | -------: |
| Preview assembly        | 2.14 ms |  4.62 ms |
| Schedule insertion      | 0.13 ms |  0.35 ms |
| Idle scheduling scan    | 0.13 ms |  0.34 ms |
| Due job processing      | 9.86 ms | 18.07 ms |
| Local metadata recovery | 8.56 ms | 14.98 ms |

Authenticated live integration and public test publication were outside this verification run. LinkedIn media, organization posting, GitHub release assets, and remote edits and deletions are covered by mocked official-contract fixtures only. The macOS background command was exercised without installing a LaunchAgent.

Outstanding work includes project-specific automated CMS and deployment drivers and live authenticated verification with an authorized test account. Native provider scheduling is not planned: the X, LinkedIn self-service and GitHub Releases APIs used here have no native scheduled publication, so all API destinations use the local scheduler.
