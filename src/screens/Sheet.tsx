import { useEffect, useRef, type ReactNode } from 'react'

/** A panel over the bottom of the screen. Tapping outside or Escape closes it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
