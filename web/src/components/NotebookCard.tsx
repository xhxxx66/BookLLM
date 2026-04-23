import { useNavigate } from 'react-router-dom'
import type { BookMeta } from '../api/books'

interface Props {
  book: BookMeta
  onDelete: (id: string) => void
}

export default function NotebookCard({ book, onDelete }: Props) {
  const navigate = useNavigate()

  const handleClick = () => {
    if (book.status === 'ready') {
      navigate(`/chat/${book.id}`)
    }
  }

  const statusLabel =
    book.status === 'processing'
      ? '处理中...'
      : book.status === 'failed'
        ? '解析失败'
        : '已就绪'

  const date = new Date(book.uploadTime)
  const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

  return (
    <div
      style={{
        ...cardStyle,
        cursor: book.status === 'ready' ? 'pointer' : 'default',
        opacity: book.status === 'processing' ? 0.7 : 1,
      }}
      onClick={handleClick}
      title={book.status === 'failed' ? book.errorMessage : undefined}
    >
      <div style={cardIconStyle}>
        {book.status === 'processing' ? (
          <div style={spinnerStyle} />
        ) : book.status === 'failed' ? (
          <span style={{ fontSize: 28, color: 'var(--danger)' }}>!</span>
        ) : (
          <span style={{ fontSize: 28 }}>📖</span>
        )}
      </div>
      <div style={cardBodyStyle}>
        <div style={cardTitleStyle}>{book.name}</div>
        <div style={cardMetaStyle}>
          <span>{dateStr}</span>
          <span
            style={{
              color:
                book.status === 'failed'
                  ? 'var(--danger)'
                  : book.status === 'processing'
                    ? 'var(--info)'
                    : 'var(--success)',
            }}
          >
            {statusLabel}
          </span>
        </div>
        {book.status === 'failed' && book.errorMessage && (
          <div style={errorMsgStyle}>{book.errorMessage}</div>
        )}
      </div>
      <button
        style={deleteBtn}
        onClick={(e) => {
          e.stopPropagation()
          onDelete(book.id)
        }}
        title="删除"
      >
        ×
      </button>
    </div>
  )
}

const cardStyle: React.CSSProperties = {
  background: 'var(--bg-card)',
  borderRadius: 'var(--radius)',
  padding: '20px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 16,
  position: 'relative',
  transition: 'background 0.2s, transform 0.15s',
  border: '1px solid var(--border)',
}

const cardIconStyle: React.CSSProperties = {
  width: 52,
  height: 52,
  borderRadius: 12,
  background: 'var(--accent-dim)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
}

const cardBodyStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
}

const cardTitleStyle: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
  color: 'var(--text-primary)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  marginBottom: 6,
}

const cardMetaStyle: React.CSSProperties = {
  fontSize: 13,
  color: 'var(--text-secondary)',
  display: 'flex',
  gap: 12,
}

const errorMsgStyle: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--danger)',
  marginTop: 6,
  lineHeight: 1.4,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
}

const deleteBtn: React.CSSProperties = {
  position: 'absolute',
  top: 12,
  right: 12,
  width: 28,
  height: 28,
  borderRadius: '50%',
  background: 'transparent',
  color: 'var(--text-muted)',
  fontSize: 18,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'background 0.2s, color 0.2s',
}

const spinnerStyle: React.CSSProperties = {
  width: 24,
  height: 24,
  border: '3px solid var(--border)',
  borderTopColor: 'var(--accent)',
  borderRadius: '50%',
  animation: 'spin 1s linear infinite',
}
