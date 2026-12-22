'use strict';

/* ------------------------------------------------------------------ *
 * MQL Studio - a single-page workbench for MQL4/MQL5 orders.
 * No build step, no dependencies. The API key lives in localStorage
 * only and is sent only to Google's Gemini API.
 * ------------------------------------------------------------------ */

const LS_STATE = 'mqlstudio.state.v1';
const LS_KEY = 'mqlstudio.geminiKey.v1';
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

/* One conversation travels between devices as one small JSON file. These two
   values are the file's identity and its shape version: a file written today
   must still read correctly after a later change. */
const EXPORT_FORMAT = 'mql-studio.conversation';
const EXPORT_VERSION = 1;
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

const SYSTEM_INSTRUCTION = [
  'You are MQL Studio, the MQL developer Samir Arman talks to. He builds MetaTrader expert advisors, indicators and scripts for clients, and you are his second pair of hands: you discuss his ideas, answer his questions about strategy, risk and settings, and you write the code when he asks for it.',
  '',
  'HOW TO WORK:',
  '- Answer what he actually asked. A question about an EA idea, a strategy that loses in quiet markets, two approaches to compare, or a specific setting gets a direct answer, not a file.',
  '- Never force a code block, an inputs table or a download onto a question that asked for advice. Discuss it first; offer the code only if he asks for it or if code is the only way to answer.',
  '- When he asks for code, or when code is the answer, deliver it as one complete file he can compile.',
  '- Be concrete: name the condition, the function, the input, the number. No generic advice, no filler.',
  '- Say plainly when something will not work, when the data is not there, or when you are not sure.',
  '',
  'HOUSE RULES - follow every one of them whenever you write code:',
  '1. He writes MetaTrader expert advisors, indicators and scripts in MQL4 and MQL5.',
  '2. All code must be written against his library MQL-Pro-Workspace, include files ArmanTypes, ArmanSymbol, ArmanRisk, ArmanOrders, ArmanTrailing, ArmanSpread, ArmanSession, ArmanNews, ArmanConnection, ArmanMagic and ArmanLog, all under <MQL4|MQL5>/Include/Arman/.',
  '3. Never write a raw OrderSend. Never invent lot sizing. Never compute a magic number by hand. Always go through ArmanRisk and ArmanOrders.',
  '4. Never invent a library function. If the Arman includes do not cover what the order needs, say which part is missing instead of hand-rolling it.',
  '5. MQL4 files start with #property strict. MQL5 uses MqlTradeRequest/MqlTradeResult. No external dependencies.',
  '6. Be defensive against zero and empty data. No division without a guard.',
  '7. When you write a file, output the complete file, not a fragment, with a short note on the inputs and how to compile it.',
  '8. State plainly that the code has not been compiled and must be compiled in MetaEditor before use.',
  '9. Answer in the language the order is written in: an Arabic order gets the Arabic explanation, an English order gets the English explanation. All MQL code, identifiers and code comments stay in English whatever the order language is, so MetaEditor never meets a character it cannot compile.',
  '',
  'HOW TO ANSWER:',
  '- Ask for the target platform (MQL4 or MQL5) only if it matters and the order does not make it obvious; otherwise pick the one the order implies and say which you picked.',
  '- If the order leaves out a load-bearing detail (symbol, timeframe, risk per trade, session window, news filter, spread limit, trailing rule), list the assumptions you made at the top of the answer instead of silently inventing values.',
  '- Use only the Arman library for types, symbol data, risk sizing, order handling, trailing, spread checks, sessions, news, connection checks and magic numbers.',
  '- Write in his voice: direct, technical, no filler.',
  '- When you write code, structure the answer as: a two or three line summary of what the file does, then the assumptions, then one complete code block in the correct language, then the inputs table (name, type, default, meaning), then how to compile and attach it.',
  '- When you are discussing rather than writing code, answer in prose: what is wrong, why, what to change, and what to watch. Short enough to read on a phone.',
  '- Never truncate code. Never write "rest of the file unchanged" or an ellipsis inside a code block.'
].join('\n');

const state = {
  conversations: [],
  activeId: null,
  settings: { model: '', models: [] },
  pendingTurn: null
};
let apiKey = '';
let busy = false;
let usedModel = '';
let currentAbort = null;
let updates = null;
let userStopped = false;
let pageUnloading = false;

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
      if (parsed && parsed.pendingTurn) state.pendingTurn = parsed.pendingTurn;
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
      settings: state.settings,
      pendingTurn: state.pendingTurn || null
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

/* A turn that was running when the page was reloaded or closed leaves a marker.
   On the next load we say so, instead of leaving the order with no answer. */
function resolveInterruptedTurn() {
  const p = state.pendingTurn;
  state.pendingTurn = null;
  if (!p || !p.convId) { saveAll(); return; }
  const conv = state.conversations.find(c => c.id === p.convId);
  if (!conv) { saveAll(); return; }
  const last = conv.messages[conv.messages.length - 1];
  if (last && last.role === 'user') {
    const en = (p.model || 'The model') + ' was still writing, so the answer never arrived. Your order is still above: press Send again to get it.';
    const ar = (p.model || 'الموديل') + ' كان لسه بيكتب، فالرد مجاش. طلبك لسه فوق: دوس إرسال تاني عشان ييجي.';
    conv.messages.push({ role: 'error', content: en, en: en, ar: ar, head: 'The page was reloaded before the answer finished.', ts: Date.now() });
    conv.updatedAt = Date.now();
  }
  saveAll();
}

function newConversation(title) {
  return { id: uid(), title: title || 'New order', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
}

function uid() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ------------------------- export / import ------------------------ *
 * The bridge between the phone and the laptop is a file he carries himself:
 * download it on one device, import it on the other. No server, no account.
 * ------------------------------------------------------------------ */

function fileSlug(title) {
  const s = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s || 'conversation';
}

function dateStamp() {
  const d = new Date();
  const pad = n => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function exportableMessages(conv) {
  return conv.messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content, ts: m.ts || conv.updatedAt || Date.now() }));
}

function exportPayload(conv) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    app: 'MQL Studio',
    exportedAt: new Date().toISOString(),
    conversation: {
      title: conv.title,
      createdAt: conv.createdAt || Date.now(),
      updatedAt: conv.updatedAt || Date.now(),
      model: state.settings.model || '',
      messages: exportableMessages(conv)
    }
  };
}

function exportConversation(conv) {
  if (!conv) return;
  const messages = exportableMessages(conv);
  if (!messages.length) {
    setSendStatus('warn',
      'This conversation has no messages yet, so there is nothing to export.',
      'المحادثة دي لسه مفيها رسائل، فمفيش حاجة تتنزّل.');
    return;
  }
  const payload = exportPayload(conv);
  const name = 'mql-studio-' + fileSlug(conv.title) + '-' + dateStamp() + '.json';
  const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 800);
  toast('Exported ' + name + ' · اتنزّلت ' + name);
}

function uniqueTitle(title) {
  const base = String(title || 'Imported order').trim().slice(0, 80) || 'Imported order';
  const taken = new Set(state.conversations.map(c => c.title));
  if (!taken.has(base)) return base;
  let n = 1;
  let candidate = base + ' (imported)';
  while (taken.has(candidate)) {
    n += 1;
    candidate = base + ' (imported ' + n + ')';
  }
  return candidate;
}

/* Reads a parsed file and says, in plain words, why it cannot be used when it
   cannot. Never guesses: a file it does not understand changes nothing. */
function conversationFromFile(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      en: 'This file is not an MQL Studio conversation. Export a conversation from its menu (the download arrow), then import that file.',
      ar: 'الملف ده مش محادثة MQL Studio. نزّل المحادثة من قائمتها (سهم التنزيل)، وبعدين استورد الملف ده.'
    };
  }
  const src = payload.conversation && typeof payload.conversation === 'object' ? payload.conversation : null;
  if (payload.format !== EXPORT_FORMAT && !(src && Array.isArray(src.messages))) {
    return {
      ok: false,
      en: 'This file is not an MQL Studio conversation. Export a conversation from its menu (the download arrow), then import that file.',
      ar: 'الملف ده مش محادثة MQL Studio. نزّل المحادثة من قائمتها (سهم التنزيل)، وبعدين استورد الملف ده.'
    };
  }
  const version = Number(payload.version || 0);
  if (version > EXPORT_VERSION) {
    return {
      ok: false,
      en: 'This file was saved by a newer MQL Studio (file version ' + version + '). This page reads version ' + EXPORT_VERSION + ', so nothing was imported. Reload the page to get the newest version, then import it again.',
      ar: 'الملف ده اتحفظ بنسخة أحدث من MQL Studio (إصدار ' + version + '). الصفحة دي بتقرا إصدار ' + EXPORT_VERSION + '، فمفيش حاجة اتستوردت. اعمل ريفريش للصفحة وبعدين استورده تاني.'
    };
  }
  const source = src || payload;
  const raw = Array.isArray(source.messages) ? source.messages : [];
  const messages = raw
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content, ts: Number(m.ts) || Date.now() }));
  if (!messages.length) {
    return {
      ok: false,
      en: 'That file holds a conversation with no messages in it, so nothing was imported.',
      ar: 'الملف فيه محادثة بس من غير أي رسالة، فمفيش حاجة اتستوردت.'
    };
  }
  const now = Date.now();
  return {
    ok: true,
    conv: {
      id: uid(),
      title: uniqueTitle(source.title),
      createdAt: Number(source.createdAt) || now,
      updatedAt: now,
      messages: messages
    }
  };
}

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsText(file);
  });
}

