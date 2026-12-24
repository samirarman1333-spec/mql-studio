# Conversions (MQL4 <-> MQL5)

An order that carries code and asks for the other platform is a conversion. It is
not a chat answer: half a file cannot be compiled, and a skeleton that says "match
these names yourself" is not a translation. This is what the app does differently
for that one kind of order.

## 1. The model is chosen for the job, not from the dropdown

A conversion never runs on a lite model. `candidateModels(forConversion)` returns
Pro models only, best version first, and a Pro beats a newer Flash or Flash-Lite.
This is not hypothetical: his key carries `gemini-3.5-flash-lite`, which is newer
than `gemini-2.5-pro` and much weaker, and a version-number rule picks the lite one
every time. Ranking by family first (Pro, then Flash, then the rest) is what keeps
a conversion on a model that can hold the file.

The dropdown labels a lite model "(chat only)", the status line names the model the
conversion runs on, and the saved chat default is not changed by a conversion.

## 2. A rate limit is waited out, never routed around

Pro has tighter free-tier limits. On a 429 the app waits 20s, 45s, then 90s and
asks the same model again. After that it stops and says so. It does not fall back
to a weaker model, because a weaker model is the failure this path exists to stop.

## 3. The prompt contract

Appended to the system instruction for a conversion only: the entire file, every
`#property`, `#include`, input, global and function, in the source order. No "...",
no "rest unchanged", no placeholder, no shortened body, no renamed helper, no
skeleton. Length is not a reason to shorten; if the whole file will not fit, stop
at a clean function boundary and say which function you stopped at. Translate, do
not redesign. One line after the code: what was left out, or "nothing left out".

## 4. Chunking, and why 20,000 characters

Above `CONVERSION_CHUNK_CHARS = 20000` the file is split at top-level function
boundaries and converted in parts, then rejoined in order.

Why 20,000: a conversion emits roughly as many tokens as it reads, and
`maxOutputTokens` is 32,768. 20,000 characters is about 6,000 tokens, so a part
leaves roughly five times the headroom the answer needs, and a 46,000-character EA
becomes three parts instead of one answer the model is tempted to shorten. The
limit is a character count rather than a token count because the app has no
tokenizer; characters are a stable, conservative proxy for MQL source.

Rules that make the split safe:

- a part never starts inside a function (brace depth 0 at every boundary),
- the head of the file (includes, properties, inputs, globals) travels with part 1,
- later parts get the head as context marked "do not convert and do not repeat",
- a part may not add `#property`, `#include`, inputs or globals of its own,
- a part that hits the output limit is thrown away, not joined into the file,
- a part that comes back without code aborts the whole conversion.

The unit test asserts the parts joined back with a newline are the source,
character for character.

## 5. What the completeness check catches, and what it does not

After assembly, every name the source declares (inputs, `#define`s, top-level
functions) must appear in the converted code, with `init`/`start`/`deinit` mapped to
`OnInit`/`OnTick`/`OnDeinit`. Missing names are printed by name.

It catches: a dropped function, a dropped input, a returned fragment, a renamed
helper. It does not catch: a body translated wrongly, a wrong argument order, a
lost edge case. It is a coverage check on names, not a proof of equivalence. Only
MetaEditor and a Strategy Tester run on his machine can speak to behaviour.

## 6. Invented struct members are named before he compiles

A signature block lists functions, not the members of the structs they take. So the
model knows `ArmanOrderResult` is a type and guesses what is inside it, and writes
`result.order`, which does not exist. That compiles-adjacent and reads correctly,
which is worse than a skeleton: MetaEditor says "undeclared identifier order" and
the trader has to work out where it came from.

Two guards:

- The prompt: rule 7 of the contract says a field you cannot see in the source is a
  guess, use only members the source already writes, and name the value you need
  instead of inventing a field for it.
- The check: `inventedReport` reads every `name.member` in the converted code,
  keeps the ones whose variable is declared as an Arman type in the source or the
  answer, and reports any member the source never writes, with its line number.

It catches the guess; it cannot know the real member list. That is why the struct
definitions belong in the signature block next to the functions, and until they are
there the report says so and asks for the struct. It also lists a legitimately new
field, because it compares against the source rather than a header; the wording
says "check these", not "these are wrong".

## 7. The mechanical audit lists, it does not rewrite

`auditReport` finds every MQL4-only construct in the source (MarketInfo, OrderSend,
OrderSelect, the indicator calls, iTime/iClose, Bid/Ask, Point/Digits, the old
entry points) and prints the line numbers with whether the MQL5 counterpart is
present in the answer.

Nothing is rewritten by a rule, on purpose. On a 1,319-line EA, 112 lines carry
such a construct and only about 46 are token-local; the rest need a handle created
in OnInit, a `MqlTradeRequest` filled across several lines, or the position model.
A rule that rewrites those inline produces code that compiles and then trades
differently, which is worse than a line left to the model. The list gives the
trader the same thing without the risk: 112 lines to check by eye instead of 1,319.

## Tests

`tests/conversion.test.js` takes the conversion functions out of `app.js` itself
and runs them against a real EA. `node tests/conversion.test.js <file.mq4>`.

## Not verified here

The page cannot compile MQL and cannot run a Strategy Tester. A converted file is
"written", never "compiles" and never "behaves the same", until he says so.
