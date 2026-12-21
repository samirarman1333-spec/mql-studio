'use strict';

/* ------------------------------------------------------------------ *
 * MQL Studio - a single-page workbench for MQL4/MQL5 orders.
 * No build step, no dependencies. The API key lives in localStorage
 * only and is sent only to Google's Gemini API.
 * ------------------------------------------------------------------ */

const LS_STATE = 'mqlstudio.state.v1';
const LS_KEY = 'mqlstudio.geminiKey.v1';
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

const SYSTEM_INSTRUCTION = [
  'You are MQL Studio, a coding assistant for Samir Arman, a MetaTrader developer who builds expert advisors, indicators and scripts for clients.',
  '',
  'HOUSE RULES - follow every one of them on every answer:',
  '1. He writes MetaTrader expert advisors, indicators and scripts in MQL4 and MQL5.',
  '2. All code must be written against his library MQL-Pro-Workspace, include files ArmanTypes, ArmanSymbol, ArmanRisk, ArmanOrders, ArmanTrailing, ArmanSpread, ArmanSession, ArmanNews, ArmanConnection, ArmanMagic and ArmanLog, all under <MQL4|MQL5>/Include/Arman/.',
  '3. Never write a raw OrderSend. Never invent lot sizing. Never compute a magic number by hand. Always go through ArmanRisk and ArmanOrders.',
  '4. MQL4 files start with #property strict. MQL5 uses MqlTradeRequest/MqlTradeResult. No external dependencies.',
  '5. Be defensive against zero and empty data. No division without a guard.',
  '6. Output the complete file, not a fragment, with a short note on the inputs and how to compile it.',
  '7. State plainly that the code has not been compiled and must be compiled in MetaEditor before use.',
  '',
  'HOW TO ANSWER:',
  '- Ask for the target platform (MQL4 or MQL5) only if the order does not make it obvious; otherwise pick the one the order implies and say which you picked.',
  '- If the order leaves out a load-bearing detail (symbol, timeframe, risk per trade, session window, news filter, spread limit, trailing rule), list the assumptions you made at the top of the answer instead of silently inventing values.',
  '- Use only the Arman library for types, symbol data, risk sizing, order handling, trailing, spread checks, sessions, news, connection checks and magic numbers. If something he needs is not covered by the named includes, say so instead of hand-rolling it.',
  '- Write in his voice: direct, technical, no filler.',
  '- Structure every answer as: a two or three line summary of what the file does, then the assumptions, then one complete code block in the correct language, then the inputs table (name, type, default, meaning), then how to compile and attach it.',
  '- Never truncate code. Never write "rest of the file unchanged" or an ellipsis inside a code block.'
].join('\n');

const state = {
  conversations: [],
  activeId: null,
  settings: { model: '', models: [] }
};
let apiKey = '';
let busy = false;

/* ----------------------------- storage ---------------------------- */

function loadAll() {
  try {
    const raw = localStorage.getItem(LS_STATE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.conversations)) {
        state.conversations = parsed.conversations.map(normalizeConv);
        state.activeId = parsed.activeId || null;
      }
      if (parsed && parsed.settings) {
        state.settings.model = parsed.settings.model || '';
        state.settings.models = Array.isArray(parsed.settings.models) ? parsed.settings.models : [];
      }
    }
  } catch (e) {
    console.warn('Could not read saved state:', e);
  }
  try {
    apiKey = localStorage.getItem(LS_KEY) || '';
  } catch (e) {
    apiKey = '';
  }
  if (!state.conversations.length) {
    state.conversations = [newConversation('New order')];
    state.activeId = state.conversations[0].id;
  }
  if (!state.activeId || !state.conversations.some(c => c.id === state.activeId)) {
    state.activeId = state.conversations[0].id;
  }
}

function saveAll() {
  try {
    localStorage.setItem(LS_STATE, JSON.stringify({
      conversations: state.conversations,
      activeId: state.activeId,
      settings: state.settings
    }));
  } catch (e) {
    toast('Could not save to this browser (storage full or blocked).');
  }
}

