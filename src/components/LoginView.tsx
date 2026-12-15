import React, { useState } from 'react';
import { Eye, EyeSlash, SignIn } from '@phosphor-icons/react';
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
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-ink-paper text-ink-charcoal flex items-center justify-center px-4 py-10">
      <div className="ink-modal-in w-full max-w-sm">
        <div className="rounded-2xl border border-ink-border bg-white p-6 sm:p-7 shadow-sm space-y-6">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <img
              src="/assets/inkava-favicon-64.png"
              alt="Inkava"
              className="h-12 w-12 rounded-xl shadow-xs"
            />
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-ink-charcoal">Inkava - Khung bảng</h1>
              <p className="mt-0.5 text-xs text-ink-muted">
                Đăng nhập bằng mã nhân viên để bắt đầu
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="mb-1.5 block text-xs font-medium text-slate-700">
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
                placeholder="Nhập mã nhân viên"
                className="min-h-11 w-full rounded-lg border border-ink-border bg-white px-3.5 tabular-nums text-sm text-ink-charcoal transition-colors focus:border-ink-cobalt"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-slate-700">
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
                  className="min-h-11 w-full rounded-lg border border-ink-border bg-white pl-3.5 pr-11 text-sm text-ink-charcoal transition-colors focus:border-ink-cobalt"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-muted hover:text-ink-charcoal"
                >
                  {showPassword ? <EyeSlash size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink-cobalt px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-60"
            >
              <SignIn size={17} weight="bold" aria-hidden="true" />
              {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
