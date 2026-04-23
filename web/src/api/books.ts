import { apiFetch } from './fetch'

export interface BookMeta {
  id: string
  name: string
  originalName: string
  uploadTime: string
  status: 'processing' | 'ready' | 'failed'
  chunkCount: number
  errorMessage?: string
}

export async function fetchBooks(): Promise<BookMeta[]> {
  const res = await apiFetch('/api/books')
  const data = await res.json()
  return data.books
}

export async function fetchBook(id: string): Promise<BookMeta> {
  const res = await apiFetch(`/api/books/${id}`)
  const data = await res.json()
  return data.book
}

export async function deleteBook(id: string): Promise<void> {
  await apiFetch(`/api/books/${id}`, { method: 'DELETE' })
}
