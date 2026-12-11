# RegExp Download Organizer for Firefox

A Firefox add-on that files downloads into folders with regular-expression
rules. It is a port of the Chrome extension of the same name (Chrome Web Store
id `oamembonjndgangicfphlckkdmagpjlg`, version 0.5.2). All code here is new:
no code was copied from the Chrome extension.

No accounts, no analytics, no network requests. Rules stay in
`browser.storage.local` in your Firefox profile.

Minimum Firefox version: 128. Firefox 140 and later read the
`data_collection_permissions` declaration in the manifest, which addons.mozilla.org
requires for new add-ons; versions before 128 refuse that key, so the manifest
sets `strict_min_version` to 128.0. The add-on uses no API newer than Firefox
121, so the rule engine and the options page work on 121 aside from this key.

## What it does

- You write an ordered list of rules.
- Each rule can match on: file type, filename, file URL, referrer URL and tab
  URL, all as regular expressions.
- The first rule that matches sets the folder and, if you want, a new filename.
- Capture groups (`$1`…`$9`) from the match go into the target path.
- A test panel shows which rule wins and the exact path for any download you
  paste in, before anything is downloaded.
- Rules can be imported and exported as JSON.

## Install (temporary, for testing)

1. Open Firefox.
2. Go to `about:debugging#/runtime/this-firefox`.
3. Press **Load Temporary Add-on…**.
4. Pick `manifest.json` in the folder you want to load:
   - the repository root (`manifest.json`), or
   - the unpacked build `dist/regexp-download-organizer-0.5.2/manifest.json`.

Firefox removes temporary add-ons when it restarts. To keep it, see
"Permanent install" below.

## Open the options page

- `about:addons` → **RegExp Download Organizer** → the **…** menu → **Preferences**.
- Or click the add-on's toolbar icon after you pin it.
- Or `about:debugging` → the add-on → **Inspect** is not needed; use the
  **Preferences** link there.

## Permanent install

Firefox only installs signed add-ons permanently. Two steps: build, then sign.

Build the loadable folder and the archives:

```sh
bash build.sh
```

That writes:

| Path | What it is |
| --- | --- |
| `dist/regexp-download-organizer-0.5.2/` | Unpacked add-on, for `about:debugging` |
| `dist/regexp-download-organizer-0.5.2.xpi` | Zip for signing |
| `dist/regexp-download-organizer-0.5.2.zip` | Same archive, `.zip` name |

To make the zip by hand, zip the contents of the add-on, with `manifest.json`
at the **root** of the archive (not inside a folder):

```sh
cd dist/regexp-download-organizer-0.5.2
zip -r ../regexp-download-organizer-0.5.2.xpi manifest.json background.js lib icons options content
```

Then sign it on addons.mozilla.org:

1. Open <https://addons.mozilla.org/developers/> and sign in.
2. **Submit a New Add-on** → **On this site** for a public listing, or
   **On your own** for a self-distributed `.xpi` that only you use.
3. Upload the zip/xpi. Choose **Firefox** as the target. There is nothing to
   configure for data collection: the add-on collects none.
4. AMO reviews it, then gives you a signed `.xpi`. Open that file in Firefox to
   install it permanently.

Before you submit, change the add-on id in `manifest.json` if you like:
`browser_specific_settings.gecko.id` is `regexp-download-organizer@addons.local`.
Keep the same id for later updates, or AMO treats the new upload as a
different add-on.

## Rule fields

| Field | Tests against | Example |
| --- | --- | --- |
| File type | Extension without the dot, lower case | `^(pdf\|epub)$` |
| Filename | The name Firefox would give the file | `-invoice-(\d+)\.pdf$` |
| File URL | Full address of the file | `^https://cdn\.example\.com/` |
| Referrer URL | Page the download started from | `^https://shop\.example\.com/` |
| Tab URL | Address of the tab | `^https://mail\.example\.com/` |

Empty fields are ignored. If you fill in more than one field, **all** of them
must match (logical AND). Rules are tested from top to bottom, and the first
match wins. Turn a rule off to keep it but skip it.

Every field is a JavaScript regular expression. The default flag is `i`
(ignore case). Both `pattern` and `/pattern/flags` work.

### Capture groups

Capture groups are numbered in field order: file type first, then filename,
then file URL, then referrer URL, then tab URL.

Rule: file type `^(pdf|epub)$`, filename `-(\d{4})\.pdf$`

- `$1` = `pdf` (from the file type)
- `$2` = `2024` (from the filename)

### Target path

The target is relative to your Firefox Downloads folder.

- Ends with `/`: it is a folder, and the original filename is kept.
  - `Documents/` → `Downloads/Documents/report.pdf`
  - `Invoices/$1/` → `Downloads/Invoices/shop.example.com/report.pdf`
- Any other ending: it is the full new path.
  - `Books/$1/$2.pdf` → `Downloads/Books/pdf/2024.pdf`

Tokens:

| Token | Value |
| --- | --- |
| `$1`…`$9` | Capture group from the match |
| `$file` | The original filename |
| `$ext` | The original extension, without the dot |
| `$&` | The whole text that matched the first field |
| `$<name>` or `${name}` | A named group, e.g. `(?<year>\d{4})` |
| `$$` | A literal `$` |

A token that has no value becomes an empty string. If the target becomes empty
that way, the original filename is used.

### Examples

