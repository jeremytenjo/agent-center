# Data and Service Questions

Use this when a feature page reads or writes data, sends messages, takes money, manages identity, or depends on an external content source.

## Universal questions

1. What is the source of truth: Supabase table, local storage, or an external service?
2. What records are created, read, updated, or deleted, and by whom?
3. What are the core fields, ids, relationships, uniqueness rules, and indexes?
4. Who is allowed to read or write each record? What RLS or server checks apply?
5. What loads the data? What are the loading, empty, error, retry, and offline states?
6. What changes the data? What validates it, and is the write idempotent?
7. Which vendor supplies the capability? Is it already selected?
8. Does it need secrets, webhooks, background jobs, schedules, or a server endpoint?
9. What happens when the service is absent, slow, rate-limited, or failing?
10. What is retained, deleted, exported, or audited?

## Notifications

- Is this an in-app inbox, push, email, digest, or a combination?
- Who creates a notification: the app, an admin, a background job, or another service?
- What is the record shape: recipient, type, title, body, deep link, read timestamp, metadata?
- Is read/unread required? Is realtime required?
- Are preferences local, synced per user, per channel, or per notification type?
- Which delivery provider: Expo Push, APNs/FCM directly, OneSignal, Resend, Postmark, or none?
- Are device tokens stored? How are stale tokens removed?
- What are retries, deduplication, quiet hours, and notification retention?
- What is the fallback if delivery is not configured? Usually an honest disabled state, not fabricated rows.

## Billing

- Stripe, RevenueCat, StoreKit/Play Billing, or another provider?
- Web, native, or both? Who owns checkout and the customer portal?
- Subscription, one-time purchase, usage-based, or seats?
- What exactly is a seat? Who can change quantity?
- Are trials, coupons, tax, invoices, refunds, and dunning in scope?
- Where is the entitlement source of truth: provider, Supabase table, or both?
- Which server endpoint creates checkout sessions and handles webhooks?
- Where does the secret key live? Never in the client.
- What is the fallback when no provider is selected? A presentation-only not-configured page; do not create a fake provider or data folder.

## Contact and support

- Is this a mailto link, a form, or a ticketing integration?
- Which email provider: Resend, Postmark, or another?
- Are submissions stored? In which table, with what retention and PII rules?
- How are spam, rate limits, attachments, and delivery failures handled?
- Who owns the support inbox and response expectations?

## Auth and account

- Supabase Auth or another identity provider?
- Which operations require a server endpoint or service-role key?
- How are password changes, email changes, account deletion, and session revocation handled?
- What re-authentication, confirmation, retention, or audit is required?
- What should be disabled rather than faked when the provider is unavailable?

## Content, status, and blog

- Is content Markdown in the repository, a CMS, or an external feed?
- Who publishes, and how is a draft/preview represented?
- What is the normalized content schema and cache strategy?
- Is the status page using a real status provider? Never invent uptime or incidents.
- Does native need a reader, or should it link to the web version?

## Search

- Is search required in the first slice?
- Postgres full-text, a dedicated search service, or no search?
- What is indexed, how fresh is the index, and what are the permission filters?

## Decision output

For each decision, record one of:

- **Chosen:** service, storage, schema direction, and owner.
- **Recommended:** options with trade-offs and a recommendation for the user to confirm.
- **Deferred/blocking:** explicitly out of scope until a decision is made; no fake implementation.
