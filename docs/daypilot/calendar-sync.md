# Apple Calendar import

`POST /api/planner/calendar-sync` lets an iPhone Shortcut send the next 21 days of Apple Calendar events to DayPilot. DayPilot only reads them: it shows them as busy time and never changes your calendar.

## What it can and cannot do

- It **replaces your imported events inside the window the Shortcut sends**, nothing else. It cannot touch events you added by hand, tasks, blocks, or anything outside that window.
- It returns counts only (`{"ok":true,"upserted":12,"deleted":1,"skipped":0}`), never any of your data.
- A removed meeting disappears at the next sync, because anything in the window that is no longer sent is deleted.

## Protections built in

| Risk | Protection |
| --- | --- |
| Guessing the token | `dpc_` plus 32 random bytes. Only a SHA-256 hash is stored, so a database leak does not reveal it. |
| Token in logs | Sent only in the `Authorization` header. Never logged, never in a URL. |
| Probing | Every auth failure returns the same `401`. Auth is checked before the body is read. |
| Big or odd input | JSON only, 512 KB cap, at most 1000 events, window at most 62 days, validated with Zod. |
| Spam after a leak | One sync per 5 seconds per token. Revoke or replace it in Settings, Calendar. |
| Browser abuse | No CORS headers. |

Remaining risk: whoever holds the token can overwrite your imported events inside the window they choose. Replace the token if you think it leaked.

## Set up

1. Settings, Calendar, Connect. Copy the token (shown once) and the URL.
2. Test it from a terminal:

   ```bash
   curl -i -X POST https://YOUR-APP.vercel.app/api/planner/calendar-sync \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"windowStart":"2026-11-05T00:00:00-08:00","windowEnd":"2026-11-26T00:00:00-08:00","events":[{"title":"CS 111","start":"2026-11-05T10:00:00-08:00","end":"2026-11-05T11:15:00-08:00","allDay":false}]}'
   ```

   Expect `200`. The event appears on Today as a muted block.

## Shortcut recipe (not yet tested on a phone)

1. **Current Date**, then **Adjust Date** add 21 days, name it `End`.
2. **Find Calendar Events** where Start Date is between Current Date and `End`.
3. **Repeat with Each** event: make a **Dictionary** with `title` (Title), `start` (Start Date), `end` (End Date), `allDay` (Is All Day, as a boolean). Dates must be formatted as **ISO 8601** and include the time zone offset. Add the dictionary to a variable `events`.
4. **Get Contents of URL**: the URL above, Method POST, Request Body JSON with `windowStart` (Current Date, ISO 8601), `windowEnd` (`End`, ISO 8601), and `events`. Headers: `Authorization: Bearer <token>`, `Content-Type: application/json`.
5. Shortcuts, Automation, new Personal automation, Time of Day (for example 7:00 am daily), Run Immediately.

**Do not share this shortcut.** Sharing includes the token.

Events are matched by a hash of title, start, end and all-day, so no event id is needed. Renaming or moving a meeting simply removes the old row and adds a new one.

## Showing titles

Settings, Calendar, "Show event titles". Off shows imported events as "Busy" on Today. Titles are still stored; the switch only changes what is displayed.
