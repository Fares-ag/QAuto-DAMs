/**
 * What happens around one asset: its history, comments and issues.
 * Live reads for the asset page, and the writes for comments and issues
 * (CommentService and IssueService in lib/services/firebase_services.dart).
 */
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  type Query,
} from 'firebase/firestore'
import { useEffect, useState } from 'react'

import { auth, db } from '@/lib/firebase'
import { localIso } from '@/lib/format'

import {
  parseComment,
  parseHistoryEntry,
  parseIssue,
  type Comment,
  type HistoryEntry,
  type Issue,
} from './schema/activity'
import type { DocData } from './schema/lenient'

export interface LiveList<T> {
  status: 'loading' | 'ready' | 'error'
  data: T[]
}

/** Subscribes to a query for as long as the component is mounted. */
function useLiveQuery<T>(
  build: () => Query,
  parse: (id: string, data: DocData) => T,
  key: string,
): LiveList<T> {
  const [state, setState] = useState<{ key: string; list: LiveList<T> }>({
    key,
    list: { status: 'loading', data: [] },
  })

  useEffect(() => {
    return onSnapshot(
      build(),
      (snapshot) =>
        setState({
          key,
          list: {
            status: 'ready',
            data: snapshot.docs.map((document) => parse(document.id, document.data())),
          },
        }),
      (error) => {
        console.error(`Listening to ${key} failed`, error)
        setState({ key, list: { status: 'error', data: [] } })
      },
    )
    // `build` and `parse` are fixed per key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // A different asset: show loading until its first snapshot arrives.
  return state.key === key ? state.list : { status: 'loading', data: [] }
}

/** The asset's history, newest first. */
export function useItemHistory(itemId: string): LiveList<HistoryEntry> {
  return useLiveQuery(
    () =>
      query(
        collection(db, 'history'),
        where('itemId', '==', itemId),
        orderBy('timestamp', 'desc'),
        limit(200),
      ),
    parseHistoryEntry,
    `history/${itemId}`,
  )
}

/** The asset's comments, newest first. */
export function useItemComments(itemId: string): LiveList<Comment> {
  return useLiveQuery(
    () =>
      query(
        collection(db, 'comments'),
        where('entityId', '==', itemId),
        orderBy('createdAt', 'desc'),
      ),
    parseComment,
    `comments/${itemId}`,
  )
}

/**
 * Every issue on the asset, open and resolved. (The Flutter app only loads
 * the open ones, so a resolved issue vanishes there.)
 */
export function useItemIssues(itemId: string): LiveList<Issue> {
  const list = useLiveQuery(
    () => query(collection(db, 'issues'), where('itemId', '==', itemId)),
    parseIssue,
    `issues/${itemId}`,
  )
  return {
    status: list.status,
    data: [...list.data].sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
    ),
  }
}

function uid(): string {
  const value = auth.currentUser?.uid
  if (!value) throw new Error('Not signed in')
  return value
}

export async function addComment(itemId: string, content: string): Promise<void> {
  await addDoc(collection(db, 'comments'), {
    entityId: itemId,
    entityType: 'item',
    authorId: uid(),
    content: content.trim(),
    createdAt: Timestamp.now(),
  })
}

export async function deleteComment(commentId: string): Promise<void> {
  await deleteDoc(doc(db, 'comments', commentId))
}

export const ISSUE_PRIORITIES = ['low', 'medium', 'high'] as const
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number]

export async function addIssue(
  itemId: string,
  input: { title: string; description: string; priority: IssuePriority },
): Promise<void> {
  const description = input.description.trim()
  await addDoc(collection(db, 'issues'), {
    itemId,
    title: input.title.trim(),
    status: 'open',
    ...(description === '' ? {} : { description }),
    priority: input.priority,
    reportedBy: uid(),
    createdAt: Timestamp.now(),
  })
}

export async function resolveIssue(issueId: string): Promise<void> {
  await updateDoc(doc(db, 'issues', issueId), {
    status: 'closed',
    closedAt: serverTimestamp(),
    resolvedAt: serverTimestamp(),
    resolvedBy: uid(),
    updatedAt: serverTimestamp(),
  })
}

export async function reopenIssue(issueId: string): Promise<void> {
  await updateDoc(doc(db, 'issues', issueId), {
    status: 'open',
    closedAt: deleteField(),
    resolvedAt: deleteField(),
    resolvedBy: deleteField(),
    updatedAt: serverTimestamp(),
  })
}

/**
 * Adds a reminder to the asset, in the list the Flutter detail screen reads
 * (`customFields.reminders`, lib/widgets/item_action_dialogs.dart).
 */
export async function addReminder(
  itemId: string,
  input: { title: string; date: Date | null; notes: string },
): Promise<void> {
  await updateDoc(doc(db, 'items', itemId), {
    'customFields.reminders': arrayUnion({
      title: input.title.trim(),
      // Without a time zone, as the Operator app writes it: it reads the
      // day straight from the text, so a UTC time would land a day early.
      date: input.date === null ? null : localIso(input.date),
      notes: input.notes.trim(),
      createdAt: localIso(new Date()),
    }),
    updatedAt: serverTimestamp(),
  })
}
