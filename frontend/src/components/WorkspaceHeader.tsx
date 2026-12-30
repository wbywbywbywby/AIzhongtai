import { X } from 'lucide-react'

interface WorkspaceHeaderProps {
  title: string
  description: string
  onClose?: () => void
}

export default function WorkspaceHeader({ title, description, onClose }: WorkspaceHeaderProps) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-4 border-b border-stone-200 bg-white px-4 sm:px-6">
      <h1 className="shrink-0 text-xl font-semibold text-stone-900">{title}</h1>
      <p className="hidden truncate text-sm text-stone-600 sm:block">{description}</p>
      {onClose && (
        <button type="button" aria-label="关闭" onClick={onClose}
          className="ml-auto rounded p-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900">
          <X size={18} />
        </button>
      )}
    </header>
  )
}
