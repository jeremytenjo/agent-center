export type ProjectDestination = {
  path: string
  error?: string
  recovery?: 'commit' | 'register'
}

export type ProjectCreationResult =
  | { status: 'created'; project: { path: string; name: string } }
  | {
      status: 'failed'
      error: string
      reveal?: boolean
      recovery?: 'commit' | 'register'
    }
