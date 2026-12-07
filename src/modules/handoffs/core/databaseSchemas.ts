/**
 * The handoffs module's SQLite schema, registered by the shared database
 * layer. A separate entry point with no other imports, so the database layer
 * does not load the rest of the module.
 */
export { handoffsDatabaseSchema } from './handoffsDatabaseSchema/handoffsDatabaseSchema'