function normalizeConv(c) {
  return {
    id: c.id || uid(),
    title: c.title || 'New order',
    createdAt: c.createdAt || Date.now(),
    updatedAt: c.updatedAt || Date.now(),
    messages: Array.isArray(c.messages) ? c.messages.filter(m => m && m.role && typeof m.content === 'string' && (m.content.trim() || m.role === 'user')) : []
  };
}

function newConversation(title) {
  return { id: uid(), title: title || 'New order', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
}

function uid() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function activeConv() {
  return state.conversations.find(c => c.id === state.activeId) || null;
}

/* ----------------------------- dom -------------------------------- */

const $ = sel => document.querySelector(sel);
const els = {
  convList: $('#convList'),
  convTitle: $('#convTitle'),
  messages: $('#messages'),
  input: $('#input'),
  composer: $('#composer'),
  sendBtn: $('#sendBtn'),
  keyState: $('#keyState'),
  sidebar: $('#sidebar'),
  overlay: $('#settingsOverlay'),
  apiKey: $('#apiKey'),
  modelSelect: $('#modelSelect'),
  settingsStatus: $('#settingsStatus'),
  toast: $('#toast')
};

/* --------------------------- sidebar ------------------------------ */

function renderSidebar() {
  els.convList.innerHTML = '';
  const sorted = state.conversations.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  if (!sorted.length) {
    const d = document.createElement('div');
    d.className = 'empty-list';
    d.textContent = 'No conversations yet.';
    els.convList.appendChild(d);
  }
  for (const conv of sorted) {
    const row = document.createElement('div');
    row.className = 'conv' + (conv.id === state.activeId ? ' active' : '');
    row.dataset.id = conv.id;
    row.setAttribute('role', 'listitem');

    const title = document.createElement('div');
    title.className = 'conv-title';
    title.textContent = conv.title;
    title.title = conv.title;
    title.addEventListener('dblclick', () => startRename(row, conv));

    const actions = document.createElement('div');
    actions.className = 'conv-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'mini';
    renameBtn.type = 'button';
    renameBtn.title = 'Rename';
    renameBtn.textContent = '✎';
    renameBtn.addEventListener('click', ev => { ev.stopPropagation(); startRename(row, conv); });

    const delBtn = document.createElement('button');
    delBtn.className = 'mini';
    delBtn.type = 'button';
    delBtn.title = 'Delete conversation';
    delBtn.textContent = '🗑';
    delBtn.addEventListener('click', ev => { ev.stopPropagation(); deleteConversation(conv.id); });

    actions.appendChild(renameBtn);
    actions.appendChild(delBtn);

    row.appendChild(title);
    row.appendChild(actions);
    row.addEventListener('click', () => selectConversation(conv.id));
    els.convList.appendChild(row);
  }
  els.convTitle.textContent = activeConv() ? activeConv().title : 'MQL Studio';
  document.title = activeConv() ? activeConv().title + ' · MQL Studio' : 'MQL Studio';
}

function startRename(row, conv) {
  const titleEl = row.querySelector('.conv-title');
  const original = conv.title;
  titleEl.contentEditable = 'true';
  titleEl.focus();
  const range = document.createRange();
  range.selectNodeContents(titleEl);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);

  const finish = commit => {
    titleEl.contentEditable = 'false';
    const value = titleEl.textContent.trim().slice(0, 80);
    if (commit && value && value !== original) {
      conv.title = value;
      conv.updatedAt = Date.now();
      saveAll();
    }
    renderSidebar();
    renderMessages();
  };
  titleEl.addEventListener('blur', () => finish(true), { once: true });
  titleEl.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); titleEl.blur(); }
    if (ev.key === 'Escape') { ev.preventDefault(); titleEl.textContent = original; titleEl.blur(); }
  });
}

function selectConversation(id) {
  if (busy) return;
  state.activeId = id;
  saveAll();
  renderSidebar();
  renderMessages();
  closeSidebarMobile();
  els.input.focus();
}

