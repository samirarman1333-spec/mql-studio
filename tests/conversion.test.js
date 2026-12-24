/* Tests for the conversion path in app.js.
 *
 * The functions are taken from app.js itself, between the conversion-module
 * markers, so this tests the code that ships rather than a copy of it.
 * Run: node tests/conversion.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const appPath = path.join(__dirname, '..', 'app.js');
const app = fs.readFileSync(appPath, 'utf8');
const start = app.indexOf('const CONVERSION_CHUNK_CHARS');
const endMark = app.indexOf('---- conversion-module-end ----');
if (start < 0 || endMark < 0) { console.error('conversion module markers not found in app.js'); process.exit(1); }
const end = app.indexOf('\n', endMark);
const moduleSource = app.slice(start, end);
/* The model policy sits just above the conversion block; it is tested here too. */
const polStart = app.indexOf('function isLiteModel');
const polEnd = app.indexOf('/* The model the key returned first');
const policySource = (polStart > 0 && polEnd > polStart) ? app.slice(polStart, polEnd) : '';
/* The MQL5 orders block sits above the app state; it is part of what ships in the prompt. */
const ordStart = app.indexOf('const ARMAN_MQL5_ORDERS');
const ordEnd = app.indexOf('const state = {');
const ordersSource = (ordStart > 0 && ordEnd > ordStart) ? app.slice(ordStart, ordEnd) : '';

const stubs = 'let usedModel = "gemini-test"; function modelLabel(){return usedModel;} ' +
  'function userError(m, a){ const e = new Error(m); e.userError = true; e.arabic = a || ""; return e; } ';
const factory = new Function(stubs + ordersSource + policySource + moduleSource + '\nreturn {isLiteModel, strongestModel, modelVersion, inventedMembers, inventedReport, ARMAN_KNOWN_MEMBERS, ARMAN_MQL5_ORDERS, mechanicalAudit, auditReport, detectConversion, planConversion, splitAtFunctionBoundaries, declaredNames, completenessReport, extractCode, stripCode, finishConversion, lineCount, CONVERSION_CHUNK_CHARS, partPrompt, conversionContract, partRules, stripForBraces};');
const M = factory();

