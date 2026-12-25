import { useEffect, useRef } from 'react'
import type { Message } from '../game/storage'
import { RATINGS, type Rating } from '../ratings/rate'

function RatingScale({ rating }: { rating: Rating }) {
  return (
    <div className="scale" role="img" aria-label={`Rating: ${rating}`}>
      {RATINGS.map((r) => (
        <div key={r} className={`step ${r.toLowerCase()} ${r === rating ? 'current' : ''}`}>
          <i />
          <span>{r}</span>
        </div>
      ))}
    </div>
  )
}

export function Chat({ messages, onTakeBack }: { messages: Message[]; onTakeBack?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!
    // To the end, but never past the start of the newest message.
    const toEnd = () => {
      const newest = el.lastElementChild as HTMLElement | null
      el.scrollTop = Math.min(el.scrollHeight, (newest?.offsetTop ?? 0) - 5)
    }
    toEnd()
    // The space changes when the buttons or the keyboard appear.
    const watch = new ResizeObserver(toEnd)
    watch.observe(el)
    return () => watch.disconnect()
  }, [messages])

  return (
    <div className="chat" ref={box} role="log" aria-live="polite">
      {messages.map((m, i) => (
        <div key={m.id} className={`bubble ${m.who} ${m.thinking ? 'thinking' : ''} ${m.rating ? 'rated' : ''}`}>
          {m.title && <strong className={`title ${m.rating?.toLowerCase() ?? ''}`}>{m.title}</strong>}
          {m.text && <p>{m.text}</p>}
          {m.rating && <RatingScale rating={m.rating} />}
          {onTakeBack && i === messages.length - 1 && m.who === 'coach' && (
            <button className="link take-back" onClick={onTakeBack}>
              Take back my move
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
