# Backups - how they work

Settings -> **Backup & Restore**. Code: `src/platform/backup/` (engine, hash, status, storage, notify), UI in
`src/components/profile/settings/backup/`.

## What is in a snapshot

The same *sections* that cloud sync uses (`src/platform/cloud/sections.ts`): quiz history and its question data in month
shards, the Library tree, bookmarks, mistakes, drafts, templates, settings, progress. API keys are never included.
Anything that is not a section is not in a backup (and not synced).

A snapshot is a small **manifest** (`m2:<id>` in the `backups` IndexedDB store) plus one **chunk** per part
(`c2:<sha256-of-content>:z`), the part's JSON compressed with gzip. Identical content has an identical key, so a part that
did not change since an earlier snapshot is stored once and shared. 30 snapshots of a 20,000-question library cost about
one library plus the small parts that changed.

## Integrity (why "damaged" can be trusted now)

- Hashes are SHA-256 over **bytes** - the stored chunk and (deep check) the unpacked JSON. Nothing is hashed from a live
  object. (v3.16 and earlier fingerprinted live objects, so a field JSON cannot store, such as `undefined`, made every
  backup fail its own check.)
- A new snapshot is written chunk by chunk, every new chunk is read back and proved, and only then is the manifest
  written. A snapshot that cannot be read back never appears in the list.
- The manifest has its own hash. A damaged manifest is listed as "Damaged record" and can only be deleted.
- **Check** unpacks every part and matches it; the result is remembered as the *Verified* chip.

## Restore

1. Decode and verify every wanted part (nothing on the device is touched if one is bad).
2. Save a safety copy of the current data (`before-restore` / `before-import`). If that fails, the user is asked.
3. Apply (`applySectionsToDevice`). Restoring *everything* makes the device equal to the backup; restoring *some groups*
   (Quiz / Library / Progress / Preferences, from `describeSection(key).group`) leaves every other group exactly as it is.
4. Read the device again and compare the counts; the sheet says if they differ.

To undo a restore, restore the `before-restore` snapshot.

## Files

*Export to file* writes `quiz-master-backup-<date>.json.gz`: JSON with an `integrity` block (SHA-256 per part and over the
list of parts). Import re-hashes every part and names the damaged ones. Older `.json` files and older snapshots (schema 1,
with the old checksum) are still read; if their checksum cannot be matched they open as "readable, but not provable".

## Schedule and health

Runs 8 s after start and whenever the app goes to the background, if the interval has passed *and* the data changed
(unchanged data is recorded as a confirmed check, not saved again). Every outcome is written to `qm-backup-status-v1`,
which drives the hero, the Settings status card and a once-per-session toast. After a failure the next try waits 10 minutes.

## Limits (be honest with yourself)

- Snapshots live in the app's storage: uninstalling the app or clearing its data deletes them. Keep an exported file or use
  cloud sync for a copy that survives.
- Cloud sync limits a section to 8 MB and an account to 24 MB (docs/CLOUD_SETUP.md); local backups and files do not.
- When the device is out of space the oldest *unpinned* snapshots are removed first (never the newest) to make room.
