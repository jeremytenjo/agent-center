import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { ContentStudio } from '../../modules/content/ui'

export function ContentStudioPage() {
  return (
    <main className='h-screen min-h-0 bg-background text-foreground'>
      <ContentStudio
        scope='global'
        leading={
          <div className='flex shrink-0 items-center gap-2'>
            <Button variant='ghost' size='icon-sm' asChild>
              <a href='#/projects' aria-label='Projects' title='Projects'>
                <ArrowLeftIcon />
              </a>
            </Button>
            <h1 className='text-base font-semibold'>Content Studio</h1>
          </div>
        }
      />
    </main>
  )
}
