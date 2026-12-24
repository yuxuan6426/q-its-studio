import { createRoot } from 'react-dom/client'
import { StrictMode, Suspense, lazy } from 'react'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/noto-sans-sc'
import './style.css'

const lesson = new URLSearchParams(location.search).get('lesson') === '1'
const Workspace = lesson ? lazy(() => import('./App.tsx')) : lazy(() => import('./studio/Studio.tsx'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense
      fallback={
        <div className="q-loader" role="status">
          正在打开{lesson ? '引导课' : '实验室'}…
        </div>
      }
    >
      <Workspace />
    </Suspense>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .catch(() => window.dispatchEvent(new Event('qits-cache-failed')))
  })
}
