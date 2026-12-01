/**
 * A whole Firestore collection, kept live in memory for the session.
 *
 * The portal filters, counts and reports over complete collections (items
 * especially, because legacy rows match departments by id *or* name), so each
 * collection is listened to once and shared by every screen, instead of being
 * re-downloaded per page as the Flutter portal does.
 *
 * The listener starts when the first component asks for the data and runs
 * until sign-out. No `orderBy`: ordering by a field would silently drop the
 * documents that lack it.
 */
import {
  collection,
  onSnapshot,
  type FirestoreError,
  type Unsubscribe,
} from 'firebase/firestore'
import { useSyncExternalStore } from 'react'

import { db } from '@/lib/firebase'

import type { DocData } from './schema/lenient'

export interface MalformedDoc {
  id: string
  message: string
}

export interface CollectionState<T> {
  status: 'idle' | 'loading' | 'ready' | 'error'
  data: readonly T[]
  /** Documents that could not be read. Shown in Data Audit, never fatal. */
  malformed: readonly MalformedDoc[]
  error: FirestoreError | null
  /** True while the data shown comes from the local cache only. */
  fromCache: boolean
}

export interface LiveCollection<T> {
  readonly path: string
  getState: () => CollectionState<T>
  subscribe: (listener: () => void) => () => void
  /** Restarts the listener after an error. */
  retry: () => void
  /** Stops listening and forgets the data (sign-out). */
  reset: () => void
}

const registry = new Set<LiveCollection<unknown>>()

function idleState<T>(): CollectionState<T> {
  return { status: 'idle', data: [], malformed: [], error: null, fromCache: false }
}

export function createLiveCollection<T>(
  path: string,
  parse: (id: string, data: DocData) => T,
): LiveCollection<T> {
  let state = idleState<T>()
  const listeners = new Set<() => void>()
  const docs = new Map<string, T>()
  const malformed = new Map<string, string>()
  let stop: Unsubscribe | null = null

  const emit = (next: CollectionState<T>) => {
    state = next
    for (const listener of [...listeners]) listener()
  }

  const start = () => {
    if (stop !== null) return
    emit({ ...state, status: 'loading', error: null })

    stop = onSnapshot(
      collection(db, path),
      (snapshot) => {
        for (const change of snapshot.docChanges()) {
          const id = change.doc.id
          if (change.type === 'removed') {
            docs.delete(id)
            malformed.delete(id)
            continue
          }
          try {
            docs.set(id, parse(id, change.doc.data()))
            malformed.delete(id)
          } catch (error) {
            docs.delete(id)
            malformed.set(id, error instanceof Error ? error.message : String(error))
          }
        }
        emit({
          status: 'ready',
          data: [...docs.values()],
          malformed: [...malformed].map(([id, message]) => ({ id, message })),
          error: null,
          fromCache: snapshot.metadata.fromCache,
        })
      },
      (error) => {
        console.error(`Listening to "${path}" failed`, error)
        stop = null
        emit({ ...state, status: 'error', error })
      },
    )
  }

  const live: LiveCollection<T> = {
    path,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      start()
      return () => {
        listeners.delete(listener)
      }
    },
    retry: () => {
      if (state.status === 'error') start()
    },
    reset: () => {
      stop?.()
      stop = null
      docs.clear()
      malformed.clear()
      state = idleState<T>()
      // Components still mounted re-subscribe on their next render; telling
      // them here would restart the listener during sign-out.
    },
  }

  registry.add(live)
  return live
}

/** Stops every collection listener and drops the data. Call on sign-out. */
export function resetLiveCollections(): void {
  for (const live of registry) live.reset()
}

/** Subscribes a component to a live collection. */
export function useLiveCollection<T>(live: LiveCollection<T>): CollectionState<T> {
  return useSyncExternalStore(live.subscribe, live.getState)
}
