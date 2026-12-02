// @vitest-environment node
// describeError only needs FirebaseError; mock the module that would
// otherwise start Firebase.
import { FirebaseError } from 'firebase/app'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/firebase', () => ({ functions: {} }))

const { describeError } = await import('@/data/functions')

describe('describeError', () => {
  it('passes on the message a function wrote, without the HTTP status the SDK appends', () => {
    const error = new FirebaseError(
      'functions/already-exists',
      'An account with this email already exists. [409]',
    )
    expect(describeError(error)).toBe('An account with this email already exists.')
  })

  it('keeps messages thrown as internal errors', () => {
    const error = new FirebaseError('functions/internal', 'Failed to update the role.')
    expect(describeError(error)).toBe('Failed to update the role.')
  })

  it('replaces placeholder messages with something readable', () => {
    expect(
      describeError(new FirebaseError('functions/internal', 'INTERNAL'), 'Try again.'),
    ).toBe('Try again.')
    expect(
      describeError(
        new FirebaseError('functions/internal', 'internal [500]'),
        'Try again.',
      ),
    ).toBe('Try again.')
  })

  it('explains a refused file upload, which Cloud Storage spells differently', () => {
    const refused = new FirebaseError(
      'storage/unauthorized',
      'User does not have permission.',
    )
    expect(describeError(refused, 'Try again.')).toBe(
      'You do not have permission to do that.',
    )
  })

  it('explains common Firestore failures in plain words', () => {
    expect(
      describeError(
        new FirebaseError('permission-denied', 'Missing or insufficient permissions.'),
      ),
    ).toBe('You do not have permission to do that.')
    expect(describeError(new FirebaseError('unavailable', 'x'))).toMatch(
      /Check your connection/,
    )
  })

  it('falls back for anything that is not a Firebase error', () => {
    expect(describeError(new Error('boom'), 'Could not save.')).toBe('Could not save.')
    expect(describeError('nope')).toBe('Something went wrong.')
  })
})
