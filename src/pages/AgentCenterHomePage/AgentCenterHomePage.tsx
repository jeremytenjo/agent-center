import useSWR from 'swr'
import { ArrowUpRightIcon, LayersIcon, SettingsIcon } from 'lucide-react'

import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { apiGet } from '../../utils/api'

type FeaturesResponse = { features: FeatureSummaryView[] }

/**
 * The Agent Center home. It is intentionally a list of capabilities rather than
 * a feature view: agents are the workspace, and each capability owns a part of
 * the work. Feature Manager is the only capability today.
 */
export function AgentCenterHomePage() {
  const { data } = useSWR<FeaturesResponse>('/api/features', (path: string) =>
    apiGet<FeaturesResponse>({ path }),
  )
  const features = data?.features ?? []
  const needingApproval = features.filter(
    (feature) => !feature.approval.approved || feature.approval.stale,
  ).length
  const featureLabel = `${features.length} feature${features.length === 1 ? '' : 's'}`

  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-balance sm:text-4xl">
            Agent Center
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-pretty text-muted-foreground">
            Plan, implement, and verify work from one authoritative feature model.
          </p>
        </div>
        <Button asChild size="sm" className="shrink-0 gap-1.5">
          <a href="#/agent-center/settings/ai-providers">
            <SettingsIcon aria-hidden="true" />
            Settings
          </a>
        </Button>
      </header>

      <section aria-label="Available features" className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          <li>
            <a
              href="#/feature-manager"
              className="group flex items-start gap-4 rounded-xl border border-border bg-card/40 p-4 transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <LayersIcon aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Feature Manager</span>
                  {needingApproval > 0 ? (
                    <Badge tone="warn">
                      {needingApproval} need{needingApproval === 1 ? 's' : ''} approval
                    </Badge>
                  ) : null}
                </span>
                <span className="mt-1 block text-sm text-pretty text-muted-foreground">
                  Plan, implement, and verify work from one authoritative feature model.
                </span>
                <span className="mt-2 block text-xs text-muted-foreground">
                  {features.length === 0
                    ? 'Start with a brief and a planning agent.'
                    : `${featureLabel}. Open the plan, its agents, and the review gates.`}
                </span>
              </span>
              <ArrowUpRightIcon
                aria-hidden="true"
                className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
              />
            </a>
          </li>
        </ul>
      </section>
    </div>
  )
}
