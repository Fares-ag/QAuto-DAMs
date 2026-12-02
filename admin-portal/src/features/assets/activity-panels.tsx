import { CheckIcon, Loader2Icon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { useAdmin } from '@/auth/use-auth'
import { OptionSelect } from '@/components/option-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useStaff, useUsers } from '@/data/collections'
import { describeError } from '@/data/functions'
import {
  addComment,
  addIssue,
  deleteComment,
  ISSUE_PRIORITIES,
  reopenIssue,
  resolveIssue,
  useItemComments,
  useItemHistory,
  useItemIssues,
  type IssuePriority,
} from '@/data/item-activity'
import { historySubtitle, historyTitle } from '@/data/schema/activity'
import { formatDateTime } from '@/lib/format'

/** A function from a uid to the person's name, falling back to "Unknown user". */
function usePersonName(): (uid: string | null) => string {
  const users = useUsers()
  const staff = useStaff()
  return useMemo(() => {
    const names = new Map<string, string>()
    for (const member of staff.data) names.set(member.id, member.displayName)
    for (const user of users.data) names.set(user.id, user.displayName)
    return (uid) => (uid ? (names.get(uid) ?? 'Unknown user') : 'Unknown user')
  }, [users.data, staff.data])
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {[0, 1, 2].map((row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  )
}

const failure = (what: string) => (
  <p className="text-danger text-sm">Could not load the {what}.</p>
)

/** Everything that has happened to the asset, newest first. */
export function HistoryPanel({ itemId }: { itemId: string }) {
  const history = useItemHistory(itemId)
  const nameOf = usePersonName()

  if (history.status === 'loading') return <PanelSkeleton />
  if (history.status === 'error') return failure('history')
  if (history.data.length === 0) {
    return <p className="text-muted-foreground text-sm">Nothing has been recorded yet.</p>
  }
  return (
    <ol aria-label="History" className="flex flex-col divide-y">
      {history.data.map((entry) => {
        const detail = historySubtitle(entry)
        return (
          <li key={entry.id} className="flex flex-col gap-0.5 py-2.5">
            <p className="text-sm font-medium">{historyTitle(entry)}</p>
            {detail ? <p className="text-muted-foreground text-sm">{detail}</p> : null}
            <p className="text-muted-foreground text-xs">
              {nameOf(entry.actorId)} · {formatDateTime(entry.timestamp)}
              {entry.signatureUrl ? (
                <>
                  {' · '}
                  <a
                    href={entry.signatureUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-foreground underline underline-offset-2"
                  >
                    View signature
                  </a>
                </>
              ) : null}
            </p>
          </li>
        )
      })}
    </ol>
  )
}

export function CommentsPanel({ itemId }: { itemId: string }) {
  const admin = useAdmin()
  const comments = useItemComments(itemId)
  const nameOf = usePersonName()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (text.trim() === '') return
    setSaving(true)
    try {
      await addComment(itemId, text)
      setText('')
    } catch (error) {
      toast.error(describeError(error, 'Could not add the comment. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  const remove = (commentId: string) => {
    deleteComment(commentId).catch((error: unknown) =>
      toast.error(describeError(error, 'Could not delete the comment. Try again.')),
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
        <Textarea
          aria-label="New comment"
          rows={2}
          placeholder="Add a comment"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div>
          <Button type="submit" size="sm" disabled={saving || text.trim() === ''}>
            {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            Add comment
          </Button>
        </div>
      </form>

      {comments.status === 'loading' ? (
        <PanelSkeleton />
      ) : comments.status === 'error' ? (
        failure('comments')
      ) : comments.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No comments yet.</p>
      ) : (
        <ul aria-label="Comments" className="flex flex-col divide-y">
          {comments.data.map((comment) => (
            <li key={comment.id} className="flex items-start gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm whitespace-pre-wrap">{comment.content}</p>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {nameOf(comment.authorId)} · {formatDateTime(comment.createdAt)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Delete comment"
                onClick={() => remove(comment.id)}
                // The rules let authors and admins delete; everyone here is an admin.
                disabled={!admin.rulesEnforced && comment.authorId !== admin.user.uid}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const PRIORITY_LABELS: Record<IssuePriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export function IssuesPanel({ itemId }: { itemId: string }) {
  const issues = useItemIssues(itemId)
  const nameOf = usePersonName()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<IssuePriority>('medium')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (title.trim() === '') return
    setSaving(true)
    try {
      await addIssue(itemId, { title, description, priority })
      setTitle('')
      setDescription('')
      setPriority('medium')
    } catch (error) {
      toast.error(describeError(error, 'Could not report the issue. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  const change = (action: Promise<void>) => {
    action.catch((error: unknown) =>
      toast.error(describeError(error, 'Could not update the issue. Try again.')),
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Issue title"
            placeholder="What is wrong?"
            className="min-w-48 flex-1"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <div className="w-32">
            <OptionSelect
              id="issue-priority"
              ariaLabel="Issue priority"
              value={priority}
              onChange={(value) =>
                setPriority(ISSUE_PRIORITIES.find((entry) => entry === value) ?? 'medium')
              }
              options={ISSUE_PRIORITIES.map((value) => ({
                value,
                label: PRIORITY_LABELS[value],
              }))}
            />
          </div>
        </div>
        <Textarea
          aria-label="Issue details"
          rows={2}
          placeholder="Details (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <div>
          <Button type="submit" size="sm" disabled={saving || title.trim() === ''}>
            {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            Report issue
          </Button>
        </div>
      </form>

      {issues.status === 'loading' ? (
        <PanelSkeleton />
      ) : issues.status === 'error' ? (
        failure('issues')
      ) : issues.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">No issues reported.</p>
      ) : (
        <ul aria-label="Issues" className="flex flex-col divide-y">
          {issues.data.map((issue) => {
            const closed = issue.status === 'closed'
            return (
              <li key={issue.id} className="flex items-start gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span
                      className={
                        closed ? 'text-muted-foreground line-through' : undefined
                      }
                    >
                      {issue.title}
                    </span>
                    <span
                      className="rounded-full px-2 py-px text-[11px] font-semibold"
                      style={{
                        color: `var(--status-${closed ? 'active' : 'maintenance'})`,
                        backgroundColor: `var(--status-${closed ? 'active' : 'maintenance'}-bg)`,
                      }}
                    >
                      {closed ? 'Resolved' : 'Open'}
                    </span>
                    {issue.priority ? (
                      <span className="text-muted-foreground text-xs font-normal capitalize">
                        {issue.priority} priority
                      </span>
                    ) : null}
                  </p>
                  {issue.description ? (
                    <p className="text-muted-foreground text-sm whitespace-pre-wrap">
                      {issue.description}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {nameOf(issue.reportedBy)} · {formatDateTime(issue.createdAt)}
                  </p>
                </div>
                {closed ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => change(reopenIssue(issue.id))}
                  >
                    <RotateCcwIcon aria-hidden />
                    Reopen
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => change(resolveIssue(issue.id))}
                  >
                    <CheckIcon aria-hidden />
                    Resolve
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
