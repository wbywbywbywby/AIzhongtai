import { useEffect, useRef, useState } from 'react'
import { LogOut, Search, Settings } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import type { ViewMode } from '../appRoutes'
import Brand from './Brand'

const labels: Record<ViewMode, string> = {
  chat: '会话记录', materials: '素材库', extractor: '知识提炼', ai: 'AI 问答',
  quiz: 'AI 考核', custom: '自定义数据', export: '导出数据',
  search: '全局搜索', admin: '后台管理',
}

const pages: ViewMode[] = [
  'chat', 'materials', 'extractor', 'ai', 'quiz', 'custom', 'export',
]

interface Props {
  currentView: ViewMode
  onOpen: (view: ViewMode) => void
}

export default function TopNav({ currentView, onOpen }: Props) {
  const { user, logout } = useAuth()
  const [accountOpen, setAccountOpen] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const name = user?.nickname || user?.username || '用户'

  useEffect(() => {
    if (!accountOpen) return
    const closeOutside = (event: Event) => {
      if (!nav.current?.contains(event.target as Node)) setAccountOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        nav.current?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus()
        setAccountOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', escape)
    }
  }, [accountOpen])

  function open(view: ViewMode) {
    setAccountOpen(false)
    onOpen(view)
  }

  function link(view: ViewMode) {
    return (
      <button key={view} onClick={() => open(view)} aria-label={labels[view]}
        aria-current={currentView === view ? 'page' : undefined} className="nav-link">
        {view === 'search' && <Search size={16} />}
        {view === 'admin' && <Settings size={16} />}
        {labels[view]}
      </button>
    )
  }

  return (
    <nav ref={nav} aria-label="主导航" className="relative z-30 flex shrink-0 flex-wrap items-center bg-[#173e2c] px-2 text-white sm:px-4 lg:h-16 lg:flex-nowrap lg:gap-3 xl:gap-7 xl:px-6">
      <button onClick={() => open('chat')} className="flex h-12 items-center max-[380px]:[&_svg]:hidden max-[355px]:[&_span]:text-base lg:[&_span]:text-lg xl:[&_span]:text-2xl"><Brand /></button>
      <div className="order-last grid w-full py-1 grid-cols-4 border-t border-white/15 sm:grid-cols-8 lg:order-none lg:w-auto lg:flex-1 lg:border-0">
        {pages.map(link)}
      </div>
      <div className="ml-auto flex items-center gap-2 max-[355px]:[&_.nav-link_svg]:hidden sm:gap-4 lg:border-l lg:border-white/25 lg:pl-3 xl:gap-5 xl:pl-6">
        {link('search')}
        {link('admin')}
        <button aria-label={`账户菜单，${name}`} aria-expanded={accountOpen}
          onClick={() => setAccountOpen(!accountOpen)}
          className="grid h-8 w-8 place-items-center rounded-full bg-[#e5eade] text-sm font-semibold text-[#0b422f]">
          {name.charAt(0).toUpperCase()}
        </button>
        {accountOpen && (
          <div className="nav-popup right-4">
            <div className="mb-1 border-b px-3 py-2">
              <p className="truncate font-semibold">{name}</p>
              <p className="truncate text-xs text-stone-600">@{user?.username} · {user?.role}</p>
            </div>
            <button onClick={logout} className="nav-option text-red-800"><LogOut size={16} />退出登录</button>
          </div>
        )}
      </div>
    </nav>
  )
}
