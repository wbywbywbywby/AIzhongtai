import { MessagesSquare, ChevronLeft } from 'lucide-react'
import React, { useReducer, useState } from 'react'
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import TopNav from './components/TopNav'
import ChatView from './components/ChatView'
import LoginPage from './components/LoginPage'
import ToastContainer from './components/Toast'
import { ToastProvider, useToast } from './contexts/ToastContext'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { getSession } from './api'
import { Session } from './types'
import { reduceChatNavigationState } from './components/chatNavigation'
import { getAppMainLayoutClasses } from './appLayout'
import { buildChatPath, buildViewPath, getChatRouteState, getViewModeFromPath, type ViewMode } from './appRoutes'

const AdminView = React.lazy(() => import('./components/AdminView'))
const QuizView = React.lazy(() => import('./components/QuizView'))
const ExportView = React.lazy(() => import('./components/ExportView'))
const CustomDataView = React.lazy(() => import('./components/CustomDataView'))
const MaterialView = React.lazy(() => import('./components/MaterialView'))
const ExtractorView = React.lazy(() => import('./components/ExtractorView'))
const AIChat = React.lazy(() => import('./components/AIChat'))
const SearchView = React.lazy(() => import('./components/SearchView'))

function AppContent() {
  const layoutClasses = getAppMainLayoutClasses()
  const location = useLocation()
  const navigate = useNavigate()
  const [{ selectedSession, targetMessageId }, dispatchChatNavigation] = useReducer(
    reduceChatNavigationState,
    {
      selectedSession: null as Session | null,
      targetMessageId: null as number | null,
    },
  )
  const [showLogin, setShowLogin] = useState(false)
  const { showToast } = useToast()
  const { isAuthenticated, isLoading } = useAuth()
  const viewMode = React.useMemo(() => getViewModeFromPath(location.pathname), [location.pathname])
  const chatRouteState = React.useMemo(
    () => getChatRouteState(location.pathname, location.search),
    [location.pathname, location.search],
  )

  React.useEffect(() => {
    const handleUnauthorized = () => {
      showToast('登录已过期，请重新登录', 'error')
      setShowLogin(true)
    }
    window.addEventListener('auth:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [showToast])

  React.useEffect(() => {
    if (viewMode !== 'chat' || !chatRouteState.sessionId) {
      return
    }

    if (selectedSession?.session_id === chatRouteState.sessionId) {
      if (chatRouteState.messageId != null && targetMessageId !== chatRouteState.messageId) {
        dispatchChatNavigation({
          type: 'jump-to-message',
          session: selectedSession,
          messageId: chatRouteState.messageId,
        })
      }
      return
    }

    let cancelled = false

    ;(async () => {
      try {
        const session = await getSession(chatRouteState.sessionId!)
        if (cancelled) return

        if (chatRouteState.messageId != null) {
          dispatchChatNavigation({
            type: 'jump-to-message',
            session,
            messageId: chatRouteState.messageId,
          })
        } else {
          dispatchChatNavigation({ type: 'select-session', session })
        }
      } catch (error) {
        console.error('Failed to restore chat route:', error)
        if (cancelled) return
        showToast('会话加载失败，已返回聊天首页', 'error')
        navigate(buildChatPath(), { replace: true })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    viewMode,
    chatRouteState.sessionId,
    chatRouteState.messageId,
    selectedSession,
    targetMessageId,
    navigate,
    showToast,
  ])

  const openView = React.useCallback((nextView: ViewMode) => {
    navigate(buildViewPath(nextView, selectedSession?.session_id))
  }, [navigate, selectedSession?.session_id])

  // 搜索结果跳转到具体消息
  const handleJumpToMessage = async (sessionId: string, messageId?: number) => {
    try {
      // 获取 Session 对象
      const session = await getSession(sessionId)
      dispatchChatNavigation({ type: 'jump-to-message', session, messageId })
      navigate(buildChatPath(sessionId, messageId ?? null))
    } catch (error) {
      console.error('Failed to jump to message:', error)
      // 降级：至少切换到聊天视图
      navigate(buildChatPath(sessionId))
    }
  }

  if (isLoading) return <div className="h-screen bg-[#faf9f5]" />

  if (!isAuthenticated) {
    return <LoginPage canClose={false} onClose={() => setShowLogin(false)} onSuccess={() => setShowLogin(false)} />
  }

  return (
    <>
      <div className="flex h-dvh w-full flex-col overflow-hidden bg-white">
        <TopNav currentView={viewMode} onOpen={openView} />
        <div className="flex min-h-0 flex-1">
        {/* 会话列表 - Secondary Sidebar (仅在聊天视图显示) */}
        {viewMode === 'chat' && (
          <div className={`w-full shrink-0 md:w-64 lg:w-[24%] lg:min-w-[280px] lg:max-w-[390px] ${chatRouteState.sessionId ? 'hidden md:block' : ''}`}>
            <Sidebar
              selectedSession={selectedSession}
              onSelectSession={(session) => {
                dispatchChatNavigation({ type: 'select-session', session })
                navigate(buildChatPath(session.session_id))
              }}
            />
          </div>
        )}

        {/* 主内容区 - 防止溢出 */}
        <main className={`${layoutClasses.main} ${viewMode === 'chat' && !chatRouteState.sessionId ? 'max-md:hidden' : ''}`}>
          {viewMode === 'chat' && chatRouteState.sessionId && (
            <button className="flex items-center gap-1 border-b px-3 py-2 text-sm text-[#0b422f] md:hidden"
              onClick={() => navigate(buildChatPath())}>
              <ChevronLeft size={16} />会话列表
            </button>
          )}
          <React.Suspense fallback={<p role="status" className="p-6 text-sm text-stone-600">加载中…</p>}>
          {viewMode === 'search' ? (
            <SearchView
              onClose={() => openView('chat')}
              onJumpToMessage={handleJumpToMessage}
            />
          ) : viewMode === 'ai' ? (
            <AIChat
              sessionId={selectedSession?.session_id}
              onClose={() => openView('chat')}
              onJumpToMessage={handleJumpToMessage}
            />
          ) : viewMode === 'export' ? (
            <ExportView onClose={() => openView('chat')} />
          ) : viewMode === 'admin' ? (
            <AdminView onClose={() => openView('chat')} />
          ) : viewMode === 'custom' ? (
            <CustomDataView />
          ) : viewMode === 'extractor' ? (
            <ExtractorView />
          ) : viewMode === 'materials' ? (
            <MaterialView onClose={() => openView('chat')} />
          ) : viewMode === 'quiz' ? (
            <QuizView onClose={() => openView('chat')} />
          ) : selectedSession ? (
            <ChatView
              session={selectedSession}
              targetMessageId={targetMessageId}
              onTargetReached={() => {
                dispatchChatNavigation({ type: 'target-reached' })
                navigate(buildChatPath(selectedSession.session_id), { replace: true })
              }}
            />
          ) : (
            <EmptyState />
          )}
          </React.Suspense>
        </main>
        </div>
      </div>
      {showLogin && (
        <LoginPage
          onClose={() => setShowLogin(false)}
          onSuccess={() => setShowLogin(false)}
          canClose={isAuthenticated}
        />
      )}
    </>
  )
}

function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppContent />
          <ToastContainer />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-white text-stone-500">
      <MessagesSquare size={42} strokeWidth={1.4} className="text-stone-400" />
      <p className="text-sm">选择左侧会话，查看聊天记录</p>
    </div>
  )
}

export default App
