import { AppPageHeader } from '../../components/AppPageHeader/AppPageHeader'
import { ContentStudio } from '../../modules/content/ui'

export function ContentStudioPage() {
  return (
    <div className='flex h-screen min-h-0 flex-col bg-background text-foreground'>
      <AppPageHeader page='studio' />
      <main className='min-h-0 flex-1'>
        <ContentStudio scope='global' />
      </main>
    </div>
  )
}
