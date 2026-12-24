import { useState } from 'react'
import type {
  WritingPreferenceInput,
  WritingProfileInput,
  WritingStrategyInput,
} from '../../../../schemas/writing.schema'
import { writingPosition } from '../../../../schemas/writing.schema'
import { Button } from '../../../../components/ui/button'
import { Checkbox } from '../../../../components/ui/checkbox'
import { StudioSection, StudioSelect, StudioText } from './StudioControls'

const words = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
const voiceDimensions = writingPosition.shape.dimension.options
const strategyFields = [
  ['objective', 'Communication objective'],
  ['opening', 'Opening guidance'],
  ['length', 'Length guidance'],
  ['formatting', 'Formatting guidance'],
  ['technicalDepth', 'Technical depth'],
  ['media', 'Media recommendations'],
  ['discoverability', 'Discoverability guidance'],
  ['callsToAction', 'Calls to action'],
] as const

export function ListField(props: {
  label: string
  values: string[]
  onChange: (values: string[]) => void
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <StudioText
      label={props.label}
      value={draft ?? props.values.join(', ')}
      onChange={(value) => {
        setDraft(value)
        props.onChange(words(value))
      }}
      placeholder='Comma-separated'
    />
  )
}

export function ProfileForm(props: {
  value: WritingProfileInput
  brand: boolean
  onChange: (value: WritingProfileInput) => void
}) {
  const [dimension, setDimension] = useState<(typeof voiceDimensions)[number]>('tone')
  const [rule, setRule] = useState('')
  const instructions = props.value.instructions
  const update = (patch: Partial<WritingProfileInput['instructions']>) =>
    props.onChange({ ...props.value, instructions: { ...instructions, ...patch } })
  return (
    <>
      <StudioText
        label='Profile name'
        value={props.value.name}
        onChange={(name) => props.onChange({ ...props.value, name })}
      />
      <StudioText
        label='Description'
        value={props.value.description}
        onChange={(description) => props.onChange({ ...props.value, description })}
        multiline
      />
      {props.brand && (
        <label className='flex items-center gap-2'>
          <Checkbox
            checked={props.value.useBrandGuidelines}
            onCheckedChange={(value) =>
              props.onChange({ ...props.value, useBrandGuidelines: value === true })
            }
          />
          Use repository brand guidelines
        </label>
      )}
      {props.value.useBrandGuidelines ? (
        <p className='text-muted-foreground'>
          Edit voice instructions in <code>content/brand-guidelines.md</code>. This
          repository file is authoritative.
        </p>
      ) : (
        <>
          <StudioSection title='Voice characteristics' open>
            <StudioSelect
              label='Voice characteristic'
              value={dimension}
              onChange={(value) =>
                setDimension(writingPosition.shape.dimension.parse(value))
              }
              options={voiceDimensions.map((value) => ({
                value,
                label: value.replace(/[A-Z]/g, (char) => ' ' + char.toLowerCase()),
              }))}
            />
            <StudioText
              label='Voice guidance'
              value={instructions.voice[dimension] ?? ''}
              onChange={(value) => {
                const voice = { ...instructions.voice }
                if (value) voice[dimension] = value
                else delete voice[dimension]
                update({ voice })
              }}
              multiline
            />
            <p className='text-xs text-muted-foreground'>
              {Object.keys(instructions.voice).length} characteristics configured
            </p>
          </StudioSection>
          <ListField
            label='Audience characteristics'
            values={instructions.audience}
            onChange={(audience) => update({ audience })}
          />
          <ListField
            label='Preferred expressions'
            values={instructions.preferredExpressions}
            onChange={(preferredExpressions) => update({ preferredExpressions })}
          />
          <ListField
            label='Discouraged expressions'
            values={instructions.discouragedExpressions}
            onChange={(discouragedExpressions) => update({ discouragedExpressions })}
          />
          <StudioSection title='Mandatory restrictions'>
            {instructions.restrictions.map((item, index) => (
              <div key={index} className='flex flex-col gap-1'>
                <StudioText
                  label={'Restriction ' + (index + 1)}
                  value={item.instruction}
                  onChange={(instruction) =>
                    update({
                      restrictions: instructions.restrictions.map((value, position) =>
                        position === index ? { ...value, instruction } : value,
                      ),
                    })
                  }
                />
                <Button
                  size='xs'
                  variant='outline'
                  className='self-start'
                  onClick={() =>
                    update({
                      restrictions: instructions.restrictions.filter(
                        (_, position) => position !== index,
                      ),
                    })
                  }
                >
                  Remove restriction
                </Button>
              </div>
            ))}
            <StudioText label='New restriction' value={rule} onChange={setRule} />
            <Button
              size='sm'
              variant='outline'
              disabled={!rule.trim()}
              onClick={() => {
                update({
                  restrictions: [
                    ...instructions.restrictions,
                    { instruction: rule.trim() },
                  ],
                })
                setRule('')
              }}
            >
              Add restriction
            </Button>
          </StudioSection>
        </>
      )}
    </>
  )
}

