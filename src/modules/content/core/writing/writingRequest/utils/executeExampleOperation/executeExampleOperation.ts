import {
  deleteExample,
  listExamples,
  readExample,
  saveExample,
} from '../../../writingExamples/writingExamples'
import {
  readProfileVersion,
  requireProfile,
} from '../../../writingProfiles/writingProfiles'
import type { WritingStore } from '../../../writingProfiles/writingProfiles'
import type { WritingOperation } from '../writingOperationSchema/writingOperationSchema'
import { checkProfileVersion } from '../checkProfileVersion/checkProfileVersion'

/** A profile's writing examples, read at a profile version or edited on the active one. */
export function executeExampleOperation(props: {
  store: WritingStore
  request: Extract<
    WritingOperation,
    {
      operation:
        | 'example.list'
        | 'example.get'
        | 'example.create'
        | 'example.update'
        | 'example.delete'
    }
  >
}) {
  switch (props.request.operation) {
    case 'example.list':
    case 'example.get': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.profileId,
      })
      const active = props.request.version ?? profile.activeVersion
      readProfileVersion({ store: props.store, profile, version: active })
      if (props.request.operation === 'example.get')
        return readExample({
          store: props.store,
          profileId: profile.id,
          version: active,
          id: props.request.id,
        })
      return listExamples({
        store: props.store,
        profileId: profile.id,
        version: active,
        limit: props.request.limit,
        offset: props.request.offset,
      })
    }
    case 'example.create':
    case 'example.update': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.profileId,
        editable: true,
      })
      if (props.request.operation === 'example.update')
        checkProfileVersion({
          current: profile.activeVersion,
          expected: props.request.expectedVersion,
        })
      return saveExample({
        store: props.store,
        profile,
        input: props.request.input,
        id: props.request.operation === 'example.update' ? props.request.id : undefined,
      })
    }
    case 'example.delete':
      return deleteExample({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.profileId }),
        id: props.request.id,
      })
  }
}
