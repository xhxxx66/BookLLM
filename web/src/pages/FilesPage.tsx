import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchFiles, deleteFile, getFileDownloadUrl, type FileMeta } from '../api/files'
import { useToast } from '../components/Toast'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function FilesPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [files, setFiles] = useState<FileMeta[]>([])
  const [loading, setLoading] = useState(true)

  const loadFiles = useCallback(async () => {
    try {
      const data = await fetchFiles()
      setFiles(data)
    } catch {
      showToast('获取文件列表失败', 'error')
    } finally {
      setLoading(false)
    }
  }, [showToast])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  const handleDelete = async (filename: string) => {
    if (!window.confirm(`确定删除文件 "${filename}"？此操作不可撤销。`)) return
    try {
      await deleteFile(filename)
      setFiles((prev) => prev.filter((f) => f.filename !== filename))
      showToast(`"${filename}" 已删除`, 'success')
    } catch {
      showToast('删除失败', 'error')
    }
  }

  return (
    <div style={pageStyle}>
      <header style={headerStyle}>
        <button style={backBtn} onClick={() => navigate('/')}>
          ← 返回
        </button>
        <div style={headerTitle}>
          <span style={{ fontSize: 18 }}>📁</span>
          <span style={titleText}>我的文件</span>
        </div>
        <div style={{ width: 60 }} />
      </header>

      <main style={mainStyle}>
        <p style={subtitleStyle}>
          AI 助手保存的文件（总结、笔记等），可下载或删除
        </p>

        {loading ? (
          <div style={emptyStyle}>加载中...</div>
        ) : files.length === 0 ? (
          <div style={emptyStyle}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>📂</div>
            <div style={{ fontSize: 16, fontWeight: 500 }}>暂无文件</div>
            <div style={{ color: 'var(--text-muted)', fontSize: 14, marginTop: 8 }}>
              在对话中让 AI 使用"保存文件"功能后，文件会出现在这里
            </div>
          </div>
        ) : (
          <div style={listStyle}>
            {files.map((file) => {
              const date = new Date(file.createdAt)
              const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
              return (
                <div key={file.filename} style={fileRow}>
                  <div style={fileIcon}>📄</div>
                  <div style={fileInfo}>
                    <div style={fileName}>{file.filename}</div>
                    <div style={fileMeta}>
                      <span>{formatSize(file.size)}</span>
                      <span>{dateStr}</span>
                    </div>
                  </div>
                  <div style={fileActions}>
                    <a
                      href={getFileDownloadUrl(file.filename)}
                      download
                      style={downloadBtn}
                    >
                      下载
                    </a>
                    <button
                      style={deleteBtn}
                      onClick={() => handleDelete(file.filename)}
                    >
                      删除
                    </button>
                  </div>
                </div>
              )
            })}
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

const titleText: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
}

const mainStyle: React.CSSProperties = {
  flex: 1,
  padding: '32px',
  maxWidth: 800,
  width: '100%',
  margin: '0 auto',
}

const subtitleStyle: React.CSSProperties = {
  color: 'var(--text-secondary)',
  fontSize: 14,
  marginBottom: 24,
}

const emptyStyle: React.CSSProperties = {
  textAlign: 'center',
  padding: '80px 0',
  color: 'var(--text-secondary)',
}

const listStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
}

const fileRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  padding: '14px 16px',
  background: 'var(--bg-card)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-sm)',
}

const fileIcon: React.CSSProperties = {
  fontSize: 24,
  flexShrink: 0,
}

const fileInfo: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
}

const fileName: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 500,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const fileMeta: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--text-muted)',
  display: 'flex',
  gap: 12,
  marginTop: 4,
}

const fileActions: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  flexShrink: 0,
}

const downloadBtn: React.CSSProperties = {
  background: 'var(--accent-dim)',
  color: 'var(--accent)',
  fontSize: 13,
  fontWeight: 500,
  padding: '6px 14px',
  borderRadius: 'var(--radius-sm)',
  textDecoration: 'none',
  display: 'inline-block',
}

const deleteBtn: React.CSSProperties = {
  background: 'var(--danger-dim)',
  color: 'var(--danger)',
  fontSize: 13,
  fontWeight: 500,
  padding: '6px 14px',
  borderRadius: 'var(--radius-sm)',
}