export function StrategyForm(props: {
  value: WritingStrategyInput
  onChange: (value: WritingStrategyInput) => void
}) {
  return (
    <>
      <StudioText
        label='Strategy name'
        value={props.value.name}
        onChange={(name) => props.onChange({ ...props.value, name })}
      />
      <StudioText
        label='Description'
        value={props.value.description}
        onChange={(description) => props.onChange({ ...props.value, description })}
        multiline
      />
      <StudioText
        label='Content format'
        value={props.value.format}
        onChange={(format) => props.onChange({ ...props.value, format })}
      />
      <StudioText
        label='Publishing destination'
        value={props.value.destination ?? ''}
        onChange={(destination) =>
          props.onChange({ ...props.value, destination: destination || undefined })
        }
      />
      <ListField
        label='Audience characteristics'
        values={props.value.audience}
        onChange={(audience) => props.onChange({ ...props.value, audience })}
      />
      <ListField
        label='Content structure'
        values={props.value.structure}
        onChange={(structure) => props.onChange({ ...props.value, structure })}
      />
      {strategyFields.map(([key, label]) => (
        <StudioText
          key={key}
          label={label}
          value={props.value[key] ?? ''}
          onChange={(value) =>
            props.onChange({ ...props.value, [key]: value || undefined })
          }
          multiline
        />
      ))}
      <ListField
        label='Quality criteria'
        values={props.value.qualityCriteria}
        onChange={(qualityCriteria) =>
          props.onChange({ ...props.value, qualityCriteria })
        }
      />
      <StudioSection title='Structured recommendations'>
        {props.value.recommendations.map((item, index) => (
          <div className='flex flex-col gap-1' key={index}>
            <StudioSelect
              label='Dimension'
              value={item.dimension}
              options={voiceDimensions.map((value) => ({ value, label: value }))}
              onChange={(value) =>
                props.onChange({
                  ...props.value,
                  recommendations: props.value.recommendations.map((existing, position) =>
                    position === index
                      ? {
                          ...existing,
                          dimension: writingPosition.shape.dimension.parse(value),
                        }
                      : existing,
                  ),
                })
              }
            />
            <StudioText
              label='Choice'
              value={item.choice}
              onChange={(choice) =>
                props.onChange({
                  ...props.value,
                  recommendations: props.value.recommendations.map((existing, position) =>
                    position === index ? { ...existing, choice } : existing,
                  ),
                })
              }
            />
            <Button
              size='xs'
              variant='outline'
              className='self-start'
              onClick={() =>
                props.onChange({
                  ...props.value,
                  recommendations: props.value.recommendations.filter(
                    (_, position) => position !== index,
                  ),
                })
              }
            >
              Remove recommendation
            </Button>
          </div>
        ))}
        <Button
          size='sm'
          variant='outline'
          onClick={() =>
            props.onChange({
              ...props.value,
              recommendations: [
                ...props.value.recommendations,
                { dimension: 'tone', choice: '' },
              ],
            })
          }
        >
          Add structured recommendation
        </Button>
      </StudioSection>
    </>
  )
}

export function PreferenceForm(props: {
  value: WritingPreferenceInput
  onChange: (value: WritingPreferenceInput) => void
}) {
  const position = props.value.rule.position
  const updatePosition = (next: WritingPreferenceInput['rule']['position']) =>
    props.onChange({ ...props.value, rule: { ...props.value.rule, position: next } })
  return (
    <>
      <StudioText
        label='Editorial instruction'
        value={props.value.rule.instruction}
        onChange={(instruction) =>
          props.onChange({ ...props.value, rule: { ...props.value.rule, instruction } })
        }
        multiline
      />
      <StudioSelect
        label='Intent'
        value={props.value.intent}
        onChange={(value) =>
          props.onChange({
            ...props.value,
            intent: value === 'mandatory' ? value : 'flexible',
          })
        }
        options={[
          { value: 'flexible', label: 'Flexible preference' },
          { value: 'mandatory', label: 'Mandatory restriction' },
        ]}
      />
      <ListField
        label='Applicable formats'
        values={props.value.formats}
        onChange={(formats) => props.onChange({ ...props.value, formats })}
      />
      <label className='flex items-center gap-2'>
        <Checkbox
          checked={props.value.enabled}
          onCheckedChange={(checked) =>
            props.onChange({ ...props.value, enabled: checked === true })
          }
        />
        Enabled
      </label>
      <label className='flex items-center gap-2'>
        <Checkbox
          checked={Boolean(position)}
          onCheckedChange={(checked) =>
            updatePosition(
              checked ? { dimension: 'tone', choice: '', stance: 'require' } : undefined,
            )
          }
        />
        Check a structured position
      </label>
      {position && (
        <>
          <StudioSelect
            label='Dimension'
            value={position.dimension}
            onChange={(dimension) =>
              updatePosition({
                ...position,
                dimension: writingPosition.shape.dimension.parse(dimension),
              })
            }
            options={voiceDimensions.map((value) => ({ value, label: value }))}
          />
          <StudioSelect
            label='Stance'
            value={position.stance}
            onChange={(value) =>
              updatePosition({
                ...position,
                stance: value === 'avoid' ? value : 'require',
              })
            }
            options={[
              { value: 'require', label: 'Require' },
              { value: 'avoid', label: 'Avoid' },
            ]}
          />
          <StudioText
            label='Choice'
            value={position.choice}
            onChange={(choice) => updatePosition({ ...position, choice })}
          />
        </>
      )}
    </>
  )
}
