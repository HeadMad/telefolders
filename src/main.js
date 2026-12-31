import './style.css';
import { init, call } from './api.js';
import { uploadItem, kindOf } from './upload.js';
import { downloadFileBlob, saveBlob, fetchChunkBlob } from './download.js';

const DEFAULT_LIMITS = {
  maxFileBytes: 50 * 1024 * 1024,
  maxChunkBytes: 18 * 1024 * 1024,
  defaultChunkBytes: 8 * 1024 * 1024,
};

const state = {
  profile: null,
  folders: [],
  folderId: null,
  files: [],
  stats: null,
  search: { active: false, query: '', tag: '' },
  uploads: [],
  previewUrls: [],
};
const ui = {};
const uploadQueue = [];
let activeUploads = 0;
let toastTimer = null;

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      el.className = value;
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(el.style, value);
    } else if (key in el) {
      el[key] = value;
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function formatBytes(n) {
  const bytes = Number(n) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  if (!value) return '';
  const date =
    typeof value === 'number' && value < 1e12 ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

function isPlayable(file) {
  return (
    file.kind === 'video' ||
    file.kind === 'audio' ||
    (file.mime || '').startsWith('video/') ||
    (file.mime || '').startsWith('audio/')
  );
}

function isImageFile(file) {
  return file.kind === 'photo' || (file.mime || '').startsWith('image/');
}

function kindIcon(file) {
  if (file.kind === 'video') return '\u25B6';
  if (file.kind === 'audio') return '\u266A';
  if (file.kind === 'photo') return '\u25A3';
  return '\u25A4';
}

function buildShell() {
  const app = document.getElementById('app');
  app.textContent = '';

  ui.botInfo = h('span', { class: 'bot-info' });
  ui.stats = h('div', { class: 'stats' });

  const header = h(
    'header',
    { class: 'topbar' },
    h('div', { class: 'brand' }, h('strong', null, 'Telefolders'), ui.botInfo),
    h('div', { class: 'header-right' }, ui.stats),
  );

  ui.tree = h('ul', { class: 'tree' });
  ui.newFolderBtn = h('button', { class: 'btn small', onClick: () => createFolder(0) }, 'New folder');
  ui.newSubBtn = h('button', { class: 'btn small', onClick: () => createFolder(state.folderId) }, 'Subfolder');
  ui.renameBtn = h('button', { class: 'btn small', onClick: () => renameSelected() }, 'Rename');
  ui.deleteFolderBtn = h('button', { class: 'btn small danger', onClick: () => deleteSelectedFolder() }, 'Delete');

  const sidebar = h(
    'aside',
    { class: 'sidebar' },
    h('div', { class: 'sidebar-actions' }, ui.newFolderBtn, ui.newSubBtn, ui.renameBtn, ui.deleteFolderBtn),
    ui.tree,
  );

  ui.folderTitle = h('h2', { class: 'folder-title' });
  ui.uploadInput = h('input', { type: 'file', multiple: true, hidden: true });
  ui.uploadInput.addEventListener('change', () => {
    for (const file of ui.uploadInput.files) enqueueUpload(file);
    ui.uploadInput.value = '';
  });
  ui.uploadBtn = h('button', { class: 'btn primary', onClick: () => ui.uploadInput.click() }, 'Upload');

  const contentHead = h(
    'div',
    { class: 'content-head' },
    ui.folderTitle,
    h('div', { class: 'upload-wrap' }, ui.uploadBtn, ui.uploadInput),
  );

  ui.queryInput = h('input', { type: 'search', placeholder: 'Search name...', class: 'search-input' });
  ui.tagInput = h('input', { type: 'text', placeholder: 'Tag', class: 'search-input tag-input' });
  ui.searchForm = h(
    'form',
    {
      class: 'search-bar',
      onSubmit: (e) => {
        e.preventDefault();
        submitSearch();
      },
    },
    ui.queryInput,
    ui.tagInput,
    h('button', { class: 'btn', type: 'submit' }, 'Search'),
    h('button', { class: 'btn', type: 'button', onClick: () => clearSearch() }, 'Clear'),
  );

  ui.files = h('div', { class: 'files' });
  ui.uploads = h('div', { class: 'uploads' });
  ui.toast = h('div', { class: 'toast', hidden: true });
  ui.modal = h('div', { class: 'modal', hidden: true });

  const main = h('main', { class: 'content' }, contentHead, ui.searchForm, ui.files, ui.uploads);
  app.append(header, h('div', { class: 'layout' }, sidebar, main), ui.toast, ui.modal);
}

function renderHeader() {
  const { profile, stats } = state;
  const user = profile?.user || {};
  const displayName =
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    (user.username ? `@${user.username}` : '');
  ui.botInfo.textContent = displayName;

  if (stats) {
    const kinds = (stats.byKind || []).map((k) => `${k.kind} ${k.files}`).join(', ');
    ui.stats.textContent = `${stats.totalFiles} files - ${formatBytes(stats.totalBytes)}${kinds ? ` (${kinds})` : ''}`;
  } else {
    ui.stats.textContent = '';
  }
}

function renderTree() {
  ui.tree.textContent = '';
  const children = new Map();
  for (const folder of state.folders) {
    const parent = folder.parentId || 0;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(folder);
  }
  let count = 0;
  const addNodes = (parentId, depth) => {
    for (const folder of children.get(parentId) || []) {
      count++;
      const active = folder.id === state.folderId && !state.search.active;
      ui.tree.append(
        h(
          'li',
          { class: 'tree-item' },
          h(
            'button',
            {
              class: `tree-node${active ? ' active' : ''}`,
              style: { paddingLeft: `${10 + depth * 16}px` },
              title: folder.name,
              onClick: () => selectFolder(folder.id),
            },
            folder.name,
          ),
        ),
      );
      addNodes(folder.id, depth + 1);
    }
  };
  addNodes(0, 0);
  if (!count) ui.tree.append(h('li', { class: 'muted' }, 'No folders yet'));

  const hasSelected = state.folders.some((f) => f.id === state.folderId);
  ui.newSubBtn.disabled = !hasSelected;
  ui.renameBtn.disabled = !hasSelected;
  ui.deleteFolderBtn.disabled = !hasSelected;
}

function revokePreviews() {
  for (const url of state.previewUrls) URL.revokeObjectURL(url);
  state.previewUrls = [];
}

function renderFiles() {
  revokePreviews();
  ui.files.textContent = '';

  if (state.search.active) {
    const parts = [];
    if (state.search.query) parts.push(`"${state.search.query}"`);
    if (state.search.tag) parts.push(`tag: ${state.search.tag}`);
    ui.folderTitle.textContent = `Search ${parts.join(' - ')} (${state.files.length})`;
  } else {
    const folder = state.folders.find((f) => f.id === state.folderId);
    ui.folderTitle.textContent = folder ? folder.name : 'No folder';
  }
  ui.uploadBtn.disabled = !state.folderId;

  if (!state.files.length) {
    ui.files.append(
      h('div', { class: 'empty' }, state.search.active ? 'No matching files.' : 'This folder is empty.'),
    );
    return;
  }

  const folderNames = new Map(state.folders.map((f) => [f.id, f.name]));
  for (const file of state.files) ui.files.append(renderFileRow(file, folderNames));
}

function renderFileRow(file, folderNames) {
  const thumb = h('div', { class: 'thumb' });
  if (file.previewFileId) {
    const img = h('img', { alt: '' });
    thumb.append(img);
    fetchChunkBlob(file.previewFileId)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        state.previewUrls.push(url);
        img.src = url;
      })
      .catch(() => img.remove());
  } else {
    thumb.textContent = kindIcon(file);
  }

  const tags = Array.isArray(file.tags) ? file.tags : [];
  const meta = h(
    'div',
    { class: 'meta' },
    `${file.kind} - ${formatBytes(file.size)} - ${formatDate(file.createdAt)}`,
    state.search.active ? ` - ${folderNames.get(file.folderId) || `#${file.folderId}`}` : '',
  );
  const tagRow = tags.length
    ? h('div', { class: 'tags' }, ...tags.map((t) => h('span', { class: 'tag' }, t)))
    : null;

  return h(
    'div',
    { class: 'file-row' },
    thumb,
    h(
      'div',
      { class: 'file-main' },
      h('button', { class: 'file-name', onClick: () => openFile(file) }, file.name),
      meta,
      tagRow,
    ),
    h(
      'div',
      { class: 'file-actions' },
      h('button', { class: 'btn small', onClick: () => downloadAndSave(file) }, 'Download'),
      isPlayable(file)
        ? h('button', { class: 'btn small', onClick: () => playFile(file) }, 'Play')
        : null,
      h('button', { class: 'btn small', onClick: () => editTags(file) }, 'Tags'),
      h('button', { class: 'btn small danger', onClick: () => removeFile(file) }, 'Delete'),
    ),
  );
}

