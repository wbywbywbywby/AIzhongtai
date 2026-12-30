import { useState, useEffect, useRef, useMemo } from 'react'
import { ArrowDown, Bookmark, CalendarDays, ChevronLeft, ChevronRight, ChevronUp, Copy, NotebookText, Play, Search, Square, X } from 'lucide-react'
import { addDays, addMonths, format, getDaysInMonth, isSameDay, startOfDay, startOfMonth } from 'date-fns'
import { useNavigate } from 'react-router-dom'
import { getChatHistory, getMessageContext, searchMessages } from '../api'
import { Session, Message, MSG_TYPES, SearchResult } from '../types'
import { cn, formatDateTime, getMsgTypeLabel, getInitials } from '../utils'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { calculateTargetScrollTop, shouldAutoLoadMoreOnScroll } from './chatPositioning'
import { getHistoryRequestPage, prependUniqueMessages } from './chatHistoryPagination'

interface ChatViewProps {
  session: Session
  targetMessageId?: number | null
  onTargetReached?: () => void
}

// Keep excerpts only for the lifetime of this signed-in user, never in persistent storage.
type Excerpt = Message & { start?: number }
const excerpts = new WeakMap<object, Map<string, Excerpt[]>>()

export default function ChatView(props: ChatViewProps) {
  const { user } = useAuth()
  if (!user) return null
  if (!excerpts.has(user)) excerpts.set(user, new Map())
  return <Transcript key={`${user.id}:${props.session.session_id}`} {...props} saved={excerpts.get(user)!} />
}

const asDate = (seconds: number) => new Date(seconds * 1000)
const clock = (message: Message) => format(asDate(message.timestamp), 'HH:mm')
const sender = (m: Message) => m.is_sender ? m.sender_name || '我' : m.sender_name || m.sender_wxid || '未知'
const iconButton = 'rounded p-2 hover:bg-[#e3ece4] hover:text-[#0b422f]'

