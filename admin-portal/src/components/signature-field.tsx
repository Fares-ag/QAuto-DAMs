import { EraserIcon } from 'lucide-react'
import SignaturePad from 'signature_pad'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'

import { Button } from '@/components/ui/button'

export interface SignatureHandle {
  /** The drawing as a PNG, or null when nothing has been drawn. */
  toBlob: () => Promise<Blob | null>
}

/**
 * A box to sign in, with the mouse or a finger. Ink is always dark on a
 * white ground, whatever the theme, because the image is kept as evidence.
 */
export function SignatureField({
  ref,
  label = 'Signature',
  onChange,
}: {
  ref: Ref<SignatureHandle>
  label?: string
  /** Called with true once there is ink, false after clearing. */
  onChange?: (signed: boolean) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const padRef = useRef<SignaturePad | null>(null)
  const [signed, setSigned] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    // Match the backing store to the displayed size so strokes are crisp.
    const ratio = Math.max(window.devicePixelRatio || 1, 1)
    canvas.width = canvas.offsetWidth * ratio
    canvas.height = canvas.offsetHeight * ratio
    canvas.getContext('2d')?.scale(ratio, ratio)

    const pad = new SignaturePad(canvas, {
      backgroundColor: 'rgb(255, 255, 255)',
      penColor: 'rgb(10, 10, 10)',
    })
    const onEnd = () => {
      setSigned(true)
      onChange?.(true)
    }
    pad.addEventListener('endStroke', onEnd)
    padRef.current = pad
    return () => {
      pad.removeEventListener('endStroke', onEnd)
      pad.off()
      padRef.current = null
    }
    // The pad is created once; onChange is read through the listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(ref, () => ({
    toBlob: () => {
      const pad = padRef.current
      const canvas = canvasRef.current
      if (pad === null || canvas === null || pad.isEmpty()) return Promise.resolve(null)
      return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    },
  }))

  const clear = () => {
    padRef.current?.clear()
    setSigned(false)
    onChange?.(false)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={clear}
          disabled={!signed}
        >
          <EraserIcon aria-hidden />
          Clear
        </Button>
      </div>
      <canvas
        ref={canvasRef}
        aria-label={`${label}: draw here`}
        className="h-36 w-full touch-none rounded-md border bg-white"
      />
    </div>
  )
}
