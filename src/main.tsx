import '@fontsource-variable/figtree'
import '@fontsource-variable/playfair-display'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

// iPhone Safari does not shrink the page for the keyboard, so follow the visible area ourselves.
const viewport = window.visualViewport
if (viewport) {
  const fit = () => {
    document.documentElement.style.setProperty('--app-height', `${viewport.height}px`)
    document.documentElement.classList.toggle('keyboard', window.innerHeight - viewport.height > 120)
    window.scrollTo(0, 0)
  }
  viewport.addEventListener('resize', fit)
  fit()
}

createRoot(document.getElementById('root')!).render(<App />)
