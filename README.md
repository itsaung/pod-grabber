# Caption Catcher

Firefox extension that watches Kaltura caption requests and lets you download the most recently captured transcript as plain text.

## Files

- `manifest.json`: Firefox Manifest V2 configuration.
- `background.js`: Captures matching Kaltura `.srt` requests and stores the latest URL.
- `popup.html`, `popup.css`, `popup.js`: Popup UI for downloading the cleaned transcript text.

## Load In Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Select `manifest.json` from this folder.

## How It Works

1. Browse to a page that loads a Kaltura transcript.
2. When Firefox sees a matching `*.kaltura.com/*` request containing `.srt`, the background script stores that URL.
3. Open the extension popup and click **Download Clean Text**.

## Notes

- This uses Manifest V2 because Firefox still supports it for extensions loaded this way.
- The popup removes SRT numbering and timestamp lines before saving the transcript as `.txt`.
