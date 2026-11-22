import { resolveRepositoryRoot } from '../../core/repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'

/**
 * The repository the Vite server reads and writes. A nested integration lives
 * at `<host>/integrations/agent-center`, so its server must target the host
 * repository rather than the integration directory.
 */
export async function resolveServerRoot(props: {
  integrationDirectory: string
  configured?: string
}): Promise<{ root: string }> {
  try {
    const repository = await resolveRepositoryRoot({
      cwd: props.integrationDirectory,
      ...(props.configured ? { root: props.configured } : {}),
    })
    return { root: repository.root }
  } catch (error) {
    // Without a configured root, keep the previous behavior for directories
    // that are not a Feature Manager repository yet.
    if (props.configured) throw error
    return { root: props.integrationDirectory }
  }
}
