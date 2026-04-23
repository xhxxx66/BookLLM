import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'

interface Props {
  role: 'user' | 'assistant'
  content: string
}

export default function ChatMessage({ role, content }: Props) {
  const isUser = role === 'user'

  return (
    <div style={{ ...rowStyle, justifyContent: isUser ? 'flex-end' : 'flex-start' }}>
      <div style={{ ...bubbleStyle, ...(isUser ? userBubble : aiBubble) }}>
        {isUser ? (
          <div style={contentStyle}>{content}</div>
        ) : (
          <div className="markdown-body" style={contentStyle}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
              {content}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  )
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  marginBottom: 16,
  padding: '0 4px',
}

const bubbleStyle: React.CSSProperties = {
  maxWidth: '75%',
  padding: '12px 16px',
  borderRadius: 16,
  fontSize: 15,
  lineHeight: 1.7,
  wordBreak: 'break-word',
}

const userBubble: React.CSSProperties = {
  background: 'var(--accent)',
  color: '#fff',
  borderBottomRightRadius: 4,
  whiteSpace: 'pre-wrap',
}

const aiBubble: React.CSSProperties = {
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border)',
  borderBottomLeftRadius: 4,
}

const contentStyle: React.CSSProperties = {}
