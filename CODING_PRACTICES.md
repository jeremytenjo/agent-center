# CODING_PRACTICES.md

- Use TypeScript.
- Use `type` instead of `interface` for all type definitions
- use the {}[] format for array types
- Prefer simple, explicit code.
- When creating function files, always add them in a folder named after the function name
- Keep non-reusable helper functions used by only one module in that module's `utils/` folder; promote them to shared locations only when they have multiple production callers.
- Reuse existing code before creating abstractions.
- Keep files and functions focused. Source files stay under 600 lines (`tests/architecture.test.ts`) and functions within 150 lines of code (`tests/functionSize.test.ts`). Entries in `tests/architecture/oversizedFiles.json` and `tests/architecture/oversizedFunctions.json` may only shrink. Split a file or function instead of raising its allowance.
- Avoid duplication and unrelated refactors.
- Use shared theme tokens instead of hardcoded design values.
- Always use objects as a functions arguments named props. Destructuring props is fine when it reads better.
- use maps and for each instead of for loops
- Do not spread the props object in the function
- Always return an object with a key named based on the returned data