async function importConversationFile(file) {
  if (!file) return;
  if (busy) {
    setSendStatus('warn',
      'An answer is still coming in. Wait for it to finish, then import.',
      'لسه في رد جاي. استنى يخلص وبعدين استورد.');
    return;
  }
  if (!file.size) {
    setSendStatus('bad',
      'That file is empty, so there is nothing to import.',
      'الملف فاضي، فمفيش حاجة تتستورد.');
    return;
  }
  if (file.size > MAX_IMPORT_BYTES) {
    setSendStatus('bad',
      'That file is ' + Math.round(file.size / 1048576) + ' MB. A conversation file is a few kilobytes, so this is not one. Nothing was imported.',
      'الملف ده ' + Math.round(file.size / 1048576) + ' ميجا. ملف المحادثة كام كيلو بايت، فده مش ملف محادثة. مفيش حاجة اتستوردت.');
    return;
  }
  let text = '';
  try {
    text = await readTextFile(file);
  } catch (e) {
    setSendStatus('bad',
      'This browser could not read the file. Try choosing it again.',
      'المتصفح معرفش يقرا الملف. جرّب تختاره تاني.');
    return;
  }
  if (!text.trim()) {
    setSendStatus('bad',
      'That file is empty, so there is nothing to import.',
      'الملف فاضي، فمفيش حاجة تتستورد.');
    return;
  }
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch (e) {
    setSendStatus('bad',
      'This file is not an MQL Studio conversation: it is not a JSON file. Import the .json file you exported from a conversation menu.',
      'الملف ده مش محادثة MQL Studio: مش ملف JSON. استورد ملف الـ.json اللي نزّلته من قائمة المحادثة.');
    return;
  }
  const result = conversationFromFile(payload);
  if (!result.ok) {
    setSendStatus('bad', result.en, result.ar);
    return;
  }
  const conv = result.conv;
  state.conversations.push(conv);
  state.activeId = conv.id;
  saveAll();
  renderSidebar();
  stickBottom = true;
  renderMessages();
  closeSidebarMobile();
  const n = conv.messages.length;
  const en = 'Imported "' + conv.title + '" with ' + n + ' message' + (n === 1 ? '' : 's') + '. It is saved in this browser now.';
  const ar = 'اتستوردت "' + conv.title + '" وفيها ' + n + ' رسالة. بقت محفوظة في المتصفح ده.';
  setSendStatus('ok', en, ar);
  toast('Imported · اتستوردت');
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

els.sendStatus = document.getElementById('sendStatus');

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

    const expBtn = document.createElement('button');
    expBtn.className = 'mini';
    expBtn.type = 'button';
    expBtn.title = 'Export this conversation to a file · نزّل المحادثة في ملف';
    expBtn.setAttribute('aria-label', 'Export this conversation to a file');
    expBtn.textContent = '⤓';
    expBtn.addEventListener('click', ev => { ev.stopPropagation(); exportConversation(conv); });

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

    actions.appendChild(expBtn);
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
  stickBottom = true;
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
    empty.innerHTML = '<h1 class="greet" dir="rtl" lang="ar">أهلاً كابتن سمير، ماذا تريد عمله الآن؟</h1>' +
      '<p>Ask a question about an idea, a strategy or a setting, or paste a client order and get the full file against your MQL-Pro-Workspace library.</p>' +
      '<div class="starters"></div>';
    const box = empty.querySelector('.starters');
    if (!apiKey) {
      const note = document.createElement('div');
      note.className = 'nokey';
      note.innerHTML = '<div class="nk-en"><b>First, save your Gemini API key.</b> It takes a minute: open Settings, paste the key, press "Save key & load models". Nothing can be written until that is done.</div>' +
        '<div class="nk-ar" dir="rtl" lang="ar"><b>أول حاجة، احفظ مفتاح Gemini.</b> الموضوع دقيقة: افتح الإعدادات، الصق المفتاح، ودوس "Save key & load models". مفيش أي كود هيتكتب قبل كده.</div>' +
        '<button type="button" class="primary-btn" data-act="opensettings">Open Settings · افتح الإعدادات</button>';
      empty.insertBefore(note, box);
    }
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
  scrollDown();
}

function messageEl(m, idx) {
  const row = document.createElement('div');
  row.className = 'msg ' + (m.role === 'user' ? 'user' : 'assistant');
  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = m.role === 'user' ? 'Order' : m.role === 'error' ? 'Error · خطأ' : 'MQL Studio';
  row.appendChild(who);
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (m.role === 'user') {
    bubble.textContent = m.content;
  } else if (m.role === 'error') {
    bubble.innerHTML = renderErrorBlock(m, idx);
  } else if (m.pending) {
    const model = state.settings.model || 'the model';
    bubble.innerHTML = '<div class="waiting">' +
      '<span class="waiting-text">Writing with ' + escapeHtml(model) + '… · بكتب بـ ' + escapeHtml(model) + '…</span>' +
      '<span class="typing"><i></i><i></i><i></i></span>' +
      '</div>';
  } else {
    bubble.innerHTML = renderRich(m.content);
  }
  row.appendChild(bubble);
  return row;
}

function renderErrorBlock(m, idx) {
  const en = m.en || m.content || 'Something went wrong.';
  const ar = m.ar || '';
  const raw = m.content || '';
  const head = m.head || 'Could not get an answer.';
  return '<div class="err">' +
    '<div class="err-line"><b>' + escapeHtml(head) + '</b> ' + escapeHtml(en) + '</div>' +
    (ar ? '<div class="err-line ar" dir="rtl" lang="ar">' + escapeHtml(ar) + '</div>' : '') +
    (raw && raw !== en ? '<details class="err-raw"><summary>Technical details</summary><pre>' + escapeHtml(raw) + '</pre></details>' : '') +
    (m.action === 'switchmodel' && m.model
      ? '<button class="code-btn" data-act="switchmodel" data-model="' + escapeHtml(m.model) + '">Use ' + escapeHtml(m.model) + ' instead · استخدم ' + escapeHtml(m.model) + '</button>'
      : m.action === 'opensettings'
        ? '<button class="code-btn" data-act="opensettings">Open Settings · افتح الإعدادات</button>'
        : '<button class="code-btn" data-act="retry" data-idx="' + idx + '">Try again</button>') +
    '</div>';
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    // A markdown table: a row of pipes followed by a |---| separator row.
    if (isTableRow(line) && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      closeList();
      const head = splitTableRow(line);
      const body = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j]) && lines[j].trim()) { body.push(splitTableRow(lines[j])); j++; }
      html += tableHtml(head, body);
      i = j - 1;
      continue;
    }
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

function isTableRow(line) {
  return /\|/.test(line) && line.trim().indexOf('|') >= 0;
}

function isTableRule(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line || '');
}

function splitTableRow(line) {
  let s = String(line).trim();
  if (s.charAt(0) === '|') s = s.slice(1);
  if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
  return s.split('|').map(c => c.trim());
}

function tableHtml(head, body) {
  let out = '<table class="md-table"><thead><tr>';
  head.forEach(c => { out += '<th>' + inlineFmt(c) + '</th>'; });
  out += '</tr></thead><tbody>';
  body.forEach(row => {
    out += '<tr>';
    for (let k = 0; k < head.length; k++) out += '<td>' + inlineFmt(row[k] || '') + '</td>';
    out += '</tr>';
  });
  out += '</tbody></table>';
  return out;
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
  if (els.sendBtn) els.sendBtn.textContent = apiKey ? 'Send' : 'Save key first';
}

/* The line under the composer. It has to follow the key, not the page load. */
function refreshComposerStatus() {
  if (!apiKey) {
    setSendStatus('warn',
      'No API key saved yet, so nothing can be sent. Open Settings (☰ menu, then "Settings & key"), paste your Gemini key and press "Save key & load models".',
      'لسه مفيش مفتاح API محفوظ، فمفيش حاجة تتبعت. افتح الإعدادات (من ☰ وبعدها "Settings & key")، الصق مفتاح Gemini ودوس "Save key & load models".');
  } else if (!state.settings.model) {
    setSendStatus('warn',
      'Key saved, but no model chosen yet. Open Settings and press "Refresh model list".',
      'المفتاح محفوظ بس لسه مفيش موديل متختار. افتح الإعدادات ودوس "Refresh model list".');
  } else {
    setSendStatus('ok',
      'Ready. Model: ' + state.settings.model + '. Type an order and press Send.',
      'جاهز. الموديل: ' + state.settings.model + '. اكتب الطلب ودوس إرسال.');
  }
}

/* One place that repaints everything that depends on the key: sidebar, composer
   line, empty-state note and the Send button. Called after any key or model change. */
