import { Eye, EyeOff, X } from 'lucide-react'
import React, { useState } from 'react'
import Brand from './Brand'
import api from '../api'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'

interface LoginPageProps {
  onClose: () => void
  onSuccess: () => void
  canClose?: boolean
}

export default function LoginPage({ onClose, onSuccess, canClose = true }: LoginPageProps) {
  const [isLogin, setIsLogin] = useState(true)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  
  // 表单状态
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const { login: saveLoginState } = useAuth()
  const { showToast } = useToast()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    setLoading(true)

    try {
      if (isLogin) {
        // 登录请求
        const res = await api.post('/auth/login', { username, password })
        const { access_token, refresh_token, user } = res.data
        saveLoginState(access_token, refresh_token, user)
        showToast('登录成功', 'success')
        onSuccess()
      } else {
        // 注册请求
        await api.post('/auth/register', { username, password, nickname: nickname || undefined })
        showToast('注册成功，请登录', 'success')
        setShowPassword(false)
        setIsLogin(true) // 注册完成后切换到登录页
      }
    } catch (error: any) {
      const status = error.response?.status
      if (!status || status >= 500) {
        setErrorMsg('服务暂时不可用，请稍后重试。')
      } else {
        setErrorMsg(error.response.data?.detail?.message || '请检查填写的信息后重试。')
      }
    } finally {
      setLoading(false)
    }
  }

  const fieldClass = 'mt-2 block h-12 w-full rounded border border-[#c9ccc4] bg-white px-3.5 text-[15px] placeholder:text-[#767971] focus:border-[#0b422f] focus:outline-none focus:ring-2 focus:ring-emerald-100'

  return (
    <div className="fixed inset-0 z-[200] overflow-y-auto bg-[#faf9f5] text-[#1d251f]">
      <div className="flex min-h-[100dvh]">
        <section className="relative flex w-full flex-col px-7 py-8 sm:px-12 lg:w-1/2 lg:py-10">
          <header className="flex items-center gap-2.5 text-[#0b422f]">
            <Brand />
          </header>
          {canClose && (
            <button aria-label="关闭" onClick={onClose} className="absolute right-6 top-8 rounded-md p-2 hover:bg-stone-100">
              <X size={20} />
            </button>
          )}
          <main className="m-auto w-full max-w-[380px] py-12">
            <h1 className="text-[32px] font-semibold tracking-tight">
              {isLogin ? '欢迎回来' : '创建账号'}
            </h1>
            <p className="mt-2 text-[15px] text-stone-600">
              {isLogin ? '登录你的销售知识库' : '注册后即可登录销售知识库'}
            </p>
            <form onSubmit={handleSubmit} className="mt-9 space-y-5 text-sm">
              <div>
                <label htmlFor="username" className="font-medium">用户名</label>
                <input id="username" autoComplete="username" required className={fieldClass}
                  minLength={isLogin ? undefined : 3} maxLength={isLogin ? undefined : 50}
                  placeholder={isLogin ? '请输入用户名' : '3 至 50 个字符'}
                  value={username} onChange={e => setUsername(e.target.value)} />
              </div>
              <div>
                <label htmlFor="password" className="font-medium">密码</label>
                <div className="relative">
                  <input id="password" type={showPassword ? 'text' : 'password'} required
                    className={fieldClass + ' pr-12'} autoComplete={isLogin ? 'current-password' : 'new-password'}
                    minLength={isLogin ? undefined : 6} maxLength={isLogin ? undefined : 100}
                    placeholder={isLogin ? '请输入密码' : '6 至 100 个字符'}
                    value={password} onChange={e => setPassword(e.target.value)} />
                  <button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute inset-y-0 right-0 px-4 text-stone-500 hover:text-stone-900"
                    onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              {!isLogin && (
                <div>
                  <label htmlFor="nickname" className="font-medium">昵称 <span className="text-stone-500">（选填）</span></label>
                  <input id="nickname" autoComplete="nickname" maxLength={50} className={fieldClass}
                    placeholder="默认使用用户名" value={nickname} onChange={e => setNickname(e.target.value)} />
                </div>
              )}
              {errorMsg && <p role="alert" className="text-red-700">{errorMsg}</p>}
              <div className="pt-2">
                <button type="submit" disabled={loading}
                  className="h-12 w-full rounded bg-[#0b422f] text-base font-medium tracking-wide text-white transition-colors hover:bg-[#092e22] disabled:opacity-60">
                  {loading ? '请稍候…' : isLogin ? '登录' : '注册'}
                </button>
              </div>
            </form>
            <p className="mt-7 text-center text-sm text-stone-600">
              {isLogin ? '还没有账号？' : '已有账号？'}
              <button type="button" disabled={loading} className="ml-1 font-semibold text-[#0b422f] hover:underline"
                onClick={() => {
                  setIsLogin(!isLogin)
                  setShowPassword(false)
                  setErrorMsg('')
                }}>
                {isLogin ? '立即注册' : '返回登录'}
              </button>
            </p>
          </main>
        </section>
        <div aria-hidden="true" className="hidden w-1/2 bg-[url('./lake.png')] bg-cover bg-center lg:block" />
      </div>
    </div>
  )
}