function Transcript({ session, targetMessageId, onTargetReached, saved }: ChatViewProps & { saved: Map<string, Excerpt[]> }) {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const id = session.session_id
  const [bookmarks, setBookmarks] = useState(() => saved.get(id) ?? [])
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(1)
  const [day, setDay] = useState<Date | null>(null)
  const [focusId, setFocusId] = useState(targetMessageId)
  const [highlightId, setHighlightId] = useState<number | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const request = useRef(0)
  const beforeContext = useRef<number>()
  const currentDate = useMemo(() => day || asDate(
    messages.find(m => m.id === focusId)?.timestamp || session.last_time || messages[messages.length - 1]?.timestamp || Date.now() / 1000
  ), [day, focusId, messages, session.last_time])

  function toggleBookmark(message: Excerpt) {
    const next = bookmarks.some(m => m.id === message.id)
      ? bookmarks.filter(m => m.id !== message.id)
      : [...bookmarks, message].sort((a, b) => a.timestamp - b.timestamp)
    setBookmarks(next)
    saved.set(id, next)
  }

  function selectDay(date: Date | null) {
    setFocusId(null)
    setDay(date && startOfDay(date))
    setPanelOpen(false)
  }

  function jumpTo(messageId: number) {
    setDay(null)
    setSearchOpen(false)
    setPanelOpen(false)
    if (messageId === focusId) {
      document.getElementById(`msg-${messageId}`)?.scrollIntoView({ block: 'center' })
      setHighlightId(messageId)
    }
    setFocusId(messageId)
  }

  useEffect(() => {
    if (targetMessageId != null) jumpTo(targetMessageId)
    else selectDay(null)
  }, [targetMessageId])

  useEffect(() => {
    if (highlightId == null) return
    const timer = window.setTimeout(() => setHighlightId(null), 3000)
    return () => window.clearTimeout(timer)
  }, [highlightId])

  async function loadHistory(reset: boolean) {
    const token = ++request.current
    const { pageToLoad } = getHistoryRequestPage({ currentPage: page, reset })
    if (reset) {
      setLoading(true)
      setLoadingMore(false)
      setHighlightId(null)
      setHasMore(false)
      setShowScrollBottom(false)
      beforeContext.current = undefined
    } else {
      setLoadingMore(true)
    }

    try {
      if (reset && focusId != null) {
        const result = await getMessageContext(focusId)
        if (token !== request.current || result.session_id !== id) return
        setMessages(result.items)
        beforeContext.current = result.items[0]?.timestamp
        setHasMore(!!result.items.length)
        setPage(0)
        setHighlightId(focusId)
      } else {
        // History API uses strict lower and upper bounds, in seconds.
        const result = await getChatHistory(id, {
          page: pageToLoad,
          page_size: 50,
          after_time: day ? day.getTime() / 1000 - 1 : undefined,
          before_time: day ? addDays(day, 1).getTime() / 1000 : beforeContext.current,
        })
        if (token !== request.current) return
        setMessages(prev => reset ? result.items : prependUniqueMessages(prev, result.items))
        setPage(pageToLoad)
        setHasMore(result.has_more)
      }
    } catch {
      if (token !== request.current) return
      if (reset) setMessages([])
      if (reset && focusId != null) selectDay(null)
      showToast('消息加载失败，请重试', 'error')
    } finally {
      if (token === request.current) {
        setLoading(false)
        setLoadingMore(false)
        if (reset && focusId != null && focusId === targetMessageId) onTargetReached?.()
      }
    }
  }

  useEffect(() => {
    void loadHistory(true)
    return () => { request.current++ }
  }, [day, focusId])

  useEffect(() => {
    const container = containerRef.current
    if (loading || !container) return
    const el = focusId == null ? null : document.getElementById(`msg-${focusId}`)
    container.scrollTop = el ? calculateTargetScrollTop({
      containerHeight: container.clientHeight,
      contentHeight: container.scrollHeight,
      targetOffsetTop: el.offsetTop,
      targetHeight: el.clientHeight,
    }) : container.scrollHeight
  }, [loading])

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget
    setShowScrollBottom(target.scrollHeight - target.scrollTop - target.clientHeight > 200)
    if (shouldAutoLoadMoreOnScroll({
      hasMore, loadingMore, scrollTop: target.scrollTop, isTargetPositioning: loading || highlightId != null,
    })) void loadHistory(false)
  }

  const excerptText = bookmarks.map(m => `${sender(m)}：${m.content}`).join('\n')
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-white text-[#202522]">
      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-[#dedfd8] px-3 sm:px-6">
          <h2 className="truncate text-xl xl:text-2xl font-semibold">{session.display_name || id}</h2>
          <span className="mr-auto hidden shrink-0 text-sm text-[#686d66] sm:block">{session.is_chatroom ? '微信群聊' : '微信私聊'}</span>
          <button className={cn(iconButton, 'ml-auto flex shrink-0 items-center gap-1.5 text-sm text-accent-primary')} title="搜索本会话" onClick={() => setSearchOpen(!searchOpen)}><Search size={17} /><span className="hidden sm:inline">查找消息</span></button>
          <button className={cn(iconButton, 'hidden lg:block')} title={collapsed ? '展开日期与摘录' : '收起日期与摘录'} aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}><Bookmark size={19} /></button>
          <button className={cn(iconButton, 'flex shrink-0 items-center gap-1 text-sm lg:hidden')} title="日期定位与会话摘录" onClick={() => setPanelOpen(true)}><CalendarDays size={17} />日期与摘录{bookmarks.length || null}</button>
        </header>
        {searchOpen && <SessionSearch sessionId={id} jump={jumpTo} close={() => setSearchOpen(false)} />}
        <div ref={containerRef} className="relative flex-1 overflow-y-auto overflow-x-hidden bg-[#f4f5f2] px-2 py-4 sm:px-5" onScroll={handleScroll}>
          {!loading && hasMore && (
            <button disabled={loadingMore} onClick={() => loadHistory(false)} className="w-full py-2 text-sm text-[#0b583c] hover:underline">
              <ChevronUp size={16} className="inline mr-1" />{loadingMore ? '加载中…' : '加载更早消息'}
            </button>
          )}
          {loading || !messages.length ? (
            <p className="py-20 text-center text-sm text-[#656d66]">{loading ? '加载中…' : day ? '这一天没有消息' : '暂无消息'}</p>
          ) : (
            <div className="mx-auto max-w-5xl space-y-4 xl:space-y-5">
              {messages.map((m, index) => (
                <MessageRow key={m.id} message={m}
                  showDate={!index || !isSameDay(asDate(messages[index - 1].timestamp), asDate(m.timestamp))}
                  isHighlighted={highlightId === m.id}
                  excerpt={bookmarks.find(item => item.id === m.id)}
                  toggle={toggleBookmark} />
              ))}
            </div>
          )}
        </div>
        {showScrollBottom && (
          <button onClick={() => containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: 'smooth' })}
            aria-label="滚动到底部" className="absolute bottom-16 right-5 rounded-full border bg-white p-2 text-[#0b422f]">
            <ArrowDown size={18} />
          </button>
        )}
        <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-[#dedfd8] px-3 py-3 text-sm text-[#535951] sm:px-6">
          <span className="mr-auto">{day ? format(day, 'yyyy-MM-dd') : focusId ? '消息上下文' : `共 ${session.message_count} 条消息`}</span>
          {(day || focusId) && <button className="text-[#0b583c] hover:underline" onClick={() => selectDay(null)}>返回最新</button>}
          <button className="hover:underline" onClick={() => selectDay(addDays(currentDate, -1))}><ChevronLeft size={16} className="inline" /> 上一天</button>
          <button className="hover:underline disabled:opacity-40" disabled={startOfDay(currentDate) >= startOfDay(new Date())} onClick={() => selectDay(addDays(currentDate, 1))}>下一天 <ChevronRight size={16} className="inline" /></button>
        </footer>
      </section>
      {panelOpen && <button aria-label="关闭侧栏" className="absolute inset-0 z-10 bg-black/20 lg:hidden" onClick={() => setPanelOpen(false)} />}
      <aside className={cn('z-20 w-64 max-w-full shrink-0 overflow-y-auto border-l border-[#dedfd8] bg-white p-5 xl:p-6 lg:static xl:w-[23vw] xl:max-w-[360px]',
        collapsed ? 'lg:hidden' : 'lg:block',
        panelOpen ? 'absolute inset-y-0 right-0' : 'hidden')}>
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">日期定位</h3>
          <button className="lg:hidden" aria-label="关闭" onClick={() => setPanelOpen(false)}><X size={18} /></button>
        </div>
        <Calendar selected={currentDate} select={selectDay} messages={messages} />
        <h3 className="mb-4 border-t border-[#d9dad1] pt-5 text-lg font-semibold">会话摘录 <span className="ml-1 text-sm font-normal text-[#686d66]">{bookmarks.length}</span></h3>
        {!bookmarks.length && <p className="text-sm leading-6 text-[#686d66]">点击消息旁的书签摘录整条消息，也可以先选中一段文字再点击书签。</p>}
        {bookmarks.map(m => (
          <div key={m.id} className="mb-4 flex items-start border-l-[3px] border-[#0b422f] pl-3">
            <button className="min-w-0 flex-1 text-left text-sm hover:text-[#0b583c]" onClick={() => jumpTo(m.id)}>
              <span className="mb-1 block text-xs text-[#686d66]">{format(asDate(m.timestamp), 'MM-dd HH:mm')}</span>
              <span className="line-clamp-4 break-words leading-6 xl:text-base">{m.content}</span>
            </button>
            <button title="移除摘录" className="p-1" onClick={() => toggleBookmark(m)}><X size={14} /></button>
          </div>
        ))}
        <div className="sticky bottom-0 flex items-center gap-2 bg-white py-3">
            <button disabled={!bookmarks.length} className="flex flex-1 items-center justify-center gap-2 rounded bg-[#0b422f] px-3 py-2.5 text-sm font-medium text-white enabled:hover:bg-[#14593d] disabled:bg-[#e7ece6] disabled:text-[#526154]"
              onClick={() => navigate('/ai', { state: { draft: '请根据以下会话摘录，提炼适用场景、客户顾虑和可复用的销售话术。\n' + excerptText } })}>
              <NotebookText size={16} />提炼话术
            </button>
            <button disabled={!bookmarks.length} title="复制摘录" className={iconButton} onClick={async () => {
              try {
                await navigator.clipboard.writeText(excerptText)
                showToast('已复制摘录', 'success')
              } catch { showToast('复制失败，请手动复制', 'error') }
            }}><Copy size={16} /></button>
          </div>
        {!!bookmarks.length && <p className="text-xs text-[#686d66]">摘录仅保留至刷新或退出登录。</p>}
      </aside>
    </div>
  )
}
function Calendar({ selected, select, messages }: { selected: Date; select: (date: Date) => void; messages: Message[] }) {
  const [month, setMonth] = useState(startOfMonth(selected))
  const selectedTime = selected.getTime()
  useEffect(() => setMonth(startOfMonth(selectedTime)), [selectedTime])
  const loadedDays = useMemo(() => new Set(messages.map(m => startOfDay(asDate(m.timestamp)).getTime())), [messages])
  return (
    <div className="mb-5 mt-2 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <button aria-label="上个月" className={iconButton} onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={16} /></button>
        <span className="font-medium">{format(month, 'yyyy 年 M 月')}</span>
        <button aria-label="下个月" className={iconButton} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={16} /></button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center tabular-nums">
        {Array.from('一二三四五六日', d => <span key={d} className="py-1 text-xs text-[#686d66]">{d}</span>)}
        {Array.from({ length: getDaysInMonth(month) }, (_, i) => {
          const date = addDays(month, i)
          const active = isSameDay(selected, date)
          return <button key={i} style={{ gridColumnStart: i === 0 ? (month.getDay() + 6) % 7 + 1 : undefined }}
            className={cn('relative mx-auto h-7 w-7 rounded xl:h-8 xl:w-8', active ? 'bg-[#0b422f] text-white' : 'hover:bg-[#e3ece4]')}
            onClick={() => select(date)} aria-pressed={active}>
            {i + 1}
            {!active && loadedDays.has(date.getTime()) && <span className="absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#0b422f]" />}
          </button>
        })}
      </div>
    </div>
  )
}

