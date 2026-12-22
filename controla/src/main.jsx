import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import App from './App.jsx'


import { AuthProvider } from './contexts/AuthContext';

// /admin = página de administração (separada do app, com login próprio); qualquer outro endereço = app normal.
// Carregada sob demanda: quem usa o app não baixa o código do painel de administração.
// eslint-disable-next-line react-refresh/only-export-components
const AdminApp = lazy(() => import('./AdminApp.jsx'))
const ehAdmin = window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      {ehAdmin ? (
        <Suspense fallback={null}>
          <AdminApp />
        </Suspense>
      ) : (
        <App />
      )}
    </AuthProvider>
  </StrictMode>,
)
