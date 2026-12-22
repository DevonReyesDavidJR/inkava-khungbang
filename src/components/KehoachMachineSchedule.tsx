import { formatVnDateFull } from '../data/seedData';
import { getKehoachAssignedTechnologies, getPlannedKehoachFrameLists, type KehoachScheduledAssignment } from '../services/kehoachApi';

export function KehoachMachineSchedule({ assignments, search, from, to, lastSyncAt, stale, onOpen }: {
  assignments: KehoachScheduledAssignment[];
  search: string;
  from: string | null;
  to: string | null;
  lastSyncAt: string | null;
  stale: boolean;
  onOpen: (ref: string) => void;
}) {
  const query = search.trim().toLocaleLowerCase('vi-VN');
  const rows = query ? assignments.filter((assignment) =>
    [assignment.ref, assignment.customer, assignment.season, assignment.machine, assignment.technologyLabel, assignment.frameCode]
      .some((value) => value?.toLocaleLowerCase('vi-VN').includes(query))) : assignments;
  const refs = new Set(rows.map((row) => row.ref.toUpperCase())).size;
  const requirements = getPlannedKehoachFrameLists(null, getKehoachAssignedTechnologies(rows));
  const sections = [
    { title: 'Đã chốt', rows: rows.filter((row) => row.chot) },
    { title: 'Chưa chốt (dự kiến)', rows: rows.filter((row) => !row.chot) },
  ];
  const columns = ['Mã hàng', 'Khách hàng', 'Mùa', 'Ngày lên máy', 'Máy', 'Công nghệ', 'Mã khung'];

  return (
    <details open={Boolean(query)} className="rounded-xl border border-ink-border bg-white">
      <summary className="cursor-pointer rounded-xl bg-ink-paper px-4 py-3 text-sm font-semibold text-ink-charcoal">
        Lịch máy từ API Kế hoạch{lastSyncAt && ` · ${refs} mã hàng`}
      </summary>
      <div className="space-y-2 px-4 py-3">
        {from && to && <p className="text-xs text-ink-muted">{formatVnDateFull(from)} đến {formatVnDateFull(to)} · Đồng bộ {lastSyncAt}</p>}
        {stale && <p role="status" className="text-xs text-amber-900">API chưa cập nhật được. Lịch dưới đây lấy từ lần đồng bộ gần nhất.</p>}
        {requirements.length > 0 && (
          <ul aria-label="Nhu cầu chụp theo mã hàng và công nghệ" className="grid max-h-36 gap-1.5 overflow-auto sm:grid-cols-2">
            {requirements.map((item) => (
              <li key={`${item.ref}:${item.technology}`} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-ink-well px-2.5 py-1.5 text-xs">
                <button type="button" onClick={() => onOpen(item.ref)} className="tap-target font-semibold text-ink-cobalt hover:underline">{item.ref} · {item.label}</button>
                <span className="font-medium text-ink-charcoal">{item.framesToShoot !== null ? `${item.framesToShoot} khung cần chụp` : 'Cần đối chiếu số khung'}</span>
              </li>
            ))}
          </ul>
        )}
        {!rows.length ? (
          <p className="text-xs text-ink-muted">{lastSyncAt ? 'Không tìm thấy lệnh đã xếp theo bộ lọc hiện tại.' : 'Chưa có lịch máy đồng bộ từ API.'}</p>
        ) : sections.map((section) => (
          <section key={section.title} className="space-y-1.5">
          <h3 className="text-xs font-semibold text-ink-charcoal">{section.title} · {new Set(section.rows.map((row) => row.ref.toUpperCase())).size} mã hàng</h3>
          {section.rows.length > 0 && <div role="region" aria-label={`Lịch máy Kế hoạch, ${section.title}`} tabIndex={0} className="max-h-80 overflow-auto rounded-lg border border-ink-border">
            <table className="w-full min-w-max text-left text-xs text-ink-charcoal">
              <thead className="sticky top-0 z-10 border-b border-ink-border bg-ink-paper">
                <tr>{columns.map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-ink-border">
                {section.rows.map((row) => (
                  <tr key={JSON.stringify([row.ref, row.season, row.day, row.machine, row.technology, row.frameCode])} className="even:bg-ink-paper/60">
                    <th scope="row" className="px-3 py-2 text-left tabular-nums">
                      <button type="button" onClick={() => onOpen(row.ref)} className="tap-target font-semibold text-ink-cobalt underline underline-offset-2">{row.ref}</button>
                    </th>
                    <td className="px-3 py-2">{row.customer || '—'}</td>
                    <td className="px-3 py-2">{row.season || '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{formatVnDateFull(row.day)}</td>
                    <td className="px-3 py-2 font-semibold">{row.machine || 'Chưa có máy'}</td>
                    <td className="px-3 py-2">{row.technologyLabel || 'Chưa có công nghệ'}</td>
                    <td className="px-3 py-2 tabular-nums">{row.frameCode || 'Chưa có mã khung'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
          </section>
        ))}
      </div>
    </details>
  );
}
