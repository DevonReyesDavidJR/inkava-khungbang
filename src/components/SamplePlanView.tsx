import React, { useRef, useState } from 'react';
import {
  FileXls,
  UploadSimple,
  DownloadSimple,
  CheckCircle,
  WarningOctagon,
  SlidersHorizontal,
  ArrowsClockwise,
} from '@phosphor-icons/react';
import { useKhungBan } from '../store/useKhungBanStore';
import { getPermissions } from '../auth/permissions';
import { getDataSourceInfo } from '../services/dataAdapter';
import {
  downloadSampleTemplateExcel,
  INKAVA_MAU_COLUMNS,
  parseSampleExcelFile,
  REQUIRED_SAMPLE_COLUMNS,
  SampleValidationError,
} from '../utils/excelUtils';

export const SamplePlanView: React.FC = () => {
  const { currentRole, requests, settings, updateSettings, importSampleRows } = useKhungBan();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errors, setErrors] = useState<SampleValidationError[]>([]);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const perms = getPermissions(currentRole);
  const dataSource = getDataSourceInfo();
  const sampleRequests = requests.filter((r) => r.type === 'MAU');
  const canUpload = perms.canUploadSample;
  const canConfigCap = perms.canConfigSampleCap;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors([]);
    setSuccessMsg(null);
    setIsUploading(true);
    // Yield a paint frame so the loading state renders before parsing
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    try {
      const result = await parseSampleExcelFile(file);
      if (!result.valid) {
        setErrors(result.errors);
      } else {
        const count = importSampleRows(result.rows);
        const totalFrames = result.rows.reduce((s, r) => s + r.soMau, 0);
        if (result.meta?.format === 'INKAVA_MAU') {
          const skipInfo = result.meta.usedHistoricalPreview
            ? `File lịch sử (${result.meta.totalRows} dòng đều đã đánh dấu hoàn thành X) - đã tự động nạp thử ${count} mã gần nhất (${totalFrames} khung) giữ nguyên thông số Film/Lụa/Tiêu chuẩn.`
            : `Đã đọc trực tiếp sheet "${result.meta.sheetName}" (bỏ qua ${result.meta.skippedCompleted} dòng đã hoàn thành X) -> nạp ${count} mã mẫu đang chờ (${totalFrames} khung) kèm thông số Film/Lụa/Tiêu chuẩn.`;
          setSuccessMsg(skipInfo);
        } else {
          setSuccessMsg(
            `Đã tải lên thành công ${count} dòng kế hoạch mẫu (${totalFrames} khung) với nhãn "Mẫu · ƯT2", dùng chung năng lực ${settings.defaultDailyCapacity} khung/ngày.`
          );
        }
      }
    } catch {
      setErrors([{ row: 1, column: 'File', message: 'Không đọc được định dạng file Excel (.xlsx/.xls).' }]);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-charcoal">
            Kế hoạch mẫu (SharePoint & Excel)
          </h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Hàng Mẫu là <strong>Ưu tiên 2</strong> (xử lý sau Sản xuất, bắt buộc có ngày cần). Khi kết nối API sẽ tự động đồng bộ từ file SharePoint Phòng Mẫu.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadSampleTemplateExcel}
          className="inline-flex items-center gap-2 rounded-[2px] border border-ink-border bg-white px-3.5 py-2 text-sm font-semibold text-ink-charcoal transition-colors hover:bg-ink-well"
        >
          <DownloadSimple size={18} weight="bold" aria-hidden="true" />
          Tải file Excel mẫu chuẩn
        </button>
      </div>

      {/* SharePoint Auto-Sync Readiness Banner */}
      <div className="flex flex-col gap-2 rounded-[2px] border border-ink-border bg-ink-cobalt-soft/50 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2 text-ink-charcoal">
          <ArrowsClockwise size={18} weight="bold" className="mt-0.5 shrink-0 text-ink-cobalt" aria-hidden="true" />
          <span>
            <strong>Đồng bộ tự động SharePoint Phòng Mẫu:</strong>{' '}
            {dataSource.mode === 'api'
              ? `Đang kết nối tự động qua ${dataSource.apiBaseUrl}/samples/sharepoint-sync (chu kỳ ${dataSource.syncIntervalSec}s).`
              : 'Đã chuẩn bị sẵn cổng API (/samples/sharepoint-sync). Hiện dùng tải Excel tạm trong giai đoạn chạy thử.'}
          </span>
        </div>
        <span className="shrink-0 rounded-[2px] border border-ink-border bg-white px-2.5 py-1 font-mono text-[11px] font-bold text-ink-cobalt">
          {dataSource.mode === 'api' ? 'SYNC: ONLINE' : 'CHỜ NỐI API SHAREPOINT'}
        </span>
      </div>

      {/* Upload & Config Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-[2px] border border-ink-border bg-white p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <FileXls size={22} weight="fill" className="shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-ink-charcoal">Tải lên file Excel kế hoạch mẫu (.xlsx)</h2>
              <p className="text-xs text-ink-muted">
                Hệ thống kiểm tra định dạng từng dòng và cột trước khi nhận; từ chối nếu có dòng lỗi.
              </p>
            </div>
          </div>

          <div className="rounded-[2px] border border-ink-border bg-ink-paper p-3 space-y-2">
            <div>
              <div className="text-xs font-semibold text-zinc-700 mb-1.5">
                Hỗ trợ trực tiếp file SharePoint Phòng Mẫu (sheet <span className="font-mono">MẪU</span>):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {INKAVA_MAU_COLUMNS.map((c) => (
                  <span key={c} className="rounded-[2px] bg-ink-cobalt-soft border border-blue-200 px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-cobalt">
                    {c}
                  </span>
                ))}
              </div>
            </div>
            <div className="pt-1 border-t border-ink-border/60">
              <div className="text-[11px] font-medium text-ink-muted mb-1">
                Hoặc file mẫu đơn giản 8 cột:
              </div>
              <div className="flex flex-wrap gap-1">
                {REQUIRED_SAMPLE_COLUMNS.map((c) => (
                  <span key={c} className="rounded-[2px] bg-white border border-ink-border px-1.5 py-0.5 font-mono text-[11px] text-zinc-700">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              aria-label="Chọn file Excel kế hoạch mẫu"
              className="hidden"
            />
            <button
              type="button"
              disabled={!canUpload || isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-[2px] bg-ink-cobalt px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-ink-cobalt-hover disabled:opacity-45"
            >
              <UploadSimple size={18} weight="bold" aria-hidden="true" />
              {isUploading ? 'Đang đọc file Excel...' : 'Chọn file Excel từ máy'}
            </button>
          </div>

          {successMsg && (
            <div role="status" className="flex items-start gap-2 rounded-[2px] border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
              <CheckCircle size={18} weight="fill" className="shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {errors.length > 0 && (
            <div role="alert" className="rounded-[2px] border border-red-300 bg-red-50 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-red-900">
                <WarningOctagon size={18} weight="fill" className="text-red-700" aria-hidden="true" />
                Từ chối upload - Phát hiện {errors.length} lỗi định dạng:
              </div>
              <ul className="space-y-1 text-xs text-red-800">
                {errors.map((err, i) => (
                  <li key={i} className="font-mono">
                    • Dòng <strong>{err.row}</strong> | Cột <strong>[{err.column}]</strong>: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Sample Capacity Cap Config */}
        <section className="rounded-[2px] border border-ink-border bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-charcoal">
            <SlidersHorizontal size={18} className="text-ink-cobalt" aria-hidden="true" />
            Giới hạn năng lực cho mẫu
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Hàng sản xuất ưu tiên trước mẫu. Chỉnh tỷ lệ năng lực tối đa dành cho mẫu mỗi ngày theo mức xưởng chốt.
          </p>
          <div className="rounded-[2px] border border-ink-border bg-ink-paper p-3 space-y-2">
            <label htmlFor="sample-cap-range" className="flex items-center justify-between text-xs font-semibold text-zinc-700">
              <span>Giới hạn năng lực mẫu / ngày</span>
              <span className="font-mono text-sm font-bold text-amber-900 tabular-nums">
                {settings.sampleMaxPercent}% ({Math.floor((settings.defaultDailyCapacity * settings.sampleMaxPercent) / 100)} khung)
              </span>
            </label>
            <input
              id="sample-cap-range"
              type="range"
              min={10}
              max={40}
              step={5}
              disabled={!canConfigCap}
              value={settings.sampleMaxPercent}
              onChange={(e) => updateSettings({ sampleMaxPercent: Number(e.target.value) })}
              className="w-full accent-amber-700 disabled:opacity-45"
            />
            {!canConfigCap && (
              <div className="text-[11px] text-ink-muted">
                Chỉ Kế hoạch hoặc Quản lý xưởng được thay đổi giới hạn mẫu.
              </div>
            )}
            <div className="flex justify-between font-mono text-[11px] text-ink-muted">
              <span>10% (5 khung)</span>
              <span>20% (10 khung)</span>
              <span>40% (20 khung)</span>
            </div>
          </div>
        </section>
      </div>

      {/* Current Sample Requests List */}
      <section className="overflow-hidden rounded-[2px] border border-ink-border bg-white">
        <div className="border-b border-ink-border px-4 py-3">
          <h2 className="text-sm font-bold text-ink-charcoal">
            Danh sách nhu cầu mẫu đang theo dõi ({sampleRequests.length} dòng, {sampleRequests.reduce((s, r) => s + r.framesCount, 0)} khung)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink-border bg-ink-paper text-xs font-semibold text-zinc-700">
                <th className="px-4 py-3 whitespace-nowrap">Mã mẫu</th>
                <th className="px-4 py-3 whitespace-nowrap">Khách hàng</th>
                <th className="px-4 py-3">Hình in & group size</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Số khung</th>
                <th className="px-4 py-3 whitespace-nowrap">Ngày cần mẫu</th>
                <th className="px-4 py-3 whitespace-nowrap">Lịch canh dự kiến</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/80">
              {sampleRequests.map((r) => (
                <tr key={r.id} className="hover:bg-ink-paper/50">
                  <td className="px-4 py-3.5 align-middle font-mono text-sm font-bold text-ink-charcoal whitespace-nowrap">
                    <span className="mr-2 rounded-[2px] bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-950">
                      Mẫu
                    </span>
                    {r.styleCode}
                  </td>
                  <td className="px-4 py-3.5 align-middle text-[13px] text-zinc-800 whitespace-nowrap">{r.customer}</td>
                  <td className="px-4 py-3.5 align-middle text-[13px] text-ink-muted">
                    <strong className="text-ink-charcoal">{r.artworkCode}</strong> - {r.groupSize}
                  </td>
                  <td className="px-4 py-3.5 text-right align-middle font-mono text-base font-bold text-amber-900 tabular-nums whitespace-nowrap">
                    {r.framesCount}
                  </td>
                  <td className="px-4 py-3.5 align-middle font-mono text-[13px] text-zinc-800 whitespace-nowrap">{r.neededDate}</td>
                  <td className="px-4 py-3.5 align-middle font-mono text-[13px] text-zinc-800 whitespace-nowrap">
                    {r.plannedDate ? `${r.plannedDate} (${r.plannedShift === 'CA_1' ? 'Ca 1' : 'Ca 2'})` : 'Chờ xếp'}
                  </td>
                  <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-[2px] px-2.5 py-1 text-xs font-bold whitespace-nowrap ${
                        r.status === 'DA_XONG'
                          ? 'bg-emerald-100 text-emerald-900'
                          : r.status === 'DA_XEP'
                            ? 'bg-ink-cobalt-soft text-ink-cobalt'
                            : 'bg-ink-well text-zinc-800'
                      }`}
                    >
                      {r.status === 'DA_XONG' ? 'Đã xong' : r.status === 'DA_XEP' ? 'Đã xếp' : 'Chờ xếp'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
