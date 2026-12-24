import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface Props {
  title: string
  description?: ReactNode
  children: ReactNode
  /** Chamado por Esc e pelo X. Sem ele, o diálogo só fecha pelas próprias ações. */
  onClose?: () => void
  closeLabel?: string
  className?: string
}

/** Diálogo modal: prende o foco, deixa o fundo inerte e devolve o foco ao fechar. */
export function Dialog({
  title,
  description,
  children,
  onClose,
  closeLabel = 'Fechar',
  className,
}: Props) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const node = panel.current
    if (!node) return
    const previous = document.activeElement
    const layer = node.parentElement
    const background = [...document.body.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== layer && !el.inert,
    )
    background.forEach((el) => (el.inert = true))
    const initial = node.querySelector<HTMLElement>('[data-autofocus]') ?? node
    initial.focus()

    function onKeyDown(e: KeyboardEvent) {
      // Outro diálogo aberto por cima deixa este inerte.
      if (!node || layer?.inert) return
      if (e.key === 'Escape' && close.current) {
        e.preventDefault()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const first = items[0]
      const last = items.at(-1)
      if (!first || !last) {
        e.preventDefault()
        node.focus()
        return
      }
      const active = document.activeElement
      const outside = !node.contains(active)
      if (e.shiftKey && (active === first || active === node || outside)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || outside)) {
        e.preventDefault()
        first.focus()
      }
    }
    // Um clique no fundo tira o foco do painel, e o Esc precisa continuar valendo.
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      background.forEach((el) => (el.inert = false))
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return createPortal(
    <div className="dialog-layer">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-desc` : undefined}
        tabIndex={-1}
        className={`dialog${className ? ` ${className}` : ''}`}
      >
        <div className="dialog-head">
          <h2 id={`${id}-title`}>{title}</h2>
          {onClose && (
            <button
              type="button"
              className="alert-close"
              aria-label={closeLabel}
              onClick={onClose}
            >
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
        {description && (
          <div id={`${id}-desc`} className="dialog-desc">
            {description}
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  )
}
