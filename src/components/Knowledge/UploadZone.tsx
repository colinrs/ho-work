import { useRef, useState, DragEvent, ChangeEvent } from 'react'
import { useKnowledgeStore } from '../../stores/knowledgeStore'

const ACCEPTED = '.pdf,.docx,.txt,.md'
const MAX_MB = 50
const MAX_BYTES = MAX_MB * 1024 * 1024
const VALID_EXTS = ['.pdf', '.docx', '.txt', '.md']

function validateFiles(files: File[]): { valid: File[]; errors: string[] } {
  const valid: File[] = []
  const errors: string[] = []
  for (const f of files) {
    const ext = '.' + f.name.split('.').pop()?.toLowerCase()
    if (!VALID_EXTS.includes(ext)) {
      errors.push(`${f.name}：不支持的格式`)
    } else if (f.size > MAX_BYTES) {
      errors.push(`${f.name}：超过 ${MAX_MB}MB 限制`)
    } else {
      valid.push(f)
    }
  }
  return { valid, errors }
}

export function UploadZone() {
  const { uploadFiles, isUploading, uploadProgress } = useKnowledgeStore()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [uploadedNames, setUploadedNames] = useState<string[]>([])

  const handleFiles = async (files: File[]) => {
    const { valid, errors: errs } = validateFiles(files)
    setErrors(errs)
    setUploadedNames([])
    if (valid.length > 0) {
      await uploadFiles(valid)
      setUploadedNames(valid.map((f) => f.name))
    }
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    handleFiles(Array.from(e.dataTransfer.files))
  }

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) handleFiles(Array.from(e.target.files))
    e.target.value = ''
  }

  const uploading = Object.entries(uploadProgress)

  return (
    <div className="space-y-4">
      <div
        className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all duration-200 ${
          dragging
            ? 'border-[#2563eb] border-solid bg-[#eff6ff] dark:bg-blue-900/20 upload-zone-hover'
            : 'border-[#cbd5e1] dark:border-slate-600 hover:border-[#2563eb] hover:bg-[#eff6ff]/50 dark:hover:bg-blue-900/10'
        }`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED}
          multiple
          className="hidden"
          onChange={onInputChange}
        />
        {/* Cloud upload icon */}
        <div className={`mx-auto w-24 h-24 mb-5 transition-transform duration-200 ${dragging ? 'upload-icon' : ''}`}>
          <svg className="w-24 h-24 text-[#3b82f6]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>
        <p className="text-lg font-semibold text-slate-700 dark:text-slate-300">
          拖拽文件到此处，或点击选择文件
        </p>
        <p className="text-sm text-[#64748b] dark:text-slate-500 mt-2">
          支持 PDF、DOCX、TXT、MD，单个 ≤{MAX_MB}MB
        </p>
      </div>

      {errors.length > 0 && (
        <div className="text-xs text-red-500 space-y-1">
          {errors.map((e, i) => <p key={i}>{e}</p>)}
        </div>
      )}

      {isUploading && uploading.length > 0 && (
        <div className="space-y-2.5">
          {uploading.map(([name, pct]) => (
            <div key={name} className="flex items-center gap-3 h-[52px] px-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
              <span className="flex-1 text-sm text-slate-700 dark:text-slate-300 truncate">{name}</span>
              <div className="w-40 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563eb] rounded-full transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-xs text-slate-400 w-10 text-right">{pct}%</span>
            </div>
          ))}
        </div>
      )}

      {!isUploading && uploadedNames.length > 0 && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/60 dark:border-emerald-800/40">
          <svg className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
              {uploadedNames.length === 1 ? `${uploadedNames[0]} 已上传` : `${uploadedNames.length} 个文件已上传`}
            </p>
            <p className="text-xs text-emerald-600/70 dark:text-emerald-400/70 mt-0.5">
              请切换到「文档列表」查看索引进度
            </p>
          </div>
          <button
            onClick={() => setUploadedNames([])}
            className="text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}
