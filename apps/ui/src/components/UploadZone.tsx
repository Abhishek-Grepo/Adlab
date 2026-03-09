import { useState, useCallback, type DragEvent, type ChangeEvent } from 'react'
import { Upload, CheckCircle, AlertCircle, Loader2 } from 'lucide-react'
import { uploadCreatives } from '../api/client'

interface UploadZoneProps {
  campaignId: string
  onUploadComplete: () => void
}

export default function UploadZone({ campaignId, onUploadComplete }: UploadZoneProps) {
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.endsWith('.zip')) {
      setError('Please upload a .zip file')
      return
    }
    setError(null)
    setSuccess(false)
    setUploading(true)
    try {
      await uploadCreatives(campaignId, file)
      setSuccess(true)
      onUploadComplete()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed'
      setError(msg)
    } finally {
      setUploading(false)
    }
  }, [campaignId, onUploadComplete])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 transition-colors ${
        dragging
          ? 'border-blue-400 bg-blue-50'
          : 'border-gray-300 bg-gray-50 hover:border-gray-400'
      }`}
    >
      {uploading ? (
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      ) : success ? (
        <CheckCircle className="h-8 w-8 text-emerald-500" />
      ) : (
        <Upload className="h-8 w-8 text-gray-400" />
      )}

      <p className="mt-3 text-sm font-medium text-gray-700">
        {uploading ? 'Uploading...' : success ? 'Upload complete!' : 'Drag & drop a ZIP file here'}
      </p>
      <p className="mt-1 text-xs text-gray-500">or click to browse</p>

      {error && (
        <div className="mt-3 flex items-center gap-1.5 text-sm text-red-600">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
      )}

      <input
        type="file"
        accept=".zip"
        onChange={onChange}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </div>
  )
}