function renderUploads() {
  if (!ui.uploads) return;
  ui.uploads.textContent = '';
  if (!state.uploads.length) return;
  for (const item of state.uploads) {
    const pct = item.progress || 0;
    const statusText =
      item.status === 'queued'
        ? 'Queued'
        : item.status === 'uploading'
          ? `Uploading ${pct}%`
          : item.status === 'done'
            ? 'Done'
            : `Error: ${item.error || 'failed'}`;
    ui.uploads.append(
      h(
        'div',
        { class: `upload-row ${item.status}` },
        h(
          'div',
          { class: 'upload-head' },
          h('span', { class: 'upload-name' }, item.name),
          h('span', { class: 'upload-status' }, statusText),
        ),
        h('div', { class: 'progress' }, h('div', { class: 'progress-fill', style: { width: `${pct}%` } })),
        h(
          'div',
          { class: 'upload-actions' },
          item.status === 'error'
            ? h('button', { class: 'btn small', onClick: () => retryUpload(item) }, 'Retry')
            : null,
          item.status !== 'uploading'
            ? h('button', { class: 'btn small', onClick: () => dismissUpload(item) }, 'Dismiss')
            : null,
        ),
      ),
    );
  }
}

function toast(message, isError = false) {
  if (!ui.toast) return;
  clearTimeout(toastTimer);
  if (!message) {
    ui.toast.hidden = true;
    return;
  }
  ui.toast.textContent = message;
  ui.toast.className = `toast${isError ? ' error' : ''}`;
  ui.toast.hidden = false;
  if (!isError) {
    toastTimer = setTimeout(() => {
      ui.toast.hidden = true;
    }, 3500);
  }
}

