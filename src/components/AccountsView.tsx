import React, { useState } from 'react';
import {
  UserPlus,
  Key,
  LockSimple,
  LockSimpleOpen,
  Trash,
  CheckCircle,
  ArrowCounterClockwise,
  X,
} from '@phosphor-icons/react';
import { useAuth } from '../auth/authStore';
import { PERMISSIONS_REV, ROLE_PERMISSIONS, resolvePermissions } from '../auth/permissions';
import { ROLES } from '../data/seedData';
import type { AccountPermissionOverrides, UserAccount, UserRole } from '../types/khungban';
import type { NavTab } from './Layout';
import { ConfirmDialog } from './ConfirmDialog';
import { FeatureIcon } from './FeatureIcon';

const ASSIGNABLE_ROLES: UserRole[] = [
  'CANH_KHUNG_LEAD',
  'SX_LEAD',
  'PLANNER',
  'SAMPLE_TEAM',
  'MANAGER',
  'ADMIN',
];

const TAB_LABELS: Array<{ id: Exclude<NavTab, 'accounts'>; label: string }> = [
  { id: 'dashboard', label: 'Tổng quan & tải 5 ngày' },
  { id: 'inspection', label: 'Kiểm kho khung' },
  { id: 'schedule', label: 'Kế hoạch căng khung' },
  { id: 'disposal', label: 'Đề nghị & duyệt hủy' },
  { id: 'reports', label: 'Báo cáo & lịch sử' },
  { id: 'api', label: 'API & nhập dữ liệu' },
];

type BooleanPermKey = Exclude<keyof AccountPermissionOverrides, 'allowedTabs' | 'canManageAccounts' | 'baseRev'>;

const PERMISSION_FLAGS: Array<{ key: BooleanPermKey; label: string }> = [
  { key: 'canInspectWarehouse', label: 'Kiểm kho & xác nhận đủ khung' },
  { key: 'canSchedulePrep', label: 'Xếp lịch ngày/ca & chốt đã xong' },
  { key: 'canCreateAdHoc', label: 'Báo yêu cầu đột xuất (ưu tiên ngay)' },
  { key: 'canEditKhsx', label: 'Cập nhật KHSX (dời lịch, đổi artwork, chốt rập, hủy đơn)' },
  { key: 'canApproveOvertime', label: 'Duyệt tăng ca (50 -> 60 khung/ngày)' },
  { key: 'canConfigSampleCap', label: 'Chỉnh giới hạn % năng lực mẫu' },
  { key: 'canCreateDisposal', label: 'Lập đề nghị hủy khung' },
  { key: 'canApproveNgDisposal', label: 'Duyệt hủy khung NG' },
  { key: 'canApproveOkDisposal', label: 'Duyệt hủy khung OK (xét reorder 3T)' },
  { key: 'canExecuteDisposal', label: 'Xác nhận gỡ bản & thu hồi khung nhôm' },
  { key: 'canUploadSample', label: 'Nhập file kế hoạch mẫu' },
  { key: 'canExportSchedule', label: 'Xuất Excel kế hoạch căng khung' },
  { key: 'canViewAllNotifications', label: 'Xem toàn bộ thông báo các bộ phận' },
];

