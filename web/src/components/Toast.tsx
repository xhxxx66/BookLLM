import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react'

type ToastType = 'error' | 'success' | 'info'

interface Toast {
  id: number
  message: string
  type: ToastType
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {} })

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = nextId.current++
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4000)
  }, [])

  const removeToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div style={containerStyle}>
        {toasts.map((t) => (
          <div key={t.id} style={{ ...toastStyle, ...typeStyles[t.type] }} onClick={() => removeToast(t.id)}>
            <span style={iconStyle}>{icons[t.type]}</span>
            <span style={msgStyle}>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

const icons: Record<ToastType, string> = {
  error: '✕',
  success: '✓',
  info: 'ℹ',
}

const containerStyle: React.CSSProperties = {
  position: 'fixed',
  top: 20,
  right: 20,
  zIndex: 9999,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  maxWidth: 380,
}

const toastStyle: React.CSSProperties = {
  padding: '12px 16px',
  borderRadius: 10,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  animation: 'slideIn 0.3s ease',
  boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
  fontSize: 14,
  lineHeight: 1.4,
}

const typeStyles: Record<ToastType, React.CSSProperties> = {
  error: { background: '#2d1515', border: '1px solid #ef4444', color: '#fca5a5' },
  success: { background: '#152d1a', border: '1px solid #22c55e', color: '#86efac' },
  info: { background: '#151f2d', border: '1px solid #3b82f6', color: '#93c5fd' },
}

const iconStyle: React.CSSProperties = {
  fontWeight: 700,
  fontSize: 16,
  flexShrink: 0,
  width: 22,
  height: 22,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
}

const msgStyle: React.CSSProperties = {
  flex: 1,
  wordBreak: 'break-word',
}
