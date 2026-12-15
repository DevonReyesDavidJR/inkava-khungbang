// Public SharePoint folder reader (server-side, no Microsoft login needed for "Anyone with the link" shares).
// Used by the production API server and by the Vite dev server.

const ALLOWED_HOST = /^[a-z0-9-]+\.sharepoint\.com$/i;
const USER_AGENT = 'Mozilla/5.0 (compatible; InkavaScreenOps/1.0)';
const MAX_DOWNLOAD_BYTES = 30 * 1024 * 1024;
const MAX_WALK_DEPTH = 3;
const MAX_WALK_ITEMS = 400;
const MAX_REQUEST_BYTES = 8192;
const SHAREPOINT_TIMEOUT_MS = 55_000;
const GUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const SOURCES = new Map([
  ['phat-trien-mau', 'ĐỀ NGHỊ KHUNG BẢNG MẪU'],
  ['phong-bang', 'KE_HOACH_CHUP_BANG_CHINH_SUA'],
]);

export class SharePointError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'SharePointError';
    this.status = status;
  }
}

function stripDiacritics(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase();
}

export function assertSharePointUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw || '').trim());
  } catch {
    throw new SharePointError('Link SharePoint không hợp lệ.', 400);
  }
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || !ALLOWED_HOST.test(parsed.hostname)) {
    throw new SharePointError('Chỉ chấp nhận link https://...sharepoint.com.', 400);
  }
  return parsed;
}

function cookieHeader(jar) {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function absorbCookies(res, jar) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const pair = raw.split(';')[0];
    const idx = pair.indexOf('=');
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}

async function requestWithJar(startUrl, jar, init = {}) {
  let current = assertSharePointUrl(startUrl);
  const origin = current.origin;
  for (let hop = 0; hop < 8; hop += 1) {
    const res = await fetch(current, {
      ...init,
      redirect: 'manual',
      headers: { ...(init.headers || {}), 'user-agent': USER_AGENT, cookie: cookieHeader(jar.cookies) },
      signal: jar.signal,
    });
    absorbCookies(res, jar.cookies);
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, current);
      await res.body?.cancel();
      if (next.origin !== origin || next.username || next.password) {
        throw new SharePointError(
          'Link đang yêu cầu đăng nhập Microsoft. Hãy chia sẻ công khai (Anyone with the link) rồi thử lại.',
          403
        );
      }
      if (init.method && init.method !== 'GET') {
        throw new SharePointError('SharePoint chuyển hướng bất thường khi đọc danh sách file.');
      }
      current = next;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new SharePointError('SharePoint chuyển hướng quá nhiều lần.');
}

