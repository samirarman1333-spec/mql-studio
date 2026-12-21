# MQL Studio

A single-page workbench for turning client orders into MQL4/MQL5 code with Gemini.

- Open the page, paste your Gemini API key once in Settings. It is stored in this browser only (localStorage) and sent only to `generativelanguage.googleapis.com`.
- Conversations are kept per order in localStorage: new, rename, delete, and they survive a reload.
- Every answer follows the MQL-Pro-Workspace house rules (ArmanRisk, ArmanOrders, ArmanTrailing, ArmanLog and the rest of the `Include/Arman/` set), so the output uses the library instead of raw `OrderSend`.
- Each code block has Copy, Download .mq5 and Download .mq4.
- "Open in Claude" copies the whole conversation so it can be pasted into Claude.

## Files

- `index.html` - the page
- `styles.css` - layout and theme
- `app.js` - state, Gemini calls, code block actions

No build step and no dependencies. There is no API key anywhere in this repository.

## Hosting

GitHub Pages serves the repository root from `main`.

## Note

Code produced by the page is not compiled. Compile it in MetaEditor before use.