let failures = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('  ok   ' + name); }
  else { failures++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

function attached(name, text) {
  return '--- Attached file: ' + name + ' (' + text.length.toLocaleString('en-US') + ' characters) ---\n' + text + '\n--- End of ' + name + ' ---';
}

const ea = fs.readFileSync(process.argv[2] || '/tmp/src_ea.mq4', 'utf8');

console.log('\ndetectConversion');
const order = attached('Hedging_Forex_EA1.mq4', ea) + '\n\nconvert this EA to MQL5, keep everything';
const d1 = M.detectConversion(order);
ok('attached .mq4 + "convert ... to MQL5" is a conversion', d1 && d1.from === 'mq4' && d1.to === 'mq5', JSON.stringify(d1 && {from: d1.from, to: d1.to}));
ok('the source is the attached file, not the whole order', d1 && d1.source.trimEnd() === ea.trimEnd(), d1 && String(d1.source.length));
ok('the file name is kept', d1 && d1.name === 'Hedging_Forex_EA1.mq4');
ok('a question about converting is not a conversion', M.detectConversion('how would I convert an EA from MQL4 to MQL5 in general?') === null);
ok('prose with no code is not a conversion', M.detectConversion('convert this idea to MQL5 please, it is a grid ea') === null);
const d2 = M.detectConversion(attached('X.mq5', '#property strict\nvoid OnTick(){}\n'.repeat(30)) + '\nحوّل الملف ده لـ MQL4');
ok('Arabic "حوّل ... لـ MQL4" on an .mq5 is mq5 -> mq4', d2 && d2.from === 'mq5' && d2.to === 'mq4', JSON.stringify(d2 && {from: d2.from, to: d2.to}));
const d3 = M.detectConversion(attached('X.mq4', ea) + '\njust review this for bugs');
ok('a review order with an .mq4 attached is not a conversion', d3 === null);

console.log('\nplanConversion (source ' + ea.length + ' chars, limit ' + M.CONVERSION_CHUNK_CHARS + ')');
const info = { from: 'mq4', to: 'mq5', name: 'test.mq4', source: ea };
const plan = M.planConversion(info);
ok('a long file is split', plan.parts.length > 1, plan.parts.length + ' parts');
const rejoined = plan.parts.map(p => p.text).join('\n');
ok('the parts joined back are the source, character for character', rejoined === ea.replace(/\r\n/g, '\n'), 'in ' + ea.length + ' out ' + rejoined.length);
ok('every part is under the limit (bar one long function)', plan.parts.every(p => p.text.length <= M.CONVERSION_CHUNK_CHARS + 2000), plan.parts.map(p => p.text.length).join(','));
ok('the first part carries the head of the file (#property/#include/inputs)', /#property|#include/.test(plan.parts[0].text));
const headerFns = M.declaredNames(plan.header);
const partFns = plan.parts.map(p => M.declaredNames(p.text));
console.log('     names per part: ' + partFns.map(l => l.length).join(', '));
ok('no declared name appears in two parts', (() => {
  const seen = {}; let dup = 0;
  for (const list of partFns) for (const n of list) { if (seen[n]) dup++; seen[n] = 1; }
  return dup === 0;
})());
ok('every declared name of the file is in exactly one part', (() => {
  const all = new Set();
  for (const list of partFns) for (const n of list) all.add(n);
  const src = M.declaredNames(ea);
  const missing = src.filter(n => !all.has(n));
  if (missing.length) console.log('     missing from parts: ' + missing.join(', '));
  return missing.length === 0;
})(), 'header names: ' + headerFns.length);
ok('part 1 covers the head of the file', plan.parts[0].label.length > 0, plan.parts[0].label);

console.log('\nparts are whole functions');
function depthOf(text) {
  let d = 0;
  for (const line of text.split('\n')) {
    for (const ch of M.stripForBraces(line)) { if (ch === '{') d++; else if (ch === '}') d--; }
  }
  return d;
}
let prefix = '';
for (let i = 0; i < plan.parts.length; i++) {
  if (i > 0) {
    prefix += plan.parts[i - 1].text + '\n';
    const d = depthOf(prefix);
    ok('part ' + (i + 1) + ' starts between functions, not inside one (brace depth 0)', d === 0, 'depth ' + d);
  }
  const firstCode = plan.parts[i].text.split('\n').find(l => l.trim() && !/^(#|\/\/|\/\*)/.test(l.trim())) || '';
  ok('part ' + (i + 1) + ' begins at a top-level declaration: "' + firstCode.trim().slice(0, 44) + '"',
    /^[A-Za-z_][\w:<>,\s\*&]*\s[\*&]?[A-Za-z_]\w*\s*[(;=]/.test(firstCode.trim()));
  ok('part ' + (i + 1) + ' has balanced braces on its own', depthOf(plan.parts[i].text) === 0, 'depth ' + depthOf(plan.parts[i].text));
}

console.log('\ncompleteness');
const self = M.completenessReport(ea, ea);
ok('the source checked against itself is complete', self.missing.length === 0, self.missing.join(','));
ok('the source declares a useful number of names', self.total > 10, String(self.total));
const half = ea.slice(0, Math.floor(ea.length * 0.6));
const gap = M.completenessReport(ea, half);
ok('a shortened answer is caught', gap.missing.length > 0, gap.missing.length + ' missing');
ok('init/start/deinit are not counted as missing after a conversion', (() => {
  const src = 'int init(){return 0;}\nvoid start(){}\nvoid deinit(){}\n';
  const out = 'int OnInit(){return 0;}\nvoid OnTick(){}\nvoid OnDeinit(){}\n';
  const r = M.completenessReport(src, out);
  return r.missing.length === 0;
})());

console.log('\ncode extraction');
const answer = 'Here is the file.\n\n```mql5\nvoid OnTick()\n{\n}\n```\n\nNothing left out.';
ok('the code block is taken out of the prose', M.extractCode(answer) === 'void OnTick()\n{\n}');
ok('the prose is kept separately', M.stripCode(answer).indexOf('Nothing left out') >= 0 && M.stripCode(answer).indexOf('void OnTick') < 0);
ok('a bigger block wins over a stray snippet', M.extractCode('```\nint x;\n```\ntext\n```\nvoid OnTick()\n{\n  int a = 1;\n}\n```') === 'void OnTick()\n{\n  int a = 1;\n}');

console.log('\nmodel policy');
const keyModels = ['deep-research-max-preview', 'deep-research-preview', 'gemini-2.5-computer-use-preview',
  'gemini-2.5-flash', 'gemini-2.5-flash-image', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-3.1-flash-lite'];
ok('on his real key the strongest model for a conversion is the Pro', M.strongestModel(keyModels) === 'gemini-2.5-pro', M.strongestModel(keyModels));
ok('a newer flash-lite never wins', M.strongestModel(['gemini-3.1-flash-lite', 'gemini-2.5-flash']) === 'gemini-2.5-flash');
ok('a Pro beats a newer Flash', M.strongestModel(['gemini-3.5-flash', 'gemini-2.5-pro']) === 'gemini-2.5-pro');
ok('previews are avoided while a stable model exists', M.strongestModel(['gemini-2.5-pro-preview-06-05', 'gemini-2.5-flash']) === 'gemini-2.5-flash');
ok('lite is recognised', M.isLiteModel('gemini-3.1-flash-lite') && !M.isLiteModel('gemini-2.5-flash'));

console.log('\nmechanical audit');
const audit = M.mechanicalAudit(ea);
ok('the audit finds MQL4-only constructs in a real EA', audit.length > 3, audit.map(a => a.name + ':' + a.lines.length).join(' '));
ok('it names the lines', audit.every(a => a.lines.length && a.lines.every(n => n > 0)));
ok('it finds OrderSend and MarketInfo in this file', audit.some(a => /MarketInfo/.test(a.name)) && audit.some(a => /OrderSend/.test(a.name)));
const auditText = M.auditReport(ea, ea);
ok('the report says nothing was rewritten by a rule', /No line was rewritten by a rule/.test(auditText));
ok('the report is empty when the source has no MQL4 constructs', M.auditReport('int OnTick(){}', 'int OnTick(){}') === '');

console.log('\ninvented members');
const srcProbe = 'void OnInit()\n{\n   ArmanOrderResult result;\n   ArmanOrderMarket(ARMAN_DIR_LONG, 0.1, _Symbol, 1, "x", 0.0, 0.0, result);\n   if(!result.ok) Print(result.retcode);\n}\n';
const goodOut = srcProbe.replace('void OnInit()', 'void OnInit()');
ok('a faithful conversion invents nothing', M.inventedMembers(srcProbe, goodOut).length === 0, JSON.stringify(M.inventedMembers(srcProbe, goodOut)));
const badOut = srcProbe.replace('Print(result.retcode)', 'Print(result.retcode, result.order, result.price)');
const bad = M.inventedMembers(srcProbe, badOut);
ok('a member the source never wrote is caught', bad.length === 2 && bad[0].name === 'result.order', JSON.stringify(bad));
ok('the report names the field and the line', /result\.order \(line \d+\)/.test(M.inventedReport(srcProbe, badOut)));
ok('nothing is reported when there is nothing to report', M.inventedReport(srcProbe, goodOut) === '');
ok('the nine real fields are known and no others', M.ARMAN_KNOWN_MEMBERS.ArmanOrderResult.length === 9 && M.ARMAN_KNOWN_MEMBERS.ArmanOrderResult.indexOf('orderTicket') >= 0 && M.ARMAN_KNOWN_MEMBERS.ArmanOrderResult.indexOf('order') < 0);
const mql5Wrong = 'void OnInit()\n{\n   ArmanOrderResult res;\n   ArmanOrderMarket(ARMAN_DIR_LONG, 0.1, _Symbol, 1, "x", 0.0, 0.0, res);\n   Print(res.order, res.deal);\n}\n';
const caught = M.inventedMembers(mql5Wrong, mql5Wrong);
ok('MqlTradeResult names on an Arman struct are certain errors', caught.length === 2 && caught.every(x => x.certain === true), JSON.stringify(caught));
ok('the report says those names are not in the struct at all', /not in the shipped struct at all/.test(M.inventedReport(mql5Wrong, mql5Wrong)));
ok('a real field on the struct is not flagged', M.inventedMembers(mql5Wrong.replace('res.order, res.deal', 'res.orderTicket, res.positionTicket'), mql5Wrong.replace('res.order, res.deal', 'res.orderTicket, res.positionTicket')).length === 0);
ok('the prompt block carries the nine members and the ticket rule', /orderTicket/.test(M.ARMAN_MQL5_ORDERS) && /positionTicket/.test(M.ARMAN_MQL5_ORDERS) && /does not exist/.test(M.ARMAN_MQL5_ORDERS));
ok('a member on a non-Arman variable is left alone', M.inventedMembers(srcProbe, srcProbe + '\nvoid X(){ MqlTradeRequest req; Print(req.action); }\n').length === 0);

console.log('\nassembly');
const fakeAnswers = plan.parts.map(p => '```mql5\n' + p.text + '\n```\n');
const built = M.finishConversion('', info, plan, fakeAnswers);
ok('the answer holds the whole file', built.indexOf(plan.parts[0].text.trim().slice(0, 60)) > 0 && built.indexOf(plan.parts[plan.parts.length - 1].text.trim().slice(-60)) > 0);
ok('the completeness line is in the answer', /Completeness check/.test(built));
ok('the compile ask is the last thing', /compiler said\.$/.test(built.trim()));
ok('it says the file went through in parts', new RegExp('in ' + plan.parts.length + ' parts').test(built));

console.log(failures ? '\n' + failures + ' FAILED\n' : '\nall passed\n');
process.exit(failures ? 1 : 0);