function deleteConversation(id) {
  const conv = state.conversations.find(c => c.id === id);
  if (!conv) return;
  if (conv.messages.length && !confirm('Delete "' + conv.title + '" and its messages? This cannot be undone.')) return;
  state.conversations = state.conversations.filter(c => c.id !== id);
  if (!state.conversations.length) state.conversations.push(newConversation('New order'));
  if (state.activeId === id) state.activeId = state.conversations[0].id;
  saveAll();
  renderSidebar();
  renderMessages();
}

/* --------------------------- messages ----------------------------- */

const STARTERS = [
  'Turn this client order into an MQL5 expert advisor: EURUSD, M15, breakout of the Asian session range, 0.5% risk per trade, trailing stop after 1R, no trading 30 minutes around high-impact news.',
  'Write an MQL4 indicator that plots the daily open, previous day high/low and the weekly open, with alerts when price closes beyond the previous day range.',
  'Write an MQL5 script that closes every position on the current symbol that is in profit, logs the result through ArmanLog, and refuses to run if the spread is above the configured limit.'
];

function renderMessages() {
  const conv = activeConv();
  els.messages.innerHTML = '';
  if (!conv || !conv.messages.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML = '<h1>What are we building?</h1>' +
      '<p>Paste a client order and MQL Studio writes the full file against your MQL-Pro-Workspace library.</p>' +
      '<div class="starters"></div>';
    const box = empty.querySelector('.starters');
    STARTERS.forEach(text => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'starter';
      b.textContent = text;
      b.addEventListener('click', () => { els.input.value = text; autoGrow(); els.input.focus(); });
      box.appendChild(b);
    });
    els.messages.appendChild(empty);
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  conv.messages.forEach((m, idx) => wrap.appendChild(messageEl(m, idx)));
  els.messages.appendChild(wrap);
  els.messages.scrollTop = els.messages.scrollHeight;
}

function messageEl(m, idx) {
  const row = document.createElement('div');
  row.className = 'msg ' + (m.role === 'user' ? 'user' : 'assistant');
  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = m.role === 'user' ? 'Order' : m.role === 'error' ? 'Error' : 'MQL Studio';
  row.appendChild(who);
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (m.role === 'user') {
    bubble.textContent = m.content;
  } else if (m.role === 'error') {
    bubble.innerHTML = renderErrorBlock(m.content, idx);
  } else {
    bubble.innerHTML = renderRich(m.content);
  }
  row.appendChild(bubble);
  return row;
}

function renderErrorBlock(text, idx) {
  return '<div class="err"><b>Could not get an answer.</b><br>' + escapeHtml(text) +
    '<br><br><button class="code-btn" data-act="retry" data-idx="' + idx + '">Try again</button></div>';
}

