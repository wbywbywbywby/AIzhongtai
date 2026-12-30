import WorkspaceHeader from './WorkspaceHeader'
import { useState, useEffect, useCallback } from 'react'
import { Loader2, RefreshCw, CheckCircle2, XCircle, Trash2, Settings, Eye, EyeOff, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn, formatDateTime } from '../utils'
import { useToast } from '../contexts/ToastContext'
import ConfirmDialog from './ConfirmDialog'
import {
  getAdminStats,
  preprocessSessions,
  getStagingConversations,
  getStagingDetail,
  approveStaging,
  rejectStaging,
  batchActionStaging,
  cleanOldData,
  type StagingConversation,
  type AdminStats
} from '../api'

interface AdminViewProps {
  onClose: () => void
}

const CATEGORY_OPTIONS = [
  { id: 'sales', name: '销售话术' },
  { id: 'objection', name: '异议处理' },
  { id: 'closing', name: '成交转化' },
  { id: 'followup', name: '客户跟进' },
  { id: 'qa', name: '问答' },
  { id: 'knowledge', name: '知识分享' },
]

export default function AdminView({ onClose }: AdminViewProps) {
  const { showSuccess, showError } = useToast()
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [conversations, setConversations] = useState<StagingConversation[]>([])
  const [loading, setLoading] = useState(false)
  const [preprocessing, setPreprocessing] = useState(false)
  const [selectedStatus, setSelectedStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('all')  // 默认显示全部
  const [selectedConversations, setSelectedConversations] = useState<Set<number>>(new Set())
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)  // 分页总数
  const [totalItems, setTotalItems] = useState(0)  // 总条目数
  const [selectedDetail, setSelectedDetail] = useState<number | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean
    title: string
    message: string
    onConfirm: () => void
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => { },
  })

  const [processAllProgress, setProcessAllProgress] = useState<{ current: number; total: number } | null>(null)

  const loadStats = useCallback(async () => {
    setError(null)
    try {
      const data = await getAdminStats()
      if (!data.sessions) {
        data.sessions = { total: 0, processed: 0, unprocessed: 0 }
      }
      setStats(data)
    } catch (error: any) {
      console.error('Failed to load admin stats:', error)
      const errorMsg = error.response?.data?.detail || error.message || '加载统计信息失败，请检查后端服务'
      setError(errorMsg)
      setStats({
        raw_chats: { total: 0, pending: 0, approved: 0, rejected: 0 },
        sessions: { total: 0, processed: 0, unprocessed: 0 },
        staging_conversations: { total: 0, pending: 0, approved: 0, rejected: 0 }
      })
    }
  }, [])

  const loadConversations = useCallback(async (page: number = 1) => {
    setLoading(true)
    try {
      const pageSize = 20
      const data = await getStagingConversations({
        status: selectedStatus,  // 直接传递状态值，包括 'all'
        page: page,
        page_size: pageSize,
      })
      setConversations(data.items)
      setCurrentPage(page)
      setTotalItems(data.total)
      setTotalPages(Math.ceil(data.total / pageSize))
    } catch (error) {
      console.error('Failed to load conversations:', error)
    } finally {
      setLoading(false)
    }
  }, [selectedStatus])  // 只依赖 selectedStatus

  useEffect(() => {
    loadStats()
    loadConversations(1)  // 总是从第1页开始
  }, [loadStats, selectedStatus])  // 移除 loadConversations 依赖，避免循环

  const handleCleanOldData = async () => {
    if (!confirm('将清理所有2025年10月以前和群聊的暂存区数据。是否继续？')) {
      return
    }

    setPreprocessing(true)
    try {
      const result = await cleanOldData()
      showSuccess(result.message)
      await loadStats()
      await loadConversations(1)
    } catch (error: any) {
      console.error('Failed to clean old data:', error)
      showError('清理失败：' + (error.response?.data?.detail || error.message))
    } finally {
      setPreprocessing(false)
    }
  }

  const handlePreprocess = async () => {
    setPreprocessing(true)
    setError(null)

    try {
      const result = await preprocessSessions({
        window_seconds: 300,
        limit: 50
      })

      await loadStats()

      if (result.processed === 0) {
        showSuccess('所有会话均已处理完毕，无新数据可处理。', 5000)
      } else {
        const message = `处理了 ${result.processed} 个会话，创建了 ${result.total_created} 个对话块`
        if (result.has_more) {
          showSuccess(`${message}。还有 ${result.total - result.processed} 个会话待处理。`, 5000)
        } else {
          showSuccess(`${message}。所有会话已处理完成！`, 5000)
        }
      }

      setSelectedStatus('pending')
      await loadConversations(1)
    } catch (error: any) {
      console.error('Failed to preprocess:', error)
      const errorMsg = error.response?.data?.detail || error.message || '预处理失败'
      setError(errorMsg)
      showError('预处理失败：' + errorMsg)
    } finally {
      setPreprocessing(false)
    }
  }

  const handleProcessAll = async () => {
    setPreprocessing(true)
    setError(null)
    const initialTotal = stats?.sessions.unprocessed || 0
    setProcessAllProgress({ current: 0, total: initialTotal })

    try {
      let totalProcessed = 0
      let totalCreated = 0
      let hasMore = true

      while (hasMore) {
        const result = await preprocessSessions({
          window_seconds: 300,
          limit: 50,
        })

        totalProcessed += result.processed
        totalCreated += result.total_created
        hasMore = result.has_more && result.processed > 0

        setProcessAllProgress({
          current: totalProcessed,
          total: initialTotal
        })
      }

      await loadStats()
      showSuccess(`全部处理完成！共处理 ${totalProcessed} 个会话，创建 ${totalCreated} 个对话块`, 5000)
      setSelectedStatus('pending')
      await loadConversations(1)
    } catch (error: any) {
      console.error('Failed to process all:', error)
      const errorMsg = error.response?.data?.detail || error.message || '处理失败'
      setError(errorMsg)
      showError('处理失败：' + errorMsg)
      await loadStats()
    } finally {
      setPreprocessing(false)
      setProcessAllProgress(null)
    }
  }

  const handleApprove = async (id: number, category?: string) => {
    try {
      await approveStaging(id, category)
      await loadStats()
      await loadConversations(1)
      showSuccess('审核通过')
    } catch (error) {
      console.error('Failed to approve:', error)
      showError('审核失败')
    }
  }

  const handleReject = async (id: number) => {
    try {
      await rejectStaging(id)
      await loadStats()
      await loadConversations(1)
      showSuccess('已拒绝')
    } catch (error) {
      console.error('Failed to reject:', error)
      showError('拒绝失败')
    }
  }

  const handleBatchAction = async (action: 'approve' | 'reject' | 'delete', category?: string) => {
    if (selectedConversations.size === 0) return
    setLoading(true)
    try {
      await batchActionStaging({
        staging_ids: Array.from(selectedConversations),
        action,
        category,
      })
      setSelectedConversations(new Set())
      await loadStats()
      await loadConversations(1)
      showSuccess('批量操作成功')
    } catch (error) {
      console.error('Failed to perform batch action:', error)
      showError('批量操作失败')
    } finally {
      setLoading(false)
    }
  }

  const handleToggleSelect = (id: number) => {
    setSelectedConversations(prev => {
      const newSet = new Set(prev)
      if (newSet.has(id)) {
        newSet.delete(id)
      } else {
        newSet.add(id)
      }
      return newSet
    })
  }

  const handleViewDetail = async (id: number) => {
    if (selectedDetail === id) {
      setSelectedDetail(null)
      return
    }
    setSelectedDetail(id)
  }

  return (
    <div className="flex-1 flex flex-col bg-[#faf9f5] text-stone-900 min-h-0 h-full">
      {/* Header */}
      <WorkspaceHeader title="后台管理" description="数据清洗与审核" onClose={onClose} />

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto flex flex-col">
        <div className="max-w-7xl mx-auto w-full py-4 px-3 sm:p-6">
          {/* Stats and Preprocess */}
          <div className="bg-white border border-stone-200 px-4 py-5 sm:px-6">
            <div className="flex flex-wrap gap-3 items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-stone-900">会话处理</h3>
              <div className="flex items-center flex-wrap gap-3">
                <button
                  onClick={handlePreprocess}
                  disabled={preprocessing}
                  className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-900 rounded text-sm font-medium transition-colors flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {preprocessing && !processAllProgress ? (
                    <Loader2 size={16} className="animate-spin mr-2" />
                  ) : (
                    <RefreshCw size={16} className="mr-2" />
                  )}
                  处理下一批
                </button>
                <button
                  onClick={handleProcessAll}
                  disabled={preprocessing}
                  className="px-5 py-2 bg-[#0b422f] hover:bg-[#15583f] text-white rounded text-base font-medium transition-colors flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {processAllProgress ? (
                    <Loader2 size={18} className="animate-spin mr-2" />
                  ) : (
                    <RefreshCw size={18} className="mr-2" />
                  )}
                  一键处理全部
                </button>
              </div>
            </div>

            {/* 处理进度条 */}
            {processAllProgress && (
              <div className="mb-4">
                <div className="flex items-center justify-between text-sm text-stone-600 mb-1">
                  <span>正在处理全部会话...</span>
                  <span>{processAllProgress.current} / {processAllProgress.total} 个会话</span>
                </div>
                <div className="w-full bg-stone-200 rounded-full h-2.5">
                  <div
                    className="bg-[#0b422f] h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${processAllProgress.total > 0 ? (processAllProgress.current / processAllProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}

            {error ? (
              <div className="bg-red-50 border border-red-700 text-red-700 p-4 rounded">
                <p className="text-sm font-medium mb-1">加载失败</p>
                <p className="text-xs">{error}</p>
                <button
                  onClick={loadStats}
                  className="mt-2 px-3 py-1 bg-red-700 hover:bg-red-800 text-white rounded text-sm"
                >
                  重试
                </button>
              </div>
            ) : stats ? (
              <>
                {/* 会话处理进度（主要指标） */}
                <div className="mb-4">
                  <div className="flex items-center justify-between text-sm text-stone-600 mb-2">
                    <span>处理进度</span>
                    <span>{stats.sessions.processed} / {stats.sessions.total} 个会话已处理</span>
                  </div>
                  <div className="w-full bg-stone-200 rounded-full h-3">
                    <div
                      className="bg-[#0b422f] h-3 rounded-full transition-all duration-500"
                      style={{ width: `${stats.sessions.total > 0 ? (stats.sessions.processed / stats.sessions.total) * 100 : 0}%` }}
                    />
                  </div>
                  {stats.sessions.unprocessed > 0 && (
                    <p className="text-xs text-amber-800 mt-1">
                      还有 {stats.sessions.unprocessed} 个会话未处理，点击"一键处理全部"自动完成
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-y-3 md:grid-cols-5 md:divide-x divide-stone-200 border-t border-stone-200 pt-4 tabular-nums [overflow-wrap:anywhere]">
                  <div className="px-3 py-1">
                    <p className="text-sm text-stone-600 mb-1">总会话</p>
                    <p className="text-2xl font-semibold text-stone-900">{stats.sessions.total}</p>
                    <p className="text-xs text-stone-600 mt-1">
                      原始消息 {stats.raw_chats.total.toLocaleString()} 条
                    </p>
                  </div>
                  <div className="px-3 py-1">
                    <p className="text-sm text-stone-600 mb-1">未处理会话</p>
                    <p className="text-2xl font-semibold text-amber-800">{stats.sessions.unprocessed}</p>
                    <p className="text-xs text-stone-600 mt-1">
                      等待分块处理
                    </p>
                  </div>
                  <div className="px-3 py-1">
                    <p className="text-sm text-stone-600 mb-1">暂存区对话</p>
                    <p className="text-2xl font-semibold text-stone-900">{stats.staging_conversations.total}</p>
                    <p className="text-xs text-stone-600 mt-1">
                      待审核: {stats.staging_conversations.pending}
                    </p>
                  </div>
                  <div className="px-3 py-1">
                    <p className="text-sm text-stone-600 mb-1">已通过</p>
                    <p className="text-2xl font-semibold text-[#0b422f]">{stats.staging_conversations.approved}</p>
                  </div>
                  <div className="px-3 py-1">
                    <p className="text-sm text-stone-600 mb-1">已拒绝</p>
                    <p className="text-2xl font-semibold text-stone-700">{stats.staging_conversations.rejected}</p>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-stone-600">加载统计中...</p>
            )}
          </div>

          {/* Filters and Batch Actions */}
          <div className="bg-white px-4 py-3 sm:px-6 border border-stone-200 my-4 flex flex-wrap items-center gap-3 sm:gap-5">
            <h3 className="text-lg font-semibold">对话审核</h3>
            <div role="group" aria-label="审核状态" className="flex flex-wrap gap-1 text-sm">
              {([['all', '全部'], ['pending', '待审核'], ['approved', '已通过'], ['rejected', '已拒绝']] as const).map(([status, label]) => (
                <button key={status} aria-pressed={selectedStatus === status}
                  onClick={() => setSelectedStatus(status)}
                  className={selectedStatus === status
                    ? 'rounded px-2 py-2 bg-[#e4ebdf] text-accent-primary font-semibold'
                    : 'rounded px-2 py-2 text-stone-600 hover:bg-stone-100'}>
                  {label}
                  {status === 'pending' && stats && <span className="ml-1 tabular-nums">{stats.staging_conversations.pending}</span>}
                </button>
              ))}
            </div>

            {selectedConversations.size > 0 && (
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                <span className="text-stone-600 text-sm">{selectedConversations.size} 项已选择:</span>
                <button
                  onClick={() => handleBatchAction('approve')}
                  className="px-3 py-1.5 bg-[#0b422f] hover:bg-[#15583f] text-white rounded text-sm flex items-center gap-1"
                >
                  <CheckCircle2 size={16} /> 批量通过
                </button>
                <button
                  onClick={() => handleBatchAction('reject')}
                  className="px-3 py-1.5 border border-stone-300 hover:bg-stone-100 text-stone-800 rounded text-sm flex items-center gap-1"
                >
                  <XCircle size={16} /> 批量拒绝
                </button>
                <button
                  onClick={() => handleBatchAction('delete')}
                  className="px-3 py-1.5 hover:bg-red-50 text-red-800 rounded text-sm flex items-center gap-1"
                >
                  <Trash2 size={16} /> 批量删除
                </button>
              </div>
            )}
          </div>

          {/* Conversations List */}
          {conversations.length === 0 && !loading ? (
            <div className="p-8 text-center text-stone-600">
              <Settings size={32} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">暂无符合条件的对话，可切换状态或点击“处理下一批”。</p>
            </div>
          ) : (
            <div className="space-y-4">
              {conversations.map((conv) => (
                <StagingItem
                  key={conv.id}
                  conversation={conv}
                  isSelected={selectedConversations.has(conv.id)}
                  isExpanded={selectedDetail === conv.id}
                  showOriginal={showOriginal}
                  onToggleSelect={() => handleToggleSelect(conv.id)}
                  onViewDetail={() => handleViewDetail(conv.id)}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onToggleOriginal={() => setShowOriginal(!showOriginal)}
                />
              ))}

              {/* 分页控件 */}
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-4 py-4 border-t border-stone-200">
                  <button
                    onClick={() => loadConversations(currentPage - 1)}
                    disabled={currentPage <= 1 || loading}
                    className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-900 rounded text-sm flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft size={16} /> 上一页
                  </button>
                  <span className="text-stone-600 text-sm">
                    第 {currentPage} / {totalPages} 页 (共 {totalItems} 条)
                  </span>
                  <button
                    onClick={() => loadConversations(currentPage + 1)}
                    disabled={currentPage >= totalPages || loading}
                    className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-900 rounded text-sm flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    下一页 <ChevronRight size={16} />
                  </button>
                </div>
              )}

              {loading && (
                <div className="p-4 text-center">
                  <Loader2 size={24} className="animate-spin text-[#0b422f] mx-auto" />
                  <p className="text-stone-600 text-sm mt-2">加载中...</p>
                </div>
              )}
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 py-3">
            <p className="text-xs text-stone-600">清理范围包括暂存区中 2025 年 10 月前的对话及所有群聊。</p>
            <button
              onClick={handleCleanOldData}
              disabled={preprocessing}
              className="py-2 text-stone-600 hover:text-red-800 hover:underline rounded text-sm font-medium transition-colors flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
              title="清理2025年10月以前和群聊的旧数据"
            >
              {preprocessing ? (
                <Loader2 size={16} className="animate-spin mr-2" />
              ) : (
                <Trash2 size={16} className="mr-2" />
              )}
              清理旧数据
            </button>
          </div>
        </div>
      </div>

      {/* Confirm Dialog */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant="danger"
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
      />
    </div>
  )
}

interface StagingItemProps {
  conversation: StagingConversation
  isSelected: boolean
  isExpanded: boolean
  showOriginal: boolean
  onToggleSelect: () => void
  onViewDetail: () => void
  onApprove: (id: number, category?: string) => void
  onReject: (id: number) => void
  onToggleOriginal: () => void
}

function StagingItem({
  conversation,
  isSelected,
  isExpanded,
  showOriginal,
  onToggleSelect,
  onViewDetail,
  onApprove,
  onReject,
  onToggleOriginal,
}: StagingItemProps) {
  return (
    <div className={cn(
      "bg-white p-5 border",
      isSelected ? "border-[#0b422f]" : "border-stone-200",
      conversation.status === 'approved' && 'border-[#0b422f]/50',
      conversation.status === 'rejected' && 'border-red-600/50',
    )}>
      <div className="flex items-start mb-4">
        <input
          type="checkbox"
          aria-label={`选择对话 ${conversation.id}`}
          checked={isSelected}
          onChange={onToggleSelect}
          className="h-5 w-5 shrink-0 accent-accent-primary mr-3 mt-1"
        />
        <div className="flex-1 min-w-0 break-words">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 [overflow-wrap:anywhere]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm text-stone-600">会话ID: {conversation.session_id}</span>
              {conversation.auto_quality_score !== null && (
                <span className="px-2 py-0.5 text-xs rounded bg-[#e6eee5] text-[#0b422f]">
                  AI 评分: {conversation.auto_quality_score?.toFixed(1)}
                </span>
              )}
              {conversation.auto_category && (
                <span className="px-2 py-0.5 text-xs rounded bg-stone-100 text-stone-800">
                  {CATEGORY_OPTIONS.find(c => c.id === conversation.auto_category)?.name || conversation.auto_category}
                </span>
              )}
              {conversation.status === 'pending' && <span className="px-2 py-0.5 text-xs rounded bg-amber-50 text-amber-800">待审核</span>}
              {conversation.status === 'approved' && <span className="px-2 py-0.5 text-xs rounded bg-[#e6eee5] text-[#0b422f]">已通过</span>}
              {conversation.status === 'rejected' && <span className="px-2 py-0.5 text-xs rounded bg-red-100 text-red-700">已拒绝</span>}
            </div>
            <span className="text-xs text-stone-600">
              {conversation.start_time
                ? formatDateTime(conversation.start_time)  // 时间戳是秒级
                : conversation.created_at
                  ? formatDateTime(conversation.created_at)
                  : ''}
            </span>
          </div>

          {/* 对话内容 */}
          <div className="mb-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center flex-wrap gap-3">
                <button
                  onClick={onToggleOriginal}
                  className="text-xs text-stone-600 hover:text-stone-800 flex items-center gap-1"
                >
                  {showOriginal ? <EyeOff size={14} /> : <Eye size={14} />}
                  {showOriginal ? '显示清洗后' : '显示原始'}
                </button>
                {conversation.start_time && conversation.end_time && (
                  <span className="text-xs text-stone-600">
                    时间: {formatDateTime(conversation.start_time)} - {formatDateTime(conversation.end_time)}
                  </span>
                )}
              </div>
            </div>
            <p className="text-stone-900 whitespace-pre-wrap break-words leading-7 text-sm bg-stone-100 p-3 rounded">
              {showOriginal ? conversation.original_text : (conversation.cleaned_text || conversation.original_text)}
            </p>
          </div>

          {/* Q&A 预览 */}
          {(conversation.auto_question || conversation.human_question) && (
            <div className="mb-3 bg-stone-100 p-3 rounded text-sm">
              <p className="text-stone-600 mb-1">Q: {conversation.human_question || conversation.auto_question}</p>
              {(conversation.auto_answer || conversation.human_answer) && (
                <p className="text-stone-800">A: {conversation.human_answer || conversation.auto_answer}</p>
              )}
            </div>
          )}

          {/* 展开详情 */}
          {isExpanded && (
            <StagingDetail stagingId={conversation.id} />
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 mt-4 justify-end">
        <button
          onClick={onViewDetail}
          className="px-4 py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded text-sm flex items-center gap-1"
        >
          <Eye size={16} /> {isExpanded ? '收起' : '查看详情'}
        </button>
        {CATEGORY_OPTIONS.map(cat => (
          <button
            key={cat.id}
            onClick={() => onApprove(conversation.id, cat.id)}
            className={cn(
              "px-3 py-1.5 rounded text-xs bg-[#e6eee5] text-[#0b422f] hover:bg-[#0b422f] hover:text-white",
              conversation.human_category === cat.id && conversation.status === 'approved' ? 'ring-2 ring-offset-2 ring-offset-white ring-[#0b422f]' : ''
            )}
          >
            {cat.name}
          </button>
        ))}
        <button
          onClick={() => onReject(conversation.id)}
          className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded text-sm flex items-center gap-1"
        >
          <XCircle size={16} /> 拒绝
        </button>
      </div>
    </div>
  )
}

function StagingDetail({ stagingId }: { stagingId: number }) {
  const [detail, setDetail] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getStagingDetail(stagingId).then(data => {
      setDetail(data)
      setLoading(false)
    }).catch(err => {
      console.error('Failed to load detail:', err)
      setLoading(false)
    })
  }, [stagingId])

  if (loading) {
    return <div className="p-4 text-center"><Loader2 size={20} className="animate-spin mx-auto" /></div>
  }

  if (!detail) {
    return <div className="p-4 text-stone-600 text-sm">加载失败</div>
  }

  return (
    <div className="mt-4 p-4 bg-stone-100 rounded">
      <h4 className="text-sm font-medium text-stone-800 mb-3">原始消息对照</h4>
      <div className="space-y-2 max-h-60 overflow-y-auto">
        {detail.original_messages?.map((msg: any, idx: number) => (
          <div key={idx} className="text-xs bg-[#faf9f5] p-2 rounded">
            <div className="flex items-center justify-between mb-1">
              <span className="text-stone-600">{msg.sender_name || (msg.is_sender ? '我' : '对方')}:</span>
              {msg.timestamp && (
                <span className="text-stone-600">
                  {formatDateTime(msg.timestamp)}
                </span>
              )}
            </div>
            <span className="text-stone-800">{msg.content}</span>
            {msg.clean_content && msg.clean_content !== msg.content && (
              <div className="text-stone-600 mt-1">清洗后: {msg.clean_content}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
