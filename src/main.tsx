import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import NewSongToast from './components/NewSongToast'
import { StoreProvider } from './store'
import { setupAutoUpdate } from './pwa'

// Нова версія має доїжджати сама, без «закрий і відкрий застосунок»
setupAutoUpdate()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
      {/* Поверх будь-якого екрана — навіть коли відкрита пісня на весь екран */}
      <NewSongToast />
    </StoreProvider>
  </StrictMode>,
)
