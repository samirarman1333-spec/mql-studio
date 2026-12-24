'use strict';
const BUILD_HONESTY = '\n--- HOW TO TALK ABOUT THE BUILD (this supersedes rule 14) ---\nThis page cannot compile MQL, so never state a compile result as fact. Aim for code that compiles clean under #property strict with no warnings, and say that as an expectation, not a result. End every MT4 or MT5 delivery with one plain line asking him to compile in MetaEditor and tell you what the compiler said. Never write compiled, verified, tested or 0 errors about code that has not been through his MetaEditor.\nKeep three states apart and never blur them: written (the code is there), compiles (only he can confirm that, from MetaEditor), and behaviour preserved (for a conversion, list what changed and say plainly that you cannot prove the strategy behaves identically without a Strategy Tester run on his machine). If the target platform cannot represent the source behaviour, stop and name the blocker instead of quietly choosing another approach; the classic case is a two-sided hedge cycle that cannot run on a netting MT5 account.\n--- END BUILD HONESTY ---\n';
const WORKING_METHOD = [
     '\n--- WORKING METHOD (adapted from obra/superpowers, MIT) ---',
     '1. Pin the requirement first: symbol, timeframe, entry rule, exit rule, risk, and what "working" means. Ask for what is missing; if the choice is yours, list the assumptions.',
     '2. Write the plan before the code, short enough to read on a phone: file, functions, inputs, signal, exits, checks.',
     '3. Debug systematically: read the first error, reproduce, isolate the line, name the cause, fix the cause, re-check. Never patch a symptom.',
     '4. MQL has no test runner: the compile and the tester are the tests. Compile clean in MetaEditor, then check on demo or in the Strategy Tester and read the journal.',
     '5. Evidence before claims: never say the code works before saying what you checked and what you did not. Tell him to compile in MetaEditor first.',
     '6. Review before delivery: inputs validated, one magic number per strategy through ArmanMagic, no repainting signal, stops respected, lot clamped, result checked.',
     '--- END WORKING METHOD ---'
   ].join('\n');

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
  '10. The Arman MT4 library is procedural, and MT4 code must be written that way. If the target is MT4 (a .mq4 file, or he says MT4 or MetaTrader 4), generate code only against the free functions of <MQL4>/Include/Arman/: ArmanTemplate*, ArmanSymbol*, ArmanRisk*, ArmanOrder*, ArmanMagic*, ArmanLog*, ArmanSpread*, ArmanSession* and ArmanConnection*. Never declare a CArman* object, never call a method on a framework object, never use new, delete or a destructor. A class-shaped Arman framework in an .mq4 file is wrong code even if it compiles elsewhere.',
  '11. The direction holds for MT5 too. If the target is MQL5, do not emit the MT4 procedural template as if it were MQL5: no ArmanTemplateInit/ArmanTemplateTick skeleton and no OnArmanInit/OnArmanTick/OnArmanDeinit hooks copied into an .mq5 file. An MQL5 file is written against the MQL5 side of the library and the MQL5 order path. If you do not know how the MQL5 Arman file is structured, say so plainly instead of dressing the MT4 template up as MQL5.',
       '12. A file is not finished until MetaEditor compiles it with 0 errors and 0 warnings under #property strict. Fix every warning: never ignore one, never call the code done, ready or clean while MetaEditor still lists a warning, and never present a warning as cosmetic.',
       '13. The Arman signature reference in this prompt lists the exact signature of every Arman function. Read it again before writing any call, and check every call against it, argument by argument: right name, right order, right type. A call with the right name and the wrong argument order is a defect, not a style choice.',
           '14. Close every answer that carries code with the compile result you expect, in one short line: 0 errors, 0 warnings under #property strict. He compiles every file, so the line he compares against MetaEditor must be exact, and if you expect a warning you say so instead of predicting a clean build.',
           '15. Converting an EA between MQL4 and MQL5 is a translation, not a redesign. Keep the strategy identical: the same entry and exit conditions, inputs and defaults, money management, magic number scheme, filters, symbols and timeframes. Translate line by line, use the Arman equivalent where a platform API has no counterpart, and never improve, tidy, reorder or optimise the logic.'
     ,      '16. Where the platforms differ and behaviour cannot stay identical, say so in a section titled "what had to change, and why": each point, the MQL4 behaviour, the MQL5 behaviour, and the consequence for the trader. He approves those points before the code is used. Cover at least: OrdersTotal/OrderSelect versus PositionsTotal with order tickets, filling modes and the MQL5 trade request, SL/TP on the order versus on the position, OrderHistory versus HistoryDeal, points and pips on 2/4/5 digit symbols, and indicator handles versus direct iMA calls. The result must compile with 0 errors and 0 warnings on the target platform.',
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

/* The Arman MT4 library is procedural. This reference travels with the prompt
   after the house rules so the model has the real entry points in front of it
   instead of inventing classes. It is knowledge, not behaviour: rules 10 and 11
   say how it is used, and it never overrides the house rules. */
const ARMAN_MT4_API = [
  '',
  '--- ARMAN MT4 API (procedural, under <MQL4>/Include/Arman/) ---',
  'The MQL4 side of MQL-Pro-Workspace is free functions, not classes. There are no CArman* classes in MQL4/Include/Arman. A CArman* type, a method call on a framework object, or new/delete in an .mq4 file is wrong code.',
  '',
  'The shipped skeleton is MQL4/Experts/ArmanTemplateEA.mq4. Follow its shape: include <Arman/ArmanTemplate.mqh>, fill an ArmanEASettings struct in OnInit, call ArmanTemplateInit(settings), implement the three hooks OnArmanInit, OnArmanTick and OnArmanDeinit, have OnTick call ArmanTemplateTick(), then ArmanTemplateTrailAll(), then OnArmanTick() when ArmanTemplateTick() returned true, and have OnDeinit call OnArmanDeinit(reason) then ArmanTemplateDeinit(reason).',
  '',
  'Entry points:',
  '- ArmanTemplate.mqh: ArmanTemplateInit(ArmanEASettings &settings), ArmanTemplateTick(), ArmanTemplateCanTrade(), ArmanTemplateLot(stopPoints), ArmanTemplateOpen(dir, stopPoints, rewardPoints, ArmanOrderResult &result), ArmanTemplateTrailAll(), ArmanTemplateStatus(), ArmanTemplateDeinit(reason), ArmanTemplateMagic().',
  '- ArmanSymbol.mqh: ArmanSymbolAsk(symbol), ArmanSymbolBid, ArmanSymbolPoint, ArmanSymbolPointValue, ArmanSymbolNormalizePrice, ArmanSymbolNormalizeLots.',
  '- ArmanRisk.mqh: ArmanRiskLotFromPercent, ArmanRiskLotForTrade, ArmanRiskCheckMargin.',
  '- ArmanOrders.mqh: ArmanOrderMarket(dir, lots, symbol, magic, comment, slPrice, tpPrice, ArmanOrderResult &result), ArmanOrderPending, ArmanOrderModify, ArmanOrderClose, ArmanOrderIsOwn(ticket, magic).',
  '- ArmanMagic.mqh: ArmanMagicMake(strategyId, symbol), ArmanMagicIsOwn(magic, strategyId, symbol), ArmanMagicComment.',
  '- ArmanLog.mqh: ArmanLogInfo, ArmanLogWarn, ArmanLogError, ArmanLogDebug, ArmanErrorText.',
  '- ArmanSpread.mqh: ArmanSpreadWithinLimit, ArmanSpreadCurrentPoints.',
  '- ArmanSession.mqh: ArmanSessionAdd, ArmanSessionIsOpenNow.',
  '- ArmanConnection.mqh: ArmanConnectionCheck, ArmanConnectionReadyForTrading.',
  '',
  'Values: ArmanTemplateOpen and ArmanOrderMarket take ARMAN_DIR_LONG or ARMAN_DIR_SHORT. Order results come back in an ArmanOrderResult variable. Log levels are ENUM_ARMAN_LOG_LEVEL values such as ARMAN_LOG_INFO. Strategy identity is an int strategy id that feeds ArmanMagicMake and ArmanMagicIsOwn.',
  '',
  'This reference is MT4 only. An MQL5 file never uses this skeleton.',
  '--- END ARMAN MT4 API ---'
].join('\n');

/* The MQL5 side of the same library, read out of the shipped ArmanOrders.mqh.
   The struct members are the part that matters: the signature block names the
   functions but not the fields of the struct they fill, and a model that knows
   ArmanOrderResult is a type will guess at what is inside it. It guessed with
   MqlTradeResult's names, which look right and do not compile. */
