import * as tus from 'tus-js-client'

const ALLOWED_EXTENSIONS = ['.epub', '.pdf', '.txt', '.md']
/** 小于 10MB 走普通上传，大于 10MB 走 Tus 断点续传 */
const TUS_THRESHOLD = 10 * 1024 * 1024

export function validateFile(file: File): string | null {
  const ext = '.' + file.name.split('.').pop()?.toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return `不支持的文件格式: ${ext}。支持的格式: ${ALLOWED_EXTENSIONS.join(', ')}`
  }
  if (file.size > 100 * 1024 * 1024) {
    return '文件大小超过 100MB 限制'
  }
  return null
}

export interface UploadCallbacks {
  onProgress?: (percent: number) => void
  onSuccess?: () => void
  onError?: (error: Error) => void
}

export function uploadFile(file: File, callbacks: UploadCallbacks): void {
  if (file.size > TUS_THRESHOLD) {
    tusUpload(file, callbacks)
  } else {
    simpleUpload(file, callbacks)
  }
}

/** 小文件：一次 POST 请求完成上传（Multer） */
function simpleUpload(file: File, callbacks: UploadCallbacks): void {
  const xhr = new XMLHttpRequest()
  const formData = new FormData()
  formData.append('file', file)

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      callbacks.onProgress?.(Math.round((e.loaded / e.total) * 100))
    }
  }

  xhr.onload = () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      callbacks.onSuccess?.()
    } else {
      const msg = xhr.responseText || `上传失败 (${xhr.status})`
      callbacks.onError?.(new Error(msg))
    }
  }

  xhr.onerror = () => callbacks.onError?.(new Error('网络错误'))

  xhr.open('POST', '/api/books/upload')
  xhr.send(formData)
}

/** 大文件：Tus 断点续传，支持分块和网络中断恢复 */
function tusUpload(file: File, callbacks: UploadCallbacks): void {
  const upload = new tus.Upload(file, {
    endpoint: '/api/upload',
    retryDelays: [0, 1000, 3000, 5000],
    metadata: {
      filename: file.name,
      filetype: file.type,
    },
    chunkSize: 5 * 1024 * 1024,
    onError: (error) => {
      callbacks.onError?.(error instanceof Error ? error : new Error(String(error)))
    },
    onProgress: (bytesUploaded, bytesTotal) => {
      const percent = Math.round((bytesUploaded / bytesTotal) * 100)
      callbacks.onProgress?.(percent)
    },
    onSuccess: () => {
      callbacks.onSuccess?.()
    },
  })

  upload.start()
}
