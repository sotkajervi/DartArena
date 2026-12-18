# SEER ScoreV2 Owner pilot

Based on the Autoscoring Integration Guide supplied 2026-12-18 (schema version 1).
Choose the local-device engine from **My profile > Autoscoring > Scoring engine**.
Saving the engine does not update auth metadata or reconfigure an open game.
The pilot is enabled only with a verified Owner account and only local X01 / standalone AI Rival;
all other supported hosts keep their existing scoring engine, with PayloadHelper after explicit selection.
No subscription, backend or public beta access changes.

The ScoreV2 listener consumes the whole latest revision, not raw score/hand events.
It requires a healthy board and explicit empty-board Start. Join snapshots are never scored.
Old/duplicate revisions and retired physical IDs are rejected. Only a complete, rule-valid,
synchronized ended/reset visit can auto-commit. Missing darts, unsynced or missed reset need
manual review, and ambiguous overlapping turns or any disconnected / invalid payload fail closed.
The game still validates the authoritative turn token, X01 score, checkout and bust.
Board state is not reconstructed across a disconnect; the pilot requires a new connection and
explicit Start. ScoreV2 logs can be downloaded locally; the pinned helper's feedback/history
pipeline and coordinate metadata are not yet implemented in this pilot.

Physical verification before further deployment:
- Start on empty board; T20/S19/S5 then remove.
- Checkout including BULL, early bust, three misses, partial detection/manual correction.
- Correct an existing dart while the turn is still live; verify last revision.
- Unplug/reconnect with darts on board; verify no replay or wrong player attribution.
- Switch back to PayloadHelper via profile for the next room.
- Only then consider online and tournament coverage, diagnostics/feedback and coordinates.
