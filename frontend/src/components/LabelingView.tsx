import WorkspaceHeader from './WorkspaceHeader'
import { useState, useEffect } from 'react'
import { Trash2, Tag, ChevronLeft, ChevronRight, RefreshCw, Loader2, Edit3, Tags } from 'lucide-react'
import { cn } from '../utils'
import axios from 'axios'
import { useToast } from '../contexts/ToastContext'
import ConfirmDialog from './ConfirmDialog'

interface LabelingViewProps {
  onClose: () => void
}

interface LabeledItem {
  id: number
  conversation_text: string
  session_id: string
  auto_category: string
  auto_quality_score: number
  human_category: string | null
  human_quality: string | null
  human_notes: string | null
  status: string
  created_at: string
  labeled_at: string | null
}

interface Stats {
  raw_messages: number
  labeled_total: number
  by_status: {
    pending: number
    approved: number
    rejected: number
  }
  by_category: Record<string, number>
}

const CATEGORIES = [
  { id: 'sales', name: '销售话术' },
  { id: 'objection', name: '异议处理' },
  { id: 'closing', name: '成交转化' },
  { id: 'followup', name: '客户跟进' },
  { id: 'qa', name: '问答' },
  { id: 'junk', name: '垃圾数据' },
]

const STATUS_LABELS: Record<string, { name: string; color: string }> = {
  pending: { name: '待审核', color: 'text-amber-800' },
  approved: { name: '已通过', color: 'text-[#0b422f]' },
  rejected: { name: '已拒绝', color: 'text-red-700' },
  modified: { name: '已修改', color: 'text-[#0b422f]' },
}

