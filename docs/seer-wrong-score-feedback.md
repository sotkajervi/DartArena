# SEER wrong-score feedback — Owner pilot

The API key is authorized only for `throw.feedback`, per Vlad's email. This pilot does not access board administration, live monitoring, board.sync or realtime tickets.

## Deployment (not automatic)
Deploy `supabase/functions/seer-score-feedback` with JWT verification enabled. In Supabase Edge Function secrets, set `SEER_FEEDBACK_KEY_ID`, `SEER_FEEDBACK_SECRET` and `SEER_FEEDBACK_BOARD_ID` (one authorized test board). Copy directly from LastPass to the dashboard. Never put credentials in code, chat, logs or a commit. The function fails closed without configuration. It independently verifies the user JWT with Auth and invokes the existing `is_owner` RPC using that user's session. The allowed board is configured server-side, not derived from editable user metadata.

## Test
1. Refresh local X01/AI Rival and select the native Payload Helper.
2. Play normally. Only if a genuine resolved dart score is wrong, correct it using the SEER dart picker, complete the visit, and let the normal checked game commit succeed.
3. Open SEER history, select Wrong-score reports for the session, review the point changes and confirm submission. No provider request occurs during gameplay.
4. Confirm the response is accepted and inspect the corresponding event in SEER Admin. Do not deliberately generate false training feedback. Do not resend an ignored report unchanged.
5. Check the same report ID is reused for manual retry after temporary failure. A fresh event UUID and timestamp are generated server-side per request.

## Contract
The guide's Step 3 defines the signed POST /v1/webhooks event. All three dart point values are included (null if not detected/not present); actual capture IDs are retained per dart from the vendor's dart.payload[0].id. Only explicit changes with known capture IDs and known numeric scores are eligible. Same-points segment corrections, missing capture, inferred misses, pre-pilot logs and legacy engine corrections are not reported in this pilot. Report candidates are local only, retained under existing log limits (up to seven days). Accepted/ignored outcomes are terminal in that browser. A report cannot change game scores. No network requests from scoring, no automatic feedback submission. Local X01 entry and history have explicit cache version bumps for the pilot; other entry points require hard refresh before subsequent validation.

Real API acceptance and live game verification are pending. Automated tests use synthetic reports and never contact SEER.