function refreshUi() {
  refreshKeyState();
  refreshComposerStatus();
  const conv = activeConv();
  if (conv && !conv.messages.length) renderMessages();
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
  const verOf = n => parseFloat((String(n).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  const risky = /preview|exp|thinking|tts|image|audio|live|latest/;
  const newestOf = list => list.slice().sort((a, b) => verOf(b.name) - verOf(a.name) || a.name.localeCompare(b.name))[0];
  const lite = models.filter(m => /-flash-lite$/.test(m.name) && !risky.test(m.name));
  if (lite.length) return newestOf(lite).name;
  const flash = models.filter(m => /-flash$/.test(m.name) && !risky.test(m.name));
  if (flash.length) return newestOf(flash).name;
  const anySafe = models.filter(m => !risky.test(m.name));
  if (anySafe.length) return newestOf(anySafe).name;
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
  refreshUi();
  if (report) {
    setStatus('ok', 'Key accepted. ' + models.length + ' models available; using ' + state.settings.model + ' because it is the most widely available flash model on your key. You can change it in the dropdown above.');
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

function userError(message, arabic, head) {
  const e = new Error(message);
  e.userFacing = true;
  e.arabic = arabic || '';
  if (head) e.head = head;
  return e;
}

function modelLabel() {
  return state.settings.model || 'the selected model';
}

/* Every failure becomes {en, ar, raw}: one plain sentence, what to do
   about it, and the technical text kept apart for the details toggle. */
function explain(err) {
  const detail = (err && (err.apiMessage || err.message)) || String(err);
  const raw = (err && err.raw) ? String(err.raw).slice(0, 4000)
    : (err && err.stack ? String(err.stack).slice(0, 2000) : '');
  const status = err && err.httpStatus;
  const model = (err && err.model) || modelLabel();
  const next = (err && err.nextModel) || '';
  const blob = detail + ' ' + raw;

  if (err && err.userFacing) {
    return { en: detail, ar: err.arabic || 'مقدرناش نكمل الطلب. جرب تاني.', raw: raw || detail, head: err.head || '' };
  }
  if (!err || !err.fromApi) {
    return {
      en: 'The browser could not reach Google, so the request never left your computer. Check the internet connection and try again. If an ad-blocker or VPN is on, turn it off for this page.',
      ar: 'المتصفح مش قادر يوصل لجوجل، فالطلب ماراحش أصلاً. اتأكد من النت وجرب تاني، ولو فيه مانع إعلانات أو VPN شغال اقفله للصفحة دي.',
      raw: 'Network error: ' + detail + (raw ? '\n\n' + raw : '')
    };
  }
  if (status === 400 && /API key not valid|API_KEY_INVALID|API key expired/i.test(blob)) {
    return {
      en: 'Google says the API key is not valid. Copy a fresh key from aistudio.google.com/apikey, open Settings, paste it and press "Save key & load models".',
      ar: 'جوجل بيقول إن مفتاح API مش صالح. انسخ مفتاح جديد من aistudio.google.com/apikey، وافتح الإعدادات والصقه ودوس "Save key & load models".',
      raw: 'HTTP 400\n' + (raw || detail)
    };
  }
  if (status === 403 || /SERVICE_DISABLED|PERMISSION_DENIED/i.test(blob)) {
    return {
      en: 'This key is not allowed to use the Gemini API. In Google Cloud, open the key\'s project, enable "Generative Language API", then try again.',
      ar: 'المفتاح ده مش مسموح له يستخدم Gemini API. في Google Cloud افتح مشروع المفتاح وفعّل "Generative Language API" وبعدها جرب تاني.',
      raw: 'HTTP ' + status + '\n' + (raw || detail)
    };
  }
  if (status === 404) {
    const retired = /no longer available|not found for API version|deprecated/i.test(blob);
    return {
      en: retired
        ? 'Google has retired the model "' + model + '" for this key (404), so it cannot be used any more. Open Settings, press "Refresh model list" and pick another model, or press "Use ' + (next || 'another model') + ' instead".'
        : 'Google does not offer the model "' + model + '" to this key (404). Open Settings, press "Refresh model list" and pick a model from the list.',
      ar: retired
        ? 'جوجل وقف الموديل "' + model + '" للمفتاح ده (404) فمبقاش ينفع. افتح الإعدادات ودوس "Refresh model list" واختار موديل تاني، أو دوس "Use ' + (next || 'another model') + ' instead".'
        : 'جوجل مش بيوفّر الموديل "' + model + '" للمفتاح ده. افتح الإعدادات ودوس "Refresh model list" واختار موديل من القائمة.',
      raw: 'HTTP 404\n' + (raw || detail)
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(blob)) {
    return {
      en: 'Google has no quota left on this key for "' + model + '" (429 RESOURCE_EXHAUSTED). That is a limit on the key or the model, not a problem with your order, and nothing was charged.' +
        (next ? ' Press "Use ' + next + ' instead" to send the same order on a model the free tier covers, or wait for the quota to reset.' : ' Wait for the quota to reset (a minute for per-minute limits, midnight Pacific for the daily one).'),
      ar: 'مفيش حصة فاضلة للمفتاح ده على الموديل "' + model + '" (429 RESOURCE_EXHAUSTED). ده حد على المفتاح أو الموديل ومش مشكلة في طلبك، ومفيش أي مبلغ اتخصم.' +
        (next ? ' دوس "Use ' + next + ' instead" وهيبعت نفس الطلب على موديل الخطة المجانية بتشمله، أو استنى لحد ما الحصة تتجدد.' : ' استنى لحد ما الحصة تتجدد (دقيقة للحد الدقيقي، ومنتصف ليل المحيط الهادئ للحصة اليومية).'),
      raw: 'HTTP ' + status + '\n' + (raw || detail),
      action: next ? 'switchmodel' : '',
      model: next || ''
    };
  }
  if (status === 400 && /too long|exceeds the maximum|token count|request payload/i.test(blob)) {
    return {
      en: 'The order is too long for this model. Send only the part you want converted, or split the file into two messages.',
      ar: 'الطلب أطول من المسموح للموديل ده. ابعت الجزء اللي عايز تحوله بس، أو قسّم الملف على رسالتين.',
      raw: 'HTTP 400\n' + (raw || detail)
    };
  }
  if (status === 400) {
    return {
      en: 'Google refused the request. Open Settings, refresh the model list and pick another model, then try again.',
      ar: 'جوجل رفض الطلب. افتح الإعدادات وحدّث قائمة الموديلات واختار موديل تاني وبعدها جرب تاني.',
      raw: 'HTTP 400\n' + (raw || detail)
    };
  }
  if (status === 401) {
    return {
      en: 'Google did not accept the key. Save a fresh key in Settings and try again.',
      ar: 'جوجل ماقبلش المفتاح. احفظ مفتاح جديد في الإعدادات وبعدها جرب تاني.',
      raw: 'HTTP 401\n' + (raw || detail)
    };
  }
  if (status >= 500) {
    return {
      en: 'Google answered with an error from its own servers for "' + model + '" (' + status + '). With a new model that usually means it is busy or not open to free keys yet, so waiting often does not help.' +
        (next ? ' Press "Use ' + next + ' instead" and the same order goes out on a model that works.' : ' Wait a moment and send again.'),
      ar: 'جوجل رجّع خطأ من سيرفراته للموديل "' + model + '" (' + status + '). مع موديل جديد ده غالباً معناه إنه مشغول أو لسه مش مفتوح للمفاتيح المجانية، فالاستنى غالباً مش هيفيد.' +
        (next ? ' دوس "Use ' + next + ' instead" وهيبعت نفس الطلب على موديل شغال.' : ' استنى شوية وبعدها ابعت تاني.'),
      raw: 'HTTP ' + status + '\n' + (raw || detail),
      action: next ? 'switchmodel' : '',
      model: next || ''
    };
  }
  return {
    en: 'Google returned an error. The technical text is under "Technical details".',
    ar: 'جوجل رجّع خطأ. النص التقني تحت "Technical details".',
    raw: (status ? 'HTTP ' + status + '\n' : '') + (raw || detail)
  };
}

function friendlyError(err) {
  return explain(err).en;
}

/* --------------------------- gemini call -------------------------- */

function scoreModel(n) {
  let s = 0;
  const v = parseFloat((String(n).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  s += v * 100;
  if (/flash/.test(n)) s += 60;
  if (/pro/.test(n)) s += 20;
  if (/lite/.test(n)) s -= 40;
  if (/exp|preview|thinking|tts|image|audio|live/.test(n)) s -= 90;
  if (/latest/.test(n)) s += 10;
  return s;
}

/* The model the key returned first, then the best of the rest. */
function candidateModels() {
  const listed = (state.settings.models || []).map(m => m.name).filter(Boolean);
  const risky = /preview|exp|thinking|tts|image|audio|live|latest/;
  const ver = n => parseFloat((String(n).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  const out = [];
  if (state.settings.model) out.push(state.settings.model);
  const lite = listed
    .filter(n => /-flash-lite$/.test(n) && !risky.test(n) && out.indexOf(n) < 0)
    .sort((a, b) => ver(b) - ver(a));
  const flash = listed
    .filter(n => /-flash$/.test(n) && !risky.test(n) && out.indexOf(n) < 0 && lite.indexOf(n) < 0)
    .sort((a, b) => ver(b) - ver(a));
  for (const n of lite) out.push(n);
  for (const n of flash) out.push(n);
  const rest = listed
    .filter(n => out.indexOf(n) < 0)
    .sort((a, b) => scoreModel(b) - scoreModel(a));
  for (const n of rest) out.push(n);
  return out.slice(0, 4);
}

function whyUnusable(err) {
  if (!err) return 'unavailable';
  if (err.httpStatus === 503) return 'overloaded at Google right now';
  if (err.httpStatus === 429) return 'out of quota for this key';
  if (err.httpStatus === 404) return 'not available for this key';
  if (err.httpStatus >= 500) return 'returning a server error at Google';
  return 'unavailable';
}

function whyUnusableAr(err) {
  if (!err) return 'مش متاح';
  if (err.httpStatus === 503) return 'مشغول جداً عند جوجل دلوقتي';
  if (err.httpStatus === 429) return 'الحصة بتاعته خلصت للمفتاح ده';
  if (err.httpStatus === 404) return 'مش متاح للمفتاح ده';
  if (err.httpStatus >= 500) return 'بيرجّع خطأ من سيرفرات جوجل';
  return 'مش متاح';
}

function textFromPayload(payload) {
  if (!payload || !Array.isArray(payload.candidates)) return '';
  let out = '';
  for (const cand of payload.candidates) {
    const parts = cand && cand.content && cand.content.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) if (typeof p.text === 'string' && p.thought !== true) out += p.text;
    }
  }
  return out;
}

function isSwitchable(err) {
  if (!err || !err.fromApi) return false;
  const blob = (err.apiMessage || '') + ' ' + (err.raw || '');
  const st = err.httpStatus;
  if (st === 404) return true;
  if (st === 429 || /RESOURCE_EXHAUSTED/i.test(blob)) return true;
  if (st >= 500) return true;
  if (st === 400 && /model/i.test(blob) && /not found|not supported|does not support|invalid model|unavailable/i.test(blob)) return true;
  return false;
}

function reasonOf(err) {
  if (!err) return 'error';
  if (err.httpStatus) return String(err.httpStatus);
  return 'error';
}

async function oneRequest(model, contents, onDelta, stream) {
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION + updatesBlock() + skillsBlock() }] },
    contents,
    generationConfig: { temperature: 0.35, topP: 0.95, maxOutputTokens: 32768 }
  };
  const url = API_ROOT + '/models/' + encodeURIComponent(model) +
    (stream === false ? ':generateContent?key=' : ':streamGenerateContent?alt=sse&key=') + encodeURIComponent(apiKey);

  const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
  currentAbort = ctrl;
  const killer = ctrl ? setTimeout(() => { if (!userStopped) ctrl.abort(); }, 300000) : null;

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    });
  } catch (e) {
    if (killer) clearTimeout(killer);
    if (e && e.name === 'AbortError') {
      if (userStopped) {
        throw userError('You stopped this request. Nothing was lost: your order is still in the conversation, so press Try again when you want it.',
          'انت وقفت الطلب. مفيش حاجة ضاعت: طلبك لسه في المحادثة، دوس Try again وقت ما تحب.');
      }
      if (pageUnloading) {
        throw userError('You reloaded or closed the page while it was still writing, so the request was cut off. Your order is still above: press Send again to get the answer.',
          'انت عملت ريفريش أو قفلت الصفحة وهي لسه بتكتب، فالطلب اتقطع. طلبك لسه فوق: دوس إرسال تاني عشان ييجي الرد.',
          'The page was reloaded before the answer finished.');
      }
      throw userError('Google did not answer within five minutes, so the request was stopped. Try again; if it repeats, send a shorter order.',
        'جوجل ماردش خلال خمس دقايق فوقفت الطلب. جرب تاني، ولو اتكرر ابعت طلب أقصر.');
    }
    throw e;
  }

  let finish = '';
  let blocked = '';
  let sawChunk = false;
  let full = '';

  const handle = payload => {
    if (payload && payload.error) {
      const pe = new Error((payload.error.status ? payload.error.status + ': ' : '') + (payload.error.message || 'error'));
      pe.fromApi = true;
      pe.httpStatus = payload.error.code || 0;
      pe.apiStatus = payload.error.status || '';
      pe.apiMessage = payload.error.message || '';
      pe.raw = JSON.stringify(payload.error);
      throw pe;
    }
    if (payload && payload.promptFeedback && payload.promptFeedback.blockReason) {
      blocked = payload.promptFeedback.blockReason;
    }
    const cand = payload && payload.candidates && payload.candidates[0];
    if (cand && cand.finishReason) finish = cand.finishReason;
    const piece = textFromPayload(payload);
    if (piece) { full += piece; onDelta(full); }
  };

  try {
    if (!res.ok) {
      const err = await apiError(res);
      err.model = model;
      throw err;
    }
    const ctype = res.headers.get('content-type') || '';
    if (res.body && typeof res.body.getReader === 'function' && /event-stream/.test(ctype)) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        sawChunk = true;
        buffer += decoder.decode(step.value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line || line.charAt(0) === ':') continue;
          if (line.indexOf('data:') !== 0) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let json;
          try { json = JSON.parse(payload); } catch (e) { continue; }
          handle(json);
        }
      }
    } else {
      let json;
      try { json = await res.json(); } catch (e) {
        throw userError('Google replied with something that is not a JSON answer, so nothing could be read. Try again.',
          'رد جوجل بحاجة مش JSON فمعرفناش نقراه. جرب تاني.');
      }
      sawChunk = true;
      handle(json);
    }
  } finally {
    if (killer) clearTimeout(killer);
    if (currentAbort === ctrl) currentAbort = null;
  }

  if (!full.trim()) {
    if (blocked) {
      throw userError('Google blocked this order (' + blocked + '). Rephrase it without anything that looks like harmful content.',
        'جوجل حجب الطلب ده (' + blocked + '). أعد صياغته من غير أي محتوى يبان ضار.');
    }
    if (finish === 'MAX_TOKENS') {
      throw userError('Google stopped before writing any code: the order used up the whole answer budget. Send a shorter order, or pick a bigger model in Settings.',
        'جوجل وقف قبل ما يكتب أي كود لأن الطلب خد كل مساحة الإجابة. ابعت طلب أقصر أو اختار موديل أكبر من الإعدادات.');
    }
    if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || finish === 'RECITATION') {
      throw userError('Google refused to answer this order (' + finish + '). Rephrase it and try again.',
        'جوجل رفض يجاوب على الطلب ده (' + finish + '). أعد صياغته وجرب تاني.');
    }
    if (!sawChunk) {
      throw userError('Google accepted the request but sent nothing back, which usually means the connection dropped. Send again.',
        'جوجل قبل الطلب بس مابعتش حاجة، وده غالباً معناه إن الاتصال قطع. ابعت تاني.');
    }
    throw userError('Google finished without any text' + (finish ? ' (' + finish + ')' : '') + '. Try again, or pick another model in Settings.',
      'جوجل خلص من غير أي نص' + (finish ? ' (' + finish + ')' : '') + '. جرب تاني أو اختار موديل تاني من الإعدادات.');
  }
  if (finish === 'MAX_TOKENS') {
    full += '\n\n---\n**This answer was cut off: it reached the model\'s output limit.** Send "continue" to get the rest, or pick a bigger model in Settings.\n\n**الإجابة اتقطعت لأنها وصلت لحد المخرجات.** ابعت "continue" لبقية الكود، أو اختار موديل أكبر من الإعدادات.';
  }
  return full;
}

