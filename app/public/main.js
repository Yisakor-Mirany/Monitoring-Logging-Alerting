'use strict';

(function () {
  const MAX_HISTORY = 10;

  const els = {
    request: document.getElementById('result-request'),
    status: document.getElementById('result-status'),
    time: document.getElementById('result-time'),
    correlation: document.getElementById('result-correlation'),
    body: document.getElementById('result-body'),
    history: document.getElementById('history-body'),
  };

  // Point the tool links at the same host the dashboard was opened on (localhost by default).
  const host = window.location.hostname || 'localhost';
  const links = {
    'link-prometheus': `http://${host}:9090/alerts`,
    'link-grafana': `http://${host}:3001/d/web-app-observability`,
    'link-alertmanager': `http://${host}:9093`,
  };
  Object.entries(links).forEach(([id, href]) => {
    const a = document.getElementById(id);
    if (a) a.href = href;
  });

  function statusClass(status) {
    if (status >= 500 || status === 0) return 'err';
    if (status >= 400) return 'warn';
    return 'ok';
  }

  function addHistoryRow({ url, status, durationMs, correlationId }) {
    const empty = els.history.querySelector('tr.empty');
    if (empty) empty.remove();

    const row = document.createElement('tr');
    const cells = [
      new Date().toLocaleTimeString(),
      `GET ${url}`,
      null,
      `${durationMs.toFixed(1)} ms`,
      null,
    ];
    cells.forEach((value, index) => {
      const td = document.createElement('td');
      if (index === 2) {
        const badge = document.createElement('span');
        badge.className = `badge ${statusClass(status)}`;
        badge.textContent = status === 0 ? 'ERR' : String(status);
        td.appendChild(badge);
      } else if (index === 4) {
        const code = document.createElement('code');
        code.textContent = correlationId || '–';
        td.appendChild(code);
      } else {
        td.textContent = value;
      }
      row.appendChild(td);
    });
    els.history.prepend(row);
    while (els.history.rows.length > MAX_HISTORY) {
      els.history.deleteRow(els.history.rows.length - 1);
    }
  }

  async function sendRequest(url, button) {
    button.disabled = true;
    els.request.textContent = `GET ${url}`;
    els.status.textContent = '…';
    els.status.className = 'badge';
    els.time.textContent = 'waiting…';
    els.correlation.textContent = '–';
    els.body.textContent = '';

    const started = performance.now();
    let status = 0;
    let correlationId = '';
    try {
      const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
      status = response.status;
      correlationId = response.headers.get('X-Request-ID') || '';
      const text = await response.text();
      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch (_) {
        // Non-JSON body: display as-is.
      }
      els.body.textContent = pretty;
    } catch (err) {
      els.body.textContent = `Network error: ${err.message}`;
    } finally {
      const durationMs = performance.now() - started;
      els.status.textContent = status === 0 ? 'Network error' : String(status);
      els.status.className = `badge ${statusClass(status)}`;
      els.time.textContent = `${durationMs.toFixed(1)} ms`;
      els.correlation.textContent = correlationId || '–';
      addHistoryRow({ url, status, durationMs, correlationId });
      button.disabled = false;
    }
  }

  document.querySelectorAll('button[data-url]').forEach((button) => {
    button.addEventListener('click', () => sendRequest(button.dataset.url, button));
  });
})();
