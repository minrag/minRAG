import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// 生产环境由服务端注入部署根路径对应的 <base>，开发环境回退到站点根路径。
if (!document.querySelector('base')) {
  const base = document.createElement('base')
  base.href = '/'
  document.head.prepend(base)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
