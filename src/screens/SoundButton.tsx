import { useState } from 'react'
import { isSoundOn, moveSound, setSoundOn } from '../sound'

export function SoundButton() {
  const [on, setOn] = useState(isSoundOn)
  const toggle = () => {
    setSoundOn(!on)
    setOn(!on)
    // Let it be heard when it comes back on.
    if (!on) moveSound()
  }
  return (
    <button className="link sound" onClick={toggle} aria-label="Move sound" aria-pressed={on} title={on ? 'Move sound is on' : 'Move sound is off'}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6.5 9H3v6h3.5L11 19z" fill="currentColor" />
        {on ? <path d="M15 9.2a4 4 0 0 1 0 5.6M18 6.5a8 8 0 0 1 0 11" /> : <path d="m16 9.5 5 5m0-5-5 5" />}
      </svg>
    </button>
  )
}