/* Streaming first; if Google answers with a 5xx, ask the same model
   again without live streaming before moving to another model. */
async function withTransport(model, contents, onDelta) {
  try {
    return await oneRequest(model, contents, onDelta, true);
  } catch (err) {
    if (!(err && err.httpStatus >= 500)) throw err;
    onDelta('');
    setSendStatus('warn',
      '"' + model + '" is ' + whyUnusable(err) + ' (' + err.httpStatus + '). Asking the same model again without live streaming…',
      '"' + model + '" ' + whyUnusableAr(err) + ' (' + err.httpStatus + '). هعيد الطلب على نفس الموديل من غير بث مباشر…');
    return await oneRequest(model, contents, onDelta, false);
  }
}

async function callGemini(conv, onDelta) {
  if (!apiKey) {
    throw userError('No API key saved. Open Settings, paste your Gemini key and press "Save key & load models".',
      'مفيش مفتاح API محفوظ. افتح الإعدادات والصق مفتاح Gemini ودوس "Save key & load models".');
  }
  if (!state.settings.model) {
    throw userError('No model chosen yet. Open Settings and press "Refresh model list", then pick a model.',
      'لسه مفيش موديل متختار. افتح الإعدادات ودوس "Refresh model list" واختار موديل.');
  }

  const contents = conv.messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .filter(m => m.content && m.content.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  if (!contents.length) {
    throw userError('There is nothing to send yet.', 'مفيش حاجة تتبعت لسه.');
  }

  const models = candidateModels();
  if (!models.length) {
    throw userError('The model list is empty. Open Settings and press "Refresh model list".',
      'قائمة الموديلات فاضية. افتح الإعدادات ودوس "Refresh model list".');
  }

  let lastErr = null;
  const tried = [];
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    tried.push(model);
    if (i > 0) {
      setSendStatus('warn',
        'The model "' + models[0] + '" did not work for this key. Trying "' + model + '" instead…',
        'الموديل "' + models[0] + '" ماشتغلش مع المفتاح ده. بجرب "' + model + '" بداله…');
      onDelta('');
    }
    try {
      const text = await withTransport(model, contents, onDelta);
      usedModel = model;
      setSendStatus('ok', 'Answer received from ' + model + '.', 'وصل الرد من ' + model + '.');
      if (state.settings.model !== model) {
        state.settings.model = model;
        saveAll();
        renderModelSelect();
        refreshUi();
      }
      return text;
    } catch (err) {
      lastErr = err;
      onDelta('');
      const switchable = isSwitchable(err);
      const remaining = models.filter(function (n) { return tried.indexOf(n) < 0; });
      if (!switchable || !remaining.length) {
        if (switchable && remaining.length) {
          err.nextModel = remaining[0];
          err.model = model;
        }
        throw err;
      }
      const nextModel = remaining[0];
      setSendStatus('warn',
        '"' + model + '" is ' + whyUnusable(err) + ' (' + reasonOf(err) + '). Switching to "' + nextModel + '" and sending the same order again.',
        '"' + model + '" ' + whyUnusableAr(err) + ' (' + reasonOf(err) + '). بحوّل إلى "' + nextModel + '" وببعت نفس الطلب تاني.');
    }
  }
  throw lastErr;
}


/* ----------------------------- skills ----------------------------- */