export default function LabelingView({ onClose }: LabelingViewProps) {
  const { showSuccess, showError } = useToast()
  const [stats, setStats] = useState<Stats | null>(null)
  const [items, setItems] = useState<LabeledItem[]>([])
  const [loading, setLoading] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [currentItem, setCurrentItem] = useState<LabeledItem | null>(null)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [statusFilter, setStatusFilter] = useState('pending')
  const [editingText, setEditingText] = useState('')
  const [isEditing, setIsEditing] = useState(false)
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

  // 加载统计
  const loadStats = async () => {
    try {
      const res = await axios.get('/api/labeling/stats')
      setStats(res.data)
    } catch (e) {
      console.error('Load stats failed:', e)
    }
  }

  // 加载列表
  const loadItems = async () => {
    setLoading(true)
    try {
      const res = await axios.get('/api/labeling/list', {
        params: { status: statusFilter, page, page_size: 20 }
      })
      setItems(res.data.items)
      setTotal(res.data.total)
    } catch (e) {
      console.error('Load items failed:', e)
    } finally {
      setLoading(false)
    }
  }

  // 清洗数据
  const handleClean = async () => {
    setCleaning(true)
    try {
      const res = await axios.post('/api/labeling/clean', {
        time_window_seconds: 300,
        max_turns: 20,
        min_quality: 'low',
        limit: 500
      })
      showSuccess(`清洗完成！新增 ${res.data.created} 条待标注数据`)
      loadStats()
      loadItems()
    } catch (e: any) {
      showError('清洗失败: ' + (e.response?.data?.detail || e.message))
    } finally {
      setCleaning(false)
    }
  }

  // 标注单个
  const handleLabel = async (id: number, category: string) => {
    try {
      await axios.post(`/api/labeling/item/${id}/label`, {
        category,
        quality: 'medium',
        modified_text: isEditing ? editingText : null
      })
      loadItems()
      loadStats()
      // 自动跳到下一个
      const idx = items.findIndex(i => i.id === id)
      if (idx < items.length - 1) {
        setCurrentItem(items[idx + 1])
        setEditingText(items[idx + 1].conversation_text)
      } else {
        setCurrentItem(null)
      }
      setIsEditing(false)
    } catch (e) {
      console.error('Label failed:', e)
    }
  }

  // 拒绝
  const handleReject = async (id: number) => {
    try {
      await axios.post(`/api/labeling/item/${id}/reject`)
      loadItems()
      loadStats()
      const idx = items.findIndex(i => i.id === id)
      if (idx < items.length - 1) {
        setCurrentItem(items[idx + 1])
      } else {
        setCurrentItem(null)
      }
    } catch (e) {
      console.error('Reject failed:', e)
    }
  }

  // 批量操作
  const handleBatch = async (action: string, category?: string) => {
    if (selectedIds.size === 0) return
    try {
      await axios.post('/api/labeling/batch', {
        ids: Array.from(selectedIds),
        action,
        category
      })
      setSelectedIds(new Set())
      loadItems()
      loadStats()
    } catch (e) {
      console.error('Batch failed:', e)
    }
  }

  useEffect(() => {
    loadStats()
    loadItems()
  }, [statusFilter, page])

  useEffect(() => {
    if (currentItem) {
      setEditingText(currentItem.conversation_text)
    }
  }, [currentItem])

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white text-stone-900">
      {/* 头部 */}
      <WorkspaceHeader title="数据标注中心" description="清洗数据 · 人工标注 · 质量把控" onClose={onClose} />

      <div className="flex min-h-0 flex-1">
        {/* 左侧：统计 + 列表 */}
        <div className={cn('w-full md:w-[32%] md:min-w-[17rem] md:max-w-sm bg-paper border-r border-stone-200 flex flex-col overflow-y-auto', currentItem && 'max-md:hidden')}>
          {/* 统计卡片 */}
          {stats && (
            <div className="p-4 border-b border-stone-200">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-[#faf9f5] rounded p-2">
                  <p className="text-lg font-semibold text-stone-900">{stats.by_status.pending}</p>
                  <p className="text-xs text-amber-800">待审核</p>
                </div>
                <div className="bg-[#faf9f5] rounded p-2">
                  <p className="text-lg font-semibold text-stone-900">{stats.by_status.approved}</p>
                  <p className="text-xs text-[#0b422f]">已通过</p>
                </div>
                <div className="bg-[#faf9f5] rounded p-2">
                  <p className="text-lg font-semibold text-stone-900">{stats.by_status.rejected}</p>
                  <p className="text-xs text-red-700">已拒绝</p>
                </div>
              </div>

              {/* 操作按钮 */}
              <div className="flex gap-2 mt-3">
                <button
                  onClick={handleClean}
                  disabled={cleaning}
                  className="flex-1 py-2 bg-[#0b422f] hover:bg-[#15583f] text-white rounded text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {cleaning ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                  {cleaning ? '清洗中...' : '清洗数据'}
                </button>
                <button
                  onClick={() => {
                    setConfirmDialog({
                      isOpen: true,
                      title: '清空所有标注数据',
                      message: '确定要清空所有标注数据吗？此操作不可恢复！',
                      onConfirm: async () => {
                        try {
                          await axios.delete('/api/labeling/clear')
                          showSuccess('已清空所有标注数据')
                          loadStats()
                          loadItems()
                        } catch (e) {
                          showError('清空失败')
                        }
                        setConfirmDialog({ ...confirmDialog, isOpen: false })
                      },
                    })
                  }}
                  className="py-2 px-3 bg-red-50 text-red-700 hover:bg-red-100 rounded text-sm flex items-center justify-center gap-1"
                  title="清空所有标注数据"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          )}

          {/* 筛选 */}
          <div className="p-3 border-b border-stone-200 flex gap-2">
            {['pending', 'approved', 'rejected'].map(s => (
              <button
                key={s}
                onClick={() => { setStatusFilter(s); setPage(1) }}
                className={cn(
                  'px-3 py-1 border-b-2 text-sm',
                  statusFilter === s
                    ? 'border-[#0b422f] font-semibold text-[#0b422f]'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                )}
              >
                {STATUS_LABELS[s].name}
              </button>
            ))}
          </div>

          {/* 批量操作 */}
          {selectedIds.size > 0 && (
            <div className="p-2 bg-paper flex flex-wrap items-center gap-2 text-sm">
              <span className="text-stone-600">已选 {selectedIds.size} 项</span>
              <button
                onClick={() => handleBatch('approve')}
                className="px-2 py-1 bg-[#0b422f] text-white rounded text-xs"
              >
                批量通过
              </button>
              <button
                onClick={() => handleBatch('reject')}
                className="px-2 py-1 bg-red-600 text-white rounded text-xs"
              >
                批量拒绝
              </button>
            </div>
          )}

          {/* 列表 */}
          <div className="flex-1 min-h-32 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="animate-spin text-[#0b422f]" />
              </div>
            ) : items.length === 0 ? (
              <div className="text-center py-8 text-stone-600">
                <p>暂无数据</p>
                <p className="text-xs mt-1">点击“清洗数据”开始</p>
              </div>
            ) : (
              items.map(item => (
                <div
                  key={item.id}
                  onClick={() => setCurrentItem(item)}
                  className={cn(
                    'p-3 border-b border-stone-200 cursor-pointer hover:bg-stone-100 transition-colors',
                    currentItem?.id === item.id && 'bg-[#e5ece1] border-l-[3px] border-l-[#0b422f]'
                  )}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      aria-label={`选择对话 ${item.id}`}
                      onClick={e => e.stopPropagation()}
                      checked={selectedIds.has(item.id)}
                      onChange={e => {
                        e.stopPropagation()
                        const newSet = new Set(selectedIds)
                        if (e.target.checked) newSet.add(item.id)
                        else newSet.delete(item.id)
                        setSelectedIds(newSet)
                      }}
                      className="mt-1 accent-accent-primary"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-stone-800 line-clamp-2">
                        {item.conversation_text}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={cn('text-xs', STATUS_LABELS[item.status]?.color)}>
                          {STATUS_LABELS[item.status]?.name}
                        </span>
                        {item.auto_category && (
                          <span className="text-xs text-stone-600">
                            AI: {CATEGORIES.find(c => c.id === item.auto_category)?.name}
                          </span>
                        )}
                        {item.auto_quality_score && (
                          <span className="text-xs text-stone-600">
                            {item.auto_quality_score.toFixed(1)}分
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 分页 */}
          <div className="p-3 border-t border-stone-200 flex items-center justify-between text-sm">
            <span className="text-stone-600">共 {total} 条</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-1 hover:bg-stone-200 rounded disabled:opacity-50"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-stone-600">{page}</span>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={items.length < 20}
                className="p-1 hover:bg-stone-200 rounded disabled:opacity-50"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* 右侧：详情 + 标注 */}
        <div className={cn('flex-1 min-w-0 flex flex-col overflow-y-auto', !currentItem && 'max-md:hidden')}>
          {currentItem ? (
            <>
              {/* 对话内容 */}
              <button className="flex items-center gap-1 border-b px-3 py-2 text-sm text-accent-primary md:hidden"
                onClick={() => setCurrentItem(null)}>
                <ChevronLeft size={16} />返回列表
              </button>
              <div className="flex-1 min-h-48 overflow-y-auto p-4 sm:p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-medium text-stone-900">对话内容</h3>
                  <button
                    onClick={() => setIsEditing(!isEditing)}
                    className={cn(
                      'px-3 py-1 rounded text-sm flex items-center gap-1',
                      isEditing ? 'bg-[#0b422f] text-white' : 'bg-stone-100 text-stone-600 hover:text-stone-950'
                    )}
                  >
                    <Edit3 size={14} />
                    {isEditing ? '编辑中' : '编辑'}
                  </button>
                </div>

                {isEditing ? (
                  <textarea
                    value={editingText}
                    onChange={e => setEditingText(e.target.value)}
                    className="w-full h-64 p-4 bg-[#faf9f5] border border-stone-300 rounded text-stone-900 text-sm resize-none focus:outline-none focus:border-[#0b422f]"
                    placeholder="编辑对话内容..."
                  />
                ) : (
                  <div className="bg-white py-4 space-y-5">
                    {currentItem.conversation_text.split('\n').map((line, i) => {
                      const speaker = line.match(/^(客户|销售)[：:]/)?.[1]
                      return (
                        <div key={i} className="flex items-start gap-4 text-sm leading-6">
                          <strong className={cn('w-8 shrink-0', speaker === '销售' ? 'text-[#0b422f]' : 'text-stone-900')}>
                            {speaker}
                          </strong>
                          <span className="min-w-0 flex-1 break-words">
                            {line.replace(/^(客户|销售)[：:]\s*/, '')}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* AI 建议 */}
                {currentItem.auto_category && (
                  <div className="mt-4 p-3 bg-stone-100 rounded">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Tags size={14} className="text-amber-800" />
                      <span className="text-stone-600">AI 建议分类：</span>
                      <span className="text-stone-900">
                        {CATEGORIES.find(c => c.id === currentItem.auto_category)?.name}
                      </span>
                      {currentItem.auto_quality_score && (
                        <span className="text-stone-600">
                          （质量分：{currentItem.auto_quality_score.toFixed(1)}）
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 标注操作 */}
              <div className="p-4 border-t border-stone-200 bg-white">
                <p className="text-sm text-stone-600 mb-3">选择分类：</p>
                <div className="flex flex-wrap gap-2">
                  {CATEGORIES.map(cat => (
                    <button
                      key={cat.id}
                      onClick={() => handleLabel(currentItem.id, cat.id)}
                      className={cn(
                        'px-4 py-2 rounded text-sm font-medium transition-colors',
                        cat.id === 'junk'
                          ? 'bg-stone-200 text-stone-800 hover:bg-stone-300'
                          : 'bg-stone-100 text-stone-900 hover:bg-stone-200'
                      )}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={() => handleReject(currentItem.id)}
                    className="flex-1 py-2 bg-red-50 text-red-700 rounded hover:bg-red-100 flex items-center justify-center gap-2"
                  >
                    <Trash2 size={16} />
                    拒绝/删除
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-stone-600">
              <div className="text-center">
                <Tag size={48} className="mx-auto mb-4 opacity-30" />
                <p>选择左侧数据进行标注</p>
              </div>
            </div>
          )}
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
