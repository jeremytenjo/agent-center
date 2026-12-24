import { readWebsiteDocument, writeWebsiteDocument } from '../../../utils/websiteDocument'

/** Keep the existing file when only the timestamp would change, so retries are no-ops. */
export function onlyTimestampChanged(props: {
  current: NonNullable<ReturnType<typeof readWebsiteDocument>>
  document: string
  body: string
}): boolean {
  return (
    writeWebsiteDocument({
      data: { ...props.current.data, updatedAt: undefined },
      body: props.current.body,
    }) ===
    writeWebsiteDocument({
      data: { ...readWebsiteDocument(props.document)!.data, updatedAt: undefined },
      body: props.body,
    })
  )
}