/* ------------------------ markdown-lite --------------------------- */

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderRich(text) {
  const s = String(text);
  const fence = /```([A-Za-z0-9_+#.-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = fence.exec(s)) !== null) {
    out += renderProse(s.slice(last, m.index));
    out += codeBlockHtml(m[1] || '', m[2].replace(/\s+$/, ''));
    last = fence.lastIndex;
  }
  const tail = s.slice(last);
  const open = tail.match(/```([A-Za-z0-9_+#.-]*)[ \t]*\r?\n?([\s\S]*)$/);
  if (open) {
    out += renderProse(tail.slice(0, open.index));
    out += codeBlockHtml(open[1] || '', open[2].replace(/\s+$/, ''));
  } else {
    out += renderProse(tail);
  }
  return out || '<p></p>';
}

function renderProse(chunk) {
  const text = chunk.replace(/^\s+|\s+$/g, '');
  if (!text) return '';
  const lines = text.split(/\r?\n/);
  let html = '';
  let listType = null;
  const closeList = () => { if (listType) { html += '</' + listType + '>'; listType = null; } };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^\s*#{1,4}\s+(.*)$/);
    if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (listType !== want) { closeList(); html += '<' + want + '>'; listType = want; }
      html += '<li>' + inlineFmt(ul ? ul[1] : ol[1]) + '</li>';
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    if (heading) { html += '<p><strong>' + inlineFmt(heading[1]) + '</strong></p>'; continue; }
    html += '<p>' + inlineFmt(line) + '</p>';
  }
  closeList();
  return html;
}

function inlineFmt(s) {
  let out = escapeHtml(s);
  out = out.replace(/`([^`]+)`/g, '<code class="inline">$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|\s)\*([^*\n]+)\*(?=\s|$)/g, '$1<em>$2</em>');
  return out;
}

function codeBlockHtml(lang, code) {
  const guessed = guessLang(lang, code);
  return '<div class="code" data-code="' + encodeURIComponent(code) + '">' +
    '<div class="code-head">' +
      '<span class="code-lang">' + escapeHtml(lang || guessed.toUpperCase()) + '</span>' +
      '<button class="code-btn" data-act="copy">Copy</button>' +
      '<button class="code-btn" data-act="dl" data-ext="mq5">Download .mq5</button>' +
      '<button class="code-btn" data-act="dl" data-ext="mq4">Download .mq4</button>' +
    '</div>' +
    '<pre><code>' + escapeHtml(code) + '</code></pre>' +
  '</div>';
}

function guessLang(lang, code) {
  const l = (lang || '').toLowerCase();
  if (l === 'mq5' || l === 'mql5') return 'mq5';
  if (l === 'mq4' || l === 'mql4') return 'mq4';
  if (/\bMqlTradeRequest\b|\bCTrade\b|#include\s*<Trade\/Trade\.mqh>/.test(code)) return 'mq5';
  if (/\bOrderSend\s*\(|\bOrderSelect\s*\(/.test(code)) return 'mq4';
  return 'mq5';
}

/* --------------------------- settings ----------------------------- */

function setStatus(kind, message) {
  if (!message) { els.settingsStatus.hidden = true; els.settingsStatus.textContent = ''; return; }
  els.settingsStatus.hidden = false;
  els.settingsStatus.className = 'status ' + (kind || '');
  els.settingsStatus.textContent = message;
}

function refreshKeyState() {
  if (apiKey) {
    els.keyState.textContent = 'Key saved · ' + (state.settings.model || 'no model yet');
    els.keyState.classList.add('on');
    els.apiKey.placeholder = 'Saved in this browser — paste a new key to replace it';
  } else {
    els.keyState.textContent = 'No API key saved';
    els.keyState.classList.remove('on');
    els.apiKey.placeholder = 'AIza…';
  }
}

function openSettings() {
  els.apiKey.value = '';
  refreshKeyState();
  renderModelSelect();
  setStatus(null, '');
  els.overlay.hidden = false;
  setTimeout(() => els.apiKey.focus(), 30);
}

function closeSettings() {
  els.overlay.hidden = true;
}

function renderModelSelect() {
  const sel = els.modelSelect;
  sel.innerHTML = '';
  if (!apiKey) {
    sel.disabled = true;
    const o = document.createElement('option');
    o.textContent = 'Save a key first';
    o.value = '';
    sel.appendChild(o);
    return;
  }
  const models = state.settings.models || [];
  if (!models.length) {
    sel.disabled = true;
    const o = document.createElement('option');
    o.textContent = 'No models loaded — press "Refresh model list"';
    o.value = '';
    sel.appendChild(o);
    return;
  }
  sel.disabled = false;
  const recommended = pickDefault(models, '');
  const sorted = models.slice().sort((a, b) => {
    if (a.name === recommended) return -1;
    if (b.name === recommended) return 1;
    return a.name.localeCompare(b.name);
  });
  for (const m of sorted) {
    const o = document.createElement('option');
    o.value = m.name;
    o.textContent = (m.display || m.name) + (m.name === recommended ? '  (recommended)' : '') + '  ·  ' + m.name;
    if (m.name === state.settings.model) o.selected = true;
    sel.appendChild(o);
  }
  if (!state.settings.model || !models.some(m => m.name === state.settings.model)) {
    state.settings.model = recommended;
    sel.value = recommended;
    saveAll();
  }
}

function pickDefault(models, current) {
  if (current && models.some(m => m.name === current)) return current;
  const score = n => {
    let s = 0;
    const v = parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
    s += v * 100;
    if (/flash/.test(n)) s += 60;
    if (/pro/.test(n)) s += 20;
    if (/lite/.test(n)) s -= 40;
    if (/exp|preview|thinking|tts|image|audio|live/.test(n)) s -= 90;
    if (/latest/.test(n)) s += 10;
    return s;
  };
  const sorted = models.slice().sort((a, b) => score(b.name) - score(a.name));
  return sorted.length ? sorted[0].name : '';
}

async function loadModels(report) {
  if (!apiKey) {
    if (report) setStatus('bad', 'Paste a Gemini API key first.');
    return false;
  }
  if (report) setStatus('', 'Loading the model list from Google…');
  let res;
  try {
    res = await fetch(API_ROOT + '/models?pageSize=1000&key=' + encodeURIComponent(apiKey));
  } catch (e) {
    const msg = friendlyError(e);
    if (report) setStatus('bad', msg);
    renderModelSelect();
    return false;
  }
  if (!res.ok) {
    const err = await apiError(res);
    const msg = friendlyError(err);
    if (report) setStatus('bad', msg);
    renderModelSelect();
    return false;
  }
  let data;
  try {
    data = await res.json();
  } catch (e) {
    if (report) setStatus('bad', 'Google replied with something that is not JSON. Raw reply: ' + (e && e.message ? e.message : String(e)));
    return false;
  }
  const raw = Array.isArray(data.models) ? data.models : [];
  const models = raw
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => ({
      name: String(m.name || '').replace(/^models\//, ''),
      display: m.displayName || String(m.name || '').replace(/^models\//, ''),
      description: m.description || ''
    }))
    .filter(m => m.name && !/embedding|aqa|imagen|veo|tts|native-audio|live/i.test(m.name));

  state.settings.models = models;
  if (!models.length) {
    if (report) setStatus('bad', 'Google returned no models that support generateContent for this key. The key may have no Gemini API access. Raw reply: ' + JSON.stringify(data).slice(0, 400));
    renderModelSelect();
    saveAll();
    return false;
  }
  state.settings.model = pickDefault(models, state.settings.model);
  saveAll();
  renderModelSelect();
  refreshKeyState();
  if (report) {
    setStatus('ok', 'Key accepted. ' + models.length + ' models available; using ' + state.settings.model + '. You can change it in the dropdown above.');
  }
  return true;
}

/* ----------------------------- errors ----------------------------- */

async function apiError(res) {
  let raw = '';
  try { raw = await res.text(); } catch (e) { raw = ''; }
  let detail = raw || ('HTTP ' + res.status + ' ' + res.statusText);
  let apiStatus = '';
  let apiMessage = '';
  try {
    const j = JSON.parse(raw);
    if (j && j.error) {
      apiStatus = j.error.status || '';
      apiMessage = j.error.message || '';
      detail = (apiStatus ? apiStatus + ': ' : '') + (apiMessage || raw);
    }
  } catch (e) { /* not JSON */ }
  const err = new Error(detail);
  err.httpStatus = res.status;
  err.apiStatus = apiStatus;
  err.apiMessage = apiMessage;
  err.raw = raw;
  err.fromApi = true;
  return err;
}

function friendlyError(err) {
  const detail = (err && (err.apiMessage || err.message)) || String(err);
  const raw = err && err.raw ? ' Raw reply: ' + String(err.raw).slice(0, 500) : '';
  const status = err && err.httpStatus;
  const model = state.settings.model || 'the selected model';

  if (!err || !err.fromApi) {
    if (err && err.userFacing) return detail;
    return 'Network request failed, so the browser never reached Google. Check the connection (or an ad-blocker / proxy blocking generativelanguage.googleapis.com) and try again. Detail: ' + detail;
  }
  if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(detail)) {
    return 'Google rejected the API key (400 ' + detail + '). Copy the key again from aistudio.google.com/apikey and save it in Settings.' + raw;
  }
  if (status === 400) {
    return 'Google rejected the request (400 ' + detail + '). Usually this means the key is malformed or the model name is not valid for this API version.' + raw;
  }
  if (status === 401) {
    return 'Google did not accept the key (401 ' + detail + '). Save a fresh key in Settings.' + raw;
  }
  if (status === 403) {
    return 'This key is not allowed to use the Gemini API (403 ' + detail + '). Check that the Gemini API is enabled for the key\'s project.' + raw;
  }
  if (status === 404) {
    return 'Model "' + model + '" is not available to this key (404 ' + detail + '). Open Settings, refresh the model list and pick another model.' + raw;
  }
  if (status === 429) {
    return 'Quota exceeded (429 ' + detail + '). The free tier has per-minute and per-day limits; wait a minute and try again, or use a key with billing enabled.' + raw;
  }
  if (status >= 500) {
    return 'Google\'s API is having trouble right now (' + status + ' ' + detail + '). Nothing is wrong with your setup; try again in a moment.' + raw;
  }
  return 'Gemini returned an error (' + status + ' ' + detail + ').' + raw;
}

function userError(message) {
  const e = new Error(message);
  e.userFacing = true;
  return e;
}

/* --------------------------- gemini call -------------------------- */

function extractText(payload) {
  if (!payload || !Array.isArray(payload.candidates)) return '';
  let out = '';
  for (const cand of payload.candidates) {
    const parts = cand && cand.content && cand.content.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) if (typeof p.text === 'string') out += p.text;
    }
  }
  return out;
}

async function callGemini(conv, onDelta) {
  if (!apiKey) throw userError('No API key saved. Open Settings and paste your Gemini API key.');
  if (!state.settings.model) throw userError('No model selected. Open Settings, save your key and choose a model.');

  const contents = conv.messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .filter(m => m.content && m.content.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  if (!contents.length) throw userError('Nothing to send yet.');

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents,
    generationConfig: { temperature: 0.35, topP: 0.95, maxOutputTokens: 8192 }
  };
  const url = API_ROOT + '/models/' + encodeURIComponent(state.settings.model) +
    ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(apiKey);

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (e) {
    throw e; // network failure - friendlyError handles it
  }
  if (!res.ok) throw await apiError(res);

  const ctype = res.headers.get('content-type') || '';
  let full = '';

  if (res.body && typeof res.body.getReader === 'function' && /event-stream/.test(ctype)) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let blocked = '';
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      buffer += decoder.decode(step.value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let json;
        try { json = JSON.parse(payload); } catch (e) { continue; }
        if (json.promptFeedback && json.promptFeedback.blockReason) {
          blocked = json.promptFeedback.blockReason;
        }
        const piece = extractText(json);
        if (piece) { full += piece; onDelta(full); }
      }
    }
    if (!full.trim() && blocked) {
      throw userError('Google blocked this request (' + blocked + '). Rephrase the order without anything that looks like harmful content.');
    }
  } else {
    let json;
    try { json = await res.json(); } catch (e) { throw userError('Google replied with something that is not JSON.'); }
    if (json.promptFeedback && json.promptFeedback.blockReason) {
      throw userError('Google blocked this request (' + json.promptFeedback.blockReason + ').');
    }
    full = extractText(json);
    if (full) onDelta(full);
    if (!full.trim()) {
      const cand = (json.candidates && json.candidates[0]) || {};
      const reason = cand.finishReason || 'no text returned';
      throw userError('Google returned an empty answer (' + reason + '). Try again, or switch to another model in Settings.');
    }
  }

  if (!full.trim()) {
    throw userError('Google returned an empty answer. Try again, or switch to another model in Settings.');
  }
  return full;
}

/* ---------------------------- sending ----------------------------- */

function titleFrom(text) {
  const first = text.split(/\r?\n/).find(l => l.trim()) || 'New order';
  const clean = first.replace(/^[#*\-\s]+/, '').trim();
  return (clean.length > 52 ? clean.slice(0, 52).replace(/\s+\S*$/, '') + '…' : clean) || 'New order';
}

async function send() {
  if (busy) return;
  const text = els.input.value.trim();
  if (!text) return;
  const conv = activeConv();
  if (!conv) return;
  conv.messages.push({ role: 'user', content: text, ts: Date.now() });
  if (!conv.title || conv.title === 'New order') conv.title = titleFrom(text);
  conv.updatedAt = Date.now();
  els.input.value = '';
  autoGrow();
  saveAll();
  renderSidebar();
  renderMessages();
  await runTurn(conv);
}

async function runTurn(conv) {
  busy = true;
  els.sendBtn.disabled = true;
  const placeholder = { role: 'assistant', content: '', ts: Date.now(), pending: true };
  conv.messages.push(placeholder);
  renderMessages();
  scrollDown();

  let lastPaint = 0;
  const paint = txt => {
    placeholder.content = txt;
    const now = Date.now();
    if (now - lastPaint > 110) { lastPaint = now; paintLast(txt, true); }
  };

  try {
    const answer = await callGemini(conv, paint);
    placeholder.content = answer;
    delete placeholder.pending;
    conv.updatedAt = Date.now();
    saveAll();
  } catch (err) {
    conv.messages = conv.messages.filter(m => m !== placeholder);
    conv.messages.push({ role: 'error', content: friendlyError(err), ts: Date.now() });
    saveAll();
    toast('Request failed — the reason is in the conversation.');
  } finally {
    busy = false;
    els.sendBtn.disabled = false;
    renderMessages();
    scrollDown();
    els.input.focus();
  }
}

function paintLast(text, typing) {
  const bubbles = els.messages.querySelectorAll('.msg.assistant .bubble');
  const bubble = bubbles[bubbles.length - 1];
  if (!bubble) return;
  bubble.innerHTML = renderRich(text) + (typing ? '<div class="typing"><i></i><i></i><i></i></div>' : '');
  scrollDown();
}

function scrollDown() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

function autoGrow() {
  els.input.style.height = 'auto';
  els.input.style.height = Math.min(els.input.scrollHeight, 220) + 'px';
}

/* --------------------------- code actions ------------------------- */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e2) {
      return false;
    }
  }
}

function suggestName(code, ext, conv) {
  let base = '';
  const m = code.match(/(?:\/\/\|?\s*(?:Name|Title|EA|Indicator|Script)\s*[:=]\s*)([A-Za-z0-9 _.-]{3,48})/i);
  if (m) base = m[1];
  if (!base) {
    const prop = code.match(/#property\s+(?:indicator_)?(?:short_name|description)\s+"([^"]{3,60})"/i);
    if (prop) base = prop[1];
  }
  if (!base && conv) base = conv.title;
  base = String(base || 'mql-file')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return (base || 'mql-file') + '.' + ext;
}

function downloadCode(code, ext, conv) {
  const name = suggestName(code, ext, conv);
  const text = code.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 800);
  toast('Saved ' + name);
}

function codeFromBlock(el) {
  const raw = el.getAttribute('data-code') || '';
  try { return decodeURIComponent(raw); } catch (e) { return raw; }
}

/* --------------------------- open in Claude ----------------------- */

function transcriptFor(conv) {
  const out = ['MQL Studio conversation: ' + conv.title, ''];
  for (const m of conv.messages) {
    if (m.role === 'user') out.push('--- Client order / my message ---', m.content, '');
    else if (m.role === 'assistant') out.push('--- MQL Studio draft ---', m.content, '');
  }
  out.push('--- end ---');
  return out.join('\n');
}

async function openInClaude() {
  const conv = activeConv();
  if (!conv || !conv.messages.length) { toast('Nothing to copy yet — send an order first.'); return; }
  const win = window.open('https://claude.ai/new', '_blank');
  const ok = await copyText(transcriptFor(conv));
  if (ok) toast('Conversation copied. Paste it into Claude with Cmd/Ctrl+V.');
  else toast('Could not copy automatically. Select the text in the conversation and copy it manually.');
  if (!win) toast('Popup blocked — open claude.ai/new yourself and paste.');
}

/* ------------------------------ toast ----------------------------- */

let toastTimer = null;
function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3200);
}

/* ----------------------------- wiring ----------------------------- */

function openSidebarMobile() { els.sidebar.classList.add('open'); }
function closeSidebarMobile() { els.sidebar.classList.remove('open'); }

document.addEventListener('DOMContentLoaded', () => {
  loadAll();
  renderSidebar();
  renderMessages();
  renderModelSelect();
  refreshKeyState();
  autoGrow();

  document.getElementById('newChat').addEventListener('click', () => {
    if (busy) return;
    const conv = newConversation('New order');
    state.conversations.push(conv);
    state.activeId = conv.id;
    saveAll();
    renderSidebar();
    renderMessages();
    closeSidebarMobile();
    els.input.focus();
  });

  document.getElementById('openSettings').addEventListener('click', openSettings);
  document.getElementById('closeSettings').addEventListener('click', closeSettings);
  els.overlay.addEventListener('click', ev => { if (ev.target === els.overlay) closeSettings(); });

  document.getElementById('openSidebar').addEventListener('click', openSidebarMobile);
  document.getElementById('closeSidebar').addEventListener('click', closeSidebarMobile);

  document.getElementById('saveKey').addEventListener('click', async () => {
    const value = els.apiKey.value.trim();
    if (!value) { setStatus('bad', 'Paste a key first (it looks like AIza…).'); return; }
    apiKey = value;
    try { localStorage.setItem(LS_KEY, apiKey); } catch (e) { setStatus('bad', 'This browser refused to store the key (storage blocked).'); }
    els.apiKey.value = '';
    refreshKeyState();
    await loadModels(true);
  });

  document.getElementById('clearKey').addEventListener('click', () => {
    if (!apiKey) { setStatus('', 'No key is saved.'); return; }
    if (!confirm('Forget the saved API key in this browser?')) return;
    apiKey = '';
    try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ }
    state.settings.models = [];
    state.settings.model = '';
    saveAll();
    refreshKeyState();
    renderModelSelect();
    setStatus('ok', 'Key removed from this browser.');
  });

  document.getElementById('refreshModels').addEventListener('click', () => { loadModels(true); });

  els.modelSelect.addEventListener('change', () => {
    state.settings.model = els.modelSelect.value;
    saveAll();
    refreshKeyState();
    setStatus('ok', 'Using ' + state.settings.model + '.');
  });

  document.getElementById('openInClaude').addEventListener('click', openInClaude);

  els.composer.addEventListener('submit', ev => { ev.preventDefault(); send(); });

  els.input.addEventListener('input', autoGrow);
  els.input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      send();
    }
  });

  els.messages.addEventListener('click', async ev => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    if (act === 'retry') {
      const conv = activeConv();
      if (!conv || busy) return;
      const idx = Number(btn.getAttribute('data-idx'));
      const msg = conv.messages[idx];
      if (msg && msg.role === 'error') conv.messages.splice(idx, 1);
      saveAll();
      renderMessages();
      await runTurn(conv);
      return;
    }
    const block = btn.closest('.code');
    if (!block) return;
    const code = codeFromBlock(block);
    if (act === 'copy') {
      const ok = await copyText(code);
      toast(ok ? 'Code copied.' : 'Copy failed — select the code and copy it manually.');
      if (ok) {
        const old = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = old; }, 1400);
      }
    } else if (act === 'dl') {
      downloadCode(code, btn.getAttribute('data-ext') || 'mq5', activeConv());
    }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && !els.overlay.hidden) closeSettings();
  });

  window.addEventListener('beforeunload', saveAll);
});
