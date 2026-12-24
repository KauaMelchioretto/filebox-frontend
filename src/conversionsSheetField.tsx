import { useId } from 'react'
import type { SheetList } from './api/types'
import { CSV_NOTICE, hiddenSheetsNote } from './conversions'

/** Escolha da aba de um XLSX, com o que o CSV deixa de fora. */
export function SheetField({
  list,
  value,
  onChange,
  disabled,
}: {
  list: SheetList
  value: number | null
  onChange: (index: number) => void
  disabled?: boolean
}) {
  const id = useId()
  const several = list.sheets.length > 1
  return (
    <div className="field sheet-field">
      {several && (
        <>
          <label htmlFor={id}>Aba</label>
          <select
            id={id}
            value={value ?? ''}
            disabled={disabled}
            aria-describedby={`${id}-hint`}
            onChange={(e) => onChange(Number(e.target.value))}
          >
            <option value="" disabled>
              Selecione a aba
            </option>
            {list.sheets.map((s) => (
              <option key={s.index} value={s.index}>
                {s.name}
              </option>
            ))}
          </select>
        </>
      )}
      <p className="hint" id={`${id}-hint`}>
        {CSV_NOTICE} {hiddenSheetsNote(list.hidden_sheets)}
      </p>
    </div>
  )
}
