# Community Recaps

Run from the repository root with Python 3.5+ (standard library).

Pass the Google Docs sharing URL directly for a new issue. Replace DOCUMENT_ID
and the period below. The local script downloads an in-memory DOCX from Google
and reads both titled chips and visible links from the hyperlink relationships.
Keep the actual sharing URL out of the repository.

```powershell
python scripts/import-recap.py "https://docs.google.com/document/d/DOCUMENT_ID/edit?usp=sharing" 2026-12 --fetch-titles
```

The optional `--fetch-titles` flag works with either input format. It sends
only missing YouTube video IDs from URL-only links to YouTube oEmbed after
exclusions. Run Submissions use catalog titles. Confirmed titles are stored
as `videoTitle` alongside the original text and link. Re-imports reuse them
by video ID. Unavailable titles retain the fallback and can be retried with
the flag.

## Participant avatars

Add `--fetch-avatars` to an import to run the optional Node.js 18+ step
after exclusions. Install yt-dlp on PATH or set the YT_DLP environment
variable to the full executable path. To refresh from local JSON alone, run
`node scripts/recap-avatars.js`. Omit both fetch flags for offline DOCX imports.

The script checks unmatched participants across the local archive using
yt-dlp in metadata-only mode. Playlist ownership comes from the playlist
itself. A single video is sufficient. Multiple links for the same participant
must agree on a channel ID. Differences in display names are allowed. Separate
participants can share the same channel image without merging their records.
Missing metadata, conflicting channels or explicit third-party upload notices
in a title or description leave the initial in place. Review ambiguous cases
manually since the text checks cannot identify all reposts. Existing runner
profiles, including Yashou (Yashaou), take priority over YouTube artwork.
The script reuses identical images by SHA-256 and writes
new ones under assets/recaps/avatars. The browser reads only local paths
from data/recaps/avatars.json. No proof URLs are copied into that file.

After an opt-out, rebuild the affected issues first, then refresh avatars.
Review unused images before publishing. The refresh never deletes files
that may still be shared or used in another issue.

## Checking imports

The combined December 2026 document produces two issues. Run the same import
once with 2026 and once with 2026-12. The annual counts are transcribed from
the embedded December 25 table. Check them against the image on re-import.
The monthly import removes the repeated Diavolo6371 proof and separates
gonald's Malenia fight from Sekiro. Keep Keaton's link even if oEmbed
cannot retrieve its title. Annual periods sort before months in each year.

Append `--check` to compare against an existing local issue and images without
writing files. Pass the same private exclusions file if the issue was filtered.
This requires anonymous download access with the document ID alone. If a
sign-in or resource key is required, keep the permissions and use a local DOCX.
Unlisted video links are still readable in static JSON if published.

Local file alternative:

```powershell
python scripts/import-recap.py "F:\Downloads\Onebros_ November 2026.docx" 2026-11
```

Use YYYY-MM for a month or YYYY for a year. Check that the argument matches
the Word title. Both formats expect the seven common English sections from
October and November 2026. Guides is optional. Sections appear in source order.
The four tables are identified by section and checked against their column
headings. Duplicate tables and missing required sections stop the import.
The importer resolves
vertical merges, reads hyperlink relationships and copies embedded PNG/JPEG
images. Review changes to headings, columns, layout, image cropping or link
formats before using a different template. Word styling is not reproduced.

Each import writes data/recaps/PERIOD.json and assets/recaps/PERIOD-N.ext
and rebuilds data/recaps/index.json from files on disk. Keep source documents
and private exclusions outside the web root and repository.

## Exclusions

For a repeat import, pass a fourth command argument after the period pointing
to a private JSON file for that issue. Use {} only when no exclusions apply.

```json
{
  "entries": [["Role or empty string", "Game", "Player"]],
  "urls": ["https://example.org/proof"]
}
```

Use exact Word values after vertical merges. Use "" for a missing role.
All rows with that combination are omitted. An exact relationship URL omits
its entire paragraph, including the displayed label. Check alternate URLs,
other issues, mentions in prose and images manually. Review the generated
files before publishing. Remove stale images if the original changed.
These exclusions do not affect runner profiles or previous repository history.
