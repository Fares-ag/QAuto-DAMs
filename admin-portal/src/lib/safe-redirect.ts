/**
 * Where to send someone after sign-in. Only same-site paths are accepted, so
 * a crafted `?redirect=` link cannot bounce an administrator to another site.
 */
export function safeRedirectTarget(value: string | undefined): string {
  if (value === undefined || value === '') return '/'

  // A path on this site starts with exactly one slash. "//host" and "/\host"
  // are read by browsers as another origin.
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return '/'
  if (value.includes('\\')) return '/'
  for (const char of value) {
    if (char.charCodeAt(0) < 0x20) return '/'
  }

  // Never bounce back to the sign-in screens themselves.
  const path = value.split(/[?#]/)[0] ?? ''
  if (path === '/login' || path === '/no-access') return '/'
  if (path.startsWith('/login/') || path.startsWith('/no-access/')) return '/'

  return value
}
