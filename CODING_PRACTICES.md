# CODING_PRACTICES.md

- Use TypeScript.
- Use `type` instead of `interface` for all type definitions
- use the {}[] format for array types
- Prefer simple, explicit code.
- When creating function files, always add them in a folder named after the function name
- Keep non-reusable helper functions used by only one module in that module's `utils/` folder; promote them to shared locations only when they have multiple production callers.
- Reuse existing code before creating abstractions.
- Keep files focused.
- Avoid duplication and unrelated refactors.
- Use shared theme tokens instead of hardcoded design values.
- Always use objects as a functions arguments named props
- use maps and for each instead of for loops
- Do not spread the props object in the function
- Do not destructure the props object in the function, use props.propertyName directly
- Do not assign props to local variables, use props.propertyName directly throughout the function
- Always return an object with a key named based on the returned data