| Rule | Match | Target |
| --- | --- | --- |
| Installers | file type `^(exe\|msi\|dmg\|pkg\|deb\|rpm\|apk)$` | `Installers/` |
| Monthly invoices | referrer `^https?://(?:www\.)?([^/]+)/.*invoice` | `Invoices/$1/` |
| Reports by year | filename `report-(\d{4})` | `Reports/$1/` |
| One CDN to its own folder | file URL `^https?://cdn\.example\.com/([^/]+)/` | `CDN/$1/` |

## The test panel

The panel on the options page is the safe way to check rules. Paste a filename,
file URL, referrer and tab URL, and it shows:

- which rule wins, and its position in the list,
- the exact path under Downloads,
- every capture group and its value,
- any change Firefox would make to the path,
- and, under "Why each rule did or did not match", which field failed on every
  rule that lost.

The fields are pre-filled with an example, so you can change one value and see
the result at once. Nothing is downloaded.

## Firefox limits (read this)

Firefox has no `downloads.onDeterminingFilename`. That Chrome-only API lets the
Chrome version rename any download at the moment it starts. **No Firefox add-on
can do that.** Firefox also has no API to rename a download after it starts, and
`browser.downloads.download()` is the only place that accepts a folder path.

So this port works differently, and honestly, with two gaps you should know.

### What works

- You click a link that looks like a download (a link with a `download`
  attribute, or a URL whose path ends in a known file extension: pdf, zip, exe,
  mp4, and about 70 more).
- The content script holds that click and asks the background script.
- The background runs your rules and starts the download again with
  `downloads.download({ filename: "Folder/Name.ext" })`. Firefox creates the
  folders.

The behaviour is the same as before for the user: one file, in the folder the
rules choose.

### What does not work in Firefox

1. **Downloads the page starts without a link click are not organized.**
   For example: `fetch` + a blob, a form POST, `window.location = ...` from
   script, `<meta http-equiv="refresh">`, drag and drop, "Save Page As"
   (`Ctrl+S`), "Save Link As" from the context menu, and downloads started from
   other add-ons. There is no hook for these in Firefox. Such a file goes to
   your normal Downloads folder with its own name.
2. **The new request has the add-on as referrer.** Firefox's `downloads.download`
   does not let an add-on set a `Referer` header. A site that checks the
   referrer to block hotlinking may refuse the second request. If that happens
   for a site you use, turn the **Organize downloads** switch off while you
   download from it, or use "Save Link As".
3. **Links that need a POST body are not re-issued.** Only `http:` and `https:`
   GET links are handled. `blob:` and `data:` links are left alone, because the
   background page cannot read a blob that belongs to the page.
4. **Clicks inside frames are not held.** The content script runs in the top
   page only, so a download link inside an iframe behaves as it does without the
   add-on. This keeps the tab URL and referrer correct.
5. **A held click does not reach the page's own scripts.** The add-on stops the
   click so the browser does not start two downloads. A page that counts clicks
   in JavaScript does not see that one.
6. **No "always ask where to save".** Firefox's own save dialog is bypassed for
   handled clicks. The file goes straight to the computed path.

### Path rules Firefox enforces

`downloads.download()` refuses a path that is absolute, contains `..`, has a
part that starts or ends with a dot, or uses characters that Windows does not
allow. It also turns `%` into `_`. The rules engine cleans the path before it is
used, and the test panel shows every change, for example:

```
Invoices/../x.pdf      ->  Invoices/x.pdf
Docs/.hidden/a.pdf     ->  Docs/hidden/a.pdf
a<b>c.pdf              ->  a_b_c.pdf
```

A path can never leave your Downloads folder. The add-on cannot choose another
base folder; that is a Firefox restriction.

## Files

```
manifest.json              Manifest V3, Firefox flavour
background.js              Applies rules, starts the download
lib/rules.js               Rule engine: matching, captures, path cleaning
content/intercept.js       Holds a likely-download click and hands it over
options/options.html       Options page: rules, editor, test panel
options/options.css        Styles
options/options.js         Options page behaviour, import/export
icons/                     Add-on icons
tests/rules.test.mjs       Tests for matching and substitution
tools/make-icons.mjs       Redraws the icons, no dependencies
build.sh                   Unpacked folder plus .xpi and .zip
```

Permissions: `downloads` (to start the download with a path), `storage` (to keep
your rules), and access to all sites (to notice download links on any page).
There is no `webRequest`, no remote code, and no host that the add-on contacts.

## Development

```sh
npm test                 # rule engine tests, no dependencies to install
node tools/make-icons.mjs
bash build.sh
```

`npm test` runs Node's built-in test runner on `tests/rules.test.mjs`. npm is
only needed for that script; the add-on itself has no build step and no
dependencies.

## After you change the code

Reload the add-on in `about:debugging` (press **Reload**), then reload any open
tab, because the content script is injected when a page loads.

## Version

`0.5.2`, to match the Chrome version this port follows.

Want to run it on Firefox 121 to 127? Delete the whole
`browser_specific_settings.gecko.data_collection_permissions` block and set
`strict_min_version` to `121.0`. Addons.mozilla.org then asks for the data
collection declaration during upload instead, and you must answer "none". The rule file format
(`{format, version, rules, settings}`) is this port's own; Chrome's exported
rules are not byte-compatible, but a list of `{name, match, target}` objects
imports fine.
