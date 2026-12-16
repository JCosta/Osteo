/* Monitorização de erros (Sentry) — OPCIONAL e desligada por omissão.
 * Só liga se MGMT_CONFIG.SENTRY_DSN estiver preenchido em shared/config.js.
 * Envia APENAS erros técnicos (sem gravação de ecrã, sem medição de desempenho,
 * sem IP nem cookies) e limpa tudo o que possa identificar pacientes:
 * endereços sem parâmetros (tokens), sem migalhas de cliques/formulários,
 * e com emails, telefones e NIF apagados das mensagens. */
(function () {
  'use strict';
  const C = window.MGMT_CONFIG || {};
  if (!C.SENTRY_DSN) return;
  const SDK = 'https://browser.sentry-cdn.com/11.27.0/bundle.min.js';
  const SRI = 'sha384-XiZTam6We4YwWupp2e8dAT8iBJ20X7T61cRNZt+B+IWl+uNI8pWrSLb8oq/1ww+T';

  const cleanUrl = u => String(u || '').replace(/[?#].*$/, '');
  const cleanText = s => String(s || '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b(?:\+?351\s?)?\d[\d\s]{7,}\d\b/g, '[número]')
    .replace(/\b[0-9a-f]{24,}\b/gi, '[token]')
    .replace(/"[^"]{40,}"/g, '"[texto]"');

  function scrub(event) {
    delete event.user; delete event.server_name;
    if (event.request) { event.request = { url: cleanUrl(event.request.url) }; }
    if (event.message) event.message = cleanText(event.message);
    for (const ex of (event.exception && event.exception.values) || []) {
      ex.value = cleanText(ex.value);
      for (const fr of (ex.stacktrace && ex.stacktrace.frames) || []) { fr.abs_path = cleanUrl(fr.abs_path); fr.filename = cleanUrl(fr.filename); delete fr.vars; }
    }
    if (event.extra) delete event.extra;
    if (event.contexts) { delete event.contexts.state; }
    event.breadcrumbs = (event.breadcrumbs || [])
      .filter(b => b.category === 'navigation' || b.category === 'fetch' || b.category === 'xhr' || b.category === 'console')
      .map(b => ({
        ...b,
        message: b.message ? cleanText(b.message).slice(0, 200) : undefined,
        data: b.data ? { url: cleanUrl(b.data.url || b.data.to), method: b.data.method, status_code: b.data.status_code } : undefined,
      }));
    return event;
  }

  const s = document.createElement('script');
  s.src = SDK; s.integrity = SRI; s.crossOrigin = 'anonymous'; s.async = true;
  s.onload = function () {
    if (!window.Sentry) return;
    window.Sentry.init({
      dsn: C.SENTRY_DSN,
      environment: C.SENTRY_ENV || 'producao',
      release: C.APP_VERSION || undefined,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      maxBreadcrumbs: 30,
      // falhas de rede quando o Wi-Fi cai não são erros da aplicação: a fila offline trata delas
      ignoreErrors: ['Failed to fetch', 'NetworkError', 'Load failed', 'AbortError', 'The user aborted a request', 'Tempo esgotado'],
      denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-(web-)?extension:\/\//],
      beforeBreadcrumb: b => (b.category === 'ui.click' || b.category === 'ui.input') ? null : b,
      beforeSend: e => (navigator.onLine === false ? null : scrub(e)),
    });
    const page = location.pathname.replace(/^.*\/Management\//, '/').replace(/\/index\.html$/, '/');
    window.Sentry.setTag('pagina', page || '/');
  };
  (document.head || document.documentElement).appendChild(s);
  window.MGMT_MONITOR = { scrub, cleanText, cleanUrl };
})();
