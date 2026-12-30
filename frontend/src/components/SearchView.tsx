import { useState, useEffect, useRef } from 'react'
import { Search, X, MessageCircle, ChevronRight } from 'lucide-react'
import { searchMessages } from '../api'
import { SearchResult } from '../types'
import { formatDateTime, truncate } from '../utils'
import { getSearchViewLayoutClasses } from './searchViewLayout'

interface SearchViewProps {
  onClose: () => void
  onJumpToMessage: (sessionId: string, messageId?: number) => void
}

export default function SearchView({ onClose, onJumpToMessage }: SearchViewProps) {
  const layoutClasses = getSearchViewLayoutClasses()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [includeGroups, setIncludeGroups] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const keyword = query.trim()
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingSearch = useRef<(() => void) | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  function submitSearch(event: React.FormEvent) {
    event.preventDefault()
    if (!keyword) {
      inputRef.current?.focus()
      return
    }
    if (pendingSearch.current) pendingSearch.current()
    else if (failed && results.length === 0) setRetry(n => n + 1)
    resultsRef.current?.scrollTo(0, 0)
  }

  useEffect(() => {
    let active = true
    setFailed(false)
    if (page === 1) {
      setResults([])
      setTotal(0)
      setHasMore(false)
    }
    setLoading(Boolean(keyword))
    if (!keyword) return

    const runSearch = async () => {
      pendingSearch.current = null
      try {
        const params = { q: keyword, page, page_size: 20, exclude_chatroom: !includeGroups }
        const result = await searchMessages(params)
        if (!active) return
        setResults(prev => page === 1 ? result.items : [...prev, ...result.items])
        setTotal(result.total)
        setHasMore(result.has_more)
      } catch {
        if (active) setFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    const timer = setTimeout(runSearch, page === 1 ? 300 : 0)
    pendingSearch.current = () => {
      clearTimeout(timer)
      void runSearch()
    }
    return () => {
      pendingSearch.current = null
      active = false
      clearTimeout(timer)
    }
  }, [keyword, includeGroups, page, retry])

  return (
    <div className={layoutClasses.root}>
      {/* 搜索头部 */}
      <header className="shrink-0 border-b border-stone-200 bg-paper">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
          <div className="mb-3 flex items-center justify-between">
            <h1 className="text-xl font-semibold text-stone-900">全局搜索</h1>
            <button onClick={onClose} aria-label="关闭搜索" className="rounded p-2 text-stone-600 hover:bg-stone-200">
              <X size={18} />
            </button>
          </div>
          <form role="search" onSubmit={submitSearch} className="flex items-center gap-2 sm:gap-3">
            <div className="relative min-w-0 flex-1">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
              <input
                type="text"
                ref={inputRef}
                aria-label="搜索聊天记录"
                placeholder="输入聊天关键词"
                value={query}
                onChange={(e) => { setPage(1); setQuery(e.target.value) }}
                autoFocus
                className="w-full rounded border border-stone-400 bg-white py-2.5 pl-10 pr-9 text-stone-900 placeholder-stone-500 focus:border-accent-primary focus:outline-none focus:ring-1 focus:ring-accent-primary"
              />
              {query && (
                <button type="button" aria-label="清空搜索"
                  onClick={() => { setPage(1); setQuery(''); inputRef.current?.focus() }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-600 hover:text-stone-900">
                  <X size={16} />
                </button>
              )}
            </div>
            <button type="submit" className="shrink-0 rounded bg-accent-primary px-5 py-2.5 font-medium text-white hover:bg-accent-secondary sm:px-8">
              搜索
            </button>
          </form>
          <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" className="size-4 accent-accent-primary" checked={includeGroups}
              onChange={e => { setPage(1); setIncludeGroups(e.target.checked) }} />
            包含群聊
          </label>
        </div>
      </header>

      {/* 搜索结果 */}
      <div ref={resultsRef} key={JSON.stringify([keyword, includeGroups])} className={layoutClasses.results}>
        {loading && results.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <div className="w-8 h-8 border-2 border-[#0b422f]/30 border-t-[#0b422f] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-stone-600 text-sm">搜索中...</p>
            </div>
          </div>
        ) : !keyword ? (
          <p className="mx-auto max-w-5xl px-4 py-6 text-sm text-stone-600 sm:px-6">
            {includeGroups ? '搜索私聊和群聊记录' : '搜索私聊记录'}，点击搜索结果可查看前后对话。
          </p>
        ) : failed && results.length === 0 ? (
          <div className="py-16 text-center text-stone-600">
            搜索失败
            <button className="ml-3 text-accent-primary underline" onClick={() => setRetry(n => n + 1)}>重试</button>
          </div>
        ) : results.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center text-stone-600">
              <MessageCircle size={48} className="mx-auto mb-4 opacity-30" />
              <p>未找到相关消息</p>
              <p className="text-sm mt-2 text-stone-600">{includeGroups ? '请换个关键词试试' : '请换个关键词，或勾选上方的「包含群聊」'}</p>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-5xl py-6 px-4 sm:px-6">
            {/* 结果统计 */}
            <div className="mb-4 text-sm text-stone-600">
              找到 <span className="text-[#0b422f] font-medium">{total}</span> 条相关消息
            </div>

            {/* 结果列表 */}
            <div className="divide-y divide-stone-200 border-y border-stone-200">
              {results.map((result, index) => (
                <SearchResultItem
                  key={`${result.id}-${index}`}
                  result={result}
                  query={keyword}
                  onClick={() => onJumpToMessage(result.session_id, result.id)}
                />
              ))}
            </div>

            {/* 加载更多 */}
            {hasMore && (
              <button
                onClick={() => failed ? setRetry(n => n + 1) : setPage(n => n + 1)}
                disabled={loading}
                className="w-full mt-4 py-3 text-sm text-[#0b422f] hover:text-[#15583f] transition-colors disabled:opacity-50"
              >
                {loading ? (
                  <span className="inline-flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-[#0b422f]/30 border-t-[#0b422f] rounded-full animate-spin" />
                    加载中...
                  </span>
                ) : (
                  failed ? '加载失败，点击重试' : '加载更多'
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

interface SearchResultItemProps {
  result: SearchResult
  query: string
  onClick: () => void
}

function SearchResultItem({ result, query, onClick }: SearchResultItemProps) {
  // 高亮关键词
  const highlightText = (text: string | null) => {
    if (!text) return null
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(${escaped})`, 'gi')
    const parts = text.split(regex)
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <span key={i} className="search-highlight">{part}</span>
      ) : (
        <span key={i}>{part}</span>
      )
    )
  }

  return (
    <button
      onClick={onClick}
      className="w-full block sm:px-3 py-4 bg-white hover:bg-[#faf9f5] text-left transition-colors group"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          {/* 会话名称 */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-1">
            <span className="font-semibold break-all text-[#0b422f]">
              {result.session_name || result.session_id}
            </span>
            {result.sender_name && (
              <>
                <span className="text-stone-600">·</span>
                <span className="text-sm text-stone-600 break-all">
                  {result.sender_name}
                </span>
              </>
            )}
          </div>

          {/* 消息内容 */}
          <p className="text-stone-800 leading-7 break-words">
            {highlightText(result.highlight || truncate(result.content, 100))}
          </p>

          {/* 时间 */}
          <div className="flex items-center gap-1 mt-2 text-xs text-stone-600">
            {formatDateTime(result.timestamp)}
          </div>
        </div>

        {/* 跳转箭头 */}
        <ChevronRight
          size={18}
          className="text-stone-600 group-hover:text-[#0b422f] transition-colors flex-shrink-0 mt-1"
        />
      </div>
    </button>
  )
}