export const AccountsView: React.FC = () => {
  const {
    accounts,
    currentUser,
    createAccount,
    updateAccount,
    toggleAccountActive,
    resetAccountPassword,
    deleteAccount,
  } = useAuth();

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDepartment, setNewDepartment] = useState(ROLES.SX_LEAD.department);
  const [newRole, setNewRole] = useState<UserRole>('SX_LEAD');

  const [editingAccount, setEditingAccount] = useState<UserAccount | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('SX_LEAD');
  const [editTabs, setEditTabs] = useState<string[]>([]);
  const [editFlags, setEditFlags] = useState<Record<BooleanPermKey, boolean>>({} as Record<BooleanPermKey, boolean>);

  const [resetPwdTarget, setResetPwdTarget] = useState<UserAccount | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const openPermissionEditor = (acc: UserAccount) => {
    const eff = resolvePermissions(acc.role, acc.customPermissions);
    setEditingAccount(acc);
    setEditDisplayName(acc.displayName);
    setEditDepartment(acc.department);
    setEditRole(acc.role);
    setEditTabs(eff.allowedTabs.filter((t) => t !== 'accounts'));
    const flags = {} as Record<BooleanPermKey, boolean>;
    PERMISSION_FLAGS.forEach(({ key }) => {
      flags[key] = Boolean(eff[key]);
    });
    setEditFlags(flags);
  };

  const applyRolePresetToEditor = (role: UserRole) => {
    setEditRole(role);
    const base = ROLE_PERMISSIONS[role];
    setEditTabs(base.allowedTabs.filter((t) => t !== 'accounts'));
    const flags = {} as Record<BooleanPermKey, boolean>;
    PERMISSION_FLAGS.forEach(({ key }) => {
      flags[key] = Boolean(base[key]);
    });
    setEditFlags(flags);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createAccount({
      username: newUsername,
      password: newPassword,
      displayName: newDisplayName,
      department: newDepartment,
      role: newRole,
    });
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Không tạo được tài khoản.' });
      return;
    }
    setFeedback({ type: 'success', text: `Đã tạo tài khoản mã nhân viên "${newUsername.trim()}" (${ROLES[newRole].shortLabel}).` });
    setNewUsername('');
    setNewPassword('');
    setNewDisplayName('');
    setCreateOpen(false);
  };

  const handleSavePermissions = async () => {
    if (!editingAccount) return;
    const overrides: AccountPermissionOverrides | undefined =
      editRole === 'ADMIN'
        ? undefined
        : {
            baseRev: PERMISSIONS_REV,
            allowedTabs: editTabs.length > 0 ? editTabs : ['dashboard'],
            // Chỉ lưu quyền khác mặc định của vai trò, để đổi mặc định sau này vẫn áp dụng cho tài khoản đã chỉnh.
            ...Object.fromEntries(
              Object.entries(editFlags).filter(
                ([key, value]) => value !== Boolean((ROLE_PERMISSIONS[editRole] as unknown as Record<string, unknown>)[key])
              )
            ),
          };

    const res = await updateAccount(editingAccount.id, {
      displayName: editDisplayName,
      department: editDepartment,
      role: editRole,
      customPermissions: overrides,
    });
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Không lưu được phân quyền.' });
      return;
    }
    setFeedback({ type: 'success', text: `Đã cập nhật phân quyền cho tài khoản "${editingAccount.username}".` });
    setEditingAccount(null);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdTarget) return;
    const res = await resetAccountPassword(resetPwdTarget.id, resetPwdValue);
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Không đổi được mật khẩu.' });
      return;
    }
    setFeedback({ type: 'success', text: `Đã đặt lại mật khẩu cho tài khoản "${resetPwdTarget.username}".` });
    setResetPwdTarget(null);
    setResetPwdValue('');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <FeatureIcon name="accounts" />
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink-charcoal">
              Quản lý tài khoản &amp; phân quyền
            </h1>
            <p className="mt-0.5 text-sm text-ink-muted">
              Tài khoản Admin cấp cao nhất quản lý toàn bộ tài khoản bộ phận, quyền truy cập màn hình và thao tác nghiệp vụ.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-ink-cobalt-hover"
        >
          <UserPlus size={17} weight="bold" aria-hidden="true" />
          Tạo tài khoản nhân viên
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-800'
              : 'border-emerald-300 bg-emerald-50 text-emerald-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current underline"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Create New Account Form */}
      {createOpen && (
        <section className="ink-panel-in rounded-lg border border-ink-border bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between border-b border-ink-border pb-2.5">
            <h2 className="text-sm font-semibold text-ink-charcoal">Tạo tài khoản theo mã nhân viên</h2>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              aria-label="Đóng biểu mẫu tạo tài khoản"
              className="rounded-lg p-1 text-ink-muted hover:bg-ink-well hover:text-ink-charcoal"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={handleCreateSubmit} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="acc-username" className="mb-1 block text-xs font-semibold text-slate-700">
                Mã nhân viên *
              </label>
              <input
                id="acc-username"
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="vd: NV001, 9014..."
                className="h-10 w-full rounded-lg border border-ink-border px-3 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-password" className="mb-1 block text-xs font-semibold text-slate-700">
                Mật khẩu khởi tạo *
              </label>
              <input
                id="acc-password"
                type="password"
                required
                minLength={4}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 4 ký tự"
                className="h-10 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-role" className="mb-1 block text-xs font-semibold text-slate-700">
                Chức vụ / Nhóm quyền *
              </label>
              <select
                id="acc-role"
                value={newRole}
                onChange={(e) => {
                  const r = e.target.value as UserRole;
                  setNewRole(r);
                  setNewDepartment(ROLES[r].department);
                }}
                className="h-10 w-full rounded-lg border border-ink-border bg-white px-3 text-sm"
              >
                {ASSIGNABLE_ROLES.map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {ROLES[roleKey].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="acc-display" className="mb-1 block text-xs font-semibold text-slate-700">
                Chức danh hiển thị *
              </label>
              <input
                id="acc-display"
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="vd: Tổ trưởng SX (Line 1)"
                className="h-10 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-dept" className="mb-1 block text-xs font-semibold text-slate-700">
                Bộ phận
              </label>
              <input
                id="acc-dept"
                type="text"
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
                placeholder="vd: Xưởng in lụa"
                className="h-10 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-ink-cobalt px-4 text-sm font-semibold text-white hover:bg-ink-cobalt-hover"
              >
                <CheckCircle size={16} weight="bold" aria-hidden="true" />
                Lưu tài khoản
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Accounts Summary Strip */}
      <section className="grid grid-cols-2 divide-x divide-y divide-ink-border rounded-lg border border-ink-border bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="border-t-2 border-t-ink-cobalt p-4">
          <div className="text-xs font-medium text-ink-muted">Tổng tài khoản</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-ink-charcoal tabular-nums">{accounts.length}</div>
        </div>
        <div className="border-t-2 border-t-emerald-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Đang hoạt động</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-800 tabular-nums">
            {accounts.filter((a) => a.active).length}
          </div>
        </div>
        <div className="border-t-2 border-t-amber-500 p-4">
          <div className="text-xs font-medium text-ink-muted">Phân quyền tùy chỉnh</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-900 tabular-nums">
            {accounts.filter((a) => Boolean(a.customPermissions)).length}
          </div>
        </div>
        <div className="border-t-2 border-t-zinc-800 p-4">
          <div className="text-xs font-medium text-ink-muted">Đã tạm khóa</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {accounts.filter((a) => !a.active).length}
          </div>
        </div>
      </section>

      {/* Accounts Table */}
      <section className="rounded-lg border border-ink-border bg-white overflow-hidden">
        <div className="border-b border-ink-border px-4 py-3">
          <h2 className="text-sm font-semibold text-ink-charcoal">
            Danh sách tài khoản các bộ phận ({accounts.length})
          </h2>
        </div>

        {/* Mobile Stacked Cards (< md) */}
        <div className="divide-y divide-slate-200 md:hidden">
          {accounts.map((acc) => {
            const eff = resolvePermissions(acc.role, acc.customPermissions);
            const isSelf = currentUser?.id === acc.id;
            return (
              <div key={acc.id} className={`space-y-2.5 p-3.5 ${!acc.active ? 'bg-slate-50 opacity-75' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-semibold text-ink-charcoal">{acc.username}</span>
                      {acc.isRootAdmin && (
                        <span className="rounded-lg bg-ink-cobalt px-1.5 py-0.5 text-[11px] font-semibold text-white">
                          Cấp cao nhất
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-ink-charcoal">{acc.displayName}</div>
                    <div className="text-xs text-ink-muted">
                      {acc.department} · {ROLES[acc.role].shortLabel} ({eff.allowedTabs.length} màn hình)
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                      acc.active ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {acc.active ? 'Hoạt động' : 'Đã khóa'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openPermissionEditor(acc)}
                    className="rounded-lg border border-ink-cobalt bg-ink-cobalt-soft px-2.5 py-1.5 text-xs font-semibold text-ink-cobalt"
                  >
                    Phân quyền
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetPwdTarget(acc);
                      setResetPwdValue('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Key size={13} aria-hidden="true" /> Mật khẩu
                  </button>
                  {!acc.isRootAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await toggleAccountActive(acc.id);
                          if (!res.ok) setFeedback({ type: 'error', text: res.error ?? 'Lỗi' });
                        }}
                        className="inline-flex items-center rounded-lg border border-ink-border bg-white p-1.5 text-slate-700"
                        aria-label={acc.active ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                      >
                        {acc.active ? <LockSimple size={15} aria-hidden="true" /> : <LockSimpleOpen size={15} aria-hidden="true" />}
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(acc)}
                          className="inline-flex items-center rounded-lg border border-red-200 bg-white p-1.5 text-red-700"
                          aria-label="Xóa tài khoản"
                        >
                          <Trash size={15} aria-hidden="true" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-slate-700">
                <th className="px-4 py-3 whitespace-nowrap">Mã nhân viên</th>
                <th className="px-4 py-3">Chức danh &amp; Bộ phận</th>
                <th className="px-4 py-3 whitespace-nowrap">Nhóm quyền</th>
                <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 whitespace-nowrap">Đăng nhập gần nhất</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {accounts.map((acc) => {
                const eff = resolvePermissions(acc.role, acc.customPermissions);
                const isSelf = currentUser?.id === acc.id;
                return (
                  <tr key={acc.id} className={!acc.active ? 'bg-slate-50 opacity-75' : 'hover:bg-ink-paper/50'}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-ink-charcoal">{acc.username}</span>
                        {acc.isRootAdmin && (
                          <span className="rounded-lg bg-ink-cobalt px-1.5 py-0.5 text-[11px] font-semibold text-white">
                            Cấp cao nhất
                          </span>
                        )}
                        {isSelf && !acc.isRootAdmin && (
                          <span className="rounded-lg bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">
                            Đang dùng
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-ink-muted">Tạo: {acc.createdAt}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink-charcoal">{acc.displayName}</div>
                      <div className="text-xs text-ink-muted">{acc.department}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink-cobalt">{ROLES[acc.role].shortLabel}</div>
                      <div className="text-[11px] text-ink-muted">
                        {eff.allowedTabs.length} màn hình
                        {acc.customPermissions ? ' · Tùy chỉnh riêng' : ' · Mặc định bộ phận'}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-lg px-2 py-0.5 text-xs font-semibold ${
                          acc.active
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {acc.active ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink-muted whitespace-nowrap">
                      {acc.lastLoginAt || 'Chưa đăng nhập'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPermissionEditor(acc)}
                          className="rounded-lg border border-ink-cobalt bg-ink-cobalt-soft px-2.5 py-1.5 text-xs font-semibold text-ink-cobalt hover:bg-ink-cobalt hover:text-white transition-colors"
                        >
                          Phân quyền
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetPwdTarget(acc);
                            setResetPwdValue('');
                          }}
                          title="Đặt lại mật khẩu"
                          className="inline-flex items-center gap-1 rounded-lg border border-ink-border bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-ink-well"
                        >
                          <Key size={14} aria-hidden="true" />
                          Mật khẩu
                        </button>
                        {!acc.isRootAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await toggleAccountActive(acc.id);
                                if (!res.ok) setFeedback({ type: 'error', text: res.error ?? 'Lỗi' });
                              }}
                              title={acc.active ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                              className="inline-flex items-center rounded-lg border border-ink-border bg-white p-1.5 text-slate-700 hover:bg-ink-well"
                            >
                              {acc.active ? (
                                <LockSimple size={15} aria-hidden="true" />
                              ) : (
                                <LockSimpleOpen size={15} aria-hidden="true" />
                              )}
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(acc)}
                                title="Xóa tài khoản"
                                className="inline-flex items-center rounded-lg border border-red-200 bg-white p-1.5 text-red-700 hover:bg-red-50"
                              >
                                <Trash size={15} aria-hidden="true" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Permission Matrix Modal */}
      {editingAccount && (
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perm-modal-title"
        >
          <div className="ink-modal-in flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ink-border bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-border bg-tech-bar px-4 py-3 text-white">
              <div>
                <h2 id="perm-modal-title" className="text-sm font-semibold">
                  Phân quyền tài khoản: <span className="font-mono text-sky-400">{editingAccount.username}</span>
                </h2>
                <p className="text-xs text-slate-300">
                  {editingAccount.isRootAdmin
                    ? 'Tài khoản Admin cấp cao nhất luôn giữ toàn quyền hệ thống.'
                    : 'Chọn nhóm quyền bộ phận hoặc bật/tắt chi tiết từng màn hình và thao tác.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                aria-label="Đóng hộp phân quyền"
                className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="edit-display" className="mb-1 block text-xs font-semibold text-slate-700">
                    Chức danh hiển thị
                  </label>
                  <input
                    id="edit-display"
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="h-9 w-full rounded-lg border border-ink-border px-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-dept" className="mb-1 block text-xs font-semibold text-slate-700">
                    Bộ phận
                  </label>
                  <input
                    id="edit-dept"
                    type="text"
                    value={editDepartment}
                    onChange={(e) => setEditDepartment(e.target.value)}
                    className="h-9 w-full rounded-lg border border-ink-border px-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-role" className="mb-1 block text-xs font-semibold text-slate-700">
                    Nhóm quyền bộ phận
                  </label>
                  <select
                    id="edit-role"
                    value={editRole}
                    disabled={editingAccount.isRootAdmin}
                    onChange={(e) => applyRolePresetToEditor(e.target.value as UserRole)}
                    className="h-9 w-full rounded-lg border border-ink-border bg-white px-2.5 text-sm disabled:bg-slate-100"
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLES[r].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editRole !== 'ADMIN' && (
                <>
                  <div className="rounded-lg border border-ink-border p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink-charcoal">Màn hình được phép truy cập</span>
                      <button
                        type="button"
                        onClick={() => applyRolePresetToEditor(editRole)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-ink-cobalt hover:underline"
                      >
                        <ArrowCounterClockwise size={13} aria-hidden="true" /> Về mặc định bộ phận
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {TAB_LABELS.map((tab) => {
                        const checked = editTabs.includes(tab.id);
                        return (
                          <label
                            key={tab.id}
                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                              checked
                                ? 'border-ink-cobalt bg-ink-cobalt-soft/50 text-ink-charcoal'
                                : 'border-ink-border bg-white text-ink-muted'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setEditTabs((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, tab.id]))
                                    : prev.filter((id) => id !== tab.id)
                                );
                              }}
                              className="h-4 w-4 accent-ink-cobalt"
                            />
                            {tab.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-ink-border p-3 space-y-2.5">
                    <div className="text-xs font-semibold text-ink-charcoal">Quyền thao tác nghiệp vụ</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {PERMISSION_FLAGS.map((flag) => {
                        const checked = Boolean(editFlags[flag.key]);
                        return (
                          <label
                            key={flag.key}
                            className="flex items-start gap-2 rounded-lg border border-ink-border px-3 py-2 text-xs text-ink-charcoal hover:bg-ink-paper"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setEditFlags((prev) => ({ ...prev, [flag.key]: e.target.checked }))
                              }
                              className="mt-0.5 h-4 w-4 accent-ink-cobalt"
                            />
                            <span>{flag.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-ink-border bg-ink-paper px-4 py-3">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="min-h-9 rounded-lg border border-ink-border bg-white px-4 py-1.5 text-xs font-semibold text-ink-charcoal hover:bg-ink-well"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSavePermissions}
                className="min-h-9 rounded-lg bg-ink-cobalt px-4 py-1.5 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
              >
                Lưu phân quyền
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPwdTarget && (
        <div
          className="ink-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pwd-title"
        >
          <form
            onSubmit={handleResetPasswordSubmit}
            className="ink-modal-in w-full max-w-sm overflow-hidden rounded-2xl border border-ink-border bg-white shadow-2xl"
          >
            <div className="border-b border-ink-border bg-ink-paper px-4 py-3">
              <h2 id="reset-pwd-title" className="text-sm font-semibold text-ink-charcoal">
                Đặt lại mật khẩu: <span className="font-mono text-ink-cobalt">{resetPwdTarget.username}</span>
              </h2>
            </div>
            <div className="p-4">
              <label htmlFor="reset-pwd-input" className="mb-1 block text-xs font-semibold text-slate-700">
                Mật khẩu mới (tối thiểu 4 ký tự)
              </label>
              <input
                id="reset-pwd-input"
                type="password"
                required
                minLength={4}
                value={resetPwdValue}
                onChange={(e) => setResetPwdValue(e.target.value)}
                className="h-10 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-ink-border bg-ink-paper px-4 py-3">
              <button
                type="button"
                onClick={() => setResetPwdTarget(null)}
                className="min-h-9 rounded-lg border border-ink-border bg-white px-3 text-xs font-semibold text-ink-charcoal"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="min-h-9 rounded-lg bg-ink-cobalt px-3.5 text-xs font-semibold text-white hover:bg-ink-cobalt-hover"
              >
                Cập nhật mật khẩu
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Xóa tài khoản "${deleteTarget.username}"?` : 'Xóa tài khoản?'}
        description="Tài khoản bị xóa sẽ không thể đăng nhập lại. Dữ liệu vận hành và nhật ký trước đó vẫn được giữ nguyên."
        confirmLabel="Xóa tài khoản"
        onConfirm={async () => {
          if (deleteTarget) {
            const res = await deleteAccount(deleteTarget.id);
            if (res.ok) {
              setFeedback({ type: 'success', text: `Đã xóa tài khoản "${deleteTarget.username}".` });
            } else {
              setFeedback({ type: 'error', text: res.error ?? 'Không xóa được tài khoản.' });
            }
            setDeleteTarget(null);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
