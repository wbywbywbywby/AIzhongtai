import WorkspaceHeader from './WorkspaceHeader'
import { useState, useEffect } from 'react'
import { Plus, Edit2, Trash2, Save, X, Layers, CheckCircle2, Circle, Lightbulb, Play } from 'lucide-react'
import { cn } from '../utils'
import { useToast } from '../contexts/ToastContext'
import ConfirmDialog from './ConfirmDialog'
import {
  triggerExtraction,
  getArticles,
  updateArticle,
  deleteArticle,
  getExtractorStats,
  KnowledgeArticleData,
  ExtractorStats
} from '../api'

const CATEGORIES = [
  { id: 'sales', name: '销售话术' },
  { id: 'objection', name: '异议处理' },
  { id: 'closing', name: '成交转化' },
  { id: 'followup', name: '客户跟进' },
  { id: 'qa', name: '问答' },
  { id: 'knowledge', name: '知识分享' },
  { id: 'casual', name: '闲聊' },
]

export default function ExtractorView() {
  const { showSuccess, showError, showInfo } = useToast()
  const [articles, setArticles] = useState<KnowledgeArticleData[]>([])
  const [stats, setStats] = useState<ExtractorStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [filterCategory, setFilterCategory] = useState<string>('')
  const [filterVerified, setFilterVerified] = useState<boolean | null>(null)
  
  // 提取弹窗状态
  const [showExtractDialog, setShowExtractDialog] = useState(false)
  const [extractSource, setExtractSource] = useState<string>('both')

  // 编辑弹窗状态
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [editingArticle, setEditingArticle] = useState<KnowledgeArticleData | null>(null)
  const [editForm, setEditForm] = useState<{
    scene: string
    scene_category: string
    customer_says: string
    recommended_response: string
    key_points: string[]
  }>({
    scene: '',
    scene_category: 'sales',
    customer_says: '',
    recommended_response: '',
    key_points: []
  })

  // 确认对话框
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean
    title: string
    message: string
    onConfirm: () => void
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  })

  useEffect(() => {
    loadData()
  }, [filterCategory, filterVerified])

  const loadData = async () => {
    setLoading(true)
    try {
      const [articlesData, statsData] = await Promise.all([
        getArticles({
          category: filterCategory || undefined,
          verified: filterVerified !== null ? filterVerified : undefined,
          limit: 100 // 默认加载100条
        }),
        getExtractorStats()
      ])
      setArticles(articlesData)
      setStats(statsData)
    } catch (error: any) {
      console.error('加载知识提炼数据失败:', error)
      showError('加载数据失败')
    } finally {
      setLoading(false)
    }
  }

  const handleTriggerExtraction = async () => {
    setShowExtractDialog(false)
    try {
      const res = await triggerExtraction(extractSource)
      showInfo(res.message || '知识提炼任务已启动')
      // 提炼是异步的，可以过一会儿手动刷新或轮询，这里为了简单只提示
    } catch (error: any) {
      console.error('触发提炼失败:', error)
      showError(error.response?.data?.detail || '触发提炼失败')
    }
  }

  const handleDelete = (id: number) => {
    setConfirmDialog({
      isOpen: true,
      title: '删除知识条目',
      message: '确定要删除这条提炼的知识吗？',
      onConfirm: async () => {
        try {
          await deleteArticle(id)
          showSuccess('删除成功')
          loadData()
        } catch (error) {
          console.error('删除失败:', error)
          showError('删除失败')
        }
        setConfirmDialog({ ...confirmDialog, isOpen: false })
      },
    })
  }

  const handleToggleVerify = async (article: KnowledgeArticleData) => {
    try {
      await updateArticle(article.id, { is_verified: !article.is_verified })
      showSuccess(article.is_verified ? '已取消验证' : '已标记为验证通过')
      loadData()
    } catch (error) {
      showError('修改状态失败')
    }
  }

  const openEditDialog = (article: KnowledgeArticleData) => {
    setEditingArticle(article)
    setEditForm({
      scene: article.scene || '',
      scene_category: article.scene_category || 'sales',
      customer_says: article.customer_says || '',
      recommended_response: article.recommended_response || '',
      key_points: [...(article.key_points || [])]
    })
    setShowEditDialog(true)
  }

  const handleSaveEdit = async () => {
    if (!editingArticle) return
    if (!editForm.scene.trim()) {
      showError('场景描述不能为空')
      return
    }
    if (!editForm.recommended_response.trim()) {
      showError('推荐回复不能为空')
      return
    }

    try {
      await updateArticle(editingArticle.id, editForm)
      showSuccess('保存成功')
      setShowEditDialog(false)
      loadData()
    } catch (error) {
      showError('保存失败')
    }
  }

  const addKeyPoint = () => {
    setEditForm({
      ...editForm,
      key_points: [...editForm.key_points, '']
    })
  }

  const updateKeyPoint = (index: number, value: string) => {
    const newPoints = [...editForm.key_points]
    newPoints[index] = value
    setEditForm({ ...editForm, key_points: newPoints })
  }

  const removeKeyPoint = (index: number) => {
    const newPoints = editForm.key_points.filter((_, i) => i !== index)
    setEditForm({ ...editForm, key_points: newPoints })
  }

  return (
    <div className="h-full flex flex-col overflow-y-auto bg-[#faf9f5] text-stone-900">
      {/* 头部 */}
      <WorkspaceHeader title="知识提炼" description="从历史对话中整理销售经验与话术" />

      {/* 统计卡片 */}
      {stats && (
        <div className="bg-[#faf9f5] border-b border-stone-200 py-4 px-4 sm:px-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 [&>div]:flex-wrap max-lg:[&>div]:flex-col max-lg:[&>div]:gap-1">
            <div className="flex items-baseline gap-3">
              <div className="text-xl tabular-nums font-semibold text-[#0b422f]">{stats.total_articles}</div>
              <div className="text-sm text-stone-600">提取条目总数</div>
            </div>
            <div className="flex items-baseline gap-3">
              <div className="text-xl tabular-nums font-semibold text-[#0b422f]">{stats.verified_articles}</div>
              <div className="text-sm text-stone-600">已人工验证</div>
            </div>
            <div className="flex items-baseline gap-3">
              <div className="text-xl tabular-nums font-semibold text-amber-800">{stats.unverified_articles}</div>
              <div className="text-sm text-stone-600">待验证</div>
            </div>
            <div className="flex items-baseline gap-3">
              <div className="text-xl tabular-nums font-semibold text-[#0b422f]">
                {(stats.avg_confidence * 100).toFixed(1)}%
              </div>
              <div className="text-sm text-stone-600">平均置信度</div>
            </div>
          </div>
        </div>
      )}

      {/* 筛选和操作栏 */}
      <div className="bg-white border-b border-stone-200 py-3 px-4 sm:px-6 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3">
        <select
          aria-label="知识分类"
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#0b422f]"
        >
          <option value="">全部分类</option>
          {CATEGORIES.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>

        <select
          aria-label="验证状态"
          value={filterVerified === null ? '' : filterVerified.toString()}
          onChange={(e) =>
            setFilterVerified(e.target.value === '' ? null : e.target.value === 'true')
          }
          className="px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#0b422f]"
        >
          <option value="">所有状态</option>
          <option value="true">已验证</option>
          <option value="false">未验证</option>
        </select>

        <div className="hidden sm:block flex-1" />

        <button
          onClick={() => loadData()}
          className="px-4 py-2 border border-stone-200 text-stone-800 rounded hover:bg-stone-200 transition-colors text-sm"
        >
          刷新
        </button>

        <button
          onClick={() => setShowExtractDialog(true)}
          className="px-2 sm:px-4 py-2 bg-accent-primary text-white rounded hover:bg-accent-secondary text-sm flex items-center justify-center gap-2 transition-colors"
        >
          <Layers className="w-4 h-4" />
          触发自动提炼
        </button>
      </div>

      {/* 知识列表 */}
      <div className="flex-1 min-h-[14rem] overflow-y-auto p-4 sm:p-6">
        {loading ? (
          <div className="text-center py-20 text-stone-600">加载中...</div>
        ) : articles.length === 0 ? (
          <div className="text-center py-20 text-stone-600">
            <Lightbulb className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p>暂无知识条目，点击“触发自动提炼”从历史对话中生成。</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-px border border-stone-200 bg-stone-200">
            {articles.map((article) => (
              <div
                key={article.id}
                className={cn(
                  "bg-white border-l-[3px] p-4 sm:p-5 flex flex-col [overflow-wrap:anywhere] transition-colors hover:bg-paper",
                  article.is_verified ? 'border-[#0b422f]' : 'border-transparent'
                )}
              >
                {/* 卡片头部 */}
                <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "px-2.5 py-1 text-xs rounded font-medium flex items-center gap-1",
                        article.scene_category === 'sales' ? 'bg-[#e6eee5] text-[#0b422f]'
                        : article.scene_category === 'objection' ? 'bg-red-500/20 text-red-700'
                        : 'bg-stone-500/20 text-stone-600'
                      )}
                    >
                      {CATEGORIES.find((c) => c.id === article.scene_category)?.name || article.scene_category || '通用'}
                    </span>
                    <span 
                      className={cn(
                        "text-xs font-mono px-2 py-1 rounded bg-stone-100",
                        article.confidence > 0.8 ? "text-[#0b422f]" : article.confidence > 0.6 ? "text-amber-800" : "text-stone-600"
                      )}
                      title="AI提炼置信度"
                    >
                      {(article.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleToggleVerify(article)}
                      className={cn(
                        "p-1.5 rounded transition-colors flex items-center justify-center",
                        article.is_verified 
                          ? 'text-[#0b422f] hover:bg-[#0b422f]/10' 
                          : 'text-stone-600 hover:text-[#0b422f] hover:bg-stone-200'
                      )}
                      title={article.is_verified ? '已验证 - 点击取消' : '标为已验证'}
                    >
                      {article.is_verified ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => openEditDialog(article)}
                      className="p-1.5 text-[#0b422f] hover:bg-[#0b422f]/10 rounded transition-colors"
                      title="编辑"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(article.id)}
                      className="p-1.5 text-red-700 hover:bg-red-500/10 rounded transition-colors"
                      title="删除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 卡片内容 */}
                <div className="flex-1 space-y-4">
                  <div>
                    <h3 className="text-stone-900 font-medium text-sm mb-1 leading-snug">
                      {article.scene}
                    </h3>
                  </div>

                  {article.customer_says && (
                    <div className="bg-stone-100 rounded p-3 relative before:absolute before:left-0 before:top-3 before:bottom-3 before:w-1 before:bg-[#0b422f]/50 before:rounded-r-md">
                      <div className="text-xs text-stone-600 mb-1 ml-1">客户:</div>
                      <p className="text-amber-800 text-sm ml-1">"{article.customer_says}"</p>
                    </div>
                  )}

                  <div className="bg-[#0b422f]/10 rounded p-3 border border-[#0b422f]/10">
                    <div className="text-xs text-[#0b422f] mb-1">推荐话术:</div>
                    <p className="text-[#0b422f] text-sm whitespace-pre-wrap">{article.recommended_response}</p>
                  </div>

                  {article.key_points && Array.isArray(article.key_points) && article.key_points.length > 0 && (
                    <div>
                      <div className="text-xs text-stone-600 mb-2">提炼要点:</div>
                      <ul className="space-y-1.5">
                        {article.key_points.map((point, idx) => (
                          <li key={idx} className="text-xs text-stone-800 flex items-start gap-2">
                            <span className="text-[#0b422f] mt-0.5">•</span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 触发提炼弹窗 */}
      {showExtractDialog && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded shadow-lg w-full max-w-md border border-stone-200 max-h-[90vh] overflow-y-auto">
            <div className="p-5 border-b border-stone-200 flex justify-between items-center bg-[#faf9f5]">
              <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#0b422f]" />
                启动知识提炼任务
              </h2>
              <button 
                onClick={() => setShowExtractDialog(false)}
                className="text-stone-600 hover:text-stone-950"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6">
              <p className="text-stone-800 text-sm mb-6">
                系统将调用大模型，后台遍历所选的数据源，自动提取可复用的销售经验和应对策略。此操作可能需要较长时间。
              </p>
              
              <div className="space-y-3">
                <label className="block text-sm font-medium text-stone-600">选择数据来源：</label>
                
                <div 
                  className={cn("p-3 rounded border cursor-pointer transition-colors flex gap-3", 
                    extractSource === 'labeled' ? "border-[#0b422f] bg-[#0b422f]/10" : "border-stone-200 bg-stone-100 hover:bg-stone-200"
                  )}
                  onClick={() => setExtractSource('labeled')}
                >
                  <div className="mt-0.5"><div className={cn("w-4 h-4 rounded-full border-2 flex items-center justify-center", extractSource === 'labeled' ? "border-[#0b422f]" : "border-stone-500")}><div className={cn("w-2 h-2 rounded-full", extractSource === 'labeled' ? "bg-[#0b422f]" : "bg-transparent")}/></div></div>
                  <div>
                    <div className={cn("text-sm font-medium", extractSource === 'labeled' ? "text-[#0b422f]" : "text-stone-800")}>已审核数据 (Labeled)</div>
                    <div className="text-xs text-stone-600 mt-1">仅处理人工通过审核的高质量数据，提炼效果好（推荐）</div>
                  </div>
                </div>

                <div 
                  className={cn("p-3 rounded border cursor-pointer transition-colors flex gap-3", 
                    extractSource === 'both' ? "border-[#0b422f] bg-[#0b422f]/10" : "border-stone-200 bg-stone-100 hover:bg-stone-200"
                  )}
                  onClick={() => setExtractSource('both')}
                >
                   <div className="mt-0.5"><div className={cn("w-4 h-4 rounded-full border-2 flex items-center justify-center", extractSource === 'both' ? "border-[#0b422f]" : "border-stone-500")}><div className={cn("w-2 h-2 rounded-full", extractSource === 'both' ? "bg-[#0b422f]" : "bg-transparent")}/></div></div>
                  <div>
                    <div className={cn("text-sm font-medium", extractSource === 'both' ? "text-[#0b422f]" : "text-stone-800")}>所有可提炼数据</div>
                    <div className="text-xs text-stone-600 mt-1">包含已审核数据和 AI 切分的初始对话块。速度较慢，提炼条目多。</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-5 border-t border-stone-200 bg-[#faf9f5] flex justify-end gap-3">
              <button 
                onClick={() => setShowExtractDialog(false)}
                className="px-4 py-2 text-stone-600 hover:text-stone-950 transition-colors text-sm font-medium"
              >
                取消
              </button>
              <button 
                onClick={handleTriggerExtraction}
                className="px-5 py-2 bg-[#0b422f] hover:bg-[#15583f] text-white rounded flex items-center gap-2 transition-colors text-sm font-medium"
              >
                <Play className="w-4 h-4" />
                开始后台提炼
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑弹窗 */}
      {showEditDialog && editingArticle && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded shadow-lg w-full max-w-2xl max-h-[90vh] overflow-hidden border border-stone-200 flex flex-col">
            <div className="p-5 border-b border-stone-200 flex justify-between items-center bg-[#faf9f5]">
              <h2 className="text-lg font-semibold text-stone-900">
                编辑知识条目 #{editingArticle.id}
              </h2>
              <button 
                onClick={() => setShowEditDialog(false)}
                className="text-stone-600 hover:text-stone-950"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              <div>
                <label className="block text-sm font-medium text-stone-600 mb-2">场景描述 *</label>
                <textarea
                  value={editForm.scene}
                  onChange={e => setEditForm({...editForm, scene: e.target.value})}
                  className="w-full px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-stone-900 focus:ring-2 focus:ring-[#0b422f] focus:border-transparent outline-none transition-all"
                  rows={2}
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-stone-600 mb-2">分类 *</label>
                  <select
                    value={editForm.scene_category}
                    onChange={e => setEditForm({...editForm, scene_category: e.target.value})}
                    className="w-full px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-stone-900 outline-none"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-600 mb-2">客户原话 (可选)</label>
                <textarea
                  value={editForm.customer_says}
                  onChange={e => setEditForm({...editForm, customer_says: e.target.value})}
                  className="w-full px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-stone-900 focus:ring-2 focus:ring-[#0b422f]/50 outline-none transition-all"
                  rows={2}
                  placeholder="客户典型的提问或异议..."
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-600 mb-2">推荐回复话术 *</label>
                <textarea
                  value={editForm.recommended_response}
                  onChange={e => setEditForm({...editForm, recommended_response: e.target.value})}
                  className="w-full px-3 py-2 bg-[#faf9f5] border border-stone-200 rounded text-[#0b422f] focus:ring-2 focus:ring-[#0b422f]/50 outline-none transition-all"
                  rows={4}
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-sm font-medium text-stone-600">提炼要点 (可选)</label>
                  <button onClick={addKeyPoint} className="text-xs text-[#0b422f] hover:underline flex items-center gap-1">
                    <Plus className="w-3 h-3" /> 添加要点
                  </button>
                </div>
                
                {editForm.key_points.length === 0 ? (
                  <div className="text-sm text-stone-600 italic p-3 bg-[#faf9f5] rounded border border-stone-200 text-center">
                    暂无要点
                  </div>
                ) : (
                  <div className="space-y-2">
                    {editForm.key_points.map((point, idx) => (
                      <div key={idx} className="flex gap-2">
                        <input
                          value={point}
                          onChange={e => updateKeyPoint(idx, e.target.value)}
                          className="min-w-0 flex-1 px-3 py-2 bg-paper border border-stone-200 rounded text-sm text-stone-900 focus:border-accent-primary outline-none"
                          placeholder="输入要点内容..."
                        />
                        <button 
                          onClick={() => removeKeyPoint(idx)}
                          aria-label={`移除要点 ${idx + 1}`}
                          className="p-2 text-stone-600 hover:text-red-700 hover:bg-stone-200 rounded"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-stone-200 bg-white flex justify-end gap-3">
              <button 
                onClick={() => setShowEditDialog(false)}
                className="px-4 py-2 bg-[#faf9f5] text-stone-900 rounded hover:bg-stone-200 transition-colors text-sm"
              >
                取消
              </button>
              <button 
                onClick={handleSaveEdit}
                className="px-5 py-2 bg-[#0b422f] hover:bg-[#15583f] text-white rounded flex items-center gap-2 transition-colors text-sm font-medium"
              >
                <Save className="w-4 h-4" />
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 确认弹窗 */}
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
        confirmText="删除"
        cancelText="取消"
      />
    </div>
  )
}
