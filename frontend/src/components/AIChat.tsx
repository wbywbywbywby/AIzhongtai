import { useLocation, useNavigate } from 'react-router-dom'
import WorkspaceHeader from './WorkspaceHeader'
import { useState, useRef, useEffect } from 'react'
import { Send, ExternalLink, Pencil, RefreshCw } from 'lucide-react'
import { format } from 'date-fns'
import { cn } from '../utils'
import { useToast } from '../contexts/ToastContext'
import axios from 'axios'

interface AIChatProps {
  sessionId?: string
  onClose: () => void
  onJumpToMessage?: (sessionId: string, messageId?: number) => void
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  sources?: Array<{
    id: number
    type?: string
    session_id: string
    summary: string
    similarity: number
    source_ids?: number[]
  }>
  timestamp: number
}

export default function AIChat({ sessionId, onClose, onJumpToMessage }: AIChatProps) {
  const questionRef = useRef<HTMLTextAreaElement>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const { state, pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const [input, setInput] = useState('')

  useEffect(() => {
    if (typeof state?.draft !== 'string') return
    setInput(state.draft)
    // 摘录只填入编辑框一次，刷新或前进后退时不再恢复。
    const { draft, ...remainingState } = state
    navigate({ pathname, search, hash }, { replace: true, state: remainingState })
  }, [state, navigate, pathname, search, hash])

  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  
  const { showToast } = useToast()
  
  // 确认弹窗状态
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean
    title: string
    message: string
    onConfirm: () => void
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  })

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || loading) return

    const userMessage: Message = {
      role: 'user',
      content: input.trim(),
      timestamp: Date.now() / 1000
    }

    setMessages(prev => [...prev, userMessage])
    const question = input.trim()
    setInput('')
    setLoading(true)

    // 添加空的 assistant 消息用于流式填充
    const assistantMessage: Message = {
      role: 'assistant',
      content: '',
      timestamp: Date.now() / 1000
    }
    setMessages(prev => [...prev, assistantMessage])

    try {
      const response = await fetch('/api/knowledge/ask/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          session_id: sessionId || null,
          top_k: 3
        })
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()

      if (!reader) throw new Error('No readable stream')

      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || '' // 保留未完成的行

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data: ')) continue
          const data = trimmed.slice(6)

          if (data === '[DONE]') break

          try {
            const parsed = JSON.parse(data)
            
            if (parsed.type === 'sources') {
              // 更新最后一条 assistant 消息的 sources
              setMessages(prev => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') {
                  last.sources = parsed.sources
                }
                return updated
              })
            } else if (parsed.type === 'content') {
              // 逐 token 追加内容（不直接 mutate state，避免 StrictMode 双重渲染导致重复）
              setMessages(prev => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') {
                  updated[updated.length - 1] = { ...last, content: last.content + parsed.content }
                }
                return updated
              })
            } else if (parsed.type === 'error') {
              setMessages(prev => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') {
                  last.content = parsed.content
                }
                return updated
              })
            }
          } catch {
            // 忽略解析错误
          }
        }
      }
    } catch (error: any) {
      console.error('AI stream request failed:', error)
      setMessages(prev => {
        const updated = [...prev]
        const last = updated[updated.length - 1]
        if (last.role === 'assistant') {
          last.content = '请求失败，请检查后端服务是否运行。'
        }
        return updated
      })
    } finally {
      setLoading(false)
    }
  }

  const handleRefine = async (originalContent: string, feedback: string) => {
    if (loading) return
    setLoading(true)

    // 从消息历史中找到最近的真实用户问题（排除 [优化反馈] 消息）
    const originalQuestion = [...messages].reverse().find(
      m => m.role === 'user' && !m.content.startsWith('[优化反馈]')
    )?.content || ''

    const refineMessage: Message = {
      role: 'user',
      content: `[优化反馈] ${feedback}`,
      timestamp: Date.now() / 1000
    }
    setMessages(prev => [...prev, refineMessage])

    const assistantMessage: Message = {
      role: 'assistant',
      content: '',
      timestamp: Date.now() / 1000
    }
    setMessages(prev => [...prev, assistantMessage])

    const refineQuestion = `用户对你上一次回答不满意，请根据反馈重新回答。

上一次回答：
${originalContent}

用户反馈：
${feedback}

请根据反馈改进回答，仍然只使用数据源中的信息。`

    try {
      const response = await fetch('/api/knowledge/ask/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: refineQuestion,
          session_id: sessionId || null,
          top_k: 5,
          original_question: originalQuestion
        })
      })

      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()
      if (!reader) throw new Error('No readable stream')

      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data: ')) continue
          const data = trimmed.slice(6)
          if (data === '[DONE]') break

          try {
            const parsed = JSON.parse(data)
            if (parsed.type === 'sources') {
              setMessages(prev => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') last.sources = parsed.sources
                return updated
              })
            } else if (parsed.type === 'content') {
              setMessages(prev => {
                const updated = [...prev]
                const last = updated[updated.length - 1]
                if (last.role === 'assistant') {
                  updated[updated.length - 1] = { ...last, content: last.content + parsed.content }
                }
                return updated
              })
            }
          } catch {}
        }
      }
    } catch {
      setMessages(prev => {
        const updated = [...prev]
        const last = updated[updated.length - 1]
        if (last.role === 'assistant') last.content = '重新生成失败，请重试。'
        return updated
      })
    } finally {
      setLoading(false)
    }
  }

  const composer = (
    <form onSubmit={handleSubmit} className={messages.length ? "shrink-0 border-t border-stone-200 bg-paper p-4" : "mt-4 mb-8"}>
      <div className="mx-auto max-w-3xl flex items-end gap-2 sm:gap-3">
        <textarea
          ref={questionRef}
          aria-label="输入问题"
          rows={input.includes('\n') || input.length > 40 ? 4 : messages.length ? 1 : 2}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={messages.length ? "继续提问" : "输入问题，或粘贴一段聊天记录"}
          disabled={loading}
          className="flex-1 min-w-0 resize-y max-h-[min(12rem,30dvh)] px-3 sm:px-4 py-3 bg-white border border-stone-400 rounded text-stone-900 placeholder-stone-500 focus:outline-none focus:border-accent-primary focus:ring-1 focus:ring-accent-primary transition-colors disabled:opacity-50"
        />
        <button
          type="submit" aria-label="发送问题"
          disabled={!input.trim() || loading}
          className="flex h-[50px] items-center gap-2 px-4 bg-accent-primary hover:bg-accent-secondary text-white rounded transition-colors disabled:bg-[#637c70] disabled:cursor-not-allowed flex-shrink-0"
        >
          <Send className="hidden sm:block" size={18} />
          <span>{loading ? "回答中" : "发送"}</span>
        </button>
      </div>
    </form>
  )

  return (
    <div className="flex-1 flex flex-col bg-white text-stone-800 h-full overflow-hidden">
      {/* 头部 */}
      <WorkspaceHeader title="AI 问答" description={sessionId ? '销售知识库 · 当前会话' : '销售知识库'} onClose={onClose} />

      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-4">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-3xl pt-2 sm:pt-8">
            <div className="text-stone-600">
              <h3 className="text-lg font-semibold text-stone-900 mb-2">向 AI 提问</h3>
              <p className="text-sm mb-4">
                {sessionId ? '根据当前会话已收录的内容回答' : '根据已收录的聊天记录回答销售话术和客户问题'}
              </p>

              {composer}

              <div className="divide-y divide-stone-200 text-left">
                <p className="pb-3 text-sm font-medium text-stone-600">常见问题 · 点击填入</p>
                {[
                  '小宁音箱连不上 WiFi 怎么办？',
                  '小宁冰箱的冷藏室和冷冻室分别调到多少度合适？',
                  '小宁空调开了半天还是不制冷，怎么排查？',
                  '小宁门锁没电了，人在门外怎么开门？'
                ].map((q, i) => (
                  <button
                    key={i}
                    onClick={() => { setInput(q); questionRef.current?.focus() }}
                    className="block w-full px-2 py-4 text-sm text-left text-stone-800 hover:bg-[#faf9f5] transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
              {/* 构建知识库按钮 */}
              <div className="flex items-center gap-2 mt-6">
                <button
                  onClick={() => {
                    setConfirmConfig({
                      isOpen: true,
                      title: '从标注数据构建知识库',
                      message: '此操作会清空现有知识库，再用已审核的标注数据重新构建。确定继续吗？',
                      onConfirm: async () => {
                        setConfirmConfig(prev => ({ ...prev, isOpen: false }))
                        try {
                          const response = await axios.post('/api/knowledge/build-from-labeled', null, {
                            params: { clear_existing: true }
                          })
                          showToast(response.data.message || '已开始构建知识库', 'success')
                        } catch (error: any) {
                          showToast('构建失败：' + (error.response?.data?.detail || error.message), 'error')
                        }
                      }
                    })
                  }}
                  className="py-2 text-sm text-stone-500 underline underline-offset-4 hover:text-accent-primary"
                >
                  <div className="flex items-center justify-center gap-2">
                      <span>从标注数据构建知识库</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6">
            {messages.map((message, index) => (
              <ChatMessage key={index} message={message} isStreaming={loading && index === messages.length - 1 && message.role === 'assistant'} onJumpToMessage={onJumpToMessage} onRefine={handleRefine} />
            ))}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {messages.length > 0 && composer}

      {/* 自定义确认弹窗 */}
      <ConfirmDialog
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.title}
        message={confirmConfig.message}
        onConfirm={confirmConfig.onConfirm}
        onCancel={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  )
}

function ChatMessage({ message, isStreaming = false, onJumpToMessage, onRefine }: {
  message: Message
  isStreaming?: boolean
  onJumpToMessage?: (sessionId: string, messageId?: number) => void
  onRefine?: (originalContent: string, feedback: string) => void
}) {
  const isUser = message.role === 'user'
  const [showFeedback, setShowFeedback] = useState(false)
  const [feedbackText, setFeedbackText] = useState('')

  return (
    <div className="flex gap-3 sm:gap-6">
      <time className="pt-0.5 text-sm tabular-nums text-stone-600">
        {format(message.timestamp * 1000, 'HH:mm')}
      </time>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <span className={cn('font-semibold', isUser ? 'text-stone-900' : 'text-accent-primary')}>
            {isUser ? '我' : '知识库助手'}
          </span>
          {!isUser && !isStreaming && onRefine && (
            <button
              onClick={() => setShowFeedback(!showFeedback)}
              aria-expanded={showFeedback}
              className="flex items-center gap-1 px-2 py-1 rounded text-xs text-stone-600 hover:bg-stone-100 hover:text-accent-primary"
              title="反馈优化"
            >
              <Pencil size={12} />反馈优化
            </button>
          )}
        </div>
        <p className="whitespace-pre-wrap break-words leading-7">
          {message.content}
          {isStreaming && <span className="inline-block w-1.5 h-4 bg-accent-primary ml-0.5 animate-pulse align-middle" />}
        </p>

        {/* 反馈面板 */}
        {showFeedback && !isUser && (
          <div className="mt-2 bg-paper border border-stone-300 rounded p-3 text-left">
            <p className="text-sm text-stone-700 mb-2">
              希望如何改进这条回答？
            </p>
            <textarea
              value={feedbackText}
              onChange={e => setFeedbackText(e.target.value)}
              aria-label="反馈意见"
              placeholder="例如，请给出具体的话术示例"
              className="w-full bg-white border border-stone-200 text-stone-800 text-sm rounded p-2.5 outline-none focus:ring-1 focus:ring-[#0b422f]/50 resize-none placeholder:text-stone-600"
              rows={2}
              autoFocus
            />
            <div className="flex flex-wrap justify-end gap-2 mt-2">
              <button
                onClick={() => { setShowFeedback(false); setFeedbackText('') }}
                className="px-3 py-1.5 text-xs text-stone-600 hover:text-stone-900 transition-colors"
              >
                取消
              </button>
              <button
                onClick={() => {
                  if (feedbackText.trim() && onRefine) {
                    onRefine(message.content, feedbackText.trim())
                    setShowFeedback(false)
                    setFeedbackText('')
                  }
                }}
                disabled={!feedbackText.trim()}
                className="px-3 py-1.5 text-xs bg-[#0b422f] text-white rounded hover:bg-[#15583f] transition-colors flex items-center gap-1 disabled:opacity-40"
              >
                <RefreshCw size={12} />
                重新生成
              </button>
            </div>
          </div>
        )}

        {/* 来源引用 */}
        {message.sources && message.sources.length > 0 && (
          <div className="mt-2 space-y-1 text-left">
            <p className="text-sm text-stone-600">参考来源</p>
            {message.sources.map((source, i) => {
              const canJump = onJumpToMessage && source.session_id
              return (
                <button
                  key={i}
                  disabled={!canJump}
                  onClick={() => {
                    if (canJump) {
                      const messageId = source.source_ids?.[0]
                      onJumpToMessage(source.session_id, messageId)
                    }
                  }}
                  className={cn(
                    "flex w-full items-center text-left gap-2 px-3 py-2 bg-paper rounded text-sm overflow-hidden",
                    canJump && "cursor-pointer hover:bg-stone-100/70 transition-colors"
                  )}
                >
                  <ExternalLink size={12} className="text-[#0b422f] flex-shrink-0" />
                  <span className="text-stone-600 truncate flex-1 min-w-0">
                    {source.summary?.slice(0, 50) || source.session_id}
                  </span>
                  <span className="text-stone-600 flex-shrink-0">
                    {(source.similarity * 100).toFixed(0)}%
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// 提取的确认弹窗组件
function ConfirmDialog({ 
  isOpen, 
  title, 
  message, 
  onConfirm, 
  onCancel 
}: { 
  isOpen: boolean
  title: string
  message: string
  onConfirm: () => void
  onCancel: () => void
}) {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center animate-fade-in">
      <div className="absolute inset-0 bg-black/40" onClick={onCancel} />
      
      <div role="dialog" aria-modal="true" aria-label={title} className="relative w-full max-w-sm max-h-[90dvh] bg-white border border-stone-200 rounded shadow-lg overflow-y-auto mx-4">
        <div className="p-6">
          <h3 className="text-xl font-semibold text-stone-900 mb-2">{title}</h3>
          <p className="text-stone-600 text-sm leading-relaxed">
            {message}
          </p>
        </div>
        
        <div className="px-6 py-4 border-t border-stone-200/50 bg-white/50 flex flex-col-reverse sm:flex-row gap-3 sm:justify-end">
          <button
            onClick={onCancel}
            className="w-full sm:w-auto px-5 py-2.5 rounded border border-stone-300 text-stone-700 hover:text-stone-900 hover:bg-[#faf9f5]/50 transition-all text-sm font-medium"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            className="w-full sm:w-auto px-5 py-2.5 rounded bg-accent-primary hover:bg-accent-secondary text-white text-sm font-medium"
          >
            确认重建
          </button>
        </div>
      </div>
    </div>
  )
}
