/**
 * Variables that make agy sign in with an API key or a Google Cloud project
 * instead of the person's Google account. Agent Center always runs Antigravity
 * on that account's plan, so an ambient key in the shell never switches usage
 * to API billing.
 */
export const STRIPPED_ANTIGRAVITY_VARIABLES = [
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_GENAI_USE_GCA',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CLOUD_PROJECT',
  'GOOGLE_CLOUD_PROJECT_ID',
  'GOOGLE_CLOUD_LOCATION',
  'GOOGLE_CLOUD_QUOTA_PROJECT',
  'GCLOUD_PROJECT',
  'CLOUDSDK_CORE_PROJECT',
]

const stripped = new Set(STRIPPED_ANTIGRAVITY_VARIABLES)

/** The environment agy runs with: the given one, without Google API key or Cloud project settings. */
export function antigravityEnvironment(props: {
  env: NodeJS.ProcessEnv
}): NodeJS.ProcessEnv {
  return Object.fromEntries(
    // Windows names are case-insensitive, so compare them upper-cased.
    Object.entries(props.env).filter(([name]) => !stripped.has(name.toUpperCase())),
  )
}
