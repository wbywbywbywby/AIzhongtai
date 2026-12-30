import { useState, useEffect, useRef } from 'react'
import { Search, MessageCircle, Users } from 'lucide-react'
import { getSessions } from '../api'
import { Session } from '../types'
import { cn, formatTime, truncate, getInitials } from '../utils'

interface SidebarProps {
  selectedSession: Session | null
  onSelectSession: (session: Session) => void
}

export default function Sidebar({ selectedSession, onSelectSession }: SidebarProps) {
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)

  const [type, setType] = useState<'all' | 'private' | 'chatroom'>('private')
  const [total, setTotal] = useState(0)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setFailed(false)
    if (page === 1) {
      setSessions([])
      setTotal(0)
      list.current?.scrollTo(0, 0)
    }
    const timer = window.setTimeout(async () => {
      try {
        const result = await getSessions({
          page, page_size: 50, search: searchQuery || undefined,
          session_type: type, exclude_chatroom: type === 'private',
        })
        if (!active) return
        setSessions(prev => page === 1 ? result.items : [...prev, ...result.items])
        setHasMore(result.has_more)
        setTotal(result.total)
      } catch {
        if (active) setFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    }, searchQuery && page === 1 ? 200 : 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [page, searchQuery, type, retry])

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget
    if (hasMore && !loading && !failed &&
        target.scrollHeight - target.scrollTop <= target.clientHeight + 100) {
      setPage(page + 1)
    }
  }

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden border-r border-stone-200 bg-[#faf9f5]">
      <div className="border-b border-stone-200 px-5 pt-5">
        <h1 className="mb-4 flex items-baseline gap-3 text-xl xl:text-2xl font-semibold">
          会话 <span className="text-sm font-normal tabular-nums text-stone-600">{loading && !total ? '…' : total}</span>
        </h1>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input type="search" aria-label="搜索会话" placeholder="搜索联系人或群聊"
            value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setPage(1) }}
            className="w-full rounded border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#0b422f]" />
        </div>
        <div className="mt-2 flex gap-7 text-[15px]">
          {([['all','全部'], ['private','私聊'], ['chatroom','群聊']] as const).map(([key, label]) => (
            <button key={key} aria-pressed={type === key} onClick={() => { setType(key); setPage(1) }}
              className={cn('border-b-2 px-1 py-3', type === key
                ? 'border-[#0b422f] font-semibold text-[#0b422f]' : 'border-transparent text-stone-600 hover:text-black')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div ref={list} className="flex-1 overflow-y-auto" onScroll={handleScroll}>
        {sessions.length === 0 && !loading && !failed && (
          <div className="p-8 text-center text-stone-500">
            <MessageCircle size={32} className="mx-auto mb-2 opacity-50" />
            <p className="text-sm">{searchQuery ? '未找到匹配的会话' : '暂无会话'}</p>
          </div>
        )}
        {sessions.map(session => (
          <SessionItem key={session.session_id} session={session}
            isSelected={selectedSession?.session_id === session.session_id}
            onClick={() => onSelectSession(session)} />
        ))}
        {loading && <p role="status" className="py-4 text-center text-sm text-stone-500">加载中…</p>}
        {failed && <button className="w-full py-4 text-sm text-red-800" onClick={() => setRetry(retry + 1)}>加载失败，点击重试</button>}
        {hasMore && !loading && !failed && <button className="w-full py-3 text-sm text-stone-600" onClick={() => setPage(page + 1)}>加载更多</button>}
      </div>
    </aside>
  )
}

const initialsColors = ['bg-[#dee6de]', 'bg-[#ebe2d3]', 'bg-[#dbe5e8]', 'bg-[#ece0dc]']

interface SessionItemProps {
  session: Session
  isSelected: boolean
  onClick: () => void
}

function SessionItem({ session, isSelected, onClick }: SessionItemProps) {
  const displayName = session.display_name || session.session_id

  return (
    <button
      onClick={onClick}
      aria-pressed={isSelected}
      className={cn(
        'w-full px-4 py-3.5 flex items-center gap-3 transition-colors border-b border-stone-200/80 border-l-[3px]',
        isSelected
          ? 'bg-[#e4ebdf] border-l-[#0b422f]'
          : 'border-l-transparent hover:bg-stone-100'
      )}
    >
      {/* 头像 */}
      <div className={cn(
        'w-10 h-10 xl:w-12 xl:h-12 rounded flex items-center justify-center font-medium flex-shrink-0',
        isSelected ? 'bg-[#0b422f] text-white' : initialsColors[displayName.charCodeAt(0) % initialsColors.length]
      )}>
        {session.is_chatroom ? <Users size={19} /> : getInitials(displayName)}
      </div>

      {/* 会话信息 */}
      <div className="flex-1 min-w-0 text-left">
        <div className="flex items-center justify-between">
          <span className={cn(
            'text-[15px] xl:text-base font-semibold truncate',
            isSelected && 'text-[#0b422f]'
          )}>
            {truncate(displayName, 15)}
          </span>
          {session.last_time && (
            <span className="text-xs text-stone-500 flex-shrink-0 ml-2">
              {formatTime(session.last_time)}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between mt-1">
          <p className="text-sm text-stone-600 truncate">
            {truncate(session.last_message, 20) || '暂无消息'}
          </p>
          <span className="text-xs text-stone-500 flex-shrink-0 ml-2">
            {session.message_count} 条
          </span>
        </div>
      </div>
    </button>
  )
}
