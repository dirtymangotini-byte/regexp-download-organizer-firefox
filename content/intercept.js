/*
 * Content script: holds a link click long enough for the background script to
 * decide the folder, then lets the background start the download.
 *
 * Only likely downloads are held: links with a download attribute, and links
 * whose address ends in a known download extension. Every other click is left
 * completely alone.
 */
"use strict";

(function () {
  const RDO_EXTENSIONS = [
    "7z", "aac", "apk", "appimage", "avi", "bin", "bz2", "cab", "csv", "deb",
    "dmg", "doc", "docm", "docx", "epub", "exe", "flac", "gif", "gz", "gzip",
    "img", "iso", "jar", "jpeg", "jpg", "json", "m4a", "m4v", "mkv", "mov",
    "mp3", "mp4", "mpeg", "mpg", "msi", "mobi", "msix", "odp", "ods", "odt",
    "ogg", "ogv", "opus", "otf", "pkg", "png", "ppt", "pptx", "psd", "rar",
    "rpm", "rtf", "svg", "tar", "tbz", "tgz", "torrent", "ttf", "txt", "wav",
    "webm", "webp", "whl", "wma", "wmv", "woff", "woff2", "xls", "xlsx",
    "xz", "zip", "zst"
  ];

  let active = false;
  let asked = false;
  let refreshTimer = null;

  function basename(path) {
    const clean = String(path || "").split("#")[0].split("?")[0];
    const parts = clean.split("/");
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (parts[i]) {
        try {
          return decodeURIComponent(parts[i]);
        } catch (error) {
          return parts[i];
        }
      }
    }
    return "";
  }

  function extensionOf(name) {
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) return "";
    return name.slice(dot + 1).toLowerCase();
  }

  function likelyDownload(url, anchor) {
    if (anchor.hasAttribute("download")) return true;
    return RDO_EXTENSIONS.indexOf(extensionOf(basename(url))) !== -1;
  }

  async function refresh() {
    try {
      const status = await browser.runtime.sendMessage({ type: "rdo:status" });
      active = Boolean(status && status.active);
      asked = true;
    } catch (error) {
      active = false;
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refresh();
    }, 250);
  }

  /* Without the background script there is nothing to apply. */
  function fallback(href, target) {
    if (target && target.toLowerCase() === "_blank") {
      window.open(href, "_blank", "noopener");
      return;
    }
    window.location.assign(href);
  }

  function handleClick(event) {
    if (!active || event.defaultPrevented) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const node = event.target;
    const anchor = node && node.closest ? node.closest("a[href], area[href]") : null;
    if (!anchor) return;
    if (anchor.hasAttribute("data-rdo-skip")) return;

    const href = anchor.href;
    if (!href || !/^https?:/i.test(href)) return;
    if (!likelyDownload(href, anchor)) return;

    const downloadName = anchor.getAttribute("download") || "";
    const payload = {
      url: href,
      filename: downloadName || basename(href),
      referrer: document.referrer || location.href,
      tabUrl: location.href
    };

    /* The click must be stopped now; the answer arrives later. */
    event.preventDefault();
    event.stopImmediatePropagation();

    browser.runtime
      .sendMessage({ type: "rdo:download", payload: payload })
      .then((response) => {
        if (!response || !response.handled) fallback(href, anchor.getAttribute("target"));
      })
      .catch(() => fallback(href, anchor.getAttribute("target")));
  }

  window.addEventListener("click", handleClick, true);

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.state) scheduleRefresh();
  });

  if (!asked) refresh();
})();