function parsePageContext(html) {
  const match = html.match(/var _spPageContextInfo\s*=\s*(\{[\s\S]*?\});/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

async function openShare(shareUrl, signal) {
  const parsed = assertSharePointUrl(shareUrl);
  const jar = { cookies: new Map(), signal };
  const isFolderLink = /^\/:f:\//i.test(parsed.pathname) ||
    (/\/Forms\/[^/]+\.aspx$/i.test(parsed.pathname) && parsed.searchParams.has('id'));

  if (!isFolderLink) {
    // Single-file share link: ask SharePoint for the raw file
    const dl = new URL(parsed.href);
    dl.searchParams.set('download', '1');
    return { kind: 'file', jar, downloadUrl: dl.href };
  }

  const { res, finalUrl } = await requestWithJar(parsed.href, jar);
  if (!res.ok) {
    await res.body?.cancel();
    const status = res.status === 401 || res.status === 403 ? 403 : res.status === 404 ? 404 : 502;
    throw new SharePointError(`SharePoint trả về HTTP ${res.status} khi mở thư mục.`, status);
  }
  const html = await res.text();
  const ctx = parsePageContext(html);
  const listId = String(ctx?.listId ?? '').replace(/^\{|\}$/g, '');
  if (!GUID.test(listId) || !ctx?.webAbsoluteUrl || !ctx.formDigestValue) {
    throw new SharePointError('Không đọc được cấu trúc thư mục SharePoint (link có thể chưa công khai).', 403);
  }
  const webUrl = assertSharePointUrl(ctx.webAbsoluteUrl);
  if (webUrl.origin !== parsed.origin || webUrl.search || webUrl.hash) {
    throw new SharePointError('Địa chỉ site SharePoint trong trang thư mục không hợp lệ.');
  }
  const rootFolder = finalUrl.searchParams.get('id') ?? parsed.searchParams.get('id');
  if (!rootFolder?.startsWith('/') || rootFolder.startsWith('//')) {
    throw new SharePointError('Link thư mục SharePoint thiếu tham số thư mục gốc.', 400);
  }
  return { kind: 'folder', jar, webUrl: webUrl.href.replace(/\/$/, ''), listId, digest: ctx.formDigestValue, rootFolder };
}

async function listFolder(share, folderPath, paging) {
  const apiUrl = new URL(`${share.webUrl}/_api/web/lists(guid'${share.listId}')/RenderListDataAsStream`);
  apiUrl.searchParams.set('RootFolder', folderPath);
  const parameters = {
    RenderOptions: 2,
    FolderServerRelativeUrl: folderPath,
    ViewXml: '<View><ViewFields><FieldRef Name="FileLeafRef"/><FieldRef Name="FileRef"/><FieldRef Name="FSObjType"/><FieldRef Name="UniqueId"/><FieldRef Name="File_x0020_Size"/></ViewFields><RowLimit Paged="TRUE">100</RowLimit></View>',
  };
  if (paging) parameters.Paging = paging;
  const { res } = await requestWithJar(apiUrl, share.jar, {
    method: 'POST',
    headers: {
      Accept: 'application/json;odata=nometadata',
      'Content-Type': 'application/json;odata=verbose',
      'X-RequestDigest': share.digest,
    },
    body: JSON.stringify({ parameters }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new SharePointError(`SharePoint từ chối đọc danh sách file (HTTP ${res.status}).`, 502);
  }
  const json = await res.json();
  const data = json?.ListData ?? json;
  if (!Array.isArray(data?.Row)) throw new SharePointError('SharePoint trả về danh sách file không hợp lệ.');
  return { rows: data.Row, next: typeof data.NextHref === 'string' ? data.NextHref.replace(/^\?/, '') : '' };
}

async function findSourceFile(share, source) {
  let folders = [share.rootFolder];
  const visited = new Set(folders);
  let seen = 0;
  for (let depth = 0; depth <= MAX_WALK_DEPTH && folders.length; depth += 1) {
    const files = [];
    const subfolders = [];
    for (const folder of folders) {
      let paging = '';
      do {
        const { rows, next } = await listFolder(share, folder, paging);
        seen += Math.max(rows.length, 1);
        if (seen > MAX_WALK_ITEMS || (next && next === paging)) {
          throw new SharePointError('Thư mục SharePoint có quá nhiều mục. Hãy dùng link thư mục con hoặc link trực tiếp tới file.', 422);
        }
        for (const row of rows) {
          if (String(row.FSObjType) === '1') {
            if (row.FileRef && !visited.has(row.FileRef)) {
              visited.add(row.FileRef);
              subfolders.push(row.FileRef);
            }
          } else {
            files.push({
              name: String(row.FileLeafRef || ''),
              uniqueId: String(row.UniqueId || '').replace(/^\{|\}$/g, ''),
              size: Number(row.File_x0020_Size || 0),
              depth,
            });
          }
        }
        paging = next;
      } while (paging);
    }
    const picked = pickSourceFile(files, source);
    if (picked) return picked;
    folders = subfolders;
  }
  return null;
}

function matchingKey(value) {
  return stripDiacritics(value).replace(/[^A-Z0-9]+/g, ' ').trim();
}

export function pickSourceFile(files, source) {
  const label = SOURCES.get(source);
  if (!label) throw new SharePointError('Nguồn dữ liệu SharePoint không được hỗ trợ.', 400);
  const key = matchingKey(label);
  const candidates = files.filter((file) =>
    !file.name.startsWith('~$') && /\.xlsx$/i.test(file.name) && matchingKey(file.name).includes(key)
  );
  candidates.sort((a, b) => a.depth - b.depth || b.size - a.size);
  return candidates[0] ?? null;
}

function downloadName(res, finalUrl) {
  const disposition = res.headers.get('content-disposition') ?? '';
  const encoded = disposition.match(/filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i)?.[1];
  const plain = disposition.match(/filename\s*=\s*(?:"([^"]*)"|([^;]*))/i);
  if (!encoded && plain) return (plain[1] ?? plain[2]).trim();
  const segment = finalUrl.pathname.split('/').pop() ?? '';
  try {
    return decodeURIComponent(encoded?.trim() || segment);
  } catch {
    return segment;
  }
}

async function downloadFile(share, downloadUrl, picked) {
  const { res, finalUrl } = await requestWithJar(downloadUrl, share.jar);
  if (!res.ok) {
    await res.body?.cancel();
    const status = res.status === 401 || res.status === 403 ? 403 : res.status === 404 ? 404 : 502;
    throw new SharePointError(`SharePoint trả về HTTP ${res.status} khi tải file.`, status);
  }
  if (/text\/html|(?:application|text)\/json/i.test(res.headers.get('content-type') ?? '')) {
    await res.body?.cancel();
    throw new SharePointError('Link trả về trang web thay vì file Excel. Hãy kiểm tra quyền chia sẻ.', 403);
  }
  const tooLarge = () => new SharePointError('File SharePoint vượt giới hạn 30 MB.', 413);
  if (Number(res.headers.get('content-length')) > MAX_DOWNLOAD_BYTES) {
    await res.body?.cancel();
    throw tooLarge();
  }
  if (!res.body) throw new SharePointError('File SharePoint rỗng.');
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DOWNLOAD_BYTES) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new SharePointError('File SharePoint rỗng.');
  const buffer = Buffer.concat(chunks, size);
  const isXlsx = buffer.subarray(0, 4).toString('hex') === '504b0304';
  const isXls = buffer.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1';
  if (!isXlsx && !isXls) throw new SharePointError('Link SharePoint cần trả về file Excel .xlsx hoặc .xls.', 422);
  const name = picked?.name || downloadName(res, finalUrl);
  return { buffer, name: /\.xlsx?$/i.test(name) ? name : `SharePoint.${isXlsx ? 'xlsx' : 'xls'}` };
}

export async function getSharePointSourceFile({ url, source, signal = AbortSignal.timeout(SHAREPOINT_TIMEOUT_MS) }) {
  if (!SOURCES.has(source)) throw new SharePointError('Nguồn dữ liệu SharePoint không được hỗ trợ.', 400);
  const share = await openShare(url, signal);
  if (share.kind === 'file') return downloadFile(share, share.downloadUrl);

  const picked = await findSourceFile(share, source);
  if (!picked) throw new SharePointError(`Không tìm thấy file "${SOURCES.get(source)}" trong thư mục SharePoint.`, 404);
  if (!GUID.test(picked.uniqueId)) throw new SharePointError('SharePoint không cung cấp mã tải file hợp lệ.');
  const downloadUrl = `${share.webUrl}/_layouts/15/download.aspx?UniqueId=${encodeURIComponent(picked.uniqueId)}`;
  return downloadFile(share, downloadUrl, picked);
}

export function writeSourceFileResponse(res, file) {
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': file.buffer.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Sp-File-Name': encodeURIComponent(file.name),
    'Access-Control-Expose-Headers': 'X-Sp-File-Name',
  });
  res.end(file.buffer);
}

export function writeSharePointError(res, err) {
  const timedOut = err?.name === 'TimeoutError';
  const status = err instanceof SharePointError ? err.status : timedOut ? 504 : 502;
  const message = err instanceof SharePointError ? err.message : timedOut
    ? 'Hết thời gian đọc file SharePoint.'
    : 'Không kết nối hoặc đọc được dữ liệu từ SharePoint.';
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ ok: false, error: message }));
}

export async function handleSharePointFile(req, res, resolveFixedUrl = () => '') {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once('close', cancel);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        req.resume();
        throw new SharePointError('Link SharePoint quá dài.', 413);
      }
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new SharePointError('Yêu cầu đọc SharePoint không hợp lệ.', 400);
    }
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(SHAREPOINT_TIMEOUT_MS)]);
    const source = body?.source;
    // Link Phòng Bảng / Phòng Mẫu cố định theo cấu hình server; link trình duyệt gửi lên chỉ dùng khi server chưa cấu hình.
    const url = resolveFixedUrl(source) || body?.url;
    if (!url) throw new SharePointError('Server chưa cấu hình link SharePoint cho nguồn này.', 400);
    const file = await getSharePointSourceFile({ url, source, signal });
    if (!res.destroyed) writeSourceFileResponse(res, file);
  } catch (err) {
    if (!res.destroyed) writeSharePointError(res, err);
  } finally {
    res.off('close', cancel);
  }
}
