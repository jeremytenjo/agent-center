import { createServer, type Server } from 'node:net'

/** A free local port for a new preview server. */
export function allocatePreviewPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close()
        reject(new Error('Could not allocate a preview port.'))
        return
      }
      server.close(() => resolve(address.port))
    })
  })
}

/** Holds a paused preview's port so it is free again when the preview resumes. */
export async function reservePreviewPort(port: number): Promise<Server> {
  const reservation = createServer()
  await new Promise<void>((resolve, reject) => {
    reservation.once('error', reject)
    reservation.listen(port, '127.0.0.1', () => resolve())
  })
  return reservation
}

export function releasePreviewPort(reservation: Server): Promise<void> {
  return new Promise<void>((resolve) => reservation.close(() => resolve()))
}
