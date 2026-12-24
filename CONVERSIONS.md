# Conversions (MQL4 <-> MQL5)

An order that carries code and asks for the other platform is a conversion. It is
not a chat answer: half a file cannot be compiled, and a skeleton that says "match
these names yourself" is not a translation. This is what the app does differently
for that one kind of order.

## 1. The model is chosen for the job, not from the dropdown

A conversion runs on the strongest non-lite text model the key can actually call.
`rankedTextModels` orders them Pro first, then Flash, then the rest, newest version
first inside each family; `candidateModels(forConversion)` takes the top three and
never a lite one.

Pro is the first preference, not a requirement, and that changed after a real run.
Google answered every part of his conversion with: "This model
models/gemini-2.5-pro is no longer available to new users. Please update your code
to use models/gemini-3.8-flash." A new key can have 2.5 Pro closed to it, so a
Pro-only rule is a hard failure on every conversion that key ever attempts. A full
Flash holds a whole file; a lite one answers with a skeleton. Lite is the only
thing ruled out.

A model retired for the key is remembered for the session and never asked again:
the run moves to the next strongest and names the one that was closed, instead of
failing the same way on all four parts.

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

### What that looked like in practice

His first real conversion came back in four parts, every part failed on the retired
model, and nothing was saved: no partial file, no hole spliced into the middle, no
half-converted answer presented as done. The chunking and the refusal to keep an
incomplete file did their job before the model rule was right, which is the whole
reason to have both.

## 5. What the completeness check catches, and what it does not

After assembly, every name the source declares (inputs, `#define`s, top-level
functions) must appear in the converted code, with `init`/`start`/`deinit` mapped to
`OnInit`/`OnTick`/`OnDeinit`. Missing names are printed by name.

It catches: a dropped function, a dropped input, a returned fragment, a renamed
helper. It does not catch: a body translated wrongly, a wrong argument order, a
lost edge case. It is a coverage check on names, not a proof of equivalence. Only
MetaEditor and a Strategy Tester run on his machine can speak to behaviour.

## 6. The struct members are in the prompt, because the signatures were not enough

The signature block lists functions. It does not list the members of the structs
those functions fill, so a model that knows `ArmanOrderResult` is a type guesses
what is inside it. It guessed with `MqlTradeResult`'s names - `order`, `deal`,
`retcode`, `comment`, `volume`, `price` - and wrote `result.order`, which is
`undeclared identifier order` at compile time. Close enough to look right,
different enough to fail.

So `ARMAN_MQL5_ORDERS` in `app.js` now carries, read out of the shipped
`MQL5/Include/Arman/ArmanOrders.mqh`:

- the nine members of `ArmanOrderResult` and nothing else: `ok`, `status`,
  `retcode`, `orderTicket`, `dealTicket`, `positionTicket`, `volume`, `price`,
  `comment`;
- the rule that a member not in that list does not exist and must never be
  invented;
- which ticket is which. An order ticket is the request, a position ticket is the
  open position it became. Position work - modify, close, magic or comment
  lookup, reconciliation - uses `positionTicket`; work on the order itself uses
  `orderTicket`. MQL4's `OrderTicket()` on a selected order does not map to one
  field; it depends on what the next line does with it;
- the MQL5 order functions with their real signatures, and the ticket type change
  from `int` on the MQL4 side to `long` on the MQL5 side.

Still unknown, and stated as unknown in the prompt so the model names what it
needs instead of inventing it: the members of `ArmanEASettings` and
`ArmanRiskSettings`, which live in `ArmanTypes.mqh`.

## 7. Invented struct members are named before he compiles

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

The check runs on two tests, and they are not the same strength. A member the
shipped header does not have is a certain error, and the report says so in those
words. A member the source never writes but the header does have is a guess, and
the report lists it to check. It cannot know the members of a struct we do not
have; for those it only has the source comparison.

## 8. The mechanical audit lists, it does not rewrite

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