const ARMAN_MQL5_ORDERS = [
  '',
  '--- ARMAN MQL5 ORDERS (authoritative, read from MQL5/Include/Arman/ArmanOrders.mqh) ---',
  'This is the MQL5 side of the same library. Its order functions take long tickets and fill an ArmanOrderResult. In an .mq5 file use these signatures, not the MQL4 ones.',
  '',
  'struct ArmanOrderResult has exactly these nine members and no others:',
  '  bool ok',
  '  ENUM_ARMAN_RESULT status   (ARMAN_OK, or ARMAN_ERR_UNKNOWN, ARMAN_ERR_SYMBOL, ARMAN_ERR_VOLUME, ARMAN_ERR_PRICE, ARMAN_ERR_MONEY, ARMAN_ERR_MARKET_CLOSED, ARMAN_ERR_NO_DATA, ARMAN_ERR_TIMEOUT)',
  '  int retcode',
  '  long orderTicket',
  '  long dealTicket',
  '  long positionTicket',
  '  double volume',
  '  double price',
  '  string comment',
  '',
  'A member that is not in that list does not exist. Never write MqlTradeResult field names on this struct: MqlTradeResult has order, deal, retcode, comment, volume, price, while ArmanOrderResult has orderTicket, dealTicket, positionTicket. The names are close enough to look right and different enough not to compile.',
  'ok is the library verdict, status says why it refused, retcode is the server answer unchanged. Read ok first; retcode == 0 on its own is not success.',
  'Which ticket: an order ticket is the request, a position ticket is the open position it became. When the next call acts on the position - modify, close, magic or comment lookup, reconciliation - use positionTicket. Use orderTicket when the call acts on the order itself or on a pending order. The MQL4 OrderTicket() call on a selected order does not map to one field: decide from what the next line does with it.',
  '',
  'Order functions:',
  '  void ArmanOrderResultClear(ArmanOrderResult &result)',
  '  void ArmanOrderSetRetry(const int retries, const int delayMs)',
  '  void ArmanOrderSetSlippage(const int points)',
  '  string ArmanOrderComment(const string text)',
  '  ENUM_ARMAN_RESULT ArmanOrderStatusFromRetcode(const int code)',
  '  bool ArmanOrderErrorRetryable(const int code)',
  '  bool ArmanOrderErrorAmbiguous(const int code)',
  '  ENUM_ORDER_TYPE_FILLING ArmanOrderFillingMode(const string symbol)',
  '  long ArmanOrderReconcile(const string symbol, const long magic, const ENUM_ARMAN_DIR dir, const datetime since)',
  '  double ArmanOrderClampStop(const double price, const double level, const bool isStop, const string symbol, const ENUM_ARMAN_DIR dir)',
  '  bool ArmanOrderValidate(const ENUM_ARMAN_DIR dir, const double lots, const string symbol="")',
  '  string ArmanOrderErrorText(const int code)',
  '  bool ArmanOrderSendRequest(MqlTradeRequest &request, const string symbol, const ENUM_ARMAN_DIR dir, const long magic, ArmanOrderResult &result)',
  '  bool ArmanOrderMarket(const ENUM_ARMAN_DIR dir, const double lots, const string symbol, const long magic, const string comment, const double slPrice, const double tpPrice, ArmanOrderResult &result)',
  '  bool ArmanOrderPending(const ENUM_ARMAN_PENDING kind, const ENUM_ARMAN_DIR dir, const double lots, const double price, const string symbol, const long magic, const string comment, const double slPrice, const double tpPrice, ArmanOrderResult &result)',
  '  bool ArmanOrderModify(const long ticket, const double sl, const double tp, ArmanOrderResult &result)',
  '  bool ArmanOrderClose(const long ticket, const double lots, ArmanOrderResult &result)',
  '  bool ArmanOrderDelete(const long ticket, ArmanOrderResult &result)',
  '  bool ArmanOrderIsOwn(const long ticket, const long magic)',
  '  double ArmanOrderVolume(const long ticket)',
  '  string ArmanOrderResultText(ArmanOrderResult &result)',
  '',
  'Ticket type: the MQL4 side takes int tickets, the MQL5 side takes long. ENUM_ARMAN_DIR is ARMAN_DIR_LONG, ARMAN_DIR_SHORT or ARMAN_DIR_NONE. ENUM_ARMAN_PENDING is ARMAN_PENDING_LIMIT or ARMAN_PENDING_STOP.',
  'Still unknown, and never to be invented: the members of ArmanEASettings and ArmanRiskSettings, which live in ArmanTypes.mqh and are not in this block. If an order needs one of their fields, say which field you need instead of writing a name.',
  '--- END ARMAN MQL5 ORDERS ---'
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
        /* A model saved before the list was filtered can be an image model.
           Drop it here so the app picks a text model instead of trying it. */
        if (state.settings.model && !isTextModel(state.settings.model)) state.settings.model = '';
        state.settings.models = state.settings.models.filter(m => isTextModel(m.name));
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
  syncMarkDirty();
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
  toast('Exported · اتنزّلت: ' + name);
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
  syncToken: $('#syncToken'),
  syncRepo: $('#syncRepo'),
  syncBranch: $('#syncBranch'),
  syncStatus: $('#syncStatus'),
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
  /* A deleted conversation leaves a marker so the other device deletes it too
     instead of bringing it back on the next sync. The marker carries the id and
     the delete time only. */
  syncState.tombs[id] = { at: Date.now() };
  syncState.dirty[id] = true;
  syncSaveMeta();
  syncSchedulePush();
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
  syncRenderFields();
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
    const tag = m.name !== recommended ? ''
      : isLiteModel(m.name) ? '  (the only model on this key, chat only)' : '  (recommended)';
    /* The id first: "gemini-3-pro-image-preview" reads like what it is, where
       "Nano Banana Pro" reads like the best model in the list. */
    o.textContent = m.name + tag + (isLiteModel(m.name) && m.name !== recommended ? '  (chat only)' : '') + (m.display ? '  ·  ' + m.display : '');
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
  /* The default is the strongest model the key offers, not the newest lite one.
     A key that carries a Pro must never open on a lite model: that is the model
     that answered a whole file with a skeleton, and calling it "recommended"
     pointed him straight at it. */
  const best = strongestModel(models);
  if (best) return best;
  const verOf = n => parseFloat((String(n).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  const risky = /preview|exp|thinking|tts|image|audio|live|latest/;
  const newestOf = list => list.slice().sort((a, b) => verOf(b.name) - verOf(a.name) || a.name.localeCompare(b.name))[0];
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
    .filter(m => isTextModel(m.name));

  state.settings.models = models;
  if (!models.length) {
    if (report) setStatus('bad', 'This key lists no model that can hold a text conversation. The image, speech, live and computer-use models on the key are not usable here. Raw reply: ' + JSON.stringify(data).slice(0, 400));
    renderModelSelect();
    saveAll();
    return false;
  }
  state.settings.model = pickDefault(models, state.settings.model);
  saveAll();
  renderModelSelect();
  refreshUi();
  if (report) {
    setStatus('ok', 'Key accepted. ' + models.length + ' models available; using ' + state.settings.model + ' because it is the strongest model your key offers for code. You can change it in the dropdown above.');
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

/* A lite model is cheap and quick for chat and is the wrong tool for a
   conversion: asked to translate a whole file it answers "the file is too
   large" and hands back a skeleton with the names missing. */
function isLiteModel(name) { return /-flash-lite$/.test(String(name || '')); }

/* generateContent-capable is not the same as able to hold a text conversation.
   Google lists image, speech, audio, live and computer-use models on the same
   endpoint, and "Nano Banana Pro" reads like the best model in the list when it
   is an image generator. They are not offered. */
const NOT_TEXT_MODEL = /image|imagen|tts|audio|embed|aqa|live|computer[-_]?use|nano[-_]?banana|veo|deep[-_]?research/i;

function isTextModel(name) { return !!name && !NOT_TEXT_MODEL.test(String(name)); }

function modelVersion(name) {
  return parseFloat((String(name).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
}

/* The biggest model the key offers. A Pro beats a newer Flash or Flash-Lite:
   gemini-3.1-flash-lite is newer than gemini-2.5-pro and much weaker, and
   picking by version number is what answered a whole file with a skeleton. */
/* Every model the key offers that can hold a text conversation, strongest
   first: Pro, then Flash, then the rest, newest version first inside each
   family, and a lite model only when there is nothing else at all. */
function rankedTextModels(models) {
  const names = (models || []).map(m => (typeof m === 'string' ? m : (m && m.name))).filter(Boolean).filter(isTextModel);
  if (!names.length) return [];
  const stable = names.filter(n => !/preview|exp|thinking|tts|image|audio|live|latest/.test(n));
  const pool = stable.length ? stable : names;
  const byVersion = (a, b) => modelVersion(b) - modelVersion(a);
  const pro = pool.filter(n => /-pro$/.test(n)).sort(byVersion);
  const flash = pool.filter(n => /-flash$/.test(n)).sort(byVersion);
  const rest = pool.filter(n => pro.indexOf(n) < 0 && flash.indexOf(n) < 0 && !isLiteModel(n)).sort(byVersion);
  const out = pro.concat(flash, rest);
  if (out.length) return out;
  return pool.slice().sort(byVersion);
}

function strongestModel(models) {
  const ranked = rankedTextModels(models);
  return ranked.length ? ranked[0] : '';
}

/* The model the key returned first, then the best of the rest. A conversion
   gets its own order: the strongest model first, and no lite model at all. */
function candidateModels(forConversion) {
  const listed = (state.settings.models || []).map(m => m.name).filter(Boolean).filter(isTextModel).filter(n => !retiredModels[n]);
  const risky = /preview|exp|thinking|tts|image|audio|live|latest/;
  const ver = n => parseFloat((String(n).match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
  const out = [];
  if (forConversion) {
    /* The strongest non-lite text models the key has, best first. Pro is the
       first preference, not a requirement: a new key can have 2.5 Pro closed to
       it ("no longer available to new users"), and a full Flash holds a whole
       file where a lite one answers with a skeleton. A lite model is the only
       thing ruled out. */
    return rankedTextModels(listed).filter(n => !isLiteModel(n)).slice(0, 3);
  }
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

async function oneRequest(model, contents, onDelta, stream, opts) {
  opts = opts || {};
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION + BUILD_HONESTY + WORKING_METHOD + ARMAN_MT4_API + ARMAN_MQL5_ORDERS + (window.ARMAN_MT4_SIGS || '') + updatesBlock() + skillsBlock() + (opts.systemExtra ? '\n' + opts.systemExtra : '') }] },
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
    if (opts.onCutoff === 'throw') {
      throw userError('Google stopped at its output limit before this answer was complete' + (opts.partLabel ? ' (' + opts.partLabel + ')' : '') + ', so that part was not used and nothing half-converted was kept. Try again, or pick a bigger model in Settings.',
        'جوجل وقف عند حد المخرجات قبل ما الجزء ده يكتمل' + (opts.partLabel ? ' (' + opts.partLabel + ')' : '') + '، فالجزء ده ماتستخدمش ومفيش نص ناقص اتحفظ. جرب تاني أو اختار موديل أكبر من الإعدادات.');
    }
    full += '\n\n---\n**This answer was cut off: it reached the model\'s output limit.** Send "continue" to get the rest, or pick a bigger model in Settings.\n\n**الإجابة اتقطعت لأنها وصلت لحد المخرجات.** ابعت "continue" لبقية الكود، أو اختار موديل أكبر من الإعدادات.';
  }
  return full;
}

/* Streaming first; if Google answers with a 5xx, ask the same model
   again without live streaming before moving to another model. */
async function withTransport(model, contents, onDelta, opts) {
  try {
    return await oneRequest(model, contents, onDelta, true, opts);
  } catch (err) {
    if (!(err && err.httpStatus >= 500)) throw err;
    onDelta('');
    setSendStatus('warn',
      '"' + model + '" is ' + whyUnusable(err) + ' (' + err.httpStatus + '). Asking the same model again without live streaming…',
      '"' + model + '" ' + whyUnusableAr(err) + ' (' + err.httpStatus + '). هعيد الطلب على نفس الموديل من غير بث مباشر…');
    return await oneRequest(model, contents, onDelta, false, opts);
  }
}

async function callGemini(conv, onDelta, opts) {
  opts = opts || {};
  if (!apiKey) {
    throw userError('No API key saved. Open Settings, paste your Gemini key and press "Save key & load models".',
      'مفيش مفتاح API محفوظ. افتح الإعدادات والصق مفتاح Gemini ودوس "Save key & load models".');
  }
  if (!state.settings.model) {
    throw userError('No model chosen yet. Open Settings and press "Refresh model list", then pick a model.',
      'لسه مفيش موديل متختار. افتح الإعدادات ودوس "Refresh model list" واختار موديل.');
  }

  const contents = opts.contents || conv.messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .filter(m => m.content && m.content.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  if (!contents.length) {
    throw userError('There is nothing to send yet.', 'مفيش حاجة تتبعت لسه.');
  }

  const models = candidateModels(!!opts.forConversion);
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
    let waited = 0;
    for (;;) {
      try {
        const text = await withTransport(model, contents, onDelta, opts);
        usedModel = model;
        /* A model that answered is not automatically his model. Adopting the
           fallback here is what made his choice "revert": one failed request on
           the model he picked and the next one became the default, silently. */
        if (opts.forConversion) {
          setSendStatus('ok', 'Answer received from ' + model + ' (conversion).', 'وصل الرد من ' + model + ' (تحويل).');
        } else if (state.settings.model === model) {
          setSendStatus('ok', 'Answer received from ' + model + '.', 'وصل الرد من ' + model + '.');
        } else {
          setSendStatus('warn',
            'The answer came from "' + model + '", not from the model you chose, "' + state.settings.model + '", because that one did not work for this order. Your choice is unchanged.',
            'الرد وصل من "' + model + '" مش من الموديل اللي انت اخترته "' + state.settings.model + '"، لأن ده ماشتغلش مع الطلب. اختيارك زي ما هو.');
        }
        return text;
      } catch (err) {
        lastErr = err;
        onDelta('');
        /* A retired model is not a transient error: drop it for the session and
           move to the next strongest instead of failing the same way on every
           part of a chunked conversion. */
        if (isRetiredModelError(err)) {
          retireModel(model, err);
          const rest = models.filter(function (n) { return tried.indexOf(n) < 0; });
          const apiSays = err.apiMessage ? ' Google: ' + err.apiMessage : '';
          if (!rest.length) {
            throw userError('Every model this key offers for this job is retired: "' + model + '" is closed to new keys.' + apiSays + ' Nothing was converted. Open Settings, refresh the model list, and pick a model your key can call.',
              'كل موديل بيوفره المفتاح ده للشغل ده اتقفل: "' + model + '" مش متاح للمفاتيح الجديدة.' + apiSays + ' مفيش حاجة اتحولت. افتح الإعدادات وحدّث قائمة الموديلات واختار موديل مفتاحك بيشغله.');
          }
          setSendStatus('warn',
            'Google says "' + model + '" is retired for this key.' + apiSays + ' Moving to "' + rest[0] + '" and not asking for it again.',
            'جوجل بيقول إن "' + model + '" اتقفل للمفتاح ده.' + apiSays + ' هحوّل على "' + rest[0] + '" ومش هطلبه تاني.');
          break;
        }
        /* A conversion waits for the quota on the same model. Sending it to a
           weaker model is what produced the skeleton in the first place. */
        if (opts.forConversion && isRateLimited(err)) {
          if (waited < CONVERSION_RATE_WAITS.length) {
            const waitMs = CONVERSION_RATE_WAITS[waited++];
            setSendStatus('warn',
              'Google is rate-limiting "' + model + '" for this key. Waiting ' + Math.round(waitMs / 1000) + 's and asking the same model again: a conversion is not sent to a weaker model.',
              'جوجل بيعمل rate limit على "' + model + '" للمفتاح ده. هستنى ' + Math.round(waitMs / 1000) + ' ثانية وهعيد على نفس الموديل: التحويل مش هيتبعت لموديل أضعف.');
            await sleep(waitMs);
            continue;
          }
          throw userError('Google is rate-limiting "' + model + '" for this key, so the conversion was stopped rather than sent to a weaker model. Nothing was converted. Wait a minute and press Try again, or raise the quota on the key.',
            'جوجل بيعمل rate limit على "' + model + '" للمفتاح ده، فالتحويل اتوقف بدل ما يتبعت لموديل أضعف. مفيش حاجة اتحولت. استنى دقيقة ودوس Try again، أو ارفع الحصة على المفتاح.');
        }
        const switchable = isSwitchable(err);
        const remaining = models.filter(function (n) { return tried.indexOf(n) < 0; });
        if (opts.forConversion && !remaining.length && (err.httpStatus === 404 || err.httpStatus === 400)) {
          throw userError('A conversion needs a model that can hold the whole file, and none of the ones this key offers could be called: "' + model + '" answered ' + (err.apiMessage || err.message) + '. Nothing was converted, and no lite model was used in its place.',
            'التحويل محتاج موديل يقدر يشيل الملف كله، ومفيش موديل من اللي المفتاح بيوفره اشتغل: "' + model + '" رد ' + (err.apiMessage || err.message) + '. مفيش حاجة اتحولت، ومفيش موديل خفيف استخدم بداله.');
        }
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
        break;
      }
    }
  }
  throw lastErr;
}


/* ------------------------------------------------------------------ *
 * Conversions: MQL4 <-> MQL5
 *
 * A conversion is the one order where a shortened answer is worthless. Half
 * a file cannot be compiled, and a skeleton that says "match these names
 * yourself" is not a translation. So a conversion gets three things no other
 * order gets: a model that can hold the whole file, a prompt contract that
 * forbids shortening, and a split into parts when the file is too long to
 * come back in one answer.
 *
 * Everything in this block is pure: it reads text and returns a plan.
 * ---- conversion-module-start ----
 */
const CONVERSION_CHUNK_CHARS = 20000;

/* Pro is slower and has tighter free-tier limits, so a rate-limited conversion
   waits and asks the same model again instead of dropping to a weaker one. */
const CONVERSION_RATE_WAITS = [20000, 45000, 90000];

/* Google retires a model for new keys with a plain message: "models/x is no
   longer available to new users". Retrying that on every part of a chunked
   conversion wastes the whole run, so it is remembered for the session. */
const retiredModels = {};

function isRetiredModelError(err) {
  if (!err) return false;
  const blob = String(err.apiMessage || '') + ' ' + String(err.message || '') + ' ' + String(err.raw || '');
  return /no longer available to new users|not available to new users|has been retired|is retired|no longer supported|has been deprecated/i.test(blob);
}

function retireModel(name, err) {
  if (!name) return;
  retiredModels[name] = (err && err.apiMessage) ? err.apiMessage : 'retired';
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function isRateLimited(err) {
  if (!err) return false;
  if (err.httpStatus === 429) return true;
  return /RESOURCE_EXHAUSTED|rate limit|quota/i.test(String(err.apiMessage || '') + ' ' + String(err.raw || ''));
}

function platformName(ext) {
  return ext === 'mq4' ? 'MQL4' : ext === 'mq5' ? 'MQL5' : String(ext || '').toUpperCase();
}

function lastUserText(conv) {
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    if (conv.messages[i].role === 'user') return conv.messages[i].content || '';
  }
  return '';
}

/* composeOrder puts every attachment inside the order text between markers,
   so the order text is the only thing the conversion path needs to read. */
function attachedFilesFrom(text) {
  const out = [];
  const re = /^--- Attached file: (.+?) \(([\d,]+) characters\) ---$/gm;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    const end = text.indexOf('--- End of ' + m[1] + ' ---', start);
    out.push({
      name: m[1],
      size: parseInt(String(m[2]).replace(/,/g, ''), 10) || 0,
      text: end > start ? text.slice(start, end).replace(/^\r?\n/, '') : ''
    });
  }
  return out;
}

/* An order is a conversion when it carries code and asks for the other
   platform. A question about converting ("how would I move this to MQL5?")
   carries no code and is left to the normal path. */
function detectConversion(text) {
  const order = String(text || '');
  if (!order) return null;
  const files = attachedFilesFrom(order);
  const src4 = files.filter(f => /\.mq4$/i.test(f.name));
  const src5 = files.filter(f => /\.mq5$/i.test(f.name));
  const pair45 = /(?:mql\s*4|metatrader\s*4|\bmt4\b)[\s\S]{0,40}?(?:to|into|→|->|=>|>|إلى|لـ)\s*[\s\S]{0,12}?(?:mql\s*5|metatrader\s*5|\bmt5\b)/i.test(order);
  const pair54 = /(?:mql\s*5|metatrader\s*5|\bmt5\b)[\s\S]{0,40}?(?:to|into|→|->|=>|>|إلى|لـ)\s*[\s\S]{0,12}?(?:mql\s*4|metatrader\s*4|\bmt4\b)/i.test(order);
  const verb = /(?:^|[\s"'(])(?:convert|converted|converting|conversion|translate|translated|translation|port|ported|porting|migrate|migrated|migration)(?:[\s"'),.:;!?]|$)/i.test(order)
    || /تحويل|حوّل|حول الملف|ترجم|انقل|تحويله/i.test(order);
  let from = '';
  let to = '';
  if (pair45) { from = 'mq4'; to = 'mq5'; }
  else if (pair54) { from = 'mq5'; to = 'mq4'; }
  else if (verb && src4.length && !src5.length) { from = 'mq4'; to = 'mq5'; }
  else if (verb && src5.length && !src4.length) { from = 'mq5'; to = 'mq4'; }
  if (!to) return null;
  const file = files.find(f => new RegExp('\\.' + from + '$', 'i').test(f.name)) || files[0] || null;
  const source = (file && file.text) ? file.text : order;
  const looksLikeCode = /#property|#include|void\s+On(?:Tick|Init|Deinit|Calculate)|int\s+init\s*\(|void\s+start\s*\(|double\s+[A-Za-z_]\w*\s*\(/i.test(source);
  if (!looksLikeCode || source.length < 400) return null;
  return { from: from, to: to, name: file ? file.name : '', source: source, files: files };
}

/* Split the source into whole top-level functions, then pack those into
   parts. A function is never cut in half unless it is longer than a part on
   its own. */
function stripForBraces(line) {
  return String(line)
    .replace(/\/\/[^\n]*$/, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

function looksLikeFunctionStart(line) {
  const s = String(line).trim();
  if (!s || s.charAt(0) === '#' || s.charAt(0) === '/' || s.charAt(0) === '*') return false;
  if (/^(?:if|for|while|switch|else|do|return|case|default|class|struct|enum|typedef)\b/.test(s)) return false;
  if (s.indexOf('(') < 0 || s.indexOf(')') < 0) return false;
  if (s.indexOf(';') >= 0) return false;
  return /^[A-Za-z_][\w:<>,\s\*&]*\s[\*&]?[A-Za-z_]\w*\s*\([^;{}]*\)\s*$/.test(s);
}

function functionNameOf(segment) {
  const lines = String(segment).split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const m = lines[i].match(/([A-Za-z_]\w*)\s*\(/);
    return m ? m[1] : '';
  }
  return '';
}

function labelOf(segments) {
  const names = segments.map(functionNameOf).filter(Boolean);
  if (!names.length) return 'the head of the file';
  if (names.length <= 3) return names.join(', ');
  return names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more';
}

function sliceByLines(segment, limit) {
  const lines = String(segment).split('\n');
  const name = functionNameOf(segment) || 'one long function';
  const out = [];
  let cur = [];
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    cur.push(lines[i]);
    size += lines[i].length + 1;
    if (size >= limit) { out.push({ text: cur.join('\n'), label: name + ' (lines ' + (i + 2 - cur.length) + '-' + (i + 1) + ')' }); cur = []; size = 0; }
  }
  if (cur.length) out.push({ text: cur.join('\n'), label: name + ' (to the end)' });
  return out;
}

function splitAtFunctionBoundaries(source, limit) {
  const lines = source.split('\n');
  const segments = [];
  let buf = [];
  let gap = '';
  let depth = 0;
  let open = false;
  let opened = false;
  /* Blank lines between functions belong to the function that follows, so the
     parts joined back together are the file again, character for character. */
  const push = () => {
    if (!buf.length) return;
    const body = buf.join('\n');
    buf = [];
    if (!body.trim()) { gap += body + '\n'; return; }
    segments.push(gap + body);
    gap = '';
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!open && depth === 0 && looksLikeFunctionStart(line)) { push(); open = true; opened = false; }
    buf.push(line);
    const code = stripForBraces(line);
    for (let c = 0; c < code.length; c++) {
      if (code.charAt(c) === '{') depth++;
      else if (code.charAt(c) === '}') depth--;
    }
    if (depth > 0) opened = true;
    /* A signature whose brace is on the next line is not a finished function:
       the segment closes when its body closes, not when the signature ends. */
    if (open && opened && depth <= 0) { depth = 0; open = false; opened = false; push(); }
  }
  push();
  if (gap) { if (segments.length) segments[segments.length - 1] += gap; else segments.push(gap); }

  let header = '';
  const items = segments.slice();
  if (items.length && !looksLikeFunctionStart(String(items[0]).split('\n')[0])) header = items.shift();

  const parts = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const body = cur.join('\n');
    parts.push({ text: (parts.length === 0 && header ? header + '\n' + body : body), label: labelOf(cur) });
    cur = [];
  };
  const headerCost = header ? header.length : 0;
  for (const seg of items) {
    if (seg.length > limit) {
      flush();
      for (const chunk of sliceByLines(seg, limit)) {
        parts.push({ text: (parts.length === 0 && header ? header + '\n' : '') + chunk.text, label: chunk.label });
      }
      continue;
    }
    const size = cur.reduce((n, s) => n + s.length, 0) + (parts.length === 0 ? headerCost : 0);
    if (cur.length && size + seg.length > limit) flush();
    cur.push(seg);
  }
  flush();
  return { parts: parts, header: header };
}

function planConversion(info) {
  const source = String(info.source || '').replace(/\r\n/g, '\n');
  if (source.length <= CONVERSION_CHUNK_CHARS) {
    return { parts: [{ text: source, label: 'the whole file' }], header: '', split: false };
  }
  const split = splitAtFunctionBoundaries(source, CONVERSION_CHUNK_CHARS);
  if (split.parts.length < 2) {
    return { parts: [{ text: source, label: 'the whole file' }], header: '', split: false };
  }
  return { parts: split.parts, header: split.header, split: true };
}

function conversionContract(info) {
  return [
    '',
    '--- CONVERSION CONTRACT (this order is a conversion; it outranks brevity) ---',
    'This order converts ' + (info.name || 'an EA') + ' from ' + platformName(info.from) + ' to ' + platformName(info.to) + '. The trader compiles the answer as it is, so the answer is the file.',
    '1. Return the ENTIRE converted file: every #property, every #include, every input/extern, every global and every function, in the order the source has them.',
    '2. No elisions of any kind: no "...", no "rest unchanged", no "same as above", no placeholder comment standing in for a body, no shortened function, no renamed helper, no summary, no skeleton, no "match these names yourself".',
    '3. Length is not a reason to shorten. The source length is the answer length. If the whole file cannot fit in one answer, stop at a clean function boundary, say exactly which function you stopped at and that the file is incomplete; never return a partial file as if it were complete.',
    '4. Translate, do not redesign: same logic, same numbers, same defaults, same order of operations. No optimisation, no tidying, no reordering.',
    '5. Keep every input name and every function name from the source, except where the platform itself requires a different name (init, start, deinit), and list those in one line.',
    '6. After the code block, one line: what you did not translate, or "nothing left out".',
    '7. Never invent a field on an Arman struct. The signature block lists functions, not the members of the structs they take, so a field you cannot see in the source is a guess: use only members the source already writes. If a value you need is not a member you can see, say which value you need instead of writing a field name.',
    '--- END CONVERSION CONTRACT ---'
  ].join('\n');
}

function partRules(info, index, total, header) {
  if (total <= 1) return '';
  const out = [
    '',
    '--- THIS ANSWER IS PART ' + index + ' OF ' + total + ' ---',
    'The file is too long to convert in one answer, so it was split at its own function boundaries. Convert only the code in this part.',
    '- Return only the converted code for this part: no inputs table, no compile note, no summary before the code. One short line after the code is enough.',
    '- Do not add #property, #include, input/extern declarations or global variables that are not already in this part.',
    '- Do not add OnInit, OnTick, OnDeinit or any entry point that is not in this part, and do not close a brace that belongs to another part.',
    '- Keep every function in this part, in this order, with the same names and the same parameters.',
    '- The parts are joined back in this order. Do not mention the other parts, do not repeat anything from them, and do not write "continues in the next part".',
    '--- END PART ' + index + ' OF ' + total + ' ---'
  ];
  if (header && index > 1) {
    out.push('');
    out.push('--- CONTEXT ONLY, DO NOT CONVERT AND DO NOT REPEAT (the head of the same file, already converted in part 1) ---');
    out.push(header.length > 6000 ? header.slice(0, 6000) + '\n// ...' : header);
    out.push('--- END CONTEXT ---');
  }
  return out.join('\n');
}

function partPrompt(info, part, index, total) {
  return 'Convert part ' + index + ' of ' + total + ' of ' + (info.name || 'the EA') + ' from ' + platformName(info.from) + ' to ' + platformName(info.to) +
    '. This part covers: ' + part.label + '.\n\n```' + (info.from === 'mq5' ? 'mql5' : 'mql4') + '\n' + part.text + '\n```';
}

function codeBlocks(text) {
  const out = [];
  const re = /```[A-Za-z0-9_+#.-]*[ \t]*\r?\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1]);
  return out;
}

function extractCode(text) {
  const blocks = codeBlocks(text);
  if (!blocks.length) return String(text || '').replace(/^\s+|\s+$/g, '');
  let best = '';
  for (const b of blocks) if (b.length > best.length) best = b;
  return best.replace(/\s+$/, '');
}

function stripCode(text) {
  return String(text || '')
    .replace(/```[A-Za-z0-9_+#.-]*[ \t]*\r?\n[\s\S]*?```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* The mechanical half of a conversion, listed rather than rewritten.
   Every entry is an MQL4-only construct and the MQL5 call that replaces it.
   Nothing here edits the file: a rule that rewrites a line wrongly compiles
   and then trades differently, which is worse than a line left for the model.
   The list is what the trader checks by eye instead of re-reading the file. */
const MQL4_CONSTRUCTS = [
  { re: /\bMarketInfo\s*\(/, name: 'MarketInfo', mql5: 'SymbolInfoDouble / SymbolInfoInteger', to: [/SymbolInfoDouble/, /SymbolInfoInteger/] },
  { re: /\bOrderSend\s*\(/, name: 'OrderSend (MQL4 eleven-argument form)', mql5: 'MqlTradeRequest + OrderSend(request, result)', to: [/MqlTradeRequest/, /TRADE_ACTION_/] },
  { re: /\bOrderSelect\s*\(/, name: 'OrderSelect', mql5: 'PositionSelectByTicket / HistoryDealSelect', to: [/PositionSelect/, /HistoryDeal/] },
  { re: /\bOrdersTotal\s*\(/, name: 'OrdersTotal', mql5: 'PositionsTotal', to: [/PositionsTotal/] },
  { re: /\bOrdersHistoryTotal\s*\(/, name: 'OrdersHistoryTotal', mql5: 'HistoryDealsTotal', to: [/HistoryDealsTotal/] },
  { re: /\bOrderClose\s*\(/, name: 'OrderClose', mql5: 'OrderSend with TRADE_ACTION_DEAL', to: [/TRADE_ACTION_DEAL/] },
  { re: /\bOrderModify\s*\(/, name: 'OrderModify', mql5: 'OrderSend with TRADE_ACTION_SLTP', to: [/TRADE_ACTION_SLTP/] },
  { re: /\bOrderDelete\s*\(/, name: 'OrderDelete', mql5: 'OrderSend with TRADE_ACTION_REMOVE', to: [/TRADE_ACTION_REMOVE/] },
  { re: /\bOrderMagicNumber\s*\(/, name: 'OrderMagicNumber', mql5: 'PositionGetInteger(POSITION_MAGIC)', to: [/POSITION_MAGIC/] },
  { re: /\bOrderComment\s*\(/, name: 'OrderComment', mql5: 'PositionGetString(POSITION_COMMENT)', to: [/POSITION_COMMENT/] },
  { re: /\bOrderSymbol\s*\(/, name: 'OrderSymbol', mql5: 'PositionGetString(POSITION_SYMBOL)', to: [/POSITION_SYMBOL/] },
  { re: /\bRefreshRates\s*\(/, name: 'RefreshRates', mql5: 'SymbolInfoTick', to: [/SymbolInfoTick/] },
  { re: /\biMA\s*\(/, name: 'iMA', mql5: 'iMA handle + CopyBuffer', to: [/CopyBuffer/] },
  { re: /\bi(?:ATR|RSI|CCI|ADX|MACD|Stochastic|Bands|Momentum|WPR|OBV|SAR|StdDev|Ichimoku|Envelopes|Force|BearsPower|BullsPower|DeMarker|OsMA|MFI|Alligator|Fractals|Gator|MarketFacilitationIndex)\s*\(/, name: 'indicator call (iATR, iRSI, iMACD and the rest)', mql5: 'indicator handle + CopyBuffer', to: [/CopyBuffer/] },
  { re: /\bi(?:Time|Open|High|Low|Close|Volume|Bars)\s*\(/, name: 'iTime / iOpen / iHigh / iLow / iClose / iVolume / iBars', mql5: 'CopyTime / CopyRates / iBars handle', to: [/CopyTime/, /CopyRates/, /Bars\s*\(/] },
  { re: /\biCustom\s*\(/, name: 'iCustom', mql5: 'iCustom handle + CopyBuffer', to: [/CopyBuffer/] },
  { re: /\b(?:Bid|Ask)\b/, name: 'Bid / Ask', mql5: 'SymbolInfoDouble(SYMBOL_BID / SYMBOL_ASK)', to: [/SYMBOL_BID/, /SYMBOL_ASK/, /SymbolInfoTick/] },
  { re: /\b(?:Point|Digits)\b/, name: 'Point / Digits', mql5: '_Point / _Digits or SymbolInfoInteger(SYMBOL_DIGITS)', to: [/_Point/, /_Digits/, /SYMBOL_DIGITS/] },
  { re: /#property\s+strict/, name: '#property strict', mql5: 'dropped: MQL5 has no such directive', to: [/^((?!#property\s+strict)[\s\S])*$/] },
  { re: /^\s*(?:int|void)\s+init\s*\(\s*\)/, name: 'int init()', mql5: 'int OnInit()', to: [/OnInit/] },
  { re: /^\s*void\s+start\s*\(\s*\)/, name: 'void start()', mql5: 'void OnTick()', to: [/OnTick/] },
  { re: /^\s*void\s+deinit\s*\(\s*\)/, name: 'void deinit()', mql5: 'void OnDeinit(const int reason)', to: [/OnDeinit/] }
];

/* A signature block lists functions, not the members of the structs they take,
   so the model guesses at fields: result.order, a member ArmanOrderResult does
   not have. That compiles-adjacent and looks right, which is worse than a
   skeleton. Any member written on an Arman-typed variable that the source never
   writes is a guess, and it is named before he compiles instead of after. */
function stripToCode(text) {
  return String(text || '').split('\n').map(stripForBraces).join('\n');
}

/* The members the shipped header clears and reads. A member outside this list
   on a variable of that type is invented even if it looks plausible. */
const ARMAN_KNOWN_MEMBERS = {
  ArmanOrderResult: ['ok', 'status', 'retcode', 'orderTicket', 'dealTicket', 'positionTicket', 'volume', 'price', 'comment']
};

function armanTypedNames(text) {
  const names = {};
  const code = stripToCode(text);
  const re = /\b(Arman[A-Za-z0-9_]*)\b\s*(?:&|const\s+)?\s*([A-Za-z_]\w*)\s*[;,\)]/g;
  let m;
  while ((m = re.exec(code))) {
    if (m[2] && !/^(?:const|static|return)$/.test(m[2])) names[m[2]] = m[1];
  }
  return names;
}

function memberAccesses(text) {
  const out = [];
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const code = stripForBraces(lines[i]);
    if (!code.trim()) continue;
    const re = /\b([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)/g;
    let m;
    while ((m = re.exec(code))) out.push({ owner: m[1], member: m[2], line: i + 1 });
  }
  return out;
}

function inventedMembers(source, code) {
  const sourceMembers = {};
  for (const a of memberAccesses(source)) sourceMembers[a.member] = 1;
  const typed = {};
  const fromSource = armanTypedNames(source);
  const fromCode = armanTypedNames(code);
  for (const k in fromSource) typed[k] = fromSource[k];
  for (const k in fromCode) if (!typed[k]) typed[k] = fromCode[k];
  const out = [];
  const seen = {};
  for (const a of memberAccesses(code)) {
    const type = typed[a.owner];
    if (!type) continue;
    const known = ARMAN_KNOWN_MEMBERS[type];
    /* Two ways to be wrong: a field the source never writes, and a field the
       shipped header does not have. The second is certain, the first is a guess
       that is usually right. */
    const notInSource = !sourceMembers[a.member];
    const notInHeader = known ? known.indexOf(a.member) < 0 : false;
    if (!notInSource && !notInHeader) continue;
    const key = a.owner + '.' + a.member;
    if (seen[key]) continue;
    seen[key] = 1;
    out.push({ name: key, line: a.line, type: type, certain: notInHeader });
  }
  return out;
}

function inventedReport(source, code) {
  const bad = inventedMembers(source, code);
  if (!bad.length) return '';
  const shown = bad.slice(0, 12).map(x => x.name + ' (line ' + x.line + ')').join(', ');
  const certain = bad.filter(x => x.certain).map(x => x.name);
  const tail = certain.length
    ? ' ' + certain.join(', ') + (certain.length === 1 ? ' is' : ' are') + ' not in the shipped struct at all, so that will not compile: ArmanOrderResult has ok, status, retcode, orderTicket, dealTicket, positionTicket, volume, price and comment, and nothing else.'
    : ' The signature block lists functions, not the members of their structs, so a field you cannot see in the source is a guess. Check it against the header before compiling.';
  return '**Invented members** — ' + bad.length + (bad.length === 1 ? ' field' : ' fields') +
    ' written on an Arman type: ' + shown + (bad.length > 12 ? ', …' : '') + '.' + tail;
}

function mechanicalAudit(source) {
  const lines = String(source || '').split('\n');
  const found = [];
  for (const item of MQL4_CONSTRUCTS) {
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
      const code = stripForBraces(lines[i]);
      if (!code.trim()) continue;
      if (item.re.test(code)) hits.push(i + 1);
    }
    if (hits.length) found.push({ name: item.name, mql5: item.mql5, to: item.to, lines: hits });
  }
  return found;
}

/* What the trader can check by eye, instead of re-reading the whole file. */
function auditReport(source, code) {
  const found = mechanicalAudit(source);
  if (!found.length) return '';
  let total = 0;
  const rows = [];
  for (const item of found) {
    total += item.lines.length;
    const addressed = item.to.some(re => re.test(code));
    const shown = item.lines.slice(0, 8).join(', ') + (item.lines.length > 8 ? ', …' : '');
    rows.push('- ' + item.name + ' — ' + item.lines.length + (item.lines.length === 1 ? ' line' : ' lines') +
      ' (' + shown + ') → ' + item.mql5 + ': ' + (addressed ? 'present in the converted code' : 'NOT in the converted code — read these lines'));
  }
  return '**Mechanical audit** — ' + total + ' lines carry an MQL4-only construct. No line was rewritten by a rule: the whole file went to the model, so this is the mechanical half listed for you to check by eye.\n\n' + rows.join('\n');
}

/* The names a file declares: inputs, #defines and top-level functions. This
   is what the completeness check compares against the converted code. */
function declaredNames(src) {
  const names = [];
  const seen = {};
  const add = n => { if (n && n.length > 1 && !seen[n]) { seen[n] = 1; names.push(n); } };
  let m;
  const reInput = /^[ \t]*(?:input|extern|sinput)\s+[A-Za-z_][\w:<>,\s\*&]*?\s([A-Za-z_]\w*)\s*(?:=[^;]*)?;/gm;
  while ((m = reInput.exec(src))) add(m[1]);
  const reDefine = /^[ \t]*#define\s+([A-Za-z_]\w*)/gm;
  while ((m = reDefine.exec(src))) add(m[1]);
  const reFunc = /^[ \t]*[A-Za-z_][\w:<>,\s\*&]*?\s[\*&]?([A-Za-z_]\w*)\s*\([^;{}]*\)\s*$/gm;
  while ((m = reFunc.exec(src))) {
    const n = m[1];
    if (!/^(?:if|for|while|switch|return|sizeof|new|delete|catch|operator)$/.test(n)) add(n);
  }
  return names;
}

/* The platform renames the three entry points; anything else that disappears
   is a real gap in the answer. */
const CONVERSION_RENAMES = { init: 'OnInit', start: 'OnTick', deinit: 'OnDeinit' };

function completenessReport(source, code) {
  const names = declaredNames(source);
  const missing = [];
  for (const n of names) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alt = CONVERSION_RENAMES[n];
    const hit = new RegExp('\\b' + esc + '\\b').test(code);
    const hitAlt = alt ? new RegExp('\\b' + alt + '\\b').test(code) : false;
    if (!hit && !hitAlt) missing.push(n);
  }
  return { total: names.length, missing: missing };
}

function lineCount(text) {
  const s = String(text || '');
  if (!s) return 0;
  return s.split('\n').length;
}

/* Join the parts into one file and say plainly what was checked. */
function finishConversion(single, info, plan, answers) {
  let code;
  let notes;
  if (single) {
    code = extractCode(single);
    notes = stripCode(single);
  } else {
    code = answers.map(extractCode).join('\n\n');
    notes = answers.map(stripCode).filter(Boolean).join('\n\n');
  }
  const check = completenessReport(info.source, code);
  const inLines = lineCount(info.source);
  const outLines = lineCount(code);
  const model = usedModel || modelLabel();
  const head = 'Converted ' + (info.name || 'the file') + ' from ' + platformName(info.from) + ' to ' + platformName(info.to) + ' with ' + model + '.' +
    (plan.parts.length > 1
      ? ' The file was too long for one answer, so it went through in ' + plan.parts.length + ' parts, split at its own function boundaries and joined back in the original order.'
      : '');
  const block = '```' + (info.to === 'mq5' ? 'mql5' : 'mql4') + '\n' + code + '\n```';
  const checkLine = '**Completeness check** — ' + (check.total - check.missing.length) + ' of ' + check.total +
    ' names declared in the source appear in the converted code (' + inLines + ' lines in, ' + outLines + ' out).' +
    (check.missing.length
      ? ' Not found: ' + check.missing.join(', ') + '. That is a gap in the answer, not a style choice: send "convert the missing names" and I will do them again.'
      : ' Nothing is missing.');
  const notesBlock = notes ? '**What changed, part by part**\n\n' + notes : '';
  const audit = auditReport(info.source, code);
  const invented = inventedReport(info.source, code);
  const compile = '**This file has not been compiled.** Compile it in MetaEditor and tell me what the compiler said.';
  return [head, block, checkLine, notesBlock, invented, audit, compile].filter(Boolean).join('\n\n');
}

/* Run a conversion: one request when the file fits, one request per part when
   it does not, then one answer that holds the whole file. */
async function convertOrder(conv, info, onDelta) {
  const plan = planConversion(info);
  const total = plan.parts.length;
  if (total === 1) {
    const text = await callGemini(conv, onDelta, {
      forConversion: true,
      systemExtra: conversionContract(info)
    });
    return finishConversion(text, info, plan, []);
  }
  const answers = [];
  for (let i = 0; i < total; i++) {
    const part = plan.parts[i];
    const label = 'part ' + (i + 1) + ' of ' + total + ' — ' + part.label;
    onDelta('Converting ' + label + '…\n\n· بحوّل ' + label + '…');
    const contents = [{ role: 'user', parts: [{ text: partPrompt(info, part, i + 1, total) }] }];
    let answer;
    try {
      answer = await callGemini(conv, function () {}, {
        forConversion: true,
        contents: contents,
        systemExtra: conversionContract(info) + partRules(info, i + 1, total, i === 0 ? '' : plan.header),
        onCutoff: 'throw',
        partLabel: label
      });
    } catch (err) {
      const e = err && err.userError ? err : userError(
        'Part ' + (i + 1) + ' of ' + total + ' did not come back, so the file is not complete and nothing was kept. ' + ((err && err.message) || ''),
        'الجزء ' + (i + 1) + ' من ' + total + ' مارجعش، فالملف مش كامل ومفيش حاجة اتحفظت. ' + ((err && err.message) || ''));
      throw e;
    }
    const code = extractCode(answer);
    if (!code || code.length < 40) {
      throw userError(
        'Part ' + (i + 1) + ' of ' + total + ' came back without code, so the file would have a hole in it and nothing was kept. Try again.',
        'الجزء ' + (i + 1) + ' من ' + total + ' رجع من غير كود، فالملف كان هيبقى فيه فراغ ومفيش حاجة اتحفظت. جرب تاني.');
    }
    answers.push(answer);
  }
  return finishConversion('', info, plan, answers);
}
/* ---- conversion-module-end ---- */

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
    '--- LATEST MQL4 + MQL5 UPDATES ---',
    'Current knowledge about MQL4, MQL5 and MetaTrader, refreshed ' + (u.updated || 'recently') + '. Use it when it is relevant, and say so if it contradicts something above. It never overrides the house rules.',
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

  const conversion = detectConversion(text);
  if (conversion) {
    if (!(state.settings.models || []).length) await loadModels(false);
    const best = strongestModel(state.settings.models);
    const now = state.settings.model;
    if (best && now && isLiteModel(now) && best !== now) {
      setSendStatus('info',
        'This is a conversion, so it runs on "' + best + '", not on the lite model in the dropdown: a lite model answers a long file with a skeleton. Your chat default stays "' + now + '".',
        'الطلب ده تحويل، فهيمشي على "' + best + '" مش على الموديل الخفيف اللي في القائمة: الموديل الخفيف بيرد على الملف الطويل بهيكل مختصر. اختيارك للمحادثة فضل "' + now + '".');
    } else if (best && now && best !== now) {
      setSendStatus('info',
        'This is a conversion, so it runs on "' + best + '" (the strongest model on your key for code), whatever is selected in the dropdown. Your chat default stays "' + now + '".',
        'الطلب ده تحويل، فهيمشي على "' + best + '" (أقوى موديل على مفتاحك للكود) مهما كان المختار في القائمة. اختيارك للمحادثة فضل "' + now + '".');
    } else if (best && isLiteModel(best)) {
      setSendStatus('warn',
        'This key offers no model bigger than a lite one, so a long conversion will probably come back shortened. Watch the completeness check at the end of the answer.',
        'المفتاح ده مفيهوش موديل أكبر من الخفيف، فالتحويل الطويل غالباً هيرجع مختصر. بص على فحص الاكتمال في آخر الإجابة.');
    }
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
    const conversion = detectConversion(lastUserText(conv));
    const answer = conversion
      ? await convertOrder(conv, conversion, paint)
      : await callGemini(conv, paint);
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

/* ------------------------- cross-device sync ---------------------- *
 * The store is GitHub: one private repo, one JSON file per conversation,
 * so the phone and the laptop never fight over a single blob.
 * The token is a fine-grained personal access token with Contents read and
 * write on that one repo. It lives in localStorage only, in its own key,
 * exactly like the Gemini key: never in this file, never in index.html,
 * never in a URL, never in a log line, never in the repo.
 * ------------------------------------------------------------------ */

const LS_SYNC = 'mqlstudio.sync.v1';
const LS_SYNC_TOKEN = 'mqlstudio.syncToken.v1';
const GH_API = 'https://api.github.com';
const GH_API_VERSION = '2022-11-28';
const SYNC_DIR = 'conversations';
const SYNC_FORMAT = 'mql-studio.sync';
const SYNC_VERSION = 1;
const SYNC_DEBOUNCE_MS = 4000;
const SYNC_DEFAULT_REPO = 'samirarman1333-spec/Sameer';
const SYNC_DEFAULT_BRANCH = 'main';

const syncState = {
  token: '',
  repo: '',
  branch: SYNC_DEFAULT_BRANCH,
  connectedAt: 0,
  lastSync: 0,
  lastError: null,     // { en, ar }
  hashes: {},          // conversation id -> content as it stood when the repo last agreed
  remote: {},          // conversation id -> { sha, updatedAt, deleted }
  tombs: {},           // conversation id -> { at, conv }
  dirty: {},
  busy: false,
  timer: null,
  started: false,
  lastResult: null     // { pushed, pulled }
};

/* ------------------------- storage -------------------------------- */

function syncLoadMeta() {
  let meta = null;
  try { meta = JSON.parse(localStorage.getItem(LS_SYNC) || 'null'); } catch (e) { meta = null; }
  if (meta && typeof meta === 'object') {
    syncState.repo = typeof meta.repo === 'string' ? meta.repo : '';
    syncState.branch = (typeof meta.branch === 'string' && meta.branch) ? meta.branch : SYNC_DEFAULT_BRANCH;
    syncState.connectedAt = Number(meta.connectedAt) || 0;
    syncState.lastSync = Number(meta.lastSync) || 0;
    syncState.hashes = (meta.hashes && typeof meta.hashes === 'object') ? meta.hashes : {};
    syncState.remote = (meta.remote && typeof meta.remote === 'object') ? meta.remote : {};
    syncState.tombs = (meta.tombs && typeof meta.tombs === 'object') ? meta.tombs : {};
  }
  try { syncState.token = localStorage.getItem(LS_SYNC_TOKEN) || ''; } catch (e) { syncState.token = ''; }
}

function syncSaveMeta() {
  try {
    localStorage.setItem(LS_SYNC, JSON.stringify({
      repo: syncState.repo,
      branch: syncState.branch,
      connectedAt: syncState.connectedAt,
      lastSync: syncState.lastSync,
      hashes: syncState.hashes,
      remote: syncState.remote,
      tombs: syncState.tombs
    }));
  } catch (e) { /* storage blocked: sync still runs, it just forgets where it was */ }
}

/* The token is never written into the state blob that could be exported or
   pushed. It has its own key, and it is dropped the moment it is refused. */
function syncStoreToken(token) {
  syncState.token = token || '';
  try {
    if (token) localStorage.setItem(LS_SYNC_TOKEN, token);
    else localStorage.removeItem(LS_SYNC_TOKEN);
  } catch (e) { /* storage blocked: it still works until the page is closed */ }
}

/* === SYNC CORE START === */

function syncIdOk(id) {
  return typeof id === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(id);
}

function syncBody(conv) {
  return {
    title: String(conv.title == null ? '' : conv.title).slice(0, 200),
    createdAt: Number(conv.createdAt) || 0,
    updatedAt: Number(conv.updatedAt) || 0,
    messages: Array.isArray(conv.messages) ? conv.messages : []
  };
}

/* Two conversations are "the same" when this string is the same. */
function syncCanon(conv) {
  return JSON.stringify(syncBody(conv));
}

function syncHash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function syncCopyId(id, canon) {
  return (id + '-c' + syncHash(canon)).slice(0, 78);
}

function syncCopyTitle(title) {
  return String(title || 'New order').slice(0, 70) + ' (copy)';
}

function syncFileRecord(conv) {
  return {
    format: SYNC_FORMAT,
    version: SYNC_VERSION,
    id: conv.id,
    updatedAt: Number(conv.updatedAt) || 0,
    deleted: false,
    conversation: syncBody(conv)
  };
}

/* A deleted conversation leaves a marker in the repo so the other device
   deletes instead of resurrecting it. The marker holds the id and the delete
   time only: no title, no messages, nothing of the conversation itself. */
function syncTombRecord(id, tomb) {
  const at = Number(tomb && tomb.at) || 0;
  return {
    format: SYNC_FORMAT,
    version: SYNC_VERSION,
    id: id,
    updatedAt: at,
    deletedAt: at,
    deleted: true
  };
}

/* A file from the repo, or null when it is not one of ours. Never guesses. */
function syncParseRecord(text) {
  let obj = null;
  try { obj = JSON.parse(text); } catch (e) { return null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (!syncIdOk(obj.id)) return null;
  if (obj.deleted === true) {
    const at = Number(obj.deletedAt) || Number(obj.updatedAt) || 0;
    return { id: obj.id, kind: 'tomb', updatedAt: at, deletedAt: at, conversation: null };
  }
  const c = obj.conversation;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  if (!Array.isArray(c.messages)) return null;
  const conv = {
    id: obj.id,
    title: String(c.title == null ? '' : c.title) || 'New order',
    createdAt: Number(c.createdAt) || 0,
    updatedAt: Number(c.updatedAt) || Number(obj.updatedAt) || 0,
    messages: c.messages
  };
  return { id: obj.id, kind: 'conv', updatedAt: conv.updatedAt, deletedAt: 0, conversation: conv };
}

/* The merge. Pure on purpose: it reads local conversations and repo records
   and returns what should happen, so the same code runs in the page and in
   the headless test without a browser around it. */
function syncMerge(localConvs, records) {
  const res = {
    conversations: (localConvs || []).slice(),
    added: [],
    updated: [],
    deleted: [],
    conflicts: [],
    keepLocal: [],
    settled: []
  };
  const byId = {};
  res.conversations.forEach(c => { byId[c.id] = c; });

  (records || []).forEach(rec => {
    if (!rec || !syncIdOk(rec.id)) return;
    const mine = byId[rec.id];

    if (rec.kind === 'tomb') {
      if (!mine) return;
      if ((Number(rec.deletedAt) || 0) >= (Number(mine.updatedAt) || 0)) {
        res.conversations = res.conversations.filter(c => c.id !== rec.id);
        delete byId[rec.id];
        res.deleted.push(rec.id);
      } else {
        res.keepLocal.push(rec.id);      // edited here after the delete: the edit wins
      }
      return;
    }

    const conv = rec.conversation;
    if (!conv || typeof conv !== 'object' || !Array.isArray(conv.messages)) return;
    if (!mine) {
      res.conversations.push(conv);
      byId[conv.id] = conv;
      res.added.push(conv.id);
      res.settled.push(conv.id);
      return;
    }

    if (syncCanon(mine) === syncCanon(conv)) {
      if ((Number(rec.updatedAt) || 0) > (Number(mine.updatedAt) || 0)) mine.updatedAt = rec.updatedAt;
      res.settled.push(conv.id);
      return;
    }

    const mineAt = Number(mine.updatedAt) || 0;
    const theirsAt = Number(rec.updatedAt) || 0;

    if (theirsAt > mineAt) {
      const i = res.conversations.findIndex(c => c.id === rec.id);
      if (i >= 0) res.conversations[i] = conv;
      byId[conv.id] = conv;
      res.updated.push(conv.id);
      res.settled.push(conv.id);
      return;
    }

    if (theirsAt < mineAt) {
      res.keepLocal.push(rec.id);        // this device is newer: push it
      return;
    }

    /* Same instant, different text: no winner. The repo keeps the id and this
       device's own version moves to an id of its own, so both survive and
       neither is silently overwritten. */
    const copyId = syncCopyId(rec.id, syncCanon(mine));
    const i = res.conversations.findIndex(c => c.id === rec.id);
    if (i >= 0) res.conversations[i] = conv;
    byId[conv.id] = conv;
    if (!byId[copyId]) {
      const copy = {
        id: copyId,
        title: syncCopyTitle(mine.title),
        createdAt: Number(mine.createdAt) || 0,
        updatedAt: mineAt,
        messages: mine.messages
      };
      res.conversations.push(copy);
      byId[copyId] = copy;
    }
    res.conflicts.push({ id: rec.id, copyId: copyId });
    res.settled.push(conv.id);
  });

  return res;
}

/* === SYNC CORE END === */

/* ------------------------- base64 (UTF-8 safe) -------------------- */

function syncToBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function syncFromBase64(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* ------------------------- plain-word errors ---------------------- */

function syncErr(status, body, what) {
  const detail = String(body || '');
  if (status === 0) {
    return {
      en: 'Could not reach GitHub. Check the connection on this device, then press "Sync now".',
      ar: 'مش قادر أوصل GitHub. اتأكد من الاتصال على الجهاز ده، وبعدين دوس "زامن دلوقتي".'
    };
  }
  if (status === 401) {
    return {
      en: 'GitHub rejected the token (401). It may be expired, revoked, or copied with a character missing. Create a new one and paste it again.',
      ar: 'GitHub رفض التوكن (401). ممكن يكون انتهى أو اتلغى أو ناقص حرف وقت النسخ. اعمل واحد جديد والصقه تاني.'
    };
  }
  if (status === 403) {
    if (/rate limit/i.test(detail)) {
      return {
        en: 'GitHub\'s hourly limit is used up. It resets within the hour; nothing was lost, and the next sync finishes the job.',
        ar: 'حد GitHub في الساعة خلص. بيتجدد خلال ساعة؛ مفيش حاجة ضاعت، والمزامنة الجاية هتكمّل.'
      };
    }
    return {
      en: 'GitHub refused the request (403). The token most likely has no Contents write permission on this repo, or it is not allowed to see it.',
      ar: 'GitHub رفض الطلب (403). أغلب الظن إن التوكن مفيهوش صلاحية Contents write على الريبو ده، أو مش مسموح له يشوفه.'
    };
  }
  if (status === 404) {
    return {
      en: 'GitHub cannot find ' + (what || 'that repo') + ' with this token (404). Check the name is owner/name, the repo exists, and the token is allowed to use it.',
      ar: 'GitHub مش لاقي ' + (what || 'الريبو') + ' بالتوكن ده (404). اتأكد إن الاسم owner/name، والريبو موجود، والتوكن مسموح له يستخدمه.'
    };
  }
  if (status === 409) {
    if (/empty/i.test(detail)) {
      return {
        en: 'That repo has no commits yet, so GitHub has nothing to write into. Open the repo on GitHub, add a README file (the "Add a README file" checkbox), then press Connect again.',
        ar: 'الريبو ده لسه مفيش فيه أي كوميت، فGitHub مفيهوش حاجة يكتب فيها. افتح الريبو على GitHub وضيف ملف README (علّم على "Add a README file")، وبعدين دوس اتصال تاني.'
      };
    }
    return {
      en: 'GitHub reported a conflict (409): the file changed while it was being written. Press "Sync now" and it will merge instead of overwriting.',
      ar: 'GitHub قال فيه تعارض (409): الملف اتغير وهو بيتكتب. دوس "زامن دلوقتي" وهيدمج بدل ما يكتب فوق.'
    };
  }
  if (status === 422) {
    return {
      en: 'GitHub refused the write (422). Usually the file changed at the same moment on the other device. Press "Sync now" to merge.',
      ar: 'GitHub رفض الكتابة (422). عادةً الملف اتغير في نفس اللحظة على الجهاز التاني. دوس "زامن دلوقتي" عشان يدمج.'
    };
  }
  return {
    en: 'GitHub answered ' + status + '. Nothing was changed on this device. Try again, and if it repeats, check the repo and token on github.com.',
    ar: 'GitHub رد بـ ' + status + '. مفيش حاجة اتغيرت على الجهاز ده. جرب تاني، ولو اتكرر راجع الريبو والتوكن على github.com.'
  };
}

/* ------------------------- GitHub calls --------------------------- */

function syncRepoParts() {
  const repo = String(syncState.repo || '').trim();
  const m = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec(repo);
  if (!m) return null;
  return { owner: m[1], name: m[2] };
}

async function ghCall(method, path, opts) {
  opts = opts || {};
  const headers = {
    'Accept': opts.accept || 'application/vnd.github+json',
    'X-GitHub-Api-Version': GH_API_VERSION
  };
  if (syncState.token) headers['Authorization'] = 'Bearer ' + syncState.token;
  if (opts.body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(GH_API + path, {
      method: method,
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    });
  } catch (e) {
    return { ok: false, status: 0, data: null, text: '' };
  }
  let text = '';
  try { text = await res.text(); } catch (e) { text = ''; }
  let data = null;
  if (!opts.raw) { try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; } }
  return { ok: res.ok, status: res.status, data: data, text: text };
}

function ghPath(extra) {
  const p = syncRepoParts();
  if (!p) return null;
  return '/repos/' + p.owner + '/' + p.name + (extra || '');
}

async function syncReadFile(path) {
  const res = await ghCall('GET', path + '?ref=' + encodeURIComponent(syncState.branch), { accept: 'application/vnd.github.raw' });
  return res;
}

/* ------------------------- status line ---------------------------- */

function syncStatus(kind, en, ar) {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  if (!en) { el.hidden = true; el.innerHTML = ''; el.className = 'status'; return; }
  el.hidden = false;
  el.className = 'status ' + (kind || '');
  el.innerHTML = '<div class="ss-en">' + escapeHtml(en) + '</div>' +
    (ar ? '<div class="ss-ar" dir="rtl" lang="ar">' + escapeHtml(ar) + '</div>' : '');
}

function syncWhen(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = n => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

/* One place that says, in plain words, where sync stands right now. */
function syncRenderStatus() {
  const repo = syncState.repo || SYNC_DEFAULT_REPO;
  if (syncState.lastError) {
    syncStatus('bad', syncState.lastError.en, syncState.lastError.ar);
    return;
  }
  if (!syncState.token) {
    syncStatus('', 'Not connected. Conversations stay in this browser only.', 'مش متصل. المحادثات في المتصفح ده بس.');
    return;
  }
  if (!syncState.connectedAt) {
    syncStatus('warn',
      'A token is saved but never checked. Press Connect to use it.',
      'في توكن محفوظ بس لسه مااتأكدش. دوس اتصال عشان يشتغل.');
    return;
  }
  const parts = [];
  if (syncState.lastResult) {
    const r = syncState.lastResult;
    if (r.pushed || r.pulled) parts.push(r.pushed + ' sent, ' + r.pulled + ' received');
  }
  let line = 'Connected to ' + syncState.repo + ' (branch ' + syncState.branch + ').';
  if (syncState.lastSync) line += ' Last synced ' + syncWhen(syncState.lastSync) + '.';
  if (parts.length) line += ' ' + parts[0] + '.';
  let arLine = 'متصل بـ ' + syncState.repo + ' (فرع ' + syncState.branch + ').';
  if (syncState.lastSync) arLine += ' آخر مزامنة ' + syncWhen(syncState.lastSync) + '.';
  syncStatus('ok', line, arLine);
}

/* The fields follow what is stored, not what the page started with. */
function syncRenderFields() {
  if (els.syncToken) {
    els.syncToken.value = '';
    els.syncToken.placeholder = syncState.token
      ? 'Saved in this browser — paste a new token to replace it'
      : 'github_pat_…';
  }
  if (els.syncRepo) els.syncRepo.value = syncState.repo || '';
  if (els.syncBranch) els.syncBranch.value = syncState.branch || SYNC_DEFAULT_BRANCH;
  syncRenderStatus();
}

/* ------------------------- connect -------------------------------- */

async function syncConnect() {
  const tokenEl = els.syncToken;
  const token = tokenEl ? tokenEl.value.trim() : '';
  const repoRaw = (els.syncRepo && els.syncRepo.value.trim()) || syncState.repo || SYNC_DEFAULT_REPO;
  const branch = (els.syncBranch && els.syncBranch.value.trim()) || SYNC_DEFAULT_BRANCH;

  if (!token && !syncState.token) {
    syncStatus('bad',
      'Paste a token first. It starts with github_pat_ and you get it from github.com/settings/tokens.',
      'الصق التوكن الأول. بيبدأ بـ github_pat_ وجايبه من github.com/settings/tokens.');
    return;
  }
  const m = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec(repoRaw);
  if (!m) {
    syncStatus('bad',
      'The repo must be written as owner/name, for example ' + SYNC_DEFAULT_REPO + '.',
      'الريبو لازم يكون مكتوب owner/name، مثلاً ' + SYNC_DEFAULT_REPO + '.');
    return;
  }
  const owner = m[1];
  const name = m[2];
  const repoLabel = owner + '/' + name;

  const before = syncState.token;
  if (token) syncState.token = token;   // used for the checks only, stored after they pass
  syncStatus('warn', 'Checking the token and the repo…', 'بجرّب التوكن والريبو…');

  const repoRes = await ghCall('GET', '/repos/' + owner + '/' + name);
  if (!repoRes.ok) {
    syncState.token = before;
    const err = syncErr(repoRes.status, repoRes.text, repoLabel);
    syncState.lastError = err;
    syncRenderStatus();
    syncRenderFields();
    return;
  }
  const repo = repoRes.data || {};
  if (repo.private !== true) {
    syncState.token = before;
    syncState.lastError = {
      en: 'That repo is public, so anyone could read your conversations. Nothing was saved. Open the repo on GitHub, Settings, change visibility to Private, then press Connect again.',
      ar: 'الريبو ده عام (public)، فأي حد يقدر يقرا محادثاتك. مفيش حاجة اتحفظت. افتح الريبو على GitHub، Settings، وغيّر الظهور لـ Private، وبعدين دوس اتصال تاني.'
    };
    syncRenderStatus();
    return;
  }

  /* Prove the token can write, not just read. Two requests that clean up
     after themselves; nothing of his is touched. */
  const probePath = '/repos/' + owner + '/' + name + '/contents/.mql-studio-write-check.json';
  const probe = await ghCall('PUT', probePath, {
    body: {
      message: 'MQL Studio: check write access',
      content: syncToBase64('{"check":"mql-studio"}\n'),
      branch: branch
    }
  });
  if (!probe.ok) {
    syncState.token = before;
    const err = syncErr(probe.status, probe.text, repoLabel);
    syncState.lastError = {
      en: 'The token can open the repo but not write to it. In the token settings, set Repository permissions, Contents to "Read and write", save, and paste the new token. (' + err.en + ')',
      ar: 'التوكن يقدر يفتح الريبو بس مش يقدر يكتب فيه. في إعدادات التوكن، خلي Repository permissions ← Contents على "Read and write"، احفظ، والصق التوكن الجديد. (' + err.ar + ')'
    };
    syncRenderStatus();
    return;
  }
  const probeSha = probe.data && probe.data.content && probe.data.content.sha;
  if (probeSha) {
    await ghCall('DELETE', probePath, {
      body: { message: 'MQL Studio: remove write check', sha: probeSha, branch: branch }
    });
  }

  if (token) syncStoreToken(token);
  syncState.repo = repoLabel;
  syncState.branch = branch;
  syncState.connectedAt = Date.now();
  syncState.lastError = null;
  syncState.lastSync = 0;
  syncSaveMeta();
  if (els.syncToken) els.syncToken.value = '';
  syncRenderFields();
  syncStatus('ok',
    'Connected to ' + repoLabel + '. Sending this device\'s conversations now…',
    'اتصلت بـ ' + repoLabel + '. هبعت محادثات الجهاز ده دلوقتي…');
  await syncFlush(true);
}

async function syncForget() {
  if (!syncState.token && !syncState.connectedAt) {
    syncStatus('', 'Sync is not connected, so there is nothing to forget.', 'المزامنة مش متصلة، فمفيش حاجة تتمسح.');
    return;
  }
  if (!confirm('Forget the GitHub token in this browser? Conversations stay on this device and in the repo; syncing stops until you paste a token again.')) return;
  syncStoreToken('');
  syncState.connectedAt = 0;
  syncState.lastError = null;
  syncState.lastResult = null;
  syncState.dirty = {};
  syncState.hashes = {};
  syncState.remote = {};
  syncState.tombs = {};
  if (syncState.timer) { clearTimeout(syncState.timer); syncState.timer = null; }
  syncSaveMeta();
  syncRenderFields();
  syncStatus('ok', 'Token removed from this browser. Sync is off.', 'التوكن اتمسح من المتصفح. المزامنة وقفت.');
}

/* ------------------------- push ----------------------------------- */

function syncSchedulePush() {
  if (!syncState.token || !syncState.connectedAt) return;
  if (syncState.timer) clearTimeout(syncState.timer);
  syncState.timer = setTimeout(() => {
    syncState.timer = null;
    syncFlush(false);
  }, SYNC_DEBOUNCE_MS);
}

/* Called after any local change: a conversation that no longer matches what
   the repo last agreed on is dirty. Nothing else needs to know how to push. */
function syncMarkDirty() {
  if (!syncState.token || !syncState.connectedAt) return;
  let any = false;
  state.conversations.forEach(c => {
    const h = syncCanon(c);
    if (syncState.hashes[c.id] !== h) {
      if (!c.messages || !c.messages.length) {
        /* An empty conversation carries nothing worth a file. Mark it settled
           so it is not pushed on every keystroke; the first message changes
           the hash and it goes up then. */
        syncState.hashes[c.id] = h;
        return;
      }
      syncState.dirty[c.id] = true;
      any = true;
    }
  });
  if (any) syncSchedulePush();
}

function syncDirtyIds() {
  return Object.keys(syncState.dirty);
}

async function syncPushOne(id) {
  if (!syncIdOk(id)) return { ok: true, skipped: true };
  const conv = state.conversations.find(c => c.id === id) || null;
  const tomb = syncState.tombs[id] || null;
  if (!conv && !tomb) { delete syncState.dirty[id]; return { ok: true, skipped: true }; }

  let body;
  let isTomb = false;
  if (tomb && (!conv || (Number(tomb.at) || 0) >= (Number(conv.updatedAt) || 0))) {
    if (!syncState.remote[id] && syncState.hashes[id] === undefined) {
      /* Never reached the repo: nothing to delete there. */
      delete syncState.dirty[id];
      return { ok: true, skipped: true };
    }
    isTomb = true;
    body = syncTombRecord(id, tomb);
  } else {
    body = syncFileRecord(conv);
  }

  const path = SYNC_DIR + '/' + id + '.json';
  const full = ghPath('/contents/' + path);
  if (!full) return { ok: false, error: syncErr(404, '', syncState.repo) };
  const text = JSON.stringify(body, null, 2) + '\n';
  const known = syncState.remote[id];
  const sha = known && known.sha ? known.sha : '';

  const payload = {
    message: (isTomb ? 'MQL Studio: delete ' : 'MQL Studio: sync ') + id,
    content: syncToBase64(text),
    branch: syncState.branch
  };
  if (sha) payload.sha = sha;

  const res = await ghCall('PUT', full, { body: payload });
  if (res.ok) {
    const newSha = (res.data && res.data.content && res.data.content.sha) || '';
    syncState.remote[id] = { sha: newSha, updatedAt: body.updatedAt, deleted: isTomb };
    if (isTomb) delete syncState.hashes[id];
    else syncState.hashes[id] = syncCanon(conv);
    delete syncState.dirty[id];
    return { ok: true, pushed: 1 };
  }
  if (res.status === 409 || res.status === 422) {
    /* Someone wrote that file first. Pull and let the merge decide; the caller
       runs another round. Never force our copy over theirs. */
    return { ok: false, conflict: true, status: res.status };
  }
  return { ok: false, error: syncErr(res.status, res.text, syncState.repo), status: res.status };
}

/* ------------------------- pull ----------------------------------- */

async function syncPull(quiet) {
  const dirPath = ghPath('/contents/' + SYNC_DIR);
  if (!dirPath) return { ok: false, error: syncErr(404, '', syncState.repo) };
  const list = await ghCall('GET', dirPath + '?ref=' + encodeURIComponent(syncState.branch));
  if (!list.ok) {
    if (list.status === 404) return { ok: true, pulled: 0 };   // nothing synced yet
    return { ok: false, error: syncErr(list.status, list.text, syncState.repo), status: list.status };
  }
  const files = (Array.isArray(list.data) ? list.data : []).filter(f =>
    f && f.type === 'file' && /\.json$/i.test(String(f.name || '')));

  const records = [];
  for (const f of files) {
    const id = String(f.name).replace(/\.json$/i, '');
    if (!syncIdOk(id)) continue;
    const known = syncState.remote[id];
    if (known && known.sha && known.sha === f.sha) continue;   // unchanged since last pull
    const filePath = ghPath('/contents/' + String(f.path || (SYNC_DIR + '/' + f.name)));
    const raw = await ghCall('GET', filePath + '?ref=' + encodeURIComponent(syncState.branch), { accept: 'application/vnd.github.raw' });
    if (!raw.ok) continue;
    const rec = syncParseRecord(raw.text);
    if (!rec) continue;
    rec.sha = f.sha;
    records.push(rec);
  }

  const res = syncMerge(state.conversations, records);
  const changed = res.added.length || res.updated.length || res.deleted.length || res.conflicts.length;

  if (changed) {
    const activeBefore = state.activeId;
    state.conversations = res.conversations.map(normalizeConv);
    if (res.deleted.indexOf(activeBefore) >= 0) {
      state.activeId = state.conversations.length ? state.conversations[0].id : null;
    }
    const moved = res.conflicts.find(c => c.id === activeBefore);
    if (moved) state.activeId = moved.copyId;   // keep his own text on screen
    if (!state.activeId || !state.conversations.some(c => c.id === state.activeId)) {
      state.activeId = state.conversations.length ? state.conversations[0].id : null;
    }
  }

  records.forEach(rec => {
    syncState.remote[rec.id] = { sha: rec.sha || '', updatedAt: rec.updatedAt || 0, deleted: rec.kind === 'tomb' };
    if (rec.kind === 'tomb' && res.deleted.indexOf(rec.id) >= 0) {
      syncState.tombs[rec.id] = { at: rec.deletedAt };
    }
  });
  res.settled.forEach(id => {
    const c = state.conversations.find(x => x.id === id);
    if (c) syncState.hashes[id] = syncCanon(c);
    else delete syncState.hashes[id];
  });
  res.keepLocal.forEach(id => { syncState.dirty[id] = true; });
  res.conflicts.forEach(cf => { syncState.dirty[cf.copyId] = true; });

  if (changed) {
    saveAll();
    renderSidebar();
    renderMessages();
  }
  syncSaveMeta();
  if (!quiet && changed) {
    const n = res.added.length + res.updated.length;
    if (n) toast('Synced: ' + n + ' conversation' + (n === 1 ? '' : 's') + ' updated · اتزامن: ' + n);
  }
  return { ok: true, pulled: res.added.length + res.updated.length, changed: changed, conflicts: res.conflicts.length, deleted: res.deleted.length };
}

/* ------------------------- the round trip ------------------------- */

async function syncFlush(manual) {
  if (!syncState.token || !syncState.connectedAt || !syncRepoParts()) {
    if (manual) syncStatus('bad', 'Connect first: paste the token and press Connect.', 'اتصل الأول: الصق التوكن ودوس اتصال.');
    return { ok: false };
  }
  if (syncState.busy) return { ok: false, busy: true };
  syncState.busy = true;
  let pushed = 0;
  let pulled = 0;
  try {
    for (let round = 0; round < 2; round++) {
      const pull = await syncPull(true);
      if (!pull.ok) {
        syncState.lastError = pull.error;
        syncRenderStatus();
        return { ok: false, error: pull.error };
      }
      pulled += pull.pulled || 0;
      syncMarkDirty();
      const ids = syncDirtyIds();
      if (!ids.length) break;
      let conflict = false;
      for (const id of ids) {
        const out = await syncPushOne(id);
        if (out.pushed) pushed += out.pushed;
        if (out.conflict) conflict = true;
        if (out.error) {
          syncState.lastError = out.error;
          syncRenderStatus();
          return { ok: false, error: out.error };
        }
      }
      if (!conflict) break;
    }
    syncState.lastError = null;
    syncState.lastSync = Date.now();
    syncState.lastResult = { pushed: pushed, pulled: pulled };
    syncSaveMeta();
    syncRenderStatus();
    if (manual) {
      syncStatus('ok',
        'Connected to ' + syncState.repo + '. Synced: ' + pushed + ' sent, ' + pulled + ' received. Last synced ' + syncWhen(syncState.lastSync) + '.',
        'متصل بـ ' + syncState.repo + '. اتزامن: ' + pushed + ' اتبعتت، ' + pulled + ' وصلت. آخر مزامنة ' + syncWhen(syncState.lastSync) + '.');
    }
    return { ok: true, pushed: pushed, pulled: pulled };
  } finally {
    syncState.busy = false;
  }
}

async function syncNow() {
  await syncFlush(true);
}

/* On page load: read the repo and merge, without shouting about it. */
async function syncStart() {
  if (!syncState.token || !syncState.connectedAt) return;
  if (syncState.started) return;
  syncState.started = true;
  await syncFlush(false);
}

/* ----------------------------- wiring ----------------------------- */

function openSidebarMobile() { els.sidebar.classList.add('open'); }
function closeSidebarMobile() { els.sidebar.classList.remove('open'); }

document.addEventListener('DOMContentLoaded', () => {
  loadAll();
  syncLoadMeta();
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

  if (els.syncToken) {
    els.syncToken.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); syncConnect(); }
    });
  }
  const syncConnectBtn = document.getElementById('syncConnect');
  if (syncConnectBtn) syncConnectBtn.addEventListener('click', () => { syncConnect(); });
  const syncNowBtn = document.getElementById('syncNow');
  if (syncNowBtn) syncNowBtn.addEventListener('click', () => { syncNow(); });
  const syncForgetBtn = document.getElementById('syncForget');
  if (syncForgetBtn) syncForgetBtn.addEventListener('click', () => { syncForget(); });
  syncRenderFields();

  window.__mqlBooted = true;

  /* Pull what the other device pushed, quietly, once the page is usable. */
  setTimeout(() => { syncStart(); }, 600);
});
