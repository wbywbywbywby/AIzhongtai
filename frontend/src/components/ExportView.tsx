import WorkspaceHeader from './WorkspaceHeader'
import { useState, useEffect, useRef } from 'react'
import { X, Download, FileJson, Eye, Loader2, Check, Filter, Layers, Database, Bot, Clock, Cloud } from 'lucide-react'
import { cn } from '../utils'
import axios from 'axios'

interface ExportViewProps {
  onClose: () => void
}

interface ExportFormat {
  id: string
  name: string
  description: string
  extension: string
}

interface ExportConfig {
  format: string
  min_quality: string
  categories: string[]
  session_ids: string[] | null
  include_system_prompt: boolean
  time_window_seconds: number
  max_turns_per_conversation: number
  use_llm_scoring: boolean
  llm_min_score: number
  deduplicate: boolean
  include_custom: boolean  // 是否包含自定义数据
  rag_mode: string  // rule | llm | distill | raw (RAG 格式专用)
  distill_include_kb: boolean  // distill 模式是否合并手写知识库
  distill_expand_variants: boolean  // distill 模式是否展开 variants
}

interface PreviewData {
  preview: any[]
  statistics: {
    total: number
    previewed?: number
    by_quality?: Record<string, number>
    by_category?: Record<string, number>
    rag_quality?: Record<string, any>
    distill?: {
      input: number
      groups: number
      distilled: number
      skipped_small: number
      failed: number
      manual_entries: number
      output: number
    }
    avg_turns?: number
    avg_length?: number
    message?: string
  }
}

// RAG LLM 后台任务状态
interface RagLLMTask {
  task_id: string
  status: 'running' | 'done' | 'error'
  total: number
  completed: number
  elapsed_seconds: number
  eta_seconds: number | null
  output_count?: number
  stats?: Record<string, any>
  error?: string
}

const FORMATS: ExportFormat[] = [
  { id: 'sharegpt', name: 'ShareGPT', description: '多轮对话，适用于 LLaMA-Factory', extension: 'json' },
  { id: 'alpaca', name: 'Alpaca', description: '指令微调格式', extension: 'json' },
  { id: 'openai', name: 'OpenAI Chat', description: 'OpenAI 微调格式', extension: 'jsonl' },
  { id: 'jsonl', name: 'JSONL', description: '通用格式', extension: 'jsonl' },
  { id: 'rag', name: 'RAG 知识库', description: '问答对 CSV，适用于火山引擎等平台', extension: 'csv' },
]

const QUALITIES = [
  { id: 'high', name: '高质量', description: '完整问答、技术讨论', color: 'text-[#0b422f]' },
  { id: 'medium', name: '中等', description: '有价值的内容', color: 'text-amber-800' },
  { id: 'low', name: '低质量', description: '包含闲聊', color: 'text-amber-800' },
]

const CATEGORIES = [
  { id: 'sales', name: '销售话术' },
  { id: 'objection', name: '异议处理' },
  { id: 'closing', name: '成交转化' },
  { id: 'followup', name: '客户跟进' },
  { id: 'qa', name: '问答' },
  { id: 'knowledge', name: '知识分享' },
  { id: 'casual', name: '闲聊' },
]

function ExportSwitch({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={checked} onClick={onToggle}
      className={cn('relative h-5 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-[#0b422f]' : 'bg-stone-300')}>
      <span className={cn('absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform', checked && 'translate-x-5')} />
    </button>
  )
}

const sectionLayout = 'grid gap-3 py-4 md:grid-cols-[10rem_minmax(0,1fr)] md:[&>*:not(h3)]:col-start-2'

