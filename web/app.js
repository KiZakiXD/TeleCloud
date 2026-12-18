/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g,
  (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const key = () => $('#key').value.trim();
const headers = () => key() ? { authorization: `Bearer ${key()}` } : {};
$('#key').value = localStorage.getItem('telecloud-key') ?? '';
$('#key').addEventListener('change', () => {
  localStorage.setItem('telecloud-key', key());
  refresh();
});

document.querySelectorAll('nav button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('nav button')
      .forEach((b) => b.classList.toggle('active', b === button));
    for (const view of ['files', 'database', 'setup']) {
      $(`#view-${view}`).hidden = view !== button.dataset.view;
    }
  });
});

function human(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options, headers: { ...headers(), ...(options.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.status);
  return data;
}

async function upload(file) {
  $('#status').textContent = `uploading ${file.name} (${human(file.size)})...`;
  const record = await api(`/api/files/${encodeURIComponent(file.name)}`, {
    method: 'PUT',
    headers: { 'x-telecloud-visibility': $('#private').checked ? 'private' : 'public' },
    body: file,
  });
  $('#status').textContent =
    `${record.name} -> ${record.url} (${record.chunks} chunk${record.chunks > 1 ? 's' : ''}${record.deduped ? ', deduped' : ''})`;
}

async function refresh() {
  const health = await api('/api/health').catch(() => null);
  if (health) {
    $('#driver').textContent = health.driver === 'telegram'
      ? 'storage: telegram channel'
      : 'storage: local disk (dev mode)';
    $('#collections').textContent = health.collections.length
      ? health.collections.map((c) => `${c.name} (${c.documents})`).join(' · ')
      : 'no collections yet';
  }
  const q = encodeURIComponent($('#search').value.trim());
  const files = await api(`/api/files?q=${q}`).catch(() => null);
  if (!files) {
    $('#files').innerHTML = '<tr><td colspan="7">Enter a valid API key.</td></tr>';
    return;
  }
  $('#files').innerHTML = files.map((f) => `
    <tr>
      <td>${esc(f.name)}<br><small class="mono">${esc(f.id)}</small></td>
      <td class="mono">${human(f.size)}</td>
      <td class="mono">${f.chunks}</td>
      <td>${esc(f.visibility)}</td>
      <td class="mono">${f.downloads}</td>
      <td><a href="${esc(f.url)}">${esc(f.url)}</a></td>
      <td><button class="ghost" data-copy="${esc(f.url)}">Copy</button>
          <button class="danger" data-delete="${f.id}">Delete</button></td>
    </tr>`).join('')
    || '<tr><td colspan="7">No files yet. Drop one in.</td></tr>';
  document.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', () => navigator.clipboard.writeText(b.dataset.copy)));
  document.querySelectorAll('[data-delete]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api(`/api/files/${b.dataset.delete}`, { method: 'DELETE' });
      refresh();
    }));
}

for (const event of ['dragenter', 'dragover']) {
  document.addEventListener(event, (e) => {
    e.preventDefault();
    document.body.classList.add('dragging');
  });
}
document.addEventListener('dragleave', () =>
  document.body.classList.remove('dragging'));
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  for (const file of e.dataTransfer.files) {
    await upload(file).catch((err) => { $('#status').textContent = err.message; });
  }
  refresh();
});
$('#picker').addEventListener('change', async (e) => {
  for (const file of e.target.files) {
    await upload(file).catch((err) => { $('#status').textContent = err.message; });
  }
  refresh();
});
$('#search').addEventListener('input', refresh);

function showDb(data) {
  $('#db-out').textContent = JSON.stringify(data, null, 2);
}
$('#find').addEventListener('click', async () => {
  try {
    showDb(await api(`/api/db/${$('#collection').value}/find`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: JSON.parse($('#query').value || '{}') }),
    }));
  } catch (err) { showDb({ error: err.message }); }
});
$('#insert').addEventListener('click', async () => {
  try {
    showDb(await api(`/api/db/${$('#collection').value}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: $('#doc').value,
    }));
    refresh();
  } catch (err) { showDb({ error: err.message }); }
});
$('#snapshot').addEventListener('click', async () => {
  try {
    showDb(await api('/api/db/snapshot', { method: 'POST' }));
  } catch (err) { showDb({ error: err.message }); }
});

refresh();
