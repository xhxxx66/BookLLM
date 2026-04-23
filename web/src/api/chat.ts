import { apiFetch } from './fetch'

export interface ChatStreamOptions {
  query: string
  sessionId: string
  bookId?: string
  onChunk: (text: string) => void
  onDone: () => void
  onError: (error: Error) => void
}

export interface SessionMsg {
  role: 'human' | 'ai'
  content: string
}

export interface SessionResponse {
  messages: SessionMsg[]
  summary: string | null
}

export function startChatStream(opts: ChatStreamOptions): () => void {
  const params = new URLSearchParams({
    query: opts.query,
    sessionId: opts.sessionId,
  })
  if (opts.bookId) params.set('bookId', opts.bookId)

  const url = `/api/chat/stream?${params.toString()}`
  const eventSource = new EventSource(url)
  let done = false

  eventSource.onmessage = (event) => {
    if (event.data === '[DONE]') {
      done = true
      eventSource.close()
      opts.onDone()
      return
    }
    opts.onChunk(event.data)
  }

  eventSource.onerror = () => {
    eventSource.close()
    if (!done) {
      opts.onError(new Error('连接中断，请重试'))
    }
  }

  return () => {
    done = true
    eventSource.close()
  }
}

export async function fetchSession(sessionId: string): Promise<SessionResponse> {
  const res = await apiFetch(`/api/chat/session/${encodeURIComponent(sessionId)}`)
  return res.json()
}

export async function clearSession(sessionId: string): Promise<void> {
  await apiFetch(`/api/chat/session/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
}