export default function ExportView({ onClose }: ExportViewProps) {
  // 数据来源: all = 全部(标注+自定义), generated = 仅AI生成
  const [dataSource, setDataSource] = useState<'all' | 'generated'>('all')

  const [config, setConfig] = useState<ExportConfig>({
    format: 'sharegpt',
    min_quality: 'medium',
    categories: [],
    session_ids: null,
    include_system_prompt: true,
    time_window_seconds: 300,
    max_turns_per_conversation: 20,
    use_llm_scoring: false,
    llm_min_score: 6.0,
    deduplicate: false,
    include_custom: true,
    rag_mode: 'rule',
    distill_include_kb: true,
    distill_expand_variants: true,
  })

  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<'config' | 'preview'>('config')
  const [tosResult, setTosResult] = useState<{ key: string; success: boolean } | null>(null)

  // RAG LLM 后台任务状态
  const [llmTask, setLlmTask] = useState<RagLLMTask | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0
  }, [step, llmTask?.task_id])

  // 清理定时器
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  const handlePreview = async () => {
    setLoading(true)
    setError(null)
    try {
      let response
      if (dataSource === 'generated') {
        response = await axios.post('/api/export/generated/preview', {
          format: config.format,
          include_system_prompt: config.include_system_prompt,
          categories: config.categories.length > 0 ? config.categories : null,
        }, { params: { limit: 10 } })
      } else {
        response = await axios.post('/api/export/labeled/preview', {
          format: config.format,
          include_system_prompt: config.include_system_prompt,
          categories: config.categories.length > 0 ? config.categories : null,
          include_custom: config.include_custom,
          rag_mode: config.format === 'rag' ? config.rag_mode : undefined,
          distill_include_kb: config.format === 'rag' && config.rag_mode === 'distill' ? config.distill_include_kb : undefined,
          distill_expand_variants: config.format === 'rag' && config.rag_mode === 'distill' ? config.distill_expand_variants : undefined,
        }, { params: { limit: 10 } })
      }
      setPreview(response.data)
      setStep('preview')
    } catch (err: any) {
      const detail = err.response?.data?.detail
      if (err.response?.status === 404) {
        setError(dataSource === 'generated'
          ? '没有AI生成的数据。请先在「自定义数据」中使用AI批量生成。'
          : '没有找到已通过的标注数据。请先在后台管理中审核并通过数据。')
      } else if (detail) {
        setError(`预览失败: ${detail}`)
      } else {
        setError('预览失败，请检查后端服务是否正常运行')
      }
      console.error('Preview error:', err)
    } finally {
      setLoading(false)
    }
  }

  // 启动 RAG LLM 后台任务
  const startRagLLMTask = async () => {
    setExporting(true)
    setError(null)
    setLlmTask(null)
    setStep('config')  // 切回配置页显示进度

    try {
      const response = await axios.post('/api/export/rag-llm/start', {
        categories: config.categories.length > 0 ? config.categories : null,
        exclude_price_data: true,
        include_custom: config.include_custom,
        rag_min_confidence: 0.4,
        rag_filter_noise: true,
      })

      const taskId = response.data.task_id
      setLlmTask({
        task_id: taskId,
        status: 'running',
        total: response.data.total,
        completed: 0,
        elapsed_seconds: 0,
        eta_seconds: null,
      })

      // 开始轮询进度
      pollRef.current = setInterval(async () => {
        try {
          const statusRes = await axios.get(`/api/export/rag-llm/status/${taskId}`)
          const taskStatus: RagLLMTask = statusRes.data

          setLlmTask(taskStatus)

          if (taskStatus.status === 'done') {
            if (pollRef.current) clearInterval(pollRef.current)
            pollRef.current = null
            setExporting(false)
          } else if (taskStatus.status === 'error') {
            if (pollRef.current) clearInterval(pollRef.current)
            pollRef.current = null
            setExporting(false)
            setError(taskStatus.error || 'LLM 改写任务失败')
          }
        } catch {
          // 轮询失败不中断
        }
      }, 2000)  // 每 2 秒轮询一次

    } catch (err: any) {
      setExporting(false)
      const detail = err.response?.data?.detail
      setError(detail || 'LLM 改写任务启动失败')
    }
  }

  // 下载 LLM 改写结果
  const downloadLLMResult = async () => {
    if (!llmTask?.task_id) return

    setTosResult(null)
    try {
      const response = await axios.get(`/api/export/rag-llm/download/${llmTask.task_id}`, {
        responseType: 'blob',
      })

      // 读取 TOS 上传结果
      const tosKey = response.headers['x-tos-key']
      if (tosKey) {
        setTosResult({ key: tosKey, success: true })
      }

      const contentDisposition = response.headers['content-disposition']
      let filename = 'rag_llm_rewritten.csv'
      if (contentDisposition) {
        const match = contentDisposition.match(/filename=(.+)/)
        if (match) filename = match[1]
      }

      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', filename)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch {
      setError('下载失败')
    }
  }

  const handleExport = async () => {
    // RAG + LLM 模式走后台任务
    if (config.format === 'rag' && config.rag_mode === 'llm') {
      await startRagLLMTask()
      return
    }

    setExporting(true)
    setError(null)
    setTosResult(null)
    try {
      const endpoint = dataSource === 'generated'
        ? '/api/export/generated/dataset'
        : '/api/export/labeled/dataset'

      const body = dataSource === 'generated'
        ? {
            format: config.format,
            include_system_prompt: config.include_system_prompt,
            categories: config.categories.length > 0 ? config.categories : null,
          }
        : {
            format: config.format,
            include_system_prompt: config.include_system_prompt,
            categories: config.categories.length > 0 ? config.categories : null,
            include_custom: config.include_custom,
            rag_mode: config.format === 'rag' ? config.rag_mode : undefined,
            distill_include_kb: config.format === 'rag' && config.rag_mode === 'distill' ? config.distill_include_kb : undefined,
            distill_expand_variants: config.format === 'rag' && config.rag_mode === 'distill' ? config.distill_expand_variants : undefined,
          }

      const response = await axios.post(endpoint, body, { responseType: 'blob' })

      // 读取 TOS 上传结果
      const tosKey = response.headers['x-tos-key']
      if (tosKey) {
        setTosResult({ key: tosKey, success: true })
      }

      const contentDisposition = response.headers['content-disposition']
      let filename = `training_data.${config.format === 'rag' ? 'csv' : config.format === 'openai' || config.format === 'jsonl' ? 'jsonl' : 'json'}`
      if (contentDisposition) {
        const match = contentDisposition.match(/filename=(.+)/)
        if (match) filename = match[1]
      }

      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', filename)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err: any) {
      setError(dataSource === 'generated'
        ? '导出失败，请确保有AI生成的数据'
        : '导出失败，请确保有已通过的标注数据')
    } finally {
      setExporting(false)
    }
  }

  const toggleCategory = (id: string) => {
    setConfig(prev => ({
      ...prev,
      categories: prev.categories.includes(id)
        ? prev.categories.filter(c => c !== id)
        : [...prev.categories, id]
    }))
  }

  // 格式化秒数为 mm:ss
  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white text-stone-900">
      {/* 头部 */}
      <WorkspaceHeader title="导出训练数据" description="生成销售 AI 微调数据集" onClose={onClose} />

      {/* 主体内容 */}
      <div ref={contentRef} className="flex-1 overflow-y-auto px-4 sm:px-6 [overflow-wrap:anywhere]">
        {step === 'config' ? (
          <div className="mx-auto max-w-5xl divide-y divide-stone-200">
            {/* LLM 任务进度 */}
            {llmTask && (
              <div className={cn(
                "p-4 rounded border",
                llmTask.status === 'running' ? "bg-amber-50 border-amber-200" :
                llmTask.status === 'done' ? "bg-[#0b422f]/10 border-[#0b422f]/30" :
                "bg-red-500/10 border-red-500/30"
              )}>
                {llmTask.status === 'running' && (
                  <>
                    <div className="flex items-center gap-2 mb-3">
                      <Loader2 size={16} className="animate-spin text-amber-800" />
                      <span className="text-amber-800 font-medium text-sm">LLM 改写进行中...</span>
                      <span className="text-stone-600 text-xs ml-auto flex items-center gap-1">
                        <Clock size={12} />
                        已用 {formatTime(llmTask.elapsed_seconds)}
                        {llmTask.eta_seconds && ` · 预计剩余 ${formatTime(llmTask.eta_seconds)}`}
                      </span>
                    </div>
                    <div className="w-full bg-stone-200 rounded-full h-2 mb-2">
                      <div
                        className="bg-[#0b422f] h-2 rounded-full transition-all duration-500"
                        style={{ width: `${llmTask.total > 0 ? (llmTask.completed / llmTask.total * 100) : 0}%` }}
                      />
                    </div>
                    <p className="text-xs text-stone-600">
                      {llmTask.completed} / {llmTask.total} 条 ({llmTask.total > 0 ? Math.round(llmTask.completed / llmTask.total * 100) : 0}%)
                    </p>
                  </>
                )}

                {llmTask.status === 'done' && (
                  <>
                    <div className="flex items-center gap-2 mb-3">
                      <Check size={16} className="text-[#0b422f]" />
                      <span className="text-[#0b422f] font-medium text-sm">LLM 改写完成！</span>
                      <span className="text-stone-600 text-xs ml-auto">
                        共 {llmTask.output_count} 条有效数据 · 耗时 {formatTime(llmTask.elapsed_seconds)}
                      </span>
                    </div>
                    {llmTask.stats && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                        <div className="bg-[#faf9f5] rounded p-2 text-center">
                          <p className="text-stone-900 font-semibold text-sm">{llmTask.stats.input}</p>
                          <p className="text-xs text-stone-600">输入</p>
                        </div>
                        <div className="bg-[#faf9f5] rounded p-2 text-center">
                          <p className="text-[#0b422f] font-semibold text-sm">{llmTask.stats.rewritten}</p>
                          <p className="text-xs text-stone-600">改写成功</p>
                        </div>
                        <div className="bg-[#faf9f5] rounded p-2 text-center">
                          <p className="text-amber-800 font-semibold text-sm">{llmTask.stats.noise_filtered + (llmTask.stats.noise_post_filtered || 0)}</p>
                          <p className="text-xs text-stone-600">噪声过滤</p>
                        </div>
                        <div className="bg-[#faf9f5] rounded p-2 text-center">
                          <p className="text-red-700 font-semibold text-sm">{llmTask.stats.failed}</p>
                          <p className="text-xs text-stone-600">失败</p>
                        </div>
                      </div>
                    )}
                    <button
                      onClick={downloadLLMResult}
                      className="w-full py-2.5 bg-[#0b422f] hover:bg-[#15583f] text-white rounded transition-colors flex items-center justify-center gap-2 font-medium"
                    >
                      <Download size={16} />
                      下载 CSV ({llmTask.output_count} 条)
                    </button>
                    {tosResult && tosResult.success && (
                      <div className="mt-2 flex items-center gap-2 text-xs text-[#0b422f]">
                        <Cloud size={14} />
                        <span>已同步上传 TOS: <span className="font-mono text-stone-600">{tosResult.key}</span></span>
                      </div>
                    )}
                  </>
                )}

                {llmTask.status === 'error' && (
                  <div className="flex items-center gap-2">
                    <X size={16} className="text-red-700" />
                    <span className="text-red-700 text-sm">{llmTask.error || '任务失败'}</span>
                  </div>
                )}
              </div>
            )}

            {/* 数据来源 */}
            <section className={sectionLayout}>
              <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                <Database size={16} className="text-[#0b422f]" />
                数据来源
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  onClick={() => setDataSource('all')}
                  aria-pressed={dataSource === 'all'}
                  className={cn(
                    'p-3 rounded border text-left transition-colors',
                    dataSource === 'all'
                      ? 'border-[#0b422f] bg-[#0b422f]/10'
                      : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5]'
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <Database size={16} className="text-[#0b422f]" />
                      <span className="font-medium text-stone-900">全部数据</span>
                    </div>
                    {dataSource === 'all' && <Check size={16} className="text-[#0b422f]" />}
                  </div>
                  <p className="text-xs text-stone-600">标注数据 + 自定义/AI生成数据</p>
                </button>
                <button
                  onClick={() => setDataSource('generated')}
                  aria-pressed={dataSource === 'generated'}
                  className={cn(
                    'p-3 rounded border text-left transition-colors',
                    dataSource === 'generated'
                      ? 'border-[#0b422f] bg-[#0b422f]/10'
                      : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5]'
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <Bot size={16} className="text-[#0b422f]" />
                      <span className="font-medium text-stone-900">仅AI生成</span>
                    </div>
                    {dataSource === 'generated' && <Check size={16} className="text-[#0b422f]" />}
                  </div>
                  <p className="text-xs text-stone-600">仅导出AI生成的高质量数据</p>
                </button>
              </div>
            </section>

            {/* 导出格式 */}
            <section className={sectionLayout}>
              <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                <FileJson size={16} className="text-[#0b422f]" />
                导出格式
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FORMATS.map(format => (
                  <button
                    key={format.id}
                    aria-pressed={config.format === format.id}
                    onClick={() => setConfig(prev => ({ ...prev, format: format.id }))}
                    className={cn(
                      'p-3 rounded border text-left transition-colors',
                      config.format === format.id
                        ? 'border-[#0b422f] bg-[#0b422f]/10'
                        : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5]'
                    )}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-stone-900">{format.name}</span>
                      {config.format === format.id && (
                        <Check size={16} className="text-[#0b422f]" />
                      )}
                    </div>
                    <p className="text-xs text-stone-600">{format.description}</p>
                    <span className="text-xs text-stone-600 mt-1 inline-block">.{format.extension}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* RAG 知识库清洗模式 (仅 RAG 格式显示) */}
            {config.format === 'rag' && (
              <section className={sectionLayout}>
                <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                  <Layers size={16} className="text-[#0b422f]" />
                  知识库清洗模式
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    { id: 'distill', name: '知识蒸馏', desc: '按意图聚合→LLM蒸馏标准知识→合并手写知识库（推荐）', color: 'text-[#0b422f]' },
                    { id: 'rule', name: '规则清洗', desc: '去重+过滤+补元数据，快速免费', color: 'text-[#0b422f]' },
                    { id: 'llm', name: 'LLM 改写', desc: 'AI逐条改写为知识条目（后台异步）', color: 'text-amber-800' },
                    { id: 'raw', name: '原始数据', desc: '不做任何清洗', color: 'text-stone-600' },
                  ].map(mode => (
                    <button
                      key={mode.id}
                      aria-pressed={config.rag_mode === mode.id}
                      onClick={() => setConfig(prev => ({ ...prev, rag_mode: mode.id }))}
                      className={cn(
                        'p-3 rounded border text-left transition-all',
                        config.rag_mode === mode.id
                          ? 'border-[#0b422f] bg-[#0b422f]/10'
                          : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5]'
                      )}
                    >
                      <span className={cn('font-medium text-sm', mode.color)}>{mode.name}</span>
                      <p className="text-xs text-stone-600 mt-1">{mode.desc}</p>
                    </button>
                  ))}
                </div>
                {config.rag_mode === 'distill' && (
                  <div className="mt-3 space-y-3 bg-[#0b422f]/5 border border-[#0b422f]/20 p-3 rounded">
                    <p className="text-xs text-[#0b422f]">
                      蒸馏模式：将同类对话按意图分组，LLM 从多段对话中提炼出标准化知识条目，并与手写知识库合并
                    </p>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs text-stone-900">合并手写知识库</p>
                        <p className="text-xs text-stone-600">将 KNOWLEDGE_BASE 中的高质量条目合并（优先）</p>
                      </div>
                      <ExportSwitch
                        label="合并手写知识库"
                        checked={config.distill_include_kb}
                        onToggle={() => setConfig(prev => ({ ...prev, distill_include_kb: !prev.distill_include_kb }))}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs text-stone-900">展开问法变体</p>
                        <p className="text-xs text-stone-600">每个 variant 独立一行（火山引擎兼容）</p>
                      </div>
                      <ExportSwitch
                        label="展开问法变体"
                        checked={config.distill_expand_variants}
                        onToggle={() => setConfig(prev => ({ ...prev, distill_expand_variants: !prev.distill_expand_variants }))}
                      />
                    </div>
                  </div>
                )}
                {config.rag_mode === 'llm' && (
                  <p className="text-xs text-amber-800 mt-2 bg-[#0b422f]/5 p-2 rounded">
                    LLM 改写为后台异步任务，点击导出后会启动任务并显示实时进度，完成后可直接下载
                  </p>
                )}
              </section>
            )}

            {/* 内容分类 */}
            <section className={sectionLayout}>
              <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                <Filter size={16} className="text-[#0b422f]" />
                内容分类筛选
                <span className="w-full text-xs text-stone-600 font-normal">不选则导出全部</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map(cat => (
                  <button
                    key={cat.id}
                    aria-pressed={config.categories.includes(cat.id)}
                    onClick={() => toggleCategory(cat.id)}
                    className={cn(
                      'px-4 py-2 rounded border transition-all flex items-center gap-2',
                      config.categories.includes(cat.id)
                        ? 'border-[#0b422f] bg-[#0b422f]/10 text-stone-900'
                        : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5] text-stone-600'
                    )}
                  >
                    <span className="text-sm">{cat.name}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* 导出选项 */}
            <section className={sectionLayout}>
              <h3 className="text-base font-semibold text-stone-900 self-start">导出选项</h3>
              <div className="space-y-4 bg-[#faf9f5] rounded p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-stone-900">包含 System Prompt</p>
                    <p className="text-xs text-stone-600">在对话开头添加系统提示</p>
                  </div>
                  <ExportSwitch
                    label="包含 System Prompt"
                    checked={config.include_system_prompt}
                    onToggle={() => setConfig(prev => ({ ...prev, include_system_prompt: !prev.include_system_prompt }))}
                  />
                </div>

                {(dataSource === 'all' || (config.format === 'rag' && config.rag_mode === 'llm')) && (
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-stone-900">包含自定义数据</p>
                      <p className="text-xs text-stone-600">导出手动添加的自定义对话数据</p>
                    </div>
                    <ExportSwitch
                      label="包含自定义数据"
                      checked={config.include_custom}
                      onToggle={() => setConfig(prev => ({ ...prev, include_custom: !prev.include_custom }))}
                    />
                  </div>
                )}
              </div>
            </section>

            <details className="py-4 text-sm">
              <summary className="cursor-pointer text-stone-600 hover:text-accent-primary">
                质量、切分和去重设置（本次导出不适用）
              </summary>
              <p className="py-3 text-sm leading-6 text-stone-600">
                当前数据源已完成对话切分。最低质量、时间窗口、最大轮次、LLM 评分和智能去重设置不会影响本次预览及导出。
              </p>
              {/* 质量筛选 */}
              <section className={sectionLayout}>
                <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                  <Layers size={16} className="text-[#0b422f]" />
                  最低质量要求
                </h3>
                <div className="grid gap-2 sm:grid-cols-3">
                  {QUALITIES.map(q => (
                    <button
                      key={q.id}
                      aria-pressed={config.min_quality === q.id}
                      onClick={() => setConfig(prev => ({ ...prev, min_quality: q.id }))}
                      className={cn(
                        'flex-1 p-3 rounded border text-center transition-all',
                        config.min_quality === q.id
                          ? 'border-[#0b422f] bg-[#0b422f]/10'
                          : 'border-stone-300 hover:border-stone-400 bg-[#faf9f5]'
                      )}
                    >
                      <span className={cn('font-medium', q.color)}>{q.name}</span>
                      <p className="text-xs text-stone-600 mt-1">{q.description}</p>
                    </button>
                  ))}
                </div>
              </section>

              <section className={sectionLayout}>
                <h3 className="text-base font-semibold text-stone-900">对话切分</h3>
                <div className="space-y-4 bg-[#faf9f5] rounded p-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm text-stone-900">对话切分时间窗口</p>
                      <span className="text-sm text-[#0b422f]">{config.time_window_seconds}秒</span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={1800}
                      step={60}
                      value={config.time_window_seconds}
                      onChange={e => setConfig(prev => ({ ...prev, time_window_seconds: parseInt(e.target.value) }))}
                      className="w-full accent-[#0b422f]"
                    />
                    <p className="text-xs text-stone-600 mt-1">超过此时间间隔的消息将被切分为不同对话</p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm text-stone-900">单对话最大轮次</p>
                      <span className="text-sm text-[#0b422f]">{config.max_turns_per_conversation}轮</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={50}
                      step={5}
                      value={config.max_turns_per_conversation}
                      onChange={e => setConfig(prev => ({ ...prev, max_turns_per_conversation: parseInt(e.target.value) }))}
                      className="w-full accent-[#0b422f]"
                    />
                  </div>
                </div>
              </section>

              {/* AI 增强 */}
              <section className={sectionLayout}>
                <h3 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                  <Layers size={16} className="text-amber-800" />
                  AI 增强
                </h3>
                <div className="space-y-4 bg-[#faf9f5] rounded p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-stone-900">LLM 质量评分</p>
                      <p className="text-xs text-stone-600">用大模型评估每段对话质量，过滤低质量数据</p>
                    </div>
                    <ExportSwitch
                      label="LLM 质量评分"
                      checked={config.use_llm_scoring}
                      onToggle={() => setConfig(prev => ({ ...prev, use_llm_scoring: !prev.use_llm_scoring }))}
                    />
                  </div>

                  {config.use_llm_scoring && (
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-sm text-stone-900">最低评分</p>
                        <span className="text-sm text-amber-800">{config.llm_min_score} 分</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        step={0.5}
                        value={config.llm_min_score}
                        onChange={e => setConfig(prev => ({ ...prev, llm_min_score: parseFloat(e.target.value) }))}
                        className="w-full accent-[#0b422f]"
                      />
                      <p className="text-xs text-stone-600 mt-1">低于此分数的对话将被过滤（需要配置 LLM API）</p>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-stone-900">智能去重</p>
                      <p className="text-xs text-stone-600">移除相似度过高的重复对话</p>
                    </div>
                    <ExportSwitch
                      label="智能去重"
                      checked={config.deduplicate}
                      onToggle={() => setConfig(prev => ({ ...prev, deduplicate: !prev.deduplicate }))}
                    />
                  </div>
                </div>
              </section>
            </details>

            {/* TOS 上传成功提示 */}
            {tosResult && tosResult.success && (
              <div className="p-4 bg-[#0b422f]/10 border border-[#0b422f]/30 rounded flex items-start gap-3">
                <Cloud size={18} className="text-[#0b422f] mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-[#0b422f] text-sm font-medium">已同步上传到 TOS 对象存储</p>
                  <p className="text-stone-600 text-xs mt-1 font-mono break-all">{tosResult.key}</p>
                  <p className="text-stone-600 text-xs mt-1">火山引擎知识库可直接导入此文件</p>
                </div>
              </div>
            )}

            {/* 操作按钮 */}
            <div className="sticky bottom-0 z-10 flex items-center justify-end flex-wrap gap-2 bg-white py-3 text-sm">
              {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
              <span className="mr-auto hidden text-stone-600 sm:block">
                {FORMATS.find(format => format.id === config.format)?.name} · {config.categories.length ? `${config.categories.length} 个分类` : '全部分类'}
              </span>
              <button
                onClick={handlePreview}
                disabled={loading}
                className="max-sm:flex-1 py-2.5 px-3 sm:px-5 bg-stone-100 hover:bg-stone-200 text-stone-900 rounded transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Eye size={18} />
                )}
                预览数据
              </button>
              <button
                onClick={handleExport}
                disabled={exporting}
                className="max-sm:flex-auto py-2.5 px-3 sm:px-6 font-medium bg-[#0b422f] hover:bg-[#15583f] text-white rounded transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {exporting ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Download size={18} />
                )}
                {config.format === 'rag' && config.rag_mode === 'llm' ? '启动 LLM 改写' : config.format === 'rag' && config.rag_mode === 'distill' ? '启动知识蒸馏' : '直接导出'}
              </button>
            </div>
          </div>
        ) : (
          /* 预览页面 */
          <div className="max-w-4xl mx-auto pt-4">
            <button
              onClick={() => setStep('config')}
              className="mb-4 text-sm text-stone-600 hover:text-stone-950 transition-colors"
            >
              ← 返回配置
            </button>

            {preview && (
              <>
                {/* 空数据提示 */}
                {preview.statistics.total === 0 && (
                  <div className="mb-6 p-4 bg-[#0b422f]/10 border border-[#0b422f]/30 rounded">
                    <p className="text-amber-800 text-sm">
                      {preview.statistics.message || '没有找到符合条件的训练数据。'}
                    </p>
                    <p className="text-stone-600 text-xs mt-2">
                      建议：降低"最低质量要求"到"低质量"，或取消分类筛选后重试。
                    </p>
                  </div>
                )}

                {/* 统计信息 */}
                <div className="grid grid-cols-3 gap-2 sm:gap-4 mb-6">
                  <StatCard label="样本总数" value={preview.statistics.total} />
                  <StatCard label="已预览" value={preview.statistics.previewed || 0} />
                  <StatCard label="导出格式" value={FORMATS.find(format => format.id === config.format)?.name ?? config.format} />
                </div>

                {/* 蒸馏统计 */}
                {preview.statistics.distill && (
                  <div className="bg-[#faf9f5] rounded p-4 mb-6">
                    <h4 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                      <Layers size={14} className="text-[#0b422f]" />
                      知识蒸馏统计
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div className="bg-stone-100 rounded p-2 text-center">
                        <p className="text-stone-900 font-semibold text-sm">{preview.statistics.distill.input}</p>
                        <p className="text-xs text-stone-600">输入</p>
                      </div>
                      <div className="bg-stone-100 rounded p-2 text-center">
                        <p className="text-[#0b422f] font-semibold text-sm">{preview.statistics.distill.groups}</p>
                        <p className="text-xs text-stone-600">分组</p>
                      </div>
                      <div className="bg-stone-100 rounded p-2 text-center">
                        <p className="text-[#0b422f] font-semibold text-sm">{preview.statistics.distill.distilled}</p>
                        <p className="text-xs text-stone-600">蒸馏</p>
                      </div>
                      <div className="bg-stone-100 rounded p-2 text-center">
                        <p className="text-[#0b422f] font-semibold text-sm">{preview.statistics.distill.manual_entries}</p>
                        <p className="text-xs text-stone-600">手写</p>
                      </div>
                      <div className="bg-stone-100 rounded p-2 text-center">
                        <p className="text-[#0b422f] font-semibold text-sm">{preview.statistics.distill.output}</p>
                        <p className="text-xs text-stone-600">输出</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* RAG 质量分析 */}
                {preview.statistics.rag_quality && (
                  <div className="bg-[#faf9f5] rounded p-4 mb-6">
                    <h4 className="text-base font-semibold text-stone-900 self-start flex flex-wrap items-center gap-2">
                      <Layers size={14} className="text-[#0b422f]" />
                      RAG 质量分析
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-stone-600 mb-2">内容形态</p>
                        <div className="space-y-1">
                          {Object.entries(preview.statistics.rag_quality.by_content_type || {}).map(([key, val]) => (
                            <div key={key} className="flex items-center justify-between text-xs">
                              <span className={cn(
                                key === 'knowledge' ? 'text-[#0b422f]' :
                                key === 'script' ? 'text-amber-800' : 'text-stone-600'
                              )}>{key}</span>
                              <span className="text-stone-900">{val as number}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-stone-600 mb-2">置信度分桶</p>
                        <div className="space-y-1">
                          {Object.entries(preview.statistics.rag_quality.by_confidence || {}).map(([key, val]) => (
                            <div key={key} className="flex items-center justify-between text-xs">
                              <span className="text-stone-600">{key}</span>
                              <span className="text-stone-900">{val as number}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 pt-3 border-t border-stone-300 flex flex-wrap gap-4 text-xs">
                      <span className="text-stone-600">Source覆盖: <span className="text-stone-900">{preview.statistics.rag_quality.source_coverage}</span></span>
                      <span className="text-stone-600">Tags覆盖: <span className="text-stone-900">{preview.statistics.rag_quality.tags_coverage}</span></span>
                    </div>
                  </div>
                )}

                {/* 类别分布 */}
                {preview.statistics.by_category && Object.keys(preview.statistics.by_category).length > 0 && (
                  <div className="bg-[#faf9f5] rounded p-4 mb-6">
                    <h4 className="text-base font-semibold text-stone-900 self-start">类别分布</h4>
                    <div className="space-y-2">
                      {Object.entries(preview.statistics.by_category).map(([key, value]) => (
                        <div key={key} className="flex items-center justify-between text-sm">
                          <span className="text-stone-600">{CATEGORIES.find(c => c.id === key)?.name || key}</span>
                          <span className="text-stone-900">{value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 样本预览 */}
                <div className="bg-[#faf9f5] rounded p-4">
                  <h4 className="text-base font-semibold text-stone-900 self-start">样本预览</h4>
                  <div className="space-y-4 max-h-96 overflow-y-auto">
                    {preview.preview.map((item, index) => (
                      <div key={index} className="bg-stone-100 rounded p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className="px-2 py-0.5 bg-[#e6eee5] text-[#0b422f] rounded text-xs">
                            {item.category || 'unknown'}
                          </span>
                          {item.content_type && (
                            <span className={cn(
                              'px-2 py-0.5 rounded text-xs',
                              item.content_type === 'knowledge' ? 'bg-[#e6eee5] text-[#0b422f]' :
                              item.content_type === 'script' ? 'bg-amber-50 text-amber-800' :
                              'bg-stone-500/20 text-stone-600'
                            )}>
                              {item.content_type}
                            </span>
                          )}
                          {item.confidence && (
                            <span className="px-2 py-0.5 bg-[#e6eee5] text-[#0b422f] rounded text-xs">
                              {item.confidence}
                            </span>
                          )}
                          <span className="px-2 py-0.5 bg-[#e6eee5] text-[#0b422f] rounded text-xs">
                            {item.quality || 'medium'}
                          </span>
                        </div>
                        <pre className="text-stone-800 whitespace-pre-wrap text-xs overflow-x-auto">
                          {JSON.stringify(item.question ? { question: item.question, answer: item.answer, category: item.category } : item.conversations?.slice(0, 3) || item, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 导出按钮 */}
                {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
                <div className="mt-6">
                  <button
                    onClick={handleExport}
                    disabled={exporting}
                    className="w-full py-4 bg-[#0b422f] hover:bg-[#15583f] text-white rounded transition-colors flex items-center justify-center gap-2 disabled:opacity-50 text-lg font-medium"
                  >
                    {exporting ? (
                      <Loader2 size={20} className="animate-spin" />
                    ) : (
                      <Download size={20} />
                    )}
                    {config.format === 'rag' && config.rag_mode === 'llm'
                      ? '启动 LLM 改写'
                      : config.format === 'rag' && config.rag_mode === 'distill'
                        ? `蒸馏导出 ${preview.statistics.total} 条知识`
                        : `导出 ${preview.statistics.total} 条训练数据`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function StatCard({ label, value, suffix = '' }: { label: string; value: number | string; suffix?: string }) {
  return (
    <div className="bg-paper rounded py-4 px-1 sm:px-4 text-center">
      <p className="text-base sm:text-xl font-semibold text-stone-900">{value}{suffix}</p>
      <p className="text-xs text-stone-600 mt-1">{label}</p>
    </div>
  )
}