function openModal(title, content, onClose) {
  closeModal();
  ui.modal.textContent = '';
  ui.modal.append(
    h(
      'div',
      { class: 'modal-box' },
      h(
        'div',
        { class: 'modal-head' },
        h('strong', { class: 'modal-title' }, title),
        h('button', { class: 'btn small', onClick: () => closeModal() }, 'Close'),
      ),
      h('div', { class: 'modal-body' }, content),
    ),
  );
  ui.modal.hidden = false;
  ui.modal._onClose = onClose;
  ui.modal.onclick = (e) => {
    if (e.target === ui.modal) closeModal();
  };
}

function closeModal() {
  if (!ui.modal || ui.modal.hidden) return;
  ui.modal.querySelectorAll('video, audio').forEach((m) => {
    try {
      m.pause();
    } catch {
      // ignore
    }
  });
  ui.modal._onClose?.();
  ui.modal._onClose = null;
  ui.modal.hidden = true;
  ui.modal.textContent = '';
}

async function loadFiles() {
  if (!state.folderId) {
    state.files = [];
    return;
  }
  const res = await call('listFiles', { folderId: state.folderId });
  state.files = res.files || [];
}

async function runSearch() {
  const input = {};
  if (state.search.query) input.query = state.search.query;
  if (state.search.tag) input.tag = state.search.tag;
  const res = await call('searchFiles', input);
  state.files = res.files || [];
}

async function reloadAll() {
  const [foldersRes, statsRes] = await Promise.all([call('listFolders'), call('getStats')]);
  state.folders = foldersRes.folders || [];
  state.stats = statsRes;
  if (!state.folders.some((f) => f.id === state.folderId)) {
    const inbox = state.folders.find((f) => f.parentId === 0 && f.name === 'Inbox');
    state.folderId = inbox?.id ?? state.folders[0]?.id ?? null;
  }
  if (state.search.active) await runSearch();
  else await loadFiles();
  renderHeader();
  renderTree();
  renderFiles();
  renderUploads();
}