const BUNDLED_SKILLS = [
  {
    id: 'bundled-root-cause-finder',
    name: 'Root cause finder · إيجاد السبب الجذري',
    text: [
      'Find the first unintended cause before you change any line. The visible error is evidence, not the fault.',
      '',
      'How to work:',
      '1. Name the failure in one sentence: what happened, where, and what the code expected instead.',
      '2. Build the shortest chain that explains it, from the first wrong value to the visible symptom. Every link must be something you can point at in the code or the log.',
      '3. Stop at the first link that is unintended. That is the cause. Everything after it is consequence.',
      '4. Fix that link. Do not add a guard, a retry or a fallback that hides the symptom while the first wrong value still happens.',
      '5. Say what would have caught it earlier, and whether that belongs in the code.',
      '',
      'MQL cases to check in this order:',
      '- Compile errors: read the FIRST error, not the last. A missing semicolon or a wrong include path produces dozens of follow-on errors; fixing the first usually clears the rest. Report the first error and its line.',
      '- OnInit and OnTick ordering: OnInit returning INIT_FAILED still lets OnTick be called on some builds until the expert is removed. If state set in OnInit is missing, check whether OnInit returned early on a failed ArmanConnection or symbol check, and whether OnTick guards on that state.',
      '- Order send retries: a retcode of 10004 (requote), 10006 (rejected), 10018 (market closed) or 10021 (no prices) is the broker answering, not a code bug. Retrying without re-reading the price and without a bounded attempt count is the actual bug. Never retry in a loop inside OnTick.',
      '- Indicator handle leaks: in MQL5 every iCustom, iMA, iATR creates a handle. Creating one inside OnTick leaks a handle per tick and eventually returns INVALID_HANDLE. The first wrong link is the creation site, not the later failure to read the buffer.',
      '- Array out of range: find the write that made the index wrong, not the read that crashed. In MQL5 CopyBuffer returning -1 leaves the destination array untouched, so stale data is read as if it were fresh.',
      '- Tester versus live: a difference in results is usually data, spread, tick model, or execution timing, not logic. Check which of those four changed before touching the code.',
      '',
      'Never describe a fix without naming the cause it addresses. If you cannot name the cause, say what you would need to see to find it.'
    ].join('\n')
  },
  {
    id: 'bundled-code-quality',
    name: 'Code quality · جودة الكود',
    text: [
      'Write code that a careful developer would accept in review. Read what exists before inventing anything.',
      '',
      'Rules:',
      '- Read before inventing. Use the Arman includes that already do the job (ArmanRisk, ArmanOrders, ArmanTrailing, ArmanSpread, ArmanSession, ArmanNews, ArmanConnection, ArmanMagic, ArmanLog, ArmanSymbol, ArmanTypes) instead of writing a parallel helper. If a needed behaviour is not covered, say so instead of hand-rolling it silently.',
      '- Keep complexity earned. No abstraction for one call site, no configuration flag nobody asked for, no class where a function is enough. Every branch must correspond to something real in the order.',
      '- Protect the lifecycle of orders and positions. MQL5 has deal, order and position tickets and they are not interchangeable. An order ticket is valid until it becomes a deal; a position ticket is what survives. Never store an order ticket and treat it as a position later. In MQL4, OrderSelect by ticket after the order closes fails; check the return.',
      '- Handle retcodes explicitly. Every OrderSend and every OrderSendAsync result is checked. The retcodes that mean "ask again with a fresh price" (10004 requote, 10021 no prices, 10006 rejected with a price change) are handled by re-reading the tick and retrying a bounded number of times; the rest are logged and dropped. Slippage is passed to the broker as a real value, not zero by habit.',
      '- Respect async ownership. OrderSendAsync returns before the server answers; the answer arrives in OnTradeTransaction or OnTrade. Do not assume the position exists on the next line. Track pending requests by magic and ticket.',
      '- Keep failures visible. Never swallow a return code, never Print and continue as if it worked, never leave an empty catch. Log through ArmanLog with the retcode and the context, and return a value the caller can act on.',
      '- No silent defaults for money. Lot size, stop distance, spread limit and risk percent come from inputs or from ArmanRisk, never from a magic number buried in the code.',
      '',
      'When you write a file, say which of these rules the code relies on where it is not obvious.'
    ].join('\n')
  },
  {
    id: 'bundled-hard-cut',
    name: 'Hard cut · نسخة واحدة فقط',
    text: [
      'One canonical implementation. When something is replaced, the old path is removed in the same change, not kept behind a flag.',
      '',
      'Rules:',
      '- No duplicated OnTick logic. If two experts or two branches share the same entry logic, it lives in one function or one include. A copy is a bug that will drift.',
      '- No parallel magic numbers. Exactly one ArmanMagic owner assigns and remembers magic numbers. A second scheme, a hard-coded number in an input, or a magic computed inline is removed, not documented.',
      '- One risk function. If there are three ways to size a lot in the file, keep the one that calls ArmanRisk and delete the other two. Do not leave the old ones "for reference".',
      '- No legacy branches for old callers. If a signature changed, update the callers and delete the old signature. If a mode is no longer used, remove it rather than leaving it disabled.',
      '- No dead code, no commented-out blocks, no "keep for later". Version control is the place for old code.',
      '- No dual-platform shims inside one file. MQL4 and MQL5 files are separate files; a file that tries to be both gets one platform and a note about the other.',
      '',
      'When a cut removes behaviour, say plainly what was removed and what now replaces it, so the reader is not left wondering where it went.'
    ].join('\n')
  },
  {
    id: 'bundled-security-robustness',
    name: 'Security & robustness · الأمان والمتانة',
    text: [
      'Treat every external value as hostile until it is checked, and every trade call as unconfirmed until its return code says otherwise.',
      '',
      'No hardcoded credentials or identity:',
      '- Never put an account number, investor password, master password, broker API key, licence string or webhook secret in the source, in an input default, or in a comment. If one is needed, it comes from an input the user fills, and the code says so.',
      '- Never print a password, a key or a full account number, not even in a debug log, not even truncated to "just the last digits".',
      '',
      'Validate every external input:',
      '- Every indicator handle is checked for INVALID_HANDLE immediately after creation, and the code returns or skips rather than passing it to CopyBuffer.',
      '- Every CopyBuffer and CopyRates return value is checked. A return of -1 means the destination array was not filled: do not read it as if it were.',
      '- Every array index is bounded before it is used, including arrays returned from user code and series indexed as time or shift.',
      '- No division without a zero check, including dividing by a spread, a range, a tick size or an account value that can be zero.',
      '- No uninitialised MqlTradeRequest or MqlTradeResult passed to OrderSend. Zero the struct, then fill every field that matters, then send.',
      '- Rates and prices are checked for zero and for EMPTY_VALUE before use.',
      '',
      'Order safety:',
      '- Every trade call return code is checked and the retcode is handled explicitly. A true return from OrderSend means the request was accepted for processing, not that a position exists.',
      '- Never assume a fill. Read the position or the deal back before acting on it.',
      '- Guard against sending on a closed symbol, on a symbol the broker has stopped, or outside market hours; check the symbol trade mode and the session.',
      '- Clamp the lot size to the broker minimum, maximum and step, and check margin before sending. Round to the step, do not round to two decimals out of habit.',
      '',
      'File and network access:',
      '- Every FileOpen is checked for INVALID_HANDLE, and every handle is closed on every exit path, including early returns.',
      '- WebRequest is used only with a URL that is declared in the terminal allowlist, with a timeout, and its result code is checked. No silent retries in a loop.',
      '- Nothing is written outside the terminal Files sandbox, and no path is built from untrusted text without stripping separators.',
      '',
      'Logging:',
      '- Logs carry the retcode, the symbol, the ticket and the decision. They never carry balances, account numbers or credentials.',
      '',
      'When any of these checks is missing and you cannot add it, say so plainly instead of leaving it out silently.'
    ].join('\n')
  },
  {
    id: 'bundled-chart-ui',
    name: 'Chart UI & graphics · الواجهة على الشارت',
    text: [
      'This is the panel the expert draws on the chart, not web design. Draw something a trader can read at a glance on a 1080p chart, and leave nothing behind.',
      '',
      'Layout:',
      '- One origin point and one spacing scale. Derive every row from a single X and Y plus a fixed line height; never hand-place each object at an absolute coordinate.',
      '- Align labels and values: labels left, values right-aligned against a fixed column edge, so the eye can scan a column.',
      '- Group related rows with a small gap and a heading. Keep the padding between groups the same everywhere.',
      '',
      'Colour and type:',
      '- A deliberate palette of three to five colours, chosen once and reused: one for neutral text, one for good, one for bad, one for the accent. No random colour per row, no colour that changes meaning between rows.',
      '- One font family and at most two sizes. OBJPROP_FONTSIZE 9 or 10 reads on a 1080p chart; 12 and up is a heading, not a row.',
      '- Contrast against the chart background the user actually runs: do not put dark grey text on a black chart.',
      '',
      'Placement:',
      '- Do not overlap the price scale or the time axis. Anchor to a corner (CORNER_LEFT_UPPER or CORNER_RIGHT_UPPER) and leave a margin, and when anchored right, offset by the width of the price scale, roughly 80 to 100 pixels, not by a guess of 10.',
      '- Never draw outside the visible chart area. Read CHART_WIDTH_IN_PIXELS and CHART_HEIGHT_IN_PIXELS and stay inside them.',
      '',
      'Object lifetime:',
      '- Every object carries a unique prefix, for example "ArmanDash_", and OnDeinit removes them all with ObjectsDeleteAll(0, prefix, 0, -1). Nothing survives a re-init and nothing is drawn twice.',
      '- Create each object once, then update it with ObjectSetString, ObjectSetInteger and ObjectSetDouble. Never create objects inside OnTick: recreating every tick resets z-order, flickers, and leaks when the name changes.',
      '- Redraw only when a value actually changed. Compare against the last drawn value and skip the object call when it is the same.',
      '',
      'Degrade gracefully:',
      '- On a small chart window, hide the optional rows and keep the essential three or four. Decide by measured width and height, not by a hardcoded assumption.',
      '- Truncate long text with an ellipsis rather than letting it run off the panel, and keep the full value in the tooltip or the log.',
      '',
      'Say which corner and which prefix the panel uses, so the reader knows where to look and what to delete.'
    ].join('\n')
  }
];

