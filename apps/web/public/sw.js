/* global importScripts, self */
importScripts("/scramjet/controller.sw.js");

function buildCoepSafeErrorResponse(detail) {
  const safeDetail = String(detail || "Connection failed")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .slice(0, 240);

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>تعذر تحميل الصفحة — أفق</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;background:#0b1120;color:#e2e8f0;padding:24px;box-sizing:border-box}
    .card{max-width:480px;width:100%;background:#111c33;border:1px solid #243554;border-radius:16px;padding:24px;text-align:center}
    h1{font-size:18px;margin:0 0 8px;color:#f8fafc}
    p{font-size:13px;line-height:1.7;color:#94a3b8;margin:0 0 14px}
    code{display:block;direction:ltr;background:#0b1120;border:1px solid #1e293b;border-radius:10px;padding:10px;font-size:11px;color:#fbbf24;word-break:break-word;margin-bottom:16px}
    button{cursor:pointer;min-height:44px;padding:0 20px;border-radius:12px;border:none;background:#10b981;color:#052e16;font-weight:700;font-size:13px}
  </style>
</head>
<body>
  <div class="card">
    <h1>تعذر الاتصال بالموقع عبر البروكسي</h1>
    <p>قد يكون الموقع غير متاح مؤقتاً أو محجوباً بواسطة سياسة الأمان أو يتطلب إعادة المحاولة.</p>
    <code>${safeDetail}</code>
    <button type="button" onclick="location.reload()">إعادة المحاولة</button>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: 502,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "no-store",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const controller = globalThis.$scramjetController;
  if (controller && controller.shouldRoute(event)) {
    event.respondWith(
      Promise.resolve(controller.route(event)).then(async (response) => {
        if (
          response &&
          response.status === 500 &&
          (event.request.destination === "document" ||
            event.request.destination === "iframe")
        ) {
          const text = await response.clone().text().catch(() => "");
          if (text.startsWith("Internal Service Worker Error:")) {
            return buildCoepSafeErrorResponse(text);
          }
        }
        return response;
      }),
    );
  }
});
