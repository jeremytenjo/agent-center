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

## Tamagui styling standard

- Use `@tamagui/tailwind` components and `className` as the default styling API for reusable UI. Use complete utility class strings so Tamagui can find every variant at build time.
- use classNames instead of the style object
- Every component must declare an optional `className?: string` prop and apply `props.className` to its outermost styleable element, or forward it to the child that owns the visual root. Document an exception for components with no visual root, such as context-only providers.
- Keep Figma-derived variables and styles in `integrations/tamagui/` and consume them through the canonical Tamagui config. Use theme color names such as `bg-default-bg-primary` and `text-default-text-primary` so light and dark modes follow the active theme. Read a color with `useTheme()` only when a non-Tamagui API, such as an SVG prop, needs a resolved color.
- Express reusable sizes, tones, and states as typed component props mapped to class strings or class-based `styled()` variants. Use state modifiers such as `hover:`, `focus-visible:`, `press:`, and `disabled:` for visual states. Use JavaScript state only when the behavior itself needs state.
- Use configured typography classes together, for example `text-label-14 leading-label-14`. Do not spread a generated pixel typography object into a Tamagui text `style`: numeric Tamagui `lineHeight` is a font-size ratio, while generated Figma typography line heights are pixels. For a one-off exact value, use an explicit pixel class such as `leading-[28px]`; keep React Native pixel typography at an adapter boundary that converts it correctly.
- Check changed reusable UI in Storybook in light and dark modes. When typography or layout changes, verify the actual element dimensions and spacing in a browser in addition to TypeScript and lint checks.

Canonical class-first component pattern:

```tsx
import { Text } from '@tamagui/tailwind'

const toneClasses = {
  neutral: 'bg-default-bg-secondary text-default-text-primary',
  brand: 'bg-brand-bg-primary text-brand-text-on-primary',
} as const

type LabelProps = {
  tone?: keyof typeof toneClasses
  className?: string
  children: string
}

export function Label(props: LabelProps) {
  return (
    <Text
      className={`rounded-md px-2 py-1 text-label-14 leading-label-14 hover:underline focus-visible:underline ${toneClasses[props.tone ?? 'neutral']} ${props.className ?? ''}`.trim()}
    >
      {props.children}
    </Text>
  )
}
```
