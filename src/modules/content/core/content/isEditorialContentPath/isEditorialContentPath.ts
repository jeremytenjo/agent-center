import { featureIdSchema } from '../../../../../schemas/ids'

export function isEditorialContentPath(props: { path: string; featuresPath?: string }) {
  const prefix = (props.featuresPath ?? 'features') + '/'
  const withinFeatures = props.path.startsWith(prefix)
    ? props.path.slice(prefix.length)
    : undefined
  const separator = withinFeatures?.indexOf('/') ?? -1
  const featureRelative =
    withinFeatures &&
    separator > 0 &&
    featureIdSchema.safeParse(withinFeatures.slice(0, separator)).success
      ? withinFeatures.slice(separator + 1)
      : undefined
  return {
    editorial:
      props.path === 'content/brand-guidelines.md' ||
      /^content\/(?:context|posts|changelog)(?:\/|$)/.test(featureRelative ?? props.path),
  }
}
