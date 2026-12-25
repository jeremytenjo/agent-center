import { useEffect } from 'react'
import type { Preview } from '@storybook/react-vite'

import '../src/app/styles.css'

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Color theme',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          { value: 'dark', title: 'Dark' },
          { value: 'light', title: 'Light' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: 'dark',
  },
  decorators: [
    (Story, context) => {
      const theme = context.globals.theme === 'light' ? 'light' : 'dark'
      useEffect(() => {
        const root = document.documentElement
        root.classList.toggle('dark', theme === 'dark')
      }, [theme])
      return (
        <div className='min-h-screen bg-background p-6 text-foreground'>
          <div className='mx-auto max-w-2xl'>
            <Story />
          </div>
        </div>
      )
    },
  ],
}

export default preview
