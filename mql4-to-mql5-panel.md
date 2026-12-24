# MQL4 → MQL5 panel conversion · تحويل لوحة MQL4 إلى MQL5

The chart panel is a contract with the trader, not code to modernise. After conversion the panel must show the same rows, in the same order, in the same place, in the same colours, with the same numbers. If a screenshot before and a screenshot after differ in anything a trader can see, the conversion is wrong, even if it compiles.

## 1. Inventory first
Before writing any MQL5, list every chart object the MQL4 expert creates: object name, type, corner, XDISTANCE, YDISTANCE, XSIZE, YSIZE, font, font size, colour, background, border, and the exact text it draws. That list is the specification. If the MQL4 source builds names in a loop, write the loop out and give the list of resulting names.

## 2. One object, one object
Convert each entry to the same MQL5 object type. Do not merge rows, do not replace a row of labels with a comment or a tooltip, and do not "improve" the layout. If the old panel drew it, the new panel draws it.

## 3. The renames that break a naive port
Verify every property against the MQL5 reference rather than assuming a rename is one to one. These are the ones that silently change the panel:
- MQL4 allows the short ObjectCreate form without a chart id; MQL5 does not. The first argument is always the chart id.
- ObjectSet(name, prop, value) becomes ObjectSetInteger, ObjectSetDouble or ObjectSetString depending on the property's own type. Using the wrong one fails without an error you will see.
- ObjectSetText(name, text, size, font, colour) does four things in one call in MQL4. In MQL5 it is four calls: OBJPROP_TEXT, OBJPROP_FONTSIZE, OBJPROP_FONT, OBJPROP_COLOR. Set the font name explicitly; leave OBJPROP_FONT unset and the terminal default is used, and every label width changes.
- OBJPROP_SELECTABLE defaults to true on a new MQL5 object. Set it false, and set OBJPROP_HIDDEN true, or the user gets drag handles on the panel and it shows up in the object list.
- OBJPROP_BACK must be false for an OBJ_RECTANGLE_LABEL background, or it is drawn behind the chart and never seen.
- OBJPROP_BGCOLOR and OBJPROP_BORDER_COLOR carry the panel fill and border. A port that only sets OBJPROP_COLOR gets a transparent box.
- OBJPROP_ZDORDER decides what sits above what. Give the background the lowest number and the text above it.
- OBJPROP_ANCHOR on a label decides which corner of the text sits on the X/Y point. Match it to how the MQL4 code positioned the text, or every label shifts by its own width.
- Set OBJPROP_TIMEFRAMES explicitly to all periods so nothing later can hide the panel when the user changes timeframe.
- ObjectsDeleteAll and ObjectFind take different arguments in the two languages. Check the MQL5 signature before copying the MQL4 call.

## 4. Draw once, then update
Create every object once, in OnInit, or on the first tick behind a panelBuilt flag. Never call ObjectCreate inside OnTick. In the tick only set the values that changed, compare against the last drawn value, skip the call when it is unchanged, and call ChartRedraw() once at the end of an update that changed something.

## 5. Leave nothing behind
Prefix every object with one fixed string, for example ArmanPanel_. OnDeinit deletes them all by that prefix, for every reason, including REASON_CHARTCHANGE and REASON_PARAMETERS. Nothing may survive a re-init and nothing may be drawn twice.

## 6. Separate the panel from the trading logic
The panel conversion is one change. Trading calls with no MQL5 equivalent are a different change: list them, say what each one needs, and do not quietly rewrite the strategy while converting its display. If the order path has to change for the file to compile, say so before you do it.

## 7. What you hand back
1. The inventory, and next to each line the MQL5 call that now draws it.
2. The full converted file.
3. A short list of anything the old panel did that the new one cannot reproduce exactly, and why. If that list is empty, say it is empty.
4. The corner and the object prefix the panel uses, so the reader knows where to look and what to delete.

Never claim the panel matches if you have not walked the inventory line by line.