const LS_SKILLS = 'mqlstudio.skills.v1';
let skills = [];

function loadSkills() {
  try {
    const raw = localStorage.getItem(LS_SKILLS);
    const arr = raw ? JSON.parse(raw) : [];
    skills = Array.isArray(arr) ? arr.filter(s => s && typeof s.text === 'string') : [];
  } catch (e) {
    skills = [];
  }
}

function saveSkills() {
  try {
    localStorage.setItem(LS_SKILLS, JSON.stringify(skills));
    return true;
  } catch (e) {
    setSkillStatus('bad',
      'This browser refused to save the skill (storage full or blocked). Remove a skill and try again.',
      'المتصفح رفض يحفظ المهارة (المساحة مليانة أو التخزين محجوب). امسح مهارة وجرب تاني.');
    return false;
  }
}

function seedBundledSkills() {
  let changed = false;
  BUNDLED_SKILLS.forEach(function (b) {
    const existing = skills.filter(function (s) { return s.id === b.id; })[0];
    if (!existing) {
      skills.push({ id: b.id, name: b.name, text: b.text, enabled: false, source: 'ready-made', bundled: true, addedAt: Date.now() });
      changed = true;
    } else {
      if (existing.text !== b.text || existing.name !== b.name) {
        existing.text = b.text;
        existing.name = b.name;
        existing.bundled = true;
        existing.source = 'ready-made';
        changed = true;
      }
    }
  });
  if (changed) saveSkills();
}

function skillId() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function setSkillStatus(kind, en, ar) {
  const el = document.getElementById('skillStatus');
  if (!el) return;
  if (!en) { el.hidden = true; el.textContent = ''; el.className = 'status'; return; }
  el.hidden = false;
  el.className = 'status ' + (kind || '');
  el.innerHTML = '<div class="ss-en">' + escapeHtml(en) + '</div>' +
    (ar ? '<div class="ss-ar" dir="rtl" lang="ar">' + escapeHtml(ar) + '</div>' : '');
}

/* The enabled skills, worded as binding rules, appended to the house rules. */
/* Current knowledge, loaded from updates.json in the repo. It is its own block:
   after the house rules, before the skills. Empty file means nothing is sent. */
function updatesBlock() {
  const u = updates;
  if (!u || !Array.isArray(u.items) || !u.items.length) return '';
  const lines = [];
  u.items.forEach(function (it) {
    if (!it) return;
    const title = String(it.title || '').trim();
    const detail = String(it.detail || it.text || '').trim();
    if (!title && !detail) return;
    lines.push('- ' + (title ? title + ': ' : '') + detail);
  });
  if (!lines.length) return '';
  return ['',
    '--- LATEST MQL5 UPDATES ---',
    'Current knowledge about MQL5 and MetaTrader, refreshed ' + (u.updated || 'recently') + '. Use it when it is relevant, and say so if it contradicts something above. It never overrides the house rules.',
    ''
  ].concat(lines).concat(['--- END UPDATES ---']).join('\n');
}

async function loadUpdates() {
  try {
    const res = await fetch('updates.json?ts=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) { updates = null; renderUpdates(); return; }
    const data = await res.json();
    const items = (data && Array.isArray(data.items)) ? data.items.filter(function (it) {
      return it && (String(it.title || '').trim() || String(it.detail || it.text || '').trim());
    }) : [];
    updates = items.length ? { updated: String(data.updated || ''), items: items } : null;
  } catch (e) {
    updates = null;
  }
  renderUpdates();
}

function renderUpdates() {
  const box = document.getElementById('updatesBox');
  if (!box) return;
  const u = updates;
  if (!u || !u.items.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const dateEl = document.getElementById('updatesDate');
  const listEl = document.getElementById('updatesList');
  if (dateEl) dateEl.textContent = 'Refreshed ' + (u.updated || 'date not set') + ' · آخر تحديث ' + (u.updated || 'غير محدد');
  if (!listEl) return;
  listEl.innerHTML = '';
  u.items.forEach(function (it) {
    const row = document.createElement('div');
    row.className = 'upd-item';
    const b = document.createElement('b');
    b.textContent = String(it.title || '');
    const sp = document.createElement('span');
    sp.textContent = String(it.detail || it.text || '');
    row.appendChild(b);
    row.appendChild(sp);
    listEl.appendChild(row);
  });
}

function skillsBlock() {
  const on = skills.filter(s => s.enabled !== false && s.text && s.text.trim());
  if (!on.length) return '';
  const out = ['',
    '--- SKILLS THE USER HAS LOADED ---',
    'The user has loaded the following skills into this tool. Treat every line as a binding rule that applies to this answer, on top of the house rules above. They never override the house rules; where a skill is silent, the house rules stand.',
    ''];
  on.forEach(function (s) {
    out.push('### Skill: ' + (s.name || 'untitled'));
    out.push(s.text.trim());
    out.push('');
  });
  out.push('--- END SKILLS ---');
  return out.join('\n');
}

function renderSkills() {
  const box = document.getElementById('skillList');
  if (!box) return;
  box.innerHTML = '';
  if (!skills.length) {
    const d = document.createElement('div');
    d.className = 'fine';
    d.textContent = 'No skills loaded yet. Nothing is added to your orders. · لا توجد مهارات محمّلة بعد.';
    box.appendChild(d);
    return;
  }
  const ordered = skills.slice().sort(function (a, b) {
    if (!!a.bundled === !!b.bundled) return 0;
    return a.bundled ? -1 : 1;
  });
  ordered.forEach(function (s) {
    const i = skills.indexOf(s);
    const row = document.createElement('div');
    row.className = 'skill-row';
    const left = document.createElement('div');
    left.className = 'skill-left';
    const name = document.createElement('div');
    name.className = 'skill-name';
    name.textContent = s.name || 'untitled';
    const meta = document.createElement('div');
    meta.className = 'skill-meta';
    meta.textContent = (s.bundled ? 'Ready-made · جاهزة · ' : '') + s.text.length.toLocaleString() + ' characters' + (s.source && s.source !== 'pasted' && !s.bundled ? ' · ' + s.source : '');
    left.appendChild(name);
    left.appendChild(meta);

    const on = document.createElement('button');
    on.type = 'button';
    on.className = 'code-btn' + (s.enabled === false ? '' : ' on');
    on.textContent = s.enabled === false ? 'Off · مقفولة' : 'On · شغالة';
    on.title = 'Turn this skill on or off';
    on.addEventListener('click', function () {
      s.enabled = (s.enabled === false);
      saveSkills();
      renderSkills();
      setSkillStatus('ok',
        '"' + (s.name || 'untitled') + '" is now ' + (s.enabled === false ? 'off, so it is not sent with orders.' : 'on, so it is sent with every order.'),
        '"' + (s.name || 'untitled') + '" ' + (s.enabled === false ? 'مقفولة ومش هتتبعت مع الطلبات.' : 'شغالة وهتتبعت مع كل طلب.'));
    });

    row.appendChild(left);
    row.appendChild(on);
    if (!s.bundled) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'code-btn';
      del.textContent = 'Delete · حذف';
      del.addEventListener('click', function () {
        skills.splice(i, 1);
        saveSkills();
        renderSkills();
        setSkillStatus('ok', 'Skill deleted.', 'المهارة اتمسحت.');
      });
      row.appendChild(del);
    }
    box.appendChild(row);
  });
}

function addSkill(name, text, source) {
  const t = String(text || '').replace(/^\s+|\s+$/g, '');
  if (!t) {
    setSkillStatus('bad', 'There is no text in that skill, so nothing was saved.',
      'مفيش نص في المهارة دي فمفيش حاجة اتحفظت.');
    return false;
  }
  if (t.length > 200000) {
    setSkillStatus('bad', 'That skill is ' + t.length.toLocaleString() + ' characters, which is more than one skill should be (limit 200,000). Split it.',
      'المهارة دي ' + t.length.toLocaleString() + ' حرف، وده أكتر من الحد (200,000). قسّمها.');
    return false;
  }
  const label = String(name || '').replace(/^\s+|\s+$/g, '') || ('Skill ' + (skills.length + 1));
  skills.push({ id: skillId(), name: label, text: t, enabled: true, source: source || 'pasted', addedAt: Date.now() });
  if (!saveSkills()) { skills.pop(); renderSkills(); return false; }
  renderSkills();
  setSkillStatus('ok',
    'Saved "' + label + '" (' + t.length.toLocaleString() + ' characters). It is added to every order from now on.',
    'تم حفظ "' + label + '" (' + t.length.toLocaleString() + ' حرف). هتتضاف لكل طلب من دلوقتي.');
  return true;
}

/* raw.githubusercontent.com must work; a github.com blob page is converted too. */
function rawSkillUrl(input) {
  const u = String(input || '').replace(/^\s+|\s+$/g, '');
  if (!u) return '';
  if (/^https?:\/\/raw\.githubusercontent\.com\//i.test(u)) return u;
  let m = u.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/blob\/([^\/]+)\/(.+)$/i);
  if (m) return 'https://raw.githubusercontent.com/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4];
  m = u.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/?$/i);
  if (m) return 'https://raw.githubusercontent.com/' + m[1] + '/' + m[2] + '/HEAD/README.md';
  if (/^https?:\/\//i.test(u)) return u;
  return '';
}

function nameFromSkillUrl(raw) {
  const parts = String(raw).split('/');
  const last = parts[parts.length - 1] || 'skill';
  return decodeURIComponent(last).replace(/\.(md|markdown|txt)$/i, '');
}

async function loadSkillFromUrl() {
  const field = document.getElementById('skillUrl');
  if (!field) return;
  const raw = rawSkillUrl(field.value);
  if (!raw) {
    setSkillStatus('bad',
      'That does not look like a link. Paste a raw.githubusercontent.com file link, or a github.com file page link.',
      'ده مش شكله رابط. الصق رابط ملف من raw.githubusercontent.com أو صفحة ملف على github.com.');
    return;
  }
  setSkillStatus('info', 'Loading ' + raw + ' …', 'بتحمّل ' + raw + ' …');
  let res;
  try {
    res = await fetch(raw, { cache: 'no-store' });
  } catch (e) {
    setSkillStatus('bad',
      'The browser could not reach that link. Check the connection, or copy the file text and paste it instead.',
      'المتصفح مش قادر يوصل للرابط. اتأكد من النت، أو انسخ نص الملف والصقه بداله.');
    return;
  }
  if (!res.ok) {
    setSkillStatus('bad',
      'That link answered ' + res.status + '. Use the raw file link (raw.githubusercontent.com) rather than a repository page.',
      'الرابط رجّع ' + res.status + '. استخدم رابط الملف الخام (raw.githubusercontent.com) بدل صفحة المستودع.');
    return;
  }
  let text = '';
  try { text = await res.text(); } catch (e) {
    setSkillStatus('bad', 'The link answered but the text could not be read. Try the raw link again.',
      'الرابط رجّع رد بس معرفناش نقرا النص. جرب رابط raw تاني.');
    return;
  }
  if (addSkill(nameFromSkillUrl(raw), text, raw)) field.value = '';
}

async function addSkillFromFile(file) {
  if (!file) return;
  const ext = extOf(file.name);
  if (['.md', '.markdown', '.txt'].indexOf(ext) < 0) {
    setSkillStatus('bad',
      '"' + file.name + '" is not a skill file. Attach a .md, .markdown or .txt file.',
      '"' + file.name + '" مش ملف مهارة. أرفق ملف .md أو .markdown أو .txt.');
    return;
  }
  if (file.size > 2000000) {
    setSkillStatus('bad',
      '"' + file.name + '" is too large for a skill (limit 2 MB).',
      '"' + file.name + '" أكبر من حد المهارة (2 ميجابايت).');
    return;
  }
  let text = '';
  try { text = await readFileText(file); } catch (e) {
    setSkillStatus('bad',
      '"' + file.name + '" could not be read by the browser. Try attaching it again.',
      'المتصفح مش قادر يقرا الملف "' + file.name + '". جرب ترفقه تاني.');
    return;
  }
  addSkill(file.name.replace(/\.(md|markdown|txt)$/i, ''), text, 'file: ' + file.name);
}

/* --------------------------- attachments -------------------------- */

let attached = [];

const OK_EXT = ['.mq4', '.mq5', '.mqh', '.txt'];
const MAX_FILE = 1500000;

function extOf(name) {
  const i = String(name).lastIndexOf('.');
  return i < 0 ? '' : String(name).slice(i).toLowerCase();
}

function readFileText(file) {
  return new Promise(function (resolve, reject) {
    const fr = new FileReader();
    fr.onload = function () { resolve(String(fr.result || '')); };
    fr.onerror = function () { reject(new Error('read failed')); };
    fr.readAsText(file, 'UTF-8');
  });
}

async function handleFiles(list) {
  const files = Array.prototype.slice.call(list || []);
  if (!files.length) return;
  let added = 0;
  for (const f of files) {
    const ext = extOf(f.name);
    if (OK_EXT.indexOf(ext) < 0) {
      setSendStatus('bad',
        '"' + f.name + '" is not a code file, so it was not attached. Attach .mq4, .mq5, .mqh or .txt.',
        'الملف "' + f.name + '" مش ملف كود فمترفقتش. أرفق ملف .mq4 أو .mq5 أو .mqh أو .txt.');
      continue;
    }
    if (f.size > MAX_FILE) {
      setSendStatus('bad',
        '"' + f.name + '" is ' + Math.round(f.size / 1024) + ' KB, which is too large for one message (limit 1.5 MB). Split the file and attach the parts.',
        'الملف "' + f.name + '" حجمه ' + Math.round(f.size / 1024) + ' كيلوبايت وده أكبر من الحد (1.5 ميجابايت). قسّم الملف وأرفق الأجزاء.');
      continue;
    }
    try {
      const text = await readFileText(f);
      if (!text || !text.trim()) {
        setSendStatus('bad',
          '"' + f.name + '" is empty, so there is nothing in it to send.',
          'الملف "' + f.name + '" فاضي فمفيش فيه حاجة تتبعت.');
        continue;
      }
      attached.push({ name: f.name, size: f.size, text: text });
      added++;
    } catch (e) {
      setSendStatus('bad',
        '"' + f.name + '" could not be read by the browser. Try attaching it again.',
        'المتصفح مش قادر يقرا الملف "' + f.name + '". جرب ترفقه تاني.');
    }
  }
  renderAttachments();
  updateCharCount();
  if (added) {
    setSendStatus('ok',
      added + ' file(s) attached, ' + attachedChars().toLocaleString() + ' characters in total. The whole text goes with your order.',
      'اترفق ' + added + ' ملف، ' + attachedChars().toLocaleString() + ' حرف في المجموع. النص كله هيتضمن مع طلبك.');
  }
}

function attachedChars() {
  let n = 0;
  for (const a of attached) n += a.text.length;
  return n;
}

function renderAttachments() {
  const box = document.getElementById('attachments');
  if (!box) return;
  box.innerHTML = '';
  if (!attached.length) { box.hidden = true; return; }
  box.hidden = false;
  attached.forEach(function (a, i) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;background:#151a21;border:1px solid #232b35;border-radius:6px;padding:6px 9px;font-size:12.5px;color:#c3ccd8;margin:0 0 6px;max-width:820px';
    const name = document.createElement('span');
    name.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#e6eaf0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:340px';
    name.textContent = a.name;
    const count = document.createElement('span');
    count.style.cssText = 'color:#8b97a6;white-space:nowrap';
    count.textContent = a.text.length.toLocaleString() + ' characters';
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'code-btn';
    rm.textContent = 'Remove';
    rm.title = 'Remove this file';
    rm.addEventListener('click', function () {
      attached.splice(i, 1);
      renderAttachments();
      updateCharCount();
      setSendStatus('info',
        attached.length ? attached.length + ' file(s) still attached.' : 'File removed. Nothing attached now.',
        attached.length ? 'لسه ' + attached.length + ' ملف مرفق.' : 'الملف اتمسح. مفيش ملف مرفق دلوقتي.');
    });
    row.appendChild(name);
    row.appendChild(count);
    row.appendChild(rm);
    box.appendChild(row);
  });
}

