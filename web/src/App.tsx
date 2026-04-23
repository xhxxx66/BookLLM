import { Routes, Route } from 'react-router-dom'
import HomePage from './pages/HomePage'
import ChatPage from './pages/ChatPage'
import FilesPage from './pages/FilesPage'
import { ToastProvider } from './components/Toast'

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:bookId" element={<ChatPage />} />
        <Route path="/files" element={<FilesPage />} />
      </Routes>
    </ToastProvider>
  )
}
