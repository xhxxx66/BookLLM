import { useRef, useState, useCallback } from 'react'
import { validateFile, uploadFile } from '../api/upload'
import { useToast } from './Toast'

interface Props {
  onUploadComplete: () => void
}

export default function UploadCard({ onUploadComplete }: Props) {
  const { showToast } = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const startUpload = useCallback(
    (file: File) => {
      const error = validateFile(file)
      if (error) {
        showToast(error, 'error')
        return
      }

      setProgress(0)
      uploadFile(file, {
        onProgress: (p) => setProgress(p),
        onSuccess: () => {
          setProgress(null)
          showToast(`《${file.name}》上传成功，正在处理...`, 'success')
          onUploadComplete()
        },
        onError: (err) => {
          setProgress(null)
          showToast(`上传失败: ${err.message}`, 'error')
        },
      })
    },
    [showToast, onUploadComplete],
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      const file = e.dataTransfer.files[0]
      if (file) startUpload(file)
    },
    [startUpload],
  )

  return (
    <div
      style={{
        ...cardStyle,
        borderColor: dragOver ? 'var(--accent)' : 'var(--border)',
        background: dragOver ? 'var(--accent-dim)' : 'transparent',
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onClick={() => progress === null && inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".epub,.pdf,.txt,.md"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) startUpload(f)
          e.target.value = ''
        }}
      />

      {progress !== null ? (
        <div style={progressWrapper}>
          <div style={progressBarTrack}>
            <div style={{ ...progressBarFill, width: `${progress}%` }} />
          </div>
          <span style={progressText}>{progress}%</span>
        </div>
      ) : (
        <>
          <div style={plusIcon}>+</div>
          <div style={uploadLabel}>上传书籍</div>
          <div style={uploadHint}>支持 EPUB、PDF、TXT、Markdown</div>
          <div style={uploadHint}>拖拽文件到此处或点击选择</div>
        </>
      )}
    </div>
  )
}

const cardStyle: React.CSSProperties = {
  borderRadius: 'var(--radius)',
  border: '2px dashed var(--border)',
  padding: '32px 20px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  cursor: 'pointer',
  transition: 'border-color 0.2s, background 0.2s',
  minHeight: 160,
}

const plusIcon: React.CSSProperties = {
  width: 48,
  height: 48,
  borderRadius: 12,
  background: 'var(--accent-dim)',
  color: 'var(--accent)',
  fontSize: 28,
  fontWeight: 300,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  marginBottom: 4,
}

const uploadLabel: React.CSSProperties = {
  fontSize: 15,
  fontWeight: 600,
  color: 'var(--text-primary)',
}

const uploadHint: React.CSSProperties = {
  fontSize: 13,
  color: 'var(--text-muted)',
}

const progressWrapper: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 10,
}

const progressBarTrack: React.CSSProperties = {
  width: '80%',
  height: 6,
  borderRadius: 3,
  background: 'var(--border)',
  overflow: 'hidden',
}

const progressBarFill: React.CSSProperties = {
  height: '100%',
  background: 'var(--accent)',
  borderRadius: 3,
  transition: 'width 0.3s ease',
}

const progressText: React.CSSProperties = {
  fontSize: 14,
  color: 'var(--text-secondary)',
  fontWeight: 500,
}
