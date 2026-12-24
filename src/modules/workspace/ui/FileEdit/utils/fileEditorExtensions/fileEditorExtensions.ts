import { EditorView, keymap, type ViewUpdate } from '@codemirror/view'
import { EditorState, type Compartment, type Extension } from '@codemirror/state'
import { basicSetup } from 'codemirror'
import { lintGutter, lintKeymap } from '@codemirror/lint'
import { getActiveWorkspaceId } from '../../../../lib/workspaceScope/workspaceScope'
import { apiPost } from '../../../../../../utils/api/api/api'
import { fileEditLanguage } from '../../fileEditLanguage'
import { fileEditTheme } from '../../fileEditTheme'
import { inlineDiagnostics } from '../../inlineDiagnostics/inlineDiagnostics'
import { definitionHover } from '../../definitionHover/definitionHover'
import { fileEditCompletions } from '../../fileEditCompletions/fileEditCompletions'
import {
  fileEditCommandKeymap,
  fileEditDefinitionClick,
  fileEditHover,
  fileEditSearchExtensions,
  fileEditSettingsExtensions,
  fileEditSignatureHelp,
} from '../../fileEditExtensions/fileEditExtensions'
import type { FileEditSettings } from '../../fileEditSettings'
import { inlineChanges, type InlineChangeHunk } from '../../inlineChanges/inlineChanges'
import { changeGutterClick } from '../changeGutterClick/changeGutterClick'
import { fileDiagnosticsLinter } from '../fileDiagnosticsLinter/fileDiagnosticsLinter'

/** Every CodeMirror extension the file editor mounts with. */
export function fileEditorExtensions(props: {
  path: string
  text: string
  tsEnabled: boolean
  isCancelled: () => boolean
  hunks: () => InlineChangeHunk[]
  onOpenChangePopup: (popup: {
    hunk: InlineChangeHunk
    clientX: number
    clientY: number
  }) => void
  openDefinition: (location: { path: string; line: number; column?: number }) => void
  setDefinitionStatus: (status: string) => void
  settingsCompartment: Compartment
  settings: FileEditSettings
  setDiagnosticError: (error: string) => void
  setDiagnosticCounts: (counts: { errors: number; warnings: number }) => void
  save: () => void
  onUpdate: (update: ViewUpdate) => void
}): Extension[] {
  return [
    EditorState.lineSeparator.of(props.text.includes('\r\n') ? '\r\n' : '\n'),
    basicSetup,
    fileEditTheme,
    inlineChanges,
    ...definitionHover({
      resolve: async (lookup) => {
        if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return false
        const workspaceId = getActiveWorkspaceId()
        const lookupResult = await apiPost<{
          definition: { path: string; line: number; column: number } | null
        }>({
          path: '/api/project/file-definition',
          body: {
            path: props.path,
            text: lookup.text,
            position: lookup.position,
          },
        })
        return (
          !props.isCancelled() &&
          getActiveWorkspaceId() === workspaceId &&
          Boolean(lookupResult.definition)
        )
      },
    }).extensions,
    changeGutterClick({
      hunks: props.hunks,
      onOpen: props.onOpenChangePopup,
    }),
    ...fileEditLanguage({ path: props.path }).extensions,
    fileEditCompletions({
      path: props.path,
      enabled: props.tsEnabled,
    }),
    fileEditSearchExtensions(),
    fileEditHover({ path: props.path, enabled: props.tsEnabled }),
    fileEditSignatureHelp({ path: props.path, enabled: props.tsEnabled }),
    fileEditCommandKeymap({
      path: props.path,
      enabled: props.tsEnabled,
      onNavigate: props.openDefinition,
      onStatus: props.setDefinitionStatus,
    }),
    fileEditDefinitionClick({
      path: props.path,
      enabled: props.tsEnabled,
      onNavigate: props.openDefinition,
      onStatus: props.setDefinitionStatus,
    }),
    props.settingsCompartment.of([...fileEditSettingsExtensions(props.settings)]),
    lintGutter(),
    inlineDiagnostics,
    keymap.of(lintKeymap),
    fileDiagnosticsLinter({
      path: props.path,
      isCancelled: props.isCancelled,
      onUnavailable: props.setDiagnosticError,
      onCounts: props.setDiagnosticCounts,
    }),
    keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          props.save()
          return true
        },
      },
    ]),
    EditorView.updateListener.of(props.onUpdate),
  ]
}
