# External capture endpoint

`POST /api/planner/capture` lets an Apple Shortcut or Raycast action drop text into your DayPilot inbox without opening the app. It is optional and off until you set two environment variables.

## What it can and cannot do

- It only **writes** one inbox row (`planner_inbox_items`) for one fixed user. It returns `{"ok":true}` and never any of your data.
- A captured line becomes a task only when you add it from the inbox drawer. Nothing is scheduled automatically.
- It cannot read, change, or delete anything. A client cannot choose which user it writes to.

## Protections built in

| Risk | Protection |
| --- | --- |
| Guessing the token | 32+ random characters, refused if shorter. Not guessable. |
| Timing attacks | Token is hashed, then compared in constant time. |
| Token in logs | Sent only in the `Authorization` header, never in the URL. Token and text are never logged. |
| Probing | Every auth failure returns the same `401`. If the endpoint is not configured it returns `404`. |
| Big or odd input | JSON only, 8 KB body cap, text 1 to 2000 characters, validated with Zod. |
| Spam after a leak | At most 20 captures per minute and 300 per day, counted in the database. Over the limit returns `429`. |
| Browser abuse | No CORS headers, so web pages cannot call it. |

Remaining risk: whoever holds the token can add junk to your inbox, up to the limits above. Rotate the token if you think it leaked.

## Set up

1. Make a token and find your user id (Supabase dashboard, Authentication, Users):

   ```bash
   openssl rand -base64 32
   ```

2. Add to Vercel project settings (and `.env.local` for local dev), then redeploy:

   ```
   PLANNER_CAPTURE_TOKEN=<the token>
   PLANNER_CAPTURE_USER_ID=<your auth.users id>
   ```

   `SUPABASE_SERVICE_ROLE_KEY` must already be set (it is used by the cron job too).

3. Test it:

   ```bash
   curl -i -X POST https://YOUR-APP.vercel.app/api/planner/capture \
     -H "Authorization: Bearer $PLANNER_CAPTURE_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"text":"Email prof @fri 15m !!"}'
   ```

   Expect `201 {"ok":true}`. The line appears in your inbox with its short syntax intact.

## Apple Shortcut

Actions: Ask for input (text) → Get contents of URL.
- URL: `https://YOUR-APP.vercel.app/api/planner/capture`, Method: POST, Request body: JSON with a `text` field set to the input.
- Headers: `Authorization: Bearer <token>`, `Content-Type: application/json`.
- **Do not share this shortcut.** Sharing includes the token.

## Raycast script command

Keep the token out of the file by reading it from the macOS Keychain:

```bash
security add-generic-password -a "$USER" -s daypilot-capture -w   # prompts for the token once
```

```bash
#!/bin/bash
# @raycast.schemaVersion 1
# @raycast.title Capture to DayPilot
# @raycast.mode silent
# @raycast.argument1 { "type": "text", "placeholder": "Email prof @fri 15m !!" }
TOKEN=$(security find-generic-password -a "$USER" -s daypilot-capture -w)
curl -sf -X POST "https://YOUR-APP.vercel.app/api/planner/capture" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data "$(printf '{"text":%s}' "$(printf '%s' "$1" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')")" >/dev/null && echo "Captured"
```

## If the token leaks

Generate a new token, update `PLANNER_CAPTURE_TOKEN` in Vercel, redeploy, and update your Shortcut and Keychain entry. The old token stops working immediately. Check the inbox for junk and discard it.
