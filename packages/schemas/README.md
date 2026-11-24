# @feature-manager/schemas

The authoring contract Agent Center gives the projects it manages.

```ts
import { defineAgentCenterConfig } from '@feature-manager/schemas/define'

export default defineAgentCenterConfig({
  preview: { npmScript: 'dev' },
})
```

`defineAgentCenterConfig` is an identity helper. Agent Center statically parses the
object literal and never executes the config, so the helper only provides types
and editor completions inside the project. Feature definitions use the same
module and pattern:

```ts
import { defineFeature } from '@feature-manager/schemas/define'

export default defineFeature({ ... })
```

The module exports `defineAgentCenterConfig`, `defineFeature`, `defineTask`,
`defineRubric`, `defineEvaluation`, `defineProductionEvaluation`, and
`defineDecision`.

`define.d.ts` is generated from the Zod schemas in `src/schemas/` by
`npm run contracts:generate` in the Agent Center repository. Do not edit it by
hand.

## How projects get it

`packages/schemas` in the Agent Center repository is the single source. When a
project's `agent-center.config.ts` imports this module, Agent Center copies the
package into the project's `node_modules` so `tsc`, editors, and the in-app
diagnostics resolve it. The copy is stamped with the Agent Center version and a
content hash, and it is refreshed the next time Agent Center opens the project.
`npm install` removes it; reopen the project to restore it.

The copy is types-only in practice. Agent Center never executes project files,
and the loader accepts `@feature-manager/schemas/define` as a declarative helper
without resolving it.