async function refreshData() {
  try {
    state.stats = await call('getStats');
    if (state.search.active) await runSearch();
    else await loadFiles();
    renderHeader();
    renderFiles();
  } catch (err) {
    toast(err.message, true);
  }
}

async function selectFolder(id) {
  state.folderId = id;
  state.search = { active: false, query: '', tag: '' };
  if (ui.queryInput) ui.queryInput.value = '';
  if (ui.tagInput) ui.tagInput.value = '';
  try {
    await loadFiles();
    renderTree();
    renderFiles();
  } catch (err) {
    toast(err.message, true);
  }
}

async function submitSearch() {
  const query = ui.queryInput.value.trim();
  const tag = ui.tagInput.value.trim();
  if (!query && !tag) {
    await clearSearch();
    return;
  }
  state.search = { active: true, query, tag };
  try {
    await runSearch();
    renderTree();
    renderFiles();
  } catch (err) {
    toast(err.message, true);
  }
}

async function clearSearch() {
  if (ui.queryInput) ui.queryInput.value = '';
  if (ui.tagInput) ui.tagInput.value = '';
  state.search = { active: false, query: '', tag: '' };
  try {
    await loadFiles();
    renderTree();
    renderFiles();
  } catch (err) {
    toast(err.message, true);
  }
}

