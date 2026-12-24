import { useState } from 'react'
import type { WritingExampleInput } from '../../../../../schemas/writing.schema'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { StudioError, StudioSection, StudioSelect, StudioText } from '../StudioControls'
import type { StudioProject } from '../studioApi'
import { ListField } from '../WritingForms'

type ExampleProps = {
  value: WritingExampleInput
  onChange: (value: WritingExampleInput) => void
}

/** Where an example came from and what it applies to. */
function ExampleAttribution(props: ExampleProps) {
  return (
    <StudioSection title='Attribution and applicability'>
      <StudioText
        label='Content format'
        value={props.value.format}
        onChange={(format) => props.onChange({ ...props.value, format })}
      />
      <StudioText
        label='Publishing platform'
        value={props.value.platform ?? ''}
        onChange={(platform) =>
          props.onChange({ ...props.value, platform: platform || undefined })
        }
      />
      <StudioText
        label='Original author'
        value={props.value.originalAuthor ?? ''}
        onChange={(originalAuthor) =>
          props.onChange({
            ...props.value,
            originalAuthor: originalAuthor || undefined,
          })
        }
      />
      <StudioText
        label='Source URL'
        value={props.value.sourceUrl ?? ''}
        onChange={(sourceUrl) =>
          props.onChange({ ...props.value, sourceUrl: sourceUrl || undefined })
        }
      />
      <ListField
        label='Audience'
        values={props.value.audience}
        onChange={(audience) => props.onChange({ ...props.value, audience })}
      />
      <ListField
        label='Tags'
        values={props.value.tags}
        onChange={(tags) => props.onChange({ ...props.value, tags })}
      />
      <ListField
        label='Qualities you like'
        values={props.value.likes}
        onChange={(likes) => props.onChange({ ...props.value, likes })}
      />
      <ListField
        label='Qualities you dislike'
        values={props.value.dislikes}
        onChange={(dislikes) => props.onChange({ ...props.value, dislikes })}
      />
      <StudioText
        label='Personal notes'
        value={props.value.notes}
        onChange={(notes) => props.onChange({ ...props.value, notes })}
        multiline
      />
    </StudioSection>
  )
}

/** Limits a personal example to chosen projects, keeping ones no longer listed. */
function ExampleProjectAccess(props: ExampleProps & { projects: StudioProject[] }) {
  const selectedProjects = props.value.allowedProjectIds ?? []
  return (
    <StudioSection title='Project access'>
      <label className='flex items-center gap-2'>
        <Checkbox
          checked={Boolean(props.value.allowedProjectIds)}
          onCheckedChange={(checked) =>
            props.onChange({
              ...props.value,
              allowedProjectIds: checked ? [] : undefined,
            })
          }
        />
        Restrict to selected projects
      </label>
      {props.value.allowedProjectIds &&
        [
          ...new Map(
            [
              ...props.projects,
              ...selectedProjects
                .filter((id) => !props.projects.some((item) => item.projectId === id))
                .map((id) => ({ projectId: id, name: id })),
            ].map((item) => [item.projectId, item]),
          ).values(),
        ].map((item) => (
          <label key={item.projectId} className='flex items-center gap-2'>
            <Checkbox
              checked={selectedProjects.includes(item.projectId)}
              onCheckedChange={(checked) =>
                props.onChange({
                  ...props.value,
                  allowedProjectIds: checked
                    ? [...selectedProjects, item.projectId]
                    : selectedProjects.filter((id) => id !== item.projectId),
                })
              }
            />
            {item.name}
          </label>
        ))}
    </StudioSection>
  )
}

export function ExampleForm(props: {
  value: WritingExampleInput
  projects: StudioProject[]
  personal: boolean
  onChange: (value: WritingExampleInput) => void
}) {
  const [importError, setImportError] = useState<unknown>()
  return (
    <>
      <StudioText
        label='Example text'
        value={props.value.text}
        onChange={(text) => props.onChange({ ...props.value, text })}
        multiline
      />
      <label className='flex flex-col gap-1 text-sm'>
        Import selected text or Markdown file
        <input
          type='file'
          accept='.txt,.md,.markdown,text/plain,text/markdown'
          onChange={async (event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            setImportError(undefined)
            try {
              if (file.size > 64 * 1024)
                throw new Error('Choose a text or Markdown file of at most 64 KiB.')
              const text = new TextDecoder('utf-8', { fatal: true }).decode(
                await file.arrayBuffer(),
              )
              props.onChange({
                ...props.value,
                text,
                title: props.value.title || file.name.replace(/\.[^.]+$/, ''),
              })
            } catch (error) {
              setImportError(error)
            }
          }}
        />
      </label>
      <StudioError error={importError} />
      <StudioText
        label='Example title'
        value={props.value.title}
        onChange={(title) => props.onChange({ ...props.value, title })}
      />
      <StudioSelect
        label='Classification'
        value={props.value.classification}
        onChange={(value) =>
          props.onChange({
            ...props.value,
            classification: value === 'user-authored' ? value : 'external-inspiration',
          })
        }
        options={[
          { value: 'user-authored', label: 'My writing' },
          { value: 'external-inspiration', label: 'External inspiration' },
        ]}
      />
      <ExampleAttribution value={props.value} onChange={props.onChange} />
      {props.personal && (
        <ExampleProjectAccess
          value={props.value}
          projects={props.projects}
          onChange={props.onChange}
        />
      )}
    </>
  )
}