function SessionSearch({ sessionId, jump, close }: { sessionId: string; jump: (id: number) => void; close: () => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState('')
  useEffect(() => {
    setResults([])
    setStatus('')
    if (!query.trim()) return
    let active = true
    const timer = window.setTimeout(async () => {
      setStatus('搜索中…')
      try {
        const params = { q: query.trim(), session_id: sessionId, exclude_chatroom: false, page_size: 50 }
        const result = await searchMessages(params)
        if (!active) return
        setResults(result.items)
        setStatus(result.has_more ? '显示最近 50 条结果' : result.items.length ? '' : '没有匹配的消息')
      } catch { if (active) setStatus('搜索失败，请重试') }
    }, 300)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query, sessionId])
  return (
    <div className="absolute inset-x-0 top-16 z-10 max-h-[60%] overflow-auto border-b bg-white px-5 py-3 text-sm shadow-sm">
      <div className="flex gap-2">
        <input autoFocus className="min-w-0 flex-1 rounded border px-3 py-2" placeholder="搜索本会话" value={query}
          onKeyDown={e => { if (e.key === 'Escape') close() }} onChange={e => setQuery(e.target.value)} />
        <button className={iconButton} aria-label="关闭搜索" onClick={close}><X size={16} /></button>
      </div>
      {status && <p className="mt-2 text-[#686d66]">{status}</p>}
      {results.map(result => <button key={result.id} className="block w-full truncate border-b py-3 text-left hover:bg-[#faf9f5]" onClick={() => jump(result.id)}>
        <span className="mr-3 text-xs text-[#686d66]">{formatDateTime(result.timestamp)}</span>{result.content}
      </button>)}
    </div>
  )
}

interface MessageRowProps {
  message: Message
  showDate: boolean
  isHighlighted: boolean
  excerpt?: Excerpt
  toggle: (excerpt: Excerpt) => void
}

function MessageRow({ message, showDate, isHighlighted, excerpt, toggle }: MessageRowProps) {
  const textRef = useRef<HTMLParagraphElement>(null)
  const bookmarked = !!excerpt
  const content = message.content ?? ''
  const start = excerpt?.start ?? 0
  const end = start + (excerpt?.content?.length ?? 0)

  function saveExcerpt() {
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const paragraph = textRef.current
    if (!bookmarked && paragraph && range && paragraph.contains(range.commonAncestorContainer) && range.toString().trim()) {
      const prefix = range.cloneRange()
      prefix.selectNodeContents(paragraph)
      prefix.setEnd(range.startContainer, range.startOffset)
      toggle({ ...message, start: prefix.toString().length, content: range.toString() })
      selection?.removeAllRanges()
    } else {
      toggle(message)
    }
  }

  const isText = message.msg_type === MSG_TYPES.TEXT
  return <>
    {showDate && (
      <div className="py-1 text-center text-xs text-stone-500">
        {asDate(message.timestamp).toLocaleDateString('zh-CN', { dateStyle: 'full' })}
      </div>
    )}
    <article id={`msg-${message.id}`} className={cn(
      'group flex items-start gap-1.5 sm:gap-2.5',
      message.is_sender && 'flex-row-reverse',
    )}>
      <span aria-hidden="true" className={cn(
        'grid h-8 w-8 shrink-0 place-items-center rounded-md text-sm font-medium sm:h-9 sm:w-9',
        message.is_sender ? 'bg-[#17533d] text-white' : 'border border-[#d4dbd9] bg-[#e0e8e8] text-[#315054]',
      )}>{getInitials(sender(message))}</span>
      <div className={cn('flex min-w-0 max-w-[74%] flex-col sm:max-w-[70%]', message.is_sender ? 'items-end' : 'items-start')}>
        <div className={cn('mb-1 flex max-w-full items-center gap-2 text-xs text-stone-500', message.is_sender && 'flex-row-reverse')}>
          <span className="truncate font-medium text-stone-600">{sender(message)}</span>
          <time title={formatDateTime(message.timestamp)} className="tabular-nums">{clock(message)}</time>
        </div>
        <div className={cn(
          'relative max-w-full break-words rounded-lg text-left',
          message.is_sender ? 'rounded-tr-sm bg-[#cdebc5]' : 'rounded-tl-sm bg-white ring-1 ring-black/5',
          message.msg_type !== MSG_TYPES.VOICE && 'px-3 py-2 sm:px-3.5 sm:py-2.5',
          isHighlighted && 'ring-2 ring-amber-400',
        )}>
          {isText ? (
            <p ref={textRef} className="whitespace-pre-wrap text-[15px] leading-6 xl:text-base xl:leading-7">
              {bookmarked ? <>{content.slice(0, start)}<mark className="bg-[#fff1a0] text-inherit">{content.slice(start, end)}</mark>{content.slice(end)}</> : content}
            </p>
          ) : message.msg_type === MSG_TYPES.VOICE ? (
            <VoicePlayer message={message} />
          ) : (
            <div className="flex items-center gap-2 text-sm text-[#686d66]">
              <span className="shrink-0 rounded bg-[#eef1eb] px-2 py-1 text-xs">{getMsgTypeLabel(message.msg_type)}</span>
              <span className="truncate">{message.content?.slice(0, 50) || '不支持的消息类型'}</span>
            </div>
          )}
        </div>
      </div>
      {isText && message.content && <button title={bookmarked ? '移除摘录' : '摘录消息'} aria-pressed={bookmarked} onMouseDown={event => event.preventDefault()} onClick={saveExcerpt}
        className={cn('mt-5 shrink-0 rounded p-1 text-[#0b583c] hover:bg-white', !bookmarked && 'opacity-40 focus:opacity-100 group-hover:opacity-100')}>
        <Bookmark size={16} fill={bookmarked ? 'currentColor' : 'none'} />
      </button>}
    </article>
  </>
}

// 语音播放器组件
function VoicePlayer({ message }: { message: Message }) {
  const [isPlaying, setIsPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  
  // 解析语音时长
  const duration = useMemo(() => {
    if (!message.content) return 0
    const match = message.content.match(/voicelength\s*=\s*"(\d+)"/i)
    if (match && match[1]) {
      // 毫秒转秒，向上取整
      return Math.ceil(parseInt(match[1]) / 1000)
    }
    return 0
  }, [message.content])

  const togglePlay = () => {
    if (!message.voice_path) return

    if (!audioRef.current) {
      // 构建音频 URL，取 voice_path 的最后一部分（即文件名）
      const filename = message.voice_path.split('/').pop()
      audioRef.current = new Audio(`/api/chats/voice/${filename}`)
      audioRef.current.onended = () => setIsPlaying(false)
      audioRef.current.onerror = () => {
        console.error('Failed to load audio')
        setIsPlaying(false)
      }
    }
    
    if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause()
        audioRef.current.currentTime = 0
        setIsPlaying(false)
      } else {
        audioRef.current.play().catch(e => {
          console.error('Play error:', e)
          setIsPlaying(false)
        })
        setIsPlaying(true)
      }
    }
  }

  // 组件卸载时停止播放
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.src = ''
        audioRef.current = null
      }
    }
  }, [])

  // 动态计算波形宽度 (基础宽度 80px，每秒增加 3px，最大 200px)
  const minWidth = Math.min(220, 80 + duration * 4)

  return (
    <div 
      className={cn(
        "flex items-center gap-3 px-3 py-2 w-fit max-w-full bg-[#edf2eb] rounded cursor-pointer select-none hover:bg-[#dfeadf]",
        !message.voice_path && "opacity-60 cursor-not-allowed grayscale"
      )}
      onClick={togglePlay}
      style={{ width: `${minWidth}px` }}
      title={!message.voice_path ? '语音文件未找到' : '点击播放'}
    >
      <button className={cn(
        "flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-full text-white bg-[#0b422f] transition-transform",
        isPlaying && "scale-90"
      )}>
        {isPlaying ? (
          <Square size={10} fill="currentColor" />
        ) : (
          <Play size={12} fill="currentColor" className="ml-1" />
        )}
      </button>
      
      <div className="flex-1 flex gap-[3px] items-center px-1 overflow-hidden h-5">
        {/* 声波模拟 (随机高度或递进高度) */}
        {[6, 12, 8, 16, 10, 14, 8, 12].slice(0, Math.min(8, Math.max(3, Math.ceil(duration / 2 + 1)))).map((h, i) => (
          <div 
            key={i} 
            className={cn(
              "w-1 rounded-full bg-current opacity-70 transition-all duration-150",
              isPlaying && "animate-pulse"
            )} 
            style={{ 
              height: isPlaying ? '100%' : `${h}px`,
              animationDelay: `${i * 0.1}s`,
              animationDuration: '0.6s'
            }} 
          />
        ))}
      </div>
      
      <span className="text-sm font-medium opacity-90 flex-shrink-0 font-mono">
        {duration}"
      </span>
      
      {!message.voice_path && (
        <span className="absolute -bottom-5 right-1 text-[10px] text-red-400 whitespace-nowrap hidden group-hover:block">
          文件丢失
        </span>
      )}
    </div>
  )
}
