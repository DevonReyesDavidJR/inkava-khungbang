import React, { useState } from 'react';
import {
  UserPlus,
  Key,
  LockSimple,
  LockSimpleOpen,
  Trash,
  CheckCircle,
  X,
} from '@phosphor-icons/react';
import { useAuth } from '../auth/authStore';
import { PERMISSIONS_REV, ROLE_PERMISSIONS, resolvePermissions } from '../auth/permissions';
import { ROLES } from '../data/seedData';
import type { AccountPermissionOverrides, UserAccount, UserRole } from '../types/khungban';
import type { NavTab } from './Layout';
import { ActiveUsersPanel } from './ActiveUsersPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog, dialogBtn, dialogCheckbox, dialogInput } from './Dialog';
import { PageHeader } from './PageHeader';

const ASSIGNABLE_ROLES: UserRole[] = [
  'CANH_KHUNG_LEAD',
  'SX_LEAD',
  'PLANNER',
  'SAMPLE_TEAM',
  'MANAGER',
  'ADMIN',
];

const TAB_LABELS: Array<{ id: Exclude<NavTab, 'accounts'>; label: string }> = [
  { id: 'samples', label: 'Đề nghị mẫu' },
  { id: 'dashboard', label: 'Tổng quan' },
  { id: 'inspection', label: 'Kiểm kho khung' },
  { id: 'warehouse', label: 'Kho chứa khung' },
  { id: 'schedule', label: 'Kế hoạch chụp' },
  { id: 'disposal', label: 'Duyệt hủy khung' },
  { id: 'reports', label: 'Báo cáo & Excel' },
  { id: 'api', label: 'Kết nối API' },
];

const PAGE_LABELS: Record<string, string> = { ...Object.fromEntries(TAB_LABELS.map((t) => [t.id, t.label])), accounts: 'Tài khoản' };

type BooleanPermKey = Exclude<keyof AccountPermissionOverrides, 'allowedTabs' | 'canManageAccounts' | 'baseRev'>;

const ACTION_FLAGS: Array<{ key: BooleanPermKey; label: string }> = [
  { key: 'canInspectWarehouse', label: 'Kiểm kho, xác nhận đủ khung' },
  { key: 'canSchedulePrep', label: 'Xếp lịch, xác nhận đã chụp' },
  { key: 'canCreateAdHoc', label: 'Báo khung gấp' },
  { key: 'canEditKhsx', label: 'Sửa kế hoạch sản xuất (dời lịch, đổi artwork, chốt rập, hủy đơn)' },
  { key: 'canCreateDisposal', label: 'Lập đề nghị hủy khung' },
  { key: 'canExecuteDisposal', label: 'Gỡ bản, thu hồi khung nhôm' },
  { key: 'canUploadSample', label: 'Nhập file kế hoạch mẫu' },
  { key: 'canExportSchedule', label: 'Xuất Excel kế hoạch chụp' },
  { key: 'canViewAllNotifications', label: 'Xem thông báo mọi bộ phận' },
];
const APPROVAL_FLAGS: Array<{ key: BooleanPermKey; label: string }> = [
  { key: 'canApproveNgDisposal', label: 'Hủy khung hỏng (NG)' },
  { key: 'canApproveOkDisposal', label: 'Hủy khung còn tốt (OK), xét đặt lại 3 tháng' },
  { key: 'canApproveOvertime', label: 'Tăng ca (50 lên 60 khung/ngày)' },
  { key: 'canConfigSampleCap', label: 'Giới hạn % năng lực cho mẫu' },
];
const PERMISSION_FLAGS = [...ACTION_FLAGS, ...APPROVAL_FLAGS];

