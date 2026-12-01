import { useMemo, useState } from 'react'

/**
 * State for a dialog that acts on one row ("edit this user", "delete that
 * role"). The target is kept after the dialog closes, so its title and text
 * do not blank out during the closing animation.
 */
export function useDialogTarget<T>() {
  const [state, setState] = useState<{ target: T | null; open: boolean }>({
    target: null,
    open: false,
  })

  // Stable functions, so table columns that call them never need rebuilding.
  const actions = useMemo(
    () => ({
      show: (target: T) => setState({ target, open: true }),
      hide: () => setState((current) => ({ ...current, open: false })),
    }),
    [],
  )

  return { target: state.target, open: state.open, ...actions }
}