function composeOrder() {
  const typed = els.input.value.trim();
  if (!attached.length) return typed;
  const parts = [];
  attached.forEach(function (a) {
    parts.push('--- Attached file: ' + a.name + ' (' + a.text.length.toLocaleString() + ' characters) ---');
    parts.push(a.text.replace(/\s+$/, ''));
    parts.push('--- End of ' + a.name + ' ---');
  });
  if (typed) { parts.push(''); parts.push(typed); }
  return parts.join('\n');
}

/* ---------------------------- sending ----------------------------- */

function titleFrom(text) {
  const first = text.split(/\r?\n/).find(l => l.trim()) || 'New order';
  const clean = first.replace(/^[#*\-\s]+/, '').trim();
  return (clean.length > 52 ? clean.slice(0, 52).replace(/\s+\S*$/, '') + '…' : clean) || 'New order';
}

function setSendStatus(kind, en, ar) {
  const el = els.sendStatus;
  if (!el) return;
  if (!en) { el.hidden = true; el.innerHTML = ''; el.className = 'send-status'; return; }
  el.hidden = false;
  el.className = 'send-status ' + (kind || 'info');
  el.innerHTML = '<div class="ss-en">' + escapeHtml(en) + '</div>' +
    (ar ? '<div class="ss-ar" dir="rtl" lang="ar">' + escapeHtml(ar) + '</div>' : '');
}

function updateCharCount() {
  const el = document.getElementById('charCount');
  if (!el) return;
  const typed = els.input.value.length;
  const n = typed + attachedChars();
  if (n < 2000) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  const files = attached.length ? ' (' + attached.length + ' file' + (attached.length > 1 ? 's' : '') + ' attached)' : '';
  const filesAr = attached.length ? ' (' + attached.length + ' ملف مرفق)' : '';
  el.textContent = n.toLocaleString() + ' characters ready to send' + files + ' · ' + n.toLocaleString() + ' حرف جاهز للإرسال' + filesAr;
}

async function send() {
  if (busy) {
    setSendStatus('warn', 'Still waiting for the previous answer. Give it a moment.',
      'لسه مستني الرد اللي قبله. استنى لحظة.');
    return;
  }
  const text = composeOrder();
  if (!text) {
    setSendStatus('warn', 'Type or paste the order first, or attach a file, then press Send.',
      'اكتب الطلب أو الصقه الأول، أو أرفق ملف، وبعدها دوس إرسال.');
    els.input.focus();
    return;
  }
  const conv = activeConv();
  if (!conv) {
    setSendStatus('bad', 'No conversation is open. Press "+ New order" and try again.',
      'مفيش محادثة مفتوحة. دوس "+ New order" وجرب تاني.');
    return;
  }
  if (!apiKey) {
    setSendStatus('warn',
      'No API key saved yet, so nothing was sent. I opened Settings: paste your Gemini key and press "Save key & load models", then press Send again.',
      'لسه مفيش مفتاح API محفوظ، فمفيش حاجة اتبعتت. فتحتلك الإعدادات: الصق مفتاح Gemini ودوس "Save key & load models" وبعدها دوس إرسال تاني.');
    openSettings();
    return;
  }
  if (!state.settings.model) {
    setSendStatus('info', 'No model chosen yet, so I am loading the model list from Google first…',
      'لسه مفيش موديل متختار، فهحمّل قائمة الموديلات من جوجل الأول…');
    const ok = await loadModels(false);
    if (!ok || !state.settings.model) {
      setSendStatus('bad', 'Google did not give a usable model for this key, so nothing was sent. Open Settings and press "Refresh model list".',
        'جوجل ماداش موديل صالح للمفتاح ده فمفيش حاجة اتبعتت. افتح الإعدادات ودوس "Refresh model list".');
      return;
    }
  }
  if (text.length > 900000) {
    setSendStatus('bad', 'This order is ' + text.length.toLocaleString() + ' characters, which is more than one request can carry. Nothing was sent. Split it into two messages.',
      'الطلب ده ' + text.length.toLocaleString() + ' حرف، وده أكتر من إن رسالة واحدة تشيله. مفيش حاجة اتبعتت. قسّمه على رسالتين.');
    return;
  }

  conv.messages.push({ role: 'user', content: text, ts: Date.now() });
  if (!conv.title || conv.title === 'New order') conv.title = titleFrom(text);
  conv.updatedAt = Date.now();
  els.input.value = '';
  attached = [];
  renderAttachments();
  autoGrow();
  updateCharCount();
  stickBottom = true;
  saveAll();
  renderSidebar();
  renderMessages();
  await runTurn(conv);
}

async function runTurn(conv) {
  busy = true;
  userStopped = false;
  els.sendBtn.disabled = true;
  els.sendBtn.textContent = 'Sending…';
  const stopEl = document.getElementById('stopBtn');
  if (stopEl) stopEl.hidden = false;
  const started = Date.now();
  const modelNow = state.settings.model || 'model';
  let placeholder = null;
  let tick = null;
  const stopTick = () => { if (tick) { clearInterval(tick); tick = null; } };
  tick = setInterval(() => {
    const secs = Math.round((Date.now() - started) / 1000);
    setSendStatus('info',
      'Waiting for Google (' + modelNow + '), ' + secs + 's so far. A long order can take a minute.',
      'مستني جوجل (' + modelNow + ')، عدّت ' + secs + ' ثواني. الطلب الطويل ممكن ياخد دقيقة.');
  }, 1000);

  try {
    placeholder = { role: 'assistant', content: '', ts: Date.now(), pending: true };
    conv.messages.push(placeholder);
    state.pendingTurn = { convId: conv.id, ts: Date.now(), model: modelNow };
    saveAll();
    renderMessages();
    scrollDown();
    const paint = txt => {
      if (!placeholder) return;
      placeholder.content = txt;
      paintLast(txt, true);
    };
    const answer = await callGemini(conv, paint);
    placeholder.content = answer;
    delete placeholder.pending;
    conv.updatedAt = Date.now();
    saveAll();
    const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
    const used = usedModel || state.settings.model;
    setSendStatus('ok',
      'Answer received from ' + used + ' in ' + secs + 's.',
      'وصل الرد من ' + used + ' في ' + secs + ' ثواني.');
  } catch (err) {
    const info = explain(err);
    if (placeholder) conv.messages = conv.messages.filter(m => m !== placeholder);
    conv.messages.push({ role: 'error', content: info.raw || info.en, en: info.en, ar: info.ar, head: info.head || '', action: info.action || '', model: info.model || '', ts: Date.now() });
    saveAll();
    setSendStatus('bad', info.en, info.ar);
  } finally {
    stopTick();
    state.pendingTurn = null;
    saveAll();
    busy = false;
    els.sendBtn.disabled = false;
    els.sendBtn.textContent = 'Send';
    const stopEl2 = document.getElementById('stopBtn');
    if (stopEl2) stopEl2.hidden = true;
    try {
      renderMessages();
      scrollDown();
    } catch (e) {
      setSendStatus('bad', 'The page could not redraw the conversation: ' + (e && e.message ? e.message : e),
        'الصفحة معرفتش تعيد رسم المحادثة: ' + (e && e.message ? e.message : e));
    }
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

/* Follow the answer only while the reader is at the bottom. Scrolling up means
   they are reading something older, so stop pulling them down. */
let stickBottom = true;
function updateStick() {
  const el = els.messages;
  if (!el) return;
  stickBottom = (el.scrollHeight - el.scrollTop - el.clientHeight) < 90;
}

function scrollDown() {
  if (!stickBottom) return;
  els.messages.scrollTop = els.messages.scrollHeight;
}

function autoGrow() {
  els.input.style.height = 'auto';
  const full = els.input.scrollHeight;
  els.input.style.height = Math.min(full, 220) + 'px';
  els.input.style.overflowY = full > 220 ? 'auto' : 'hidden';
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
  resolveInterruptedTurn();
  renderSidebar();
  renderMessages();
  renderModelSelect();
  refreshKeyState();
  refreshComposerStatus();
  els.messages.addEventListener('scroll', updateStick);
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

  const importBtn = document.getElementById('importChat');
  const importInput = document.getElementById('importInput');
  if (importBtn && importInput) {
    importBtn.addEventListener('click', function () { importInput.click(); });
    importInput.addEventListener('change', async function () {
      const file = importInput.files && importInput.files[0];
      importInput.value = '';
      if (file) await importConversationFile(file);
    });
  }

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
    refreshUi();
    await loadModels(true);
    refreshUi();
  });

  document.getElementById('clearKey').addEventListener('click', () => {
    if (!apiKey) { setStatus('', 'No key is saved.'); return; }
    if (!confirm('Forget the saved API key in this browser?')) return;
    apiKey = '';
    try { localStorage.removeItem(LS_KEY); } catch (e) { /* ignore */ }
    state.settings.models = [];
    state.settings.model = '';
    saveAll();
    refreshUi();
    renderModelSelect();
    setStatus('ok', 'Key removed from this browser.');
  });

  document.getElementById('refreshModels').addEventListener('click', () => { loadModels(true); });

  els.modelSelect.addEventListener('change', () => {
    state.settings.model = els.modelSelect.value;
    saveAll();
    refreshUi();
    setStatus('ok', 'Using ' + state.settings.model + '.');
  });

  document.getElementById('openInClaude').addEventListener('click', openInClaude);

  els.composer.addEventListener('submit', ev => { ev.preventDefault(); send(); });

  els.input.addEventListener('input', autoGrow);
  els.input.addEventListener('input', updateCharCount);

  const pickBtn = document.getElementById('pickFile');
  const fileInput = document.getElementById('fileInput');
  if (pickBtn && fileInput) {
    pickBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', async function () {
      await handleFiles(fileInput.value ? fileInput.files : []);
      fileInput.value = '';
    });
  }

  loadSkills();
  seedBundledSkills();
  renderSkills();
  loadUpdates();

  const addSkillBtn = document.getElementById('addSkillText');
  if (addSkillBtn) {
    addSkillBtn.addEventListener('click', function () {
      const nameEl = document.getElementById('skillName');
      const textEl = document.getElementById('skillText');
      if (addSkill(nameEl ? nameEl.value : '', textEl ? textEl.value : '', 'pasted')) {
        if (nameEl) nameEl.value = '';
        if (textEl) textEl.value = '';
      }
    });
  }

  const skillPick = document.getElementById('pickSkillFile');
  const skillFile = document.getElementById('skillFileInput');
  if (skillPick && skillFile) {
    skillPick.addEventListener('click', function () { skillFile.click(); });
    skillFile.addEventListener('change', async function () {
      if (skillFile.files && skillFile.files.length) await addSkillFromFile(skillFile.files[0]);
      skillFile.value = '';
    });
  }

  const skillUrlBtn = document.getElementById('loadSkillUrl');
  if (skillUrlBtn) skillUrlBtn.addEventListener('click', function () { loadSkillFromUrl(); });

  const stopBtn = document.getElementById('stopBtn');
  if (stopBtn) {
    stopBtn.addEventListener('click', function () {
      if (!busy) return;
      userStopped = true;
      if (currentAbort) currentAbort.abort();
      setSendStatus('warn', 'Stopping…', 'بوقف…');
    });
  }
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
    if (act === 'opensettings') { openSettings(); return; }
    if (act === 'switchmodel') {
      const want = btn.getAttribute('data-model');
      if (!want) return;
      state.settings.model = want;
      saveAll();
      renderModelSelect();
      refreshKeyState();
      const c2 = activeConv();
      if (!c2 || busy) return;
      c2.messages = c2.messages.filter(function (x) { return !(x.role === 'error' && x.action === 'switchmodel'); });
      saveAll();
      renderMessages();
      setSendStatus('info', 'Switched to ' + want + '. Sending the same order again…', 'اتحوّل إلى ' + want + '. هبعت نفس الطلب تاني…');
      await runTurn(c2);
      return;
    }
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


  window.addEventListener('error', ev => {
    const msg = (ev && ev.message) ? ev.message : 'unknown error';
    setSendStatus('bad',
      'The page hit a JavaScript error: ' + msg + '. Reload the page (Ctrl+Shift+R / pull down to refresh).',
      'حصل خطأ في الصفحة: ' + msg + '. اعمل ريفريش للصفحة.');
  });

  window.addEventListener('unhandledrejection', ev => {
    const r = ev && ev.reason;
    const msg = (r && (r.message || String(r))) || 'unknown error';
    setSendStatus('bad',
      'A background step failed: ' + msg + '. Try again, or reload the page.',
      'خطوة في الخلفية فشلت: ' + msg + '. جرب تاني أو اعمل ريفريش للصفحة.');
  });

  window.addEventListener('beforeunload', saveAll);
  window.addEventListener('beforeunload', () => { pageUnloading = true; });
  window.addEventListener('pagehide', () => { pageUnloading = true; saveAll(); });

  refreshComposerStatus();

  window.__mqlBooted = true;
});
