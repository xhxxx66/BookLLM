import { apiFetch } from './fetch'

export interface FileMeta {
  filename: string
  size: number
  createdAt: string
}

export async function fetchFiles(): Promise<FileMeta[]> {
  const res = await apiFetch('/api/files')
  const data = await res.json()
  return data.files
}

export async function deleteFile(filename: string): Promise<void> {
  await apiFetch(`/api/files/${encodeURIComponent(filename)}`, { method: 'DELETE' })
}

export function getFileDownloadUrl(filename: string): string {
  return `/api/files/${encodeURIComponent(filename)}`
}
