import { isServerApiMode, serverApiRequest } from './serverSync';
import { getStoredApiKey } from './apiKeyStore';

export interface SharePointSampleRowPayload {
  requestId: string;
  styleCode: string;
  customer: string;
  machine: string;
  framesCount: number;
  neededDate: string;
  urgent: boolean;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface SharePointAppendResult {
  ok: boolean;
  mode: 'WEBHOOK' | 'GRAPH' | 'QUEUED_NO_WEBHOOK' | 'ERROR';
  message: string;
}

const WEBHOOK_STORAGE_KEY = 'ink_p2_sp_sample_webhook_v1';

export function loadSharePointWebhookUrl(): string {
  try {
    return (localStorage.getItem(WEBHOOK_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function persistSharePointWebhookUrl(url: string): void {
  try {
    if (url.trim()) localStorage.setItem(WEBHOOK_STORAGE_KEY, url.trim());
    else localStorage.removeItem(WEBHOOK_STORAGE_KEY);
  } catch {
    // ignore quota errors
  }
}

export async function appendSampleRowToSharePoint(
  payload: SharePointSampleRowPayload,
  configuredWebhookUrl?: string
): Promise<SharePointAppendResult> {
  const webhookUrl = (configuredWebhookUrl ?? loadSharePointWebhookUrl()).trim();
  const sampleKey = getStoredApiKey('phat-trien-mau');

  // 1. Prefer backend proxy (supports Power Automate Webhook AND Microsoft Graph API without CORS issues)
  if (isServerApiMode()) {
    const res = await serverApiRequest<{
      mode: SharePointAppendResult['mode'];
      message: string;
    }>('/sharepoint/append-sample-row', {
      method: 'POST',
      body: {
        row: payload,
        webhookUrl: webhookUrl || undefined,
        apiKey: sampleKey?.key || undefined,
      },
    });
    if (res.ok && res.data) {
      return {
        ok: res.data.mode === 'WEBHOOK' || res.data.mode === 'GRAPH',
        mode: res.data.mode,
        message: res.data.message,
      };
    }
    return {
      ok: false,
      mode: 'ERROR',
      message: res.error || 'Không kết nối được server để ghi dòng sang SharePoint Excel.',
    };
  }

  // 2. Direct browser fallback when running without backend server
  if (!webhookUrl) {
    return {
      ok: false,
      mode: 'QUEUED_NO_WEBHOOK',
      message: 'Chưa cấu hình link Webhook ghi dòng Excel SharePoint (Admin → Kết nối API).',
    };
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sampleKey?.key) {
      if (sampleKey.headerMode === 'Authorization-Bearer') {
        headers['Authorization'] = `Bearer ${sampleKey.key}`;
      } else {
        headers['X-API-Key'] = sampleKey.key;
      }
    }
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      return {
        ok: false,
        mode: 'ERROR',
        message: `Webhook SharePoint trả về HTTP ${resp.status}.`,
      };
    }
    return {
      ok: true,
      mode: 'WEBHOOK',
      message: 'Đã tự động thêm dòng vào file Excel SharePoint.',
    };
  } catch {
    return {
      ok: false,
      mode: 'ERROR',
      message: 'Không gọi trực tiếp được Webhook SharePoint (kiểm tra CORS hoặc chạy qua server công ty).',
    };
  }
}
