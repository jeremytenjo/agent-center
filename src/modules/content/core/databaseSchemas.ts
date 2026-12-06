/**
 * The content module's SQLite schemas, registered by the shared database
 * layer. A separate entry point with no other imports, so the database layer
 * does not load the rest of the module.
 */
export { contentDatabaseSchema } from './content/contentDatabaseSchema/contentDatabaseSchema'
export { editorialGenerationDatabaseSchema } from './content/editorialGenerationDatabaseSchema/editorialGenerationDatabaseSchema'
export { publishingDatabaseSchema } from './publishing/publishingDatabaseSchema/publishingDatabaseSchema'
export { writingDatabaseSchema } from './writing/writingDatabaseSchema/writingDatabaseSchema'
