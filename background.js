/*
 * Background script.
 *
 * Firefox has no downloads.onDeterminingFilename, so there is no way to rename
 * a download that the page starts on its own. Instead the content script holds
 * the link click and sends the details here. This script runs the rules, then
 * starts the download itself with downloads.download({filename}), which is the
 * one Firefox API that accepts a folder path.
 */
"use strict";

const RDO = globalThis.RDO;

const STATE_KEY = "state";
const RESULT_KEY = "lastResult";

/* id -> what we asked for, so a later interruption can be reported. */
const pending = new Map();

async function loadState() {
  const stored = await browser.storage.local.get(STATE_KEY);
  const state = RDO.normalizeState(stored[STATE_KEY]);
  if (!stored[STATE_KEY]) {
    await browser.storage.local.set({ [STATE_KEY]: state });
  }
  return state;
}

async function saveState(state) {
  await browser.storage.local.set({ [STATE_KEY]: state });
}

async function recordResult(entry) {
  const record = Object.assign({ time: Date.now() }, entry);
  try {
    await browser.storage.local.set({ [RESULT_KEY]: record });
  } catch (error) {
    /* Storage is a convenience here; never fail a download for it. */
  }
}

function messageOf(error) {
  if (!error) return "Unknown error.";
  return error.message || String(error);
}

/* Firefox refuses some names. Try the full path, then the bare filename,
   then no filename at all, so the file still arrives somewhere. */
async function startDownload(url, path) {
  const attempts = [];
  if (path) attempts.push(path);
  const base = RDO.basenameOf(path);
  if (base && base !== path) attempts.push(base);
  attempts.push("");

  let lastError = null;
  for (const attempt of attempts) {
    const options = { url: url, conflictAction: "uniquify", saveAs: false };
    if (attempt) options.filename = attempt;
    try {
      const id = await browser.downloads.download(options);
      return { id, filename: attempt || null, error: null };
    } catch (error) {
      lastError = error;
      if (attempt === "") throw error;
    }
  }
  throw lastError;
}

async function handleDownload(payload) {
  const state = await loadState();
  const url = payload && typeof payload.url === "string" ? payload.url : "";

  if (!/^https?:/i.test(url)) {
    return { handled: false, reason: "Only http and https links are handled." };
  }
  if (!state.settings.interceptClicks) {
    return { handled: false, reason: "Link interception is off." };
  }

  const plan = RDO.planDownload(state.rules, payload);
  const path = plan.filename;

  let saved;
  try {
    saved = await startDownload(url, path);
  } catch (error) {
    const text = messageOf(error);
    await recordResult({ ok: false, url: url, path: path, error: text });
    return { handled: false, reason: text };
  }

  if (saved.id != null) {
    pending.set(saved.id, { url: url, path: path, rule: plan.ruleName });
  }

  await recordResult({
    ok: true,
    url: url,
    path: saved.filename || path,
    plannedPath: path,
    wantedPath: plan.result.rawPath,
    rule: plan.ruleName,
    downloadId: saved.id
  });

  return {
    handled: true,
    path: saved.filename || path,
    rule: plan.ruleName,
    downloadId: saved.id
  };
}

async function status() {
  const state = await loadState();
  const count = RDO.enabledRules(state.rules).length;
  return {
    active: Boolean(state.settings.interceptClicks) && count > 0,
    ruleCount: state.rules.length,
    enabledCount: count,
    interceptClicks: Boolean(state.settings.interceptClicks)
  };
}

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== "object") return undefined;
  if (message.type === "rdo:status") return status();
  if (message.type === "rdo:download") {
    const payload = Object.assign({}, message.payload || {});
    if (sender && sender.tab && sender.tab.url && !payload.tabUrl) {
      payload.tabUrl = sender.tab.url;
    }
    return handleDownload(payload);
  }
  return undefined;
});

browser.runtime.onInstalled.addListener(() => {
  loadState().catch(() => {});
});

browser.runtime.onStartup.addListener(() => {
  loadState().catch(() => {});
});

browser.action.onClicked.addListener(() => {
  browser.runtime.openOptionsPage().catch(() => {});
});

/* A failed or cancelled download is worth showing on the options page. */
browser.downloads.onChanged.addListener(async (delta) => {
  if (!pending.has(delta.id)) return;
  if (!delta.state || delta.state.current !== "interrupted") return;
  const info = pending.get(delta.id);
  pending.delete(delta.id);
  let reason = "";
  try {
    const items = await browser.downloads.search({ id: delta.id });
    reason = items && items[0] && items[0].error ? items[0].error : "";
  } catch (error) {
    reason = "";
  }
  await recordResult({
    ok: false,
    url: info.url,
    path: info.path,
    rule: info.rule,
    downloadId: delta.id,
    error: "Firefox could not finish the download" + (reason ? " (" + reason + ")" : "") + "."
  });
});

/* Keep one state shape in storage, whoever writes first. */
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[STATE_KEY] || !changes[STATE_KEY].newValue) return;
  const normalized = RDO.normalizeState(changes[STATE_KEY].newValue);
  const incoming = changes[STATE_KEY].newValue;
  if (!Array.isArray(incoming.rules) || !incoming.settings) {
    saveState(normalized).catch(() => {});
  }
});
