import { useEffect, useState, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { fetchBook, type BookMeta } from '../api/books'
import { startChatStream, clearSession, fetchSession } from '../api/chat'
import ChatMessage from '../components/ChatMessage'
import { useToast } from '../components/Toast'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

const TOOL_STATUS_RE = /\[TOOL_STATUS\](.*?)\[\/TOOL_STATUS\]/g

export default function ChatPage() {
  const { bookId } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const { showToast } = useToast()

  const isGlobal = !bookId
  const [book, setBook] = useState<BookMeta | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [toolStatus, setToolStatus] = useState<string | null>(null)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const sessionId = useRef(bookId ? `chat-${bookId}` : 'global-chat')
  const closeStreamRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (isGlobal) return
    fetchBook(bookId!)
      .then(setBook)
      .catch(() => {
        showToast('书籍不存在', 'error')
        navigate('/')
      })
  }, [bookId, isGlobal, navigate, showToast])

  useEffect(() => {
    const sid = sessionId.current
    fetchSession(sid)
      .then((data) => {
        if (data.messages.length > 0) {
          const restored: Message[] = data.messages.map((m) => ({
            role: m.role === 'human' ? 'user' : 'assistant',
            content: m.content,
          }))
          setMessages(restored)
        }
      })
      .catch(() => {})
      .finally(() => setLoadingHistory(false))
  }, [bookId])

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, toolStatus, scrollToBottom])

  const sendMessage = useCallback(() => {
    const query = input.trim()
    if (!query || streaming) return

    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    setMessages((prev) => [...prev, { role: 'user', content: query }])
    setStreaming(true)
    setToolStatus(null)

    setMessages((prev) => [...prev, { role: 'assistant', content: '' }])

    closeStreamRef.current = startChatStream({
      query,
      sessionId: sessionId.current,
      bookId: bookId || undefined,
      onChunk: (text) => {
        const statusMatch = TOOL_STATUS_RE.exec(text)
        TOOL_STATUS_RE.lastIndex = 0
        if (statusMatch) {
          setToolStatus(statusMatch[1])
          const cleaned = text.replace(TOOL_STATUS_RE, '')
          if (!cleaned) return
          text = cleaned
        }

        if (!text.match(TOOL_STATUS_RE)) {
          setToolStatus(null)
        }
        TOOL_STATUS_RE.lastIndex = 0

        setMessages((prev) => {
          const updated = [...prev]
          const last = updated[updated.length - 1]
          if (last?.role === 'assistant') {
            updated[updated.length - 1] = { ...last, content: last.content + text }
          }
          return updated
        })
      },
      onDone: () => {
        setStreaming(false)
        setToolStatus(null)
        closeStreamRef.current = null
      },
      onError: (err) => {
        setStreaming(false)
        setToolStatus(null)
        closeStreamRef.current = null
        showToast(err.message, 'error')
        setMessages((prev) => {
          const updated = [...prev]
          const last = updated[updated.length - 1]
          if (last?.role === 'assistant' && last.content === '') {
            updated.pop()
          }
          return updated
        })
      },
    })
  }, [input, streaming, bookId, showToast])

  const stopStreaming = useCallback(() => {
    if (closeStreamRef.current) {
      closeStreamRef.current()
      closeStreamRef.current = null
    }
    setStreaming(false)
    setToolStatus(null)
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 150) + 'px'
  }

  const handleClearSession = async () => {
    if (streaming) return
    try {
      await clearSession(sessionId.current)
      setMessages([])
      showToast('会话已清除', 'info')
    } catch {
      showToast('清除会话失败', 'error')
    }
  }

  const headerLabel = isGlobal ? '自由对话' : (book?.name || '加载中...')
  const headerIcon = isGlobal ? '💬' : '📖'
  const placeholder = isGlobal
    ? '输入你的问题...'
    : `问关于《${book?.name || ''}》的问题...`

  return (
    <div style={pageStyle}>
      <header style={headerStyle}>
        <button style={backBtn} onClick={() => navigate('/')}>
          ← 返回
        </button>
        <div style={headerTitle}>
          <span style={{ fontSize: 18 }}>{headerIcon}</span>
          <span style={bookNameStyle}>{headerLabel}</span>
        </div>
        <button style={clearBtn} onClick={handleClearSession}>
          清除会话
        </button>
      </header>

      <div style={chatArea}>
        <div style={messagesContainer}>
          {loadingHistory && messages.length === 0 && (
            <div style={emptyStyle}>
              <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                加载历史对话...
              </div>
            </div>
          )}
          {!loadingHistory && messages.length === 0 && (
            <div style={emptyStyle}>
              <div style={{ fontSize: 48, marginBottom: 16 }}>{headerIcon}</div>
              <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>
                开始对话
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                {isGlobal
                  ? '向 AI 提问任何问题，可跨书籍检索'
                  : `向 AI 提问关于《${book?.name}》的内容`}
              </div>
            </div>
          )}
          {messages.map((msg, i) => (
            <ChatMessage key={i} role={msg.role} content={msg.content} />
          ))}
          {streaming && toolStatus && (
            <div style={toolStatusStyle}>
              <span style={toolStatusDot} />
              {toolStatus}
            </div>
          )}
          {streaming && !toolStatus && messages[messages.length - 1]?.content === '' && (
            <div style={typingStyle}>
              <span style={dot} />
              <span style={{ ...dot, animationDelay: '0.2s' }} />
              <span style={{ ...dot, animationDelay: '0.4s' }} />
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <div style={inputArea}>
        <div style={inputWrapper}>
          <textarea
            ref={textareaRef}
            style={inputField}
            placeholder={placeholder}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            rows={1}
          />
          {streaming ? (
            <button style={stopBtn} onClick={stopStreaming}>
              <span style={stopIcon} />
              停止
            </button>
          ) : (
            <button
              style={{
                ...sendBtn,
                opacity: !input.trim() ? 0.5 : 1,
              }}
              onClick={sendMessage}
              disabled={!input.trim()}
            >
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const pageStyle: React.CSSProperties = {
  height: '100vh',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
}

const headerStyle: React.CSSProperties = {
  padding: '12px 24px',
  borderBottom: '1px solid var(--border)',
  background: 'var(--bg-secondary)',
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  flexShrink: 0,
}

const backBtn: React.CSSProperties = {
  background: 'transparent',
  color: 'var(--text-secondary)',
  fontSize: 14,
  padding: '6px 12px',
  borderRadius: 'var(--radius-sm)',
  transition: 'background 0.2s',
}

const headerTitle: React.CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
}

const bookNameStyle: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
}

const clearBtn: React.CSSProperties = {
  background: 'var(--danger-dim)',
  color: 'var(--danger)',
  fontSize: 13,
  padding: '6px 14px',
  borderRadius: 'var(--radius-sm)',
  fontWeight: 500,
}

const chatArea: React.CSSProperties = {
  flex: 1,
  overflow: 'hidden',
  display: 'flex',
  justifyContent: 'center',
}

const messagesContainer: React.CSSProperties = {
  width: '100%',
  maxWidth: 800,
  overflowY: 'auto',
  padding: '24px 16px',
}

const emptyStyle: React.CSSProperties = {
  textAlign: 'center',
  padding: '80px 0',
  color: 'var(--text-secondary)',
}

const inputArea: React.CSSProperties = {
  borderTop: '1px solid var(--border)',
  background: 'var(--bg-secondary)',
  padding: '16px',
  flexShrink: 0,
  display: 'flex',
  justifyContent: 'center',
}

const inputWrapper: React.CSSProperties = {
  width: '100%',
  maxWidth: 800,
  display: 'flex',
  gap: 10,
  alignItems: 'flex-end',
}

const inputField: React.CSSProperties = {
  flex: 1,
  background: 'var(--bg-input)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '12px 16px',
  fontSize: 15,
  resize: 'none',
  lineHeight: 1.5,
  minHeight: 48,
  maxHeight: 150,
  overflow: 'hidden',
}

const sendBtn: React.CSSProperties = {
  background: 'var(--accent)',
  color: '#fff',
  padding: '12px 20px',
  borderRadius: 'var(--radius)',
  fontSize: 15,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  transition: 'opacity 0.2s',
}

const stopBtn: React.CSSProperties = {
  background: 'var(--danger-dim)',
  color: 'var(--danger)',
  padding: '12px 20px',
  borderRadius: 'var(--radius)',
  fontSize: 15,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  border: '1px solid var(--danger)',
}

const stopIcon: React.CSSProperties = {
  width: 12,
  height: 12,
  borderRadius: 2,
  background: 'var(--danger)',
}

const toolStatusStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 16px',
  color: 'var(--text-muted)',
  fontSize: 13,
  fontStyle: 'italic',
}

const toolStatusDot: React.CSSProperties = {
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: 'var(--accent)',
  animation: 'bounce 1.4s infinite ease-in-out both',
  flexShrink: 0,
}

const typingStyle: React.CSSProperties = {
  display: 'flex',
  gap: 4,
  padding: '12px 16px',
  justifyContent: 'flex-start',
}

const dot: React.CSSProperties = {
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: 'var(--text-muted)',
  animation: 'bounce 1.4s infinite ease-in-out both',
}
