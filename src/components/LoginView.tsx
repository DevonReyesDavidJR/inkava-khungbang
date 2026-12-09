import React, { useState } from 'react';
import { Eye, EyeSlash, LockKey, SignIn } from '@phosphor-icons/react';
import { useAuth } from '../auth/authStore';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await login(username, password);
      if (!res.ok) {
        setError(res.error ?? 'Đăng nhập thất bại.');
        return;
      }
      setError(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-ink-paper text-ink-charcoal flex flex-col">
      {/* Top Dark Brand Strip */}
      <header className="tech-chrome border-b border-tech-border bg-tech-bar text-slate-100">
        <div className="h-[2px] w-full bg-gradient-to-r from-ink-cobalt via-sky-400 to-ink-cobalt" aria-hidden="true" />
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/inkava-logo-light.png"
              alt="Inkava"
              className="block h-[18px] w-auto -translate-y-[2px] object-contain"
            />
            <span className="h-3.5 w-[1px] bg-slate-700" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold text-sky-400">Screen Ops</span>
          </div>
          <span className="font-mono text-xs text-slate-400">Hệ thống điều độ khung bản nội bộ</span>
        </div>
      </header>

      {/* Main Centered Login Card */}
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="ink-modal-in w-full max-w-md">
          <div className="rounded-[2px] border border-ink-border bg-white shadow-sm">
            <div className="border-b border-ink-border bg-ink-paper px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-[2px] bg-ink-cobalt text-white">
                  <LockKey size={18} weight="bold" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-base font-bold text-ink-charcoal">Đăng nhập hệ thống</h1>
                  <p className="text-xs text-ink-muted">
                    Đăng nhập bằng mã nhân viên do Admin cấp và phân quyền
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5" noValidate>
              {error && (
                <div
                  role="alert"
                  className="rounded-[2px] border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800"
                >
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="login-username" className="mb-1 block text-xs font-semibold text-zinc-700">
                  Mã nhân viên
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Nhập mã nhân viên (vd: NV001)"
                  className="h-11 w-full rounded-[2px] border border-ink-border bg-white px-3 font-mono text-sm text-ink-charcoal"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="mb-1 block text-xs font-semibold text-zinc-700">
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Nhập mật khẩu"
                    className="h-11 w-full rounded-[2px] border border-ink-border bg-white pl-3 pr-11 text-sm text-ink-charcoal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[2px] p-2 text-ink-muted hover:text-ink-charcoal"
                  >
                    {showPassword ? <EyeSlash size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[2px] bg-ink-cobalt px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-60"
              >
                <SignIn size={17} weight="bold" aria-hidden="true" />
                {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
              </button>

              <p className="pt-1 text-center text-xs text-ink-muted">
                Chưa có tài khoản hoặc quên mật khẩu? Liên hệ quản trị hệ thống (Admin).
              </p>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
};
