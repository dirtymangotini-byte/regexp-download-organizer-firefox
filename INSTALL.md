# Install on Windows

This add-on files your Firefox downloads into folders, using rules you write.

## 1. Install Firefox

Get it from <https://www.mozilla.org/firefox/> if you do not have it.

## 2. Get the add-on files

1. Open the **Releases** page of this repository.
2. Download **`regexp-download-organizer-firefox.zip`**.
3. Right-click the file and choose **Extract All…**. Keep the folder that is
   made. The folder must contain `manifest.json` directly inside it.

If you also download the `.xpi` file: that one is for a permanent install. See
step 5.

## 3. Load it in Firefox

1. Type `about:debugging#/runtime/this-firefox` in the address bar and press
   Enter.
2. Press **Load Temporary Add-on…**
3. Go into the extracted folder, select **`manifest.json`**, and press
   **Open**.

The add-on is now on. Firefox removes it when you close Firefox.

## 4. Open the options page

Click the add-on's toolbar icon. If you do not see an icon, click the puzzle
piece icon in the toolbar, then the gear next to **RegExp Download Organizer**.

Use **Test a download** there to check a rule before you download anything. Use
**Export rules** before you close Firefox, because a temporary add-on is gone
after a restart.

## 5. Make it permanent (signing)

Firefox only keeps unsigned add-ons until it restarts. A permanent install
needs a signed add-on from addons.mozilla.org (AMO):

1. Go to <https://addons.mozilla.org/developers/> and sign in with a Mozilla
   account (free).
2. Press **Submit a New Add-on**, then choose **On your own** to keep it
   private. Choose **On this site** only if you want a public listing.
3. Upload the `.xpi` file from the release, or a zip of the extracted folder
   with `manifest.json` at the top level.
4. Wait for the review. AMO gives you a signed `.xpi`.
5. Open that signed `.xpi` in Firefox and press **Add**.

Keep the same add-on id in `manifest.json` for later updates. It is
`regexp-download-organizer@addons.local`.

## One limit to know

The add-on organizes links you click. A download that a page starts without a
link click keeps its own name and goes to your normal Downloads folder. That
includes downloads from page scripts, forms, "Save page as" and the right-click
"Save link as" menu. Firefox has no hook for those.

## Need help?

Open `README.md` for rule syntax, the test panel, and all Firefox limits.
