import type { ReactNode } from 'react'

import { Label } from '@/components/ui/label'

interface FormFieldProps {
  /** The id of the control inside, so the label focuses it. */
  htmlFor: string
  label: string
  /** Marks the label "(optional)". */
  optional?: boolean
  /** A line of help under the control. */
  hint?: ReactNode
  /** A validation message; replaces the hint. */
  error?: string
  children: ReactNode
}

/** A labelled form control with its hint or error underneath. */
export function FormField({
  htmlFor,
  label,
  optional = false,
  hint,
  error,
  children,
}: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {optional ? (
          <span className="text-muted-foreground font-normal">(optional)</span>
        ) : null}
      </Label>
      {children}
      {error ? (
        <p role="alert" className="text-danger text-xs font-medium">
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  )
}