/** Một nhóm ô tích quyền trong hộp phân quyền. */
function PermissionGroup({ title, items }: { title: string; items: Array<{ key: string; label: string; checked: boolean; onChange: (checked: boolean) => void }> }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold text-ink-charcoal">{title}</legend>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {items.map((item) => (
          <label key={item.key} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-ink-border py-1.5 text-sm text-ink-charcoal">
            <input type="checkbox" checked={item.checked} onChange={(e) => item.onChange(e.target.checked)} className={dialogCheckbox} />
            {item.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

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
  const [showResetPwd, setShowResetPwd] = useState(false);
  const closeResetPassword = () => {
    setResetPwdTarget(null);
    setResetPwdValue('');
    setShowResetPwd(false);
  };

  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const openPermissionEditor = (acc: UserAccount) => {
    setFeedback(null);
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
    closeResetPassword();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <PageHeader icon="accounts" title="Tài khoản">
        <button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-ink-accent px-4 py-2 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-ink-accent-hover"
        >
          <UserPlus size={17} weight="bold" aria-hidden="true" />
          Tạo tài khoản nhân viên
        </button>
      </PageHeader>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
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
            <h2 className="text-lg font-semibold text-ink-charcoal">Tạo tài khoản theo mã nhân viên</h2>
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
              <label htmlFor="acc-username" className="mb-1 block text-xs font-medium text-slate-700">
                Mã nhân viên *
              </label>
              <input
                id="acc-username"
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="vd: NV001, 9014..."
                className="h-9 w-full rounded-lg border border-ink-border px-3 tabular-nums text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-password" className="mb-1 block text-xs font-medium text-slate-700">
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
                className="h-9 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-role" className="mb-1 block text-xs font-medium text-slate-700">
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
                className="h-9 w-full rounded-lg border border-ink-border bg-white px-3 text-sm"
              >
                {ASSIGNABLE_ROLES.map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {ROLES[roleKey].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="acc-display" className="mb-1 block text-xs font-medium text-slate-700">
                Chức danh hiển thị *
              </label>
              <input
                id="acc-display"
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="vd: Tổ trưởng SX (Line 1)"
                className="h-9 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="acc-dept" className="mb-1 block text-xs font-medium text-slate-700">
                Bộ phận
              </label>
              <input
                id="acc-dept"
                type="text"
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
                placeholder="vd: Xưởng in lụa"
                className="h-9 w-full rounded-lg border border-ink-border px-3 text-sm"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-ink-accent px-4 text-sm font-semibold text-white hover:bg-ink-accent-hover"
              >
                <CheckCircle size={16} weight="bold" aria-hidden="true" />
                Lưu tài khoản
              </button>
            </div>
          </form>
        </section>
      )}

      <ActiveUsersPanel tabLabels={PAGE_LABELS} />

      {/* Accounts Summary Strip */}
      <section className="grid grid-cols-2 divide-x divide-y divide-ink-border rounded-lg border border-ink-border bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="border-t-2 border-t-ink-accent p-4">
          <div className="text-xs font-medium text-ink-muted">Tổng tài khoản</div>
          <div className="mt-1 text-3xl font-semibold text-ink-charcoal tabular-nums">{accounts.length}</div>
        </div>
        <div className="border-t-2 border-t-emerald-600 p-4">
          <div className="text-xs font-medium text-ink-muted">Được đăng nhập</div>
          <div className="mt-1 text-3xl font-semibold text-emerald-800 tabular-nums">
            {accounts.filter((a) => a.active).length}
          </div>
        </div>
        <div className="border-t-2 border-t-amber-500 p-4">
          <div className="text-xs font-medium text-ink-muted">Phân quyền tùy chỉnh</div>
          <div className="mt-1 text-3xl font-semibold text-amber-900 tabular-nums">
            {accounts.filter((a) => Boolean(a.customPermissions)).length}
          </div>
        </div>
        <div className="border-t-2 border-t-zinc-800 p-4">
          <div className="text-xs font-medium text-ink-muted">Đã tạm khóa</div>
          <div className="mt-1 text-3xl font-semibold text-red-700 tabular-nums">
            {accounts.filter((a) => !a.active).length}
          </div>
        </div>
      </section>

      {/* Accounts Table */}
      <section className="rounded-lg border border-ink-border bg-white overflow-hidden">
        <div className="border-b border-ink-border px-4 py-3">
          <h2 className="text-lg font-semibold text-ink-charcoal">
            Danh sách tài khoản các bộ phận ({accounts.length})
          </h2>
        </div>

        {/* Mobile Stacked Cards (< md) */}
        <div className="divide-y divide-ink-border md:hidden">
          {accounts.map((acc) => {
            const eff = resolvePermissions(acc.role, acc.customPermissions);
            const isSelf = currentUser?.id === acc.id;
            return (
              <div key={acc.id} className={`space-y-2.5 p-3.5 ${!acc.active ? 'bg-slate-50 opacity-75' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums text-sm font-semibold text-ink-charcoal">{acc.username}</span>
                      {acc.isRootAdmin && (
                        <span className="rounded-lg bg-ink-accent px-1.5 py-0.5 text-xs font-medium text-white">
                          Cấp cao nhất
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-ink-charcoal">{acc.displayName}</div>
                    <div className="text-xs text-ink-muted">
                      {acc.department} · {ROLES[acc.role].shortLabel} ({eff.allowedTabs.length} màn hình)
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-medium ${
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
                    className="rounded-lg border border-ink-accent bg-ink-accent-soft px-2.5 py-1.5 text-xs font-medium text-ink-accent"
                  >
                    Phân quyền
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedback(null);
                      setResetPwdTarget(acc);
                      setResetPwdValue('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-ink-border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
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
          <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-medium text-slate-700">
                <th className="px-4 py-3 whitespace-nowrap">Mã nhân viên</th>
                <th className="min-w-[200px] px-4 py-3">Chức danh &amp; Bộ phận</th>
                <th className="px-4 py-3 whitespace-nowrap">Nhóm quyền</th>
                <th className="px-4 py-3 whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 whitespace-nowrap">Đăng nhập gần nhất</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-border">
              {accounts.map((acc) => {
                const eff = resolvePermissions(acc.role, acc.customPermissions);
                const isSelf = currentUser?.id === acc.id;
                return (
                  <tr key={acc.id} className={!acc.active ? 'bg-slate-50 opacity-75' : 'hover:bg-ink-paper/50'}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums font-semibold text-ink-charcoal">{acc.username}</span>
                        {acc.isRootAdmin && (
                          <span className="rounded-lg bg-ink-accent px-1.5 py-0.5 text-xs font-medium text-white">
                            Cấp cao nhất
                          </span>
                        )}
                        {isSelf && !acc.isRootAdmin && (
                          <span className="rounded-lg bg-ink-accent-soft px-1.5 py-0.5 text-xs font-medium text-ink-accent">
                            Đang dùng
                          </span>
                        )}
                      </div>
                      <div className="tabular-nums text-xs text-ink-muted">Tạo: {acc.createdAt}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink-charcoal">{acc.displayName}</div>
                      <div className="text-xs text-ink-muted">{acc.department}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink-accent">{ROLES[acc.role].shortLabel}</div>
                      <div className="text-xs text-ink-muted">
                        {eff.allowedTabs.length} màn hình
                        {acc.customPermissions ? ' · Tùy chỉnh riêng' : ' · Mặc định bộ phận'}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-lg px-2 py-0.5 text-xs font-medium ${
                          acc.active
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {acc.active ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs text-ink-muted whitespace-nowrap">
                      {acc.lastLoginAt || 'Chưa đăng nhập'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPermissionEditor(acc)}
                          className="rounded-lg border border-ink-accent bg-ink-accent-soft px-2.5 py-1.5 text-xs font-medium text-ink-accent hover:bg-ink-accent hover:text-white transition-colors"
                        >
                          Phân quyền
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFeedback(null);
                            setResetPwdTarget(acc);
                            setResetPwdValue('');
                          }}
                          title="Đặt lại mật khẩu"
                          className="inline-flex items-center gap-1 rounded-lg border border-ink-border bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-ink-well"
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

      {editingAccount && (
        <Dialog
          width="lg"
          title="Phân quyền tài khoản"
          subtitle={<>Tài khoản <strong className="font-semibold text-ink-charcoal">{editingAccount.username}</strong></>}
          onClose={() => setEditingAccount(null)}
          footer={
            <>
              {editRole !== 'ADMIN' && (
                <button type="button" onClick={() => applyRolePresetToEditor(editRole)} className={`${dialogBtn.secondary} w-full sm:mr-auto sm:w-auto`}>
                  Về mặc định của nhóm
                </button>
              )}
              <button type="button" onClick={() => setEditingAccount(null)} className={dialogBtn.secondary}>Hủy</button>
              <button type="button" onClick={handleSavePermissions} className={`${dialogBtn.primary} flex-1 sm:flex-none`}>Lưu phân quyền</button>
            </>
          }
        >
          <div className="space-y-6 px-4 pb-6 sm:px-5">
            {feedback?.type === 'error' && <p role="alert" className="text-sm text-red-800">{feedback.text}</p>}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                <span className="block">Tên hiển thị</span>
                <input type="text" value={editDisplayName} onChange={(e) => setEditDisplayName(e.target.value)} className={dialogInput} />
              </label>
              <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                <span className="block">Bộ phận</span>
                <input type="text" value={editDepartment} onChange={(e) => setEditDepartment(e.target.value)} className={dialogInput} />
              </label>
              <label className="space-y-1.5 text-sm font-medium text-ink-charcoal">
                <span className="block">Nhóm quyền</span>
                <select value={editRole} disabled={editingAccount.isRootAdmin} onChange={(e) => applyRolePresetToEditor(e.target.value as UserRole)} className={dialogInput}>
                  {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{ROLES[r].label}</option>)}
                </select>
              </label>
            </div>
            {editRole === 'ADMIN' ? (
              <p className="text-sm text-ink-muted">
                {editingAccount.isRootAdmin ? 'Tài khoản Admin gốc luôn có toàn quyền.' : 'Nhóm Admin có toàn quyền, không cần chọn từng quyền.'}
              </p>
            ) : (
              <>
                <PermissionGroup
                  title="Được mở màn hình"
                  items={TAB_LABELS.filter((tab) => tab.id !== 'samples' || editRole === 'SAMPLE_TEAM').map((tab) => ({
                    key: tab.id, label: tab.label, checked: editTabs.includes(tab.id),
                    onChange: (on) => setEditTabs((prev) => (on ? Array.from(new Set([...prev, tab.id])) : prev.filter((id) => id !== tab.id))),
                  }))}
                />
                {([['Được làm', ACTION_FLAGS], ['Được duyệt', APPROVAL_FLAGS]] as const).map(([title, flags]) => (
                  <PermissionGroup
                    key={title}
                    title={title}
                    items={flags.map((flag) => ({
                      ...flag, checked: Boolean(editFlags[flag.key]),
                      onChange: (on) => setEditFlags((prev) => ({ ...prev, [flag.key]: on })),
                    }))}
                  />
                ))}
              </>
            )}
          </div>
        </Dialog>
      )}

      {resetPwdTarget && (
        <Dialog
          width="sm"
          title="Đặt lại mật khẩu"
          subtitle={<>Tài khoản <strong className="font-semibold text-ink-charcoal">{resetPwdTarget.username}</strong></>}
          onClose={closeResetPassword}
          footer={
            <>
              <button type="button" onClick={closeResetPassword} className={dialogBtn.secondary}>Hủy</button>
              <button type="submit" form="reset-pwd-form" className={dialogBtn.primary}>Đổi mật khẩu</button>
            </>
          }
        >
          <form id="reset-pwd-form" onSubmit={handleResetPasswordSubmit} className="space-y-1.5 px-4 pb-5 sm:px-5">
            {feedback?.type === 'error' && <p role="alert" className="text-sm text-red-800">{feedback.text}</p>}
            <label htmlFor="reset-pwd-input" className="block text-sm font-medium text-ink-charcoal">Mật khẩu mới</label>
            <div className="flex gap-2">
              <input
                id="reset-pwd-input"
                type={showResetPwd ? 'text' : 'password'}
                autoComplete="new-password"
                aria-describedby="reset-pwd-hint"
                required
                minLength={4}
                value={resetPwdValue}
                onChange={(e) => setResetPwdValue(e.target.value)}
                className={dialogInput}
              />
              <button type="button" aria-pressed={showResetPwd} onClick={() => setShowResetPwd((v) => !v)} className={dialogBtn.secondary}>
                {showResetPwd ? 'Ẩn' : 'Hiện'}
              </button>
            </div>
            <p id="reset-pwd-hint" className="text-xs text-ink-muted">Ít nhất 4 ký tự.</p>
          </form>
        </Dialog>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Xóa tài khoản ${deleteTarget.username}?` : 'Xóa tài khoản?'}
        description="Người này không đăng nhập được nữa. Dữ liệu và nhật ký cũ vẫn giữ nguyên."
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
