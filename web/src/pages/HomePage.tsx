import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchBooks, deleteBook, type BookMeta } from '../api/books'
import NotebookCard from '../components/NotebookCard'
import UploadCard from '../components/UploadCard'
import { useToast } from '../components/Toast'

export default function HomePage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [books, setBooks] = useState<BookMeta[]>([])
  const [loading, setLoading] = useState(true)

  const loadBooks = useCallback(async () => {
    try {
      const data = await fetchBooks()
      setBooks(data)
    } catch {
      showToast('获取书籍列表失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    loadBooks()
    const interval = setInterval(loadBooks, 5000)
    return () => clearInterval(interval)
  }, [loadBooks])

  const handleDelete = async (id: string) => {
    const book = books.find((b) => b.id === id)
    if (!book) return
    if (!window.confirm(`确定删除《${book.name}》？此操作不可撤销。`)) return
    try {
      await deleteBook(id)
      setBooks((prev) => prev.filter((b) => b.id !== id))
      showToast(`《${book.name}》已删除`, 'success')
    } catch {
      showToast('删除失败', 'error')
    }
  }

  return (
    <div style={pageStyle}>
      <header style={headerStyle}>
        <div style={logoStyle}>
          <span style={logoIcon}>📚</span>
          <span style={logoText}>NotebookLLM</span>
        </div>
        <div style={navStyle}>
          <button style={navBtn} onClick={() => navigate('/chat')}>
            💬 自由对话
          </button>
          <button style={navBtn} onClick={() => navigate('/files')}>
            📁 我的文件
          </button>
        </div>
      </header>

      <main style={mainStyle}>
        <h2 style={titleStyle}>我的笔记本</h2>
        <p style={subtitleStyle}>上传书籍，与 AI 一起阅读和分析</p>

        {loading ? (
          <div style={loadingStyle}>加载中...</div>
        ) : (
          <div style={gridStyle}>
            <UploadCard onUploadComplete={loadBooks} />
            {books.map((book) => (
              <NotebookCard key={book.id} book={book} onDelete={handleDelete} />
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
}

const headerStyle: React.CSSProperties = {
  padding: '16px 32px',
  borderBottom: '1px solid var(--border)',
  background: 'var(--bg-secondary)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
}

const logoStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
}

const logoIcon: React.CSSProperties = {
  fontSize: 24,
}

const logoText: React.CSSProperties = {
  fontSize: 20,
  fontWeight: 700,
  letterSpacing: '-0.5px',
}

const navStyle: React.CSSProperties = {
  display: 'flex',
  gap: 10,
}

const navBtn: React.CSSProperties = {
  background: 'var(--accent-dim)',
  color: 'var(--accent)',
  fontSize: 14,
  fontWeight: 500,
  padding: '8px 16px',
  borderRadius: 'var(--radius-sm)',
  transition: 'background 0.2s',
}

const mainStyle: React.CSSProperties = {
  flex: 1,
  padding: '40px 32px',
  maxWidth: 1000,
  width: '100%',
  margin: '0 auto',
}

const titleStyle: React.CSSProperties = {
  fontSize: 28,
  fontWeight: 700,
  marginBottom: 8,
}

const subtitleStyle: React.CSSProperties = {
  color: 'var(--text-secondary)',
  fontSize: 15,
  marginBottom: 32,
}

const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
  gap: 16,
}

const loadingStyle: React.CSSProperties = {
  textAlign: 'center',
  padding: '60px 0',
  color: 'var(--text-muted)',
  fontSize: 16,
}
