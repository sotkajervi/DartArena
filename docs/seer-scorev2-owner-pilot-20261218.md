# SEER ScoreV2 Owner pilot

Based on the Autoscoring Integration Guide supplied 2026-12-18 (schema version 1).
Choose the local-device engine from **My profile > Autoscoring > Scoring engine**.
Saving the engine does not update auth metadata or reconfigure an open game. When local H2H returns to setup with a different explicit Owner preference, the room reloads automatically before the next match.
The pilot is enabled only with a verified Owner account and only local X01 / standalone AI Rival;
all other supported hosts keep their existing scoring engine, with PayloadHelper after explicit selection.
No subscription, backend or public beta access changes.

The ScoreV2 listener consumes the whole latest revision, not raw score/hand events.
It requires an explicit empty-board Start, and treats join snapshots as baselines, never as scores.
An empty throwing snapshot can share the ID of the first dart. Only old/duplicate revisions
and retired physical IDs are rejected; the latest full synced revision is authoritative.
A complete, rule-valid, synchronized ended/reset or ended/missed_reset visit auto-commits,
including player overrides made before dart removal. Soft board status warnings are informational;
actual board faults pause scoring without closing the room listener. Missing darts or unsynced final revisions need review.
The game still validates the turn token, X01 score, checkout and bust and cuts off at terminal hits.
The Socket.IO client is the only external dependency in ScoreV2 mode; no local camera tracker
or duplicate heartbeat / calibration-event logic is used. Every parsed event and its verdict,
and each board_status update, are logged. A missing ended event without the documented
missed_reset final revision still stops conservatively to avoid assigning the next turn to the wrong player.
Socket.IO owns retries and room join on reconnect. A confirmed recovered session can continue the
existing game token and consume replayed revisions; an unrecovered session or board fault pauses
scoring and requires the player to check the last round and explicitly Start with the board empty. ScoreV2 logs are archived automatically for the Owner in this browser for up to seven days.
Open SEER history and choose Connection to distinguish board faults from socket interruptions.
A recovery interval runs from the first observed failure to the first clear signal. It is not a root cause diagnosis.
A manual download retains the last 2,000 entries. The archive uses independent sequence numbers.
Feedback and coordinate metadata are not implemented in this pilot.

Physical verification before further deployment:
- Start on empty board; T20/S19/S5 then remove.
- Checkout including BULL, early bust, three misses, partial detection/manual correction.
- Correct an existing dart while the turn is still live; verify last revision.
- Unplug/reconnect with darts on board; verify no replay or wrong player attribution.
- Switch back to PayloadHelper via profile for the next room.
- Only then consider online and tournament coverage, diagnostics/feedback and coordinates.