async function createFolder(parentId) {
  const name = prompt(parentId ? 'Subfolder name:' : 'Folder name:');
  if (!name || !name.trim()) return;
  try {
    const res = await call('createFolder', { name: name.trim(), parentId: parentId || 0 });
    toast(
      res.folder.threadId
        ? `Folder "${res.folder.name}" created and linked to a Telegram topic`
        : `Folder "${res.folder.name}" created`,
    );
    await reloadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function renameSelected() {
  const folder = state.folders.find((f) => f.id === state.folderId);
  if (!folder) return;
  const name = prompt('Rename folder:', folder.name);
  if (!name || !name.trim() || name.trim() === folder.name) return;
  try {
    await call('renameFolder', { id: folder.id, name: name.trim() });
    toast('Folder renamed');
    await reloadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

async function deleteSelectedFolder() {
  const folder = state.folders.find((f) => f.id === state.folderId);
  if (!folder) return;
  if (!confirm(`Delete folder "${folder.name}"?`)) return;
  try {
    await call('deleteFolder', { id: folder.id });
    toast('Folder deleted');
    state.folderId = null;
    await reloadAll();
  } catch (err) {
    if (err.code === 'NOT_EMPTY') {
      const inbox = state.folders.find(
        (f) => f.parentId === 0 && f.name === 'Inbox' && f.id !== folder.id,
      );
      if (inbox && confirm('Folder is not empty. Move its files to Inbox and delete it?')) {
        try {
          const res = await call('deleteFolder', { id: folder.id, moveFilesTo: inbox.id });
          toast(`Folder deleted (${res.movedFiles} files moved to Inbox)`);
          state.folderId = inbox.id;
          await reloadAll();
          return;
        } catch (err2) {
          toast(err2.message, true);
          return;
        }
      }
    }
    toast(err.message, true);
  }
}

function enqueueUpload(file) {
  if (!state.folderId) {
    toast('Select a folder first', true);
    return;
  }
  const limits = state.profile.limits;
  if (!file.size) {
    toast(`"${file.name}" is empty`, true);
    return;
  }
  if (file.size > limits.maxFileBytes) {
    toast(`"${file.name}" exceeds the ${formatBytes(limits.maxFileBytes)} limit`, true);
    return;
  }
  const folder = state.folders.find((f) => f.id === state.folderId);
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file,
    folderId: state.folderId,
    threadId: folder?.threadId ?? null,
    name: file.name || 'file',
    kind: kindOf(file),
    mime: file.type || null,
    size: file.size,
    status: 'queued',
    progress: 0,
    error: null,
    fileId: null,
    previewFileId: undefined,
    uploaded: new Map(),
    onUpdate: renderUploads,
  };
  state.uploads.push(item);
  uploadQueue.push(item);
  renderUploads();
  pumpUploads();
}

function pumpUploads() {
  while (activeUploads < 3 && uploadQueue.length) {
    const item = uploadQueue.shift();
    activeUploads++;
    uploadItem(item, state.profile)
      .catch(() => {})
      .finally(async () => {
        activeUploads--;
        if (item.status === 'done') await refreshData();
        pumpUploads();
      });
  }
}

function retryUpload(item) {
  if (item.status !== 'error') return;
  item.status = 'queued';
  item.error = null;
  uploadQueue.push(item);
  renderUploads();
  pumpUploads();
}

function dismissUpload(item) {
  if (item.status === 'uploading') return;
  const qi = uploadQueue.indexOf(item);
  if (qi >= 0) uploadQueue.splice(qi, 1);
  state.uploads = state.uploads.filter((u) => u !== item);
  renderUploads();
}

async function downloadAndSave(file) {
  toast(`Downloading ${file.name}...`);
  try {
    const blob = await downloadFileBlob(file, (i, total) => {
      toast(`Downloading ${file.name}: ${Math.min(i + 1, total)}/${total} chunks`);
    });
    saveBlob(blob, file.name);
    toast(`Saved ${file.name}`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function playFile(file) {
  toast(`Loading ${file.name}...`);
  try {
    const blob = await downloadFileBlob(file, (i, total) => {
      toast(`Loading ${file.name}: ${Math.min(i + 1, total)}/${total} chunks`);
    });
    const url = URL.createObjectURL(blob);
    const isAudio = file.kind === 'audio' || (file.mime || '').startsWith('audio/');
    const el = document.createElement(isAudio ? 'audio' : 'video');
    el.controls = true;
    el.autoplay = true;
    el.src = url;
    el.className = 'modal-media';
    openModal(file.name, el, () => URL.revokeObjectURL(url));
    toast('');
  } catch (err) {
    toast(err.message, true);
  }
}

async function openImage(file) {
  try {
    const blob = file.previewFileId
      ? await fetchChunkBlob(file.previewFileId)
      : await downloadFileBlob(file);
    const url = URL.createObjectURL(blob);
    openModal(
      file.name,
      h('img', { class: 'modal-img', src: url, alt: file.name }),
      () => URL.revokeObjectURL(url),
    );
  } catch (err) {
    toast(err.message, true);
  }
}

function openFile(file) {
  if (isPlayable(file)) return playFile(file);
  if (isImageFile(file)) return openImage(file);
  return downloadAndSave(file);
}

async function editTags(file) {
  const current = Array.isArray(file.tags) ? file.tags.join(', ') : '';
  const value = prompt('Tags (comma separated):', current);
  if (value === null) return;
  const tags = value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  try {
    await call('updateFileTags', { id: file.id, tags });
    toast('Tags updated');
    if (state.search.active) await runSearch();
    else await loadFiles();
    renderFiles();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeFile(file) {
  if (!confirm(`Delete "${file.name}"? Stored Telegram chat messages remain.`)) return;
  try {
    await call('deleteFile', { id: file.id });
    toast('File deleted');
    await refreshData();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderFatal(err) {
  const app = document.getElementById('app');
  app.textContent = '';
  app.append(
    h(
      'div',
      { class: 'fatal' },
      h('h1', null, 'Telefolders'),
      h('p', null, err?.message || String(err)),
      h('p', { class: 'muted' }, 'Open Telefolders from your Telegram bot.'),
    ),
  );
}

async function boot() {
  try {
    await init();
    const profile = await call('bootstrap');
    state.profile = { ...profile, limits: profile.limits || DEFAULT_LIMITS };
    state.folders = profile.folders || [];
    state.stats = profile.stats || null;
    state.folderId =
      profile.defaultFolderId ??
      state.folders.find((f) => f.parentId === 0 && f.name === 'Inbox')?.id ??
      state.folders[0]?.id ??
      null;
    state.files = profile.rootFiles || [];
    buildShell();
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
    renderHeader();
    renderTree();
    renderFiles();
    renderUploads();
  } catch (err) {
    renderFatal(err);
  }
}

boot();
