import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export interface Option {
  value: string
  label: string
}

interface OptionSelectProps {
  id: string
  /** The chosen option's value, or null for none. */
  value: string | null
  onChange: (value: string | null) => void
  options: readonly Option[]
  placeholder?: string
  /** Adds a first entry that clears the choice, labelled with this text. */
  noneLabel?: string
  disabled?: boolean
  invalid?: boolean
  /** An accessible name, for a select that has no visible label. */
  ariaLabel?: string
}

// Radix Select cannot use an empty string as an item value.
const NONE = '__none__'

/** A dropdown over a list of records, with an optional "none" entry. */
export function OptionSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  noneLabel,
  disabled,
  invalid,
  ariaLabel,
}: OptionSelectProps) {
  return (
    <Select
      value={value ?? (noneLabel ? NONE : '')}
      onValueChange={(next) => onChange(next === NONE ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        className="bg-card w-full"
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel ? <SelectItem value={NONE}>{noneLabel}</SelectItem> : null}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
