import { ArrowLeftIcon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { ContentStudio } from '../../modules/content/ui'

export function ContentStudioPage() {
  return (
    <main className='flex h-screen min-h-0 flex-col bg-background text-foreground'>
      <header className='flex shrink-0 flex-wrap items-center gap-4 border-b px-6 py-4'>
        <Button variant='outline' size='sm' asChild>
          <a href='#/projects'>
            <ArrowLeftIcon data-icon='inline-start' />
            Projects
          </a>
        </Button>
        <h1 className='text-xl font-semibold tracking-tight'>Content Studio</h1>
      </header>
      <div className='min-h-0 flex-1'>
        <ContentStudio scope='global' />
      </div>
    </main>
  )
}
