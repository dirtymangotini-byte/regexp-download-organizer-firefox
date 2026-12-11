/*
 * RegExp Download Organizer — rule engine.
 *
 * Plain script, no imports. It defines a global `RDO` and, when loaded by
 * Node (for the tests), also exports itself through module.exports.
 *
 * Everything in this file is pure: given rules and a download description it
 * returns the path the file should get. Nothing here talks to the browser.
 */
(function (root) {
  "use strict";

  /* Match fields, in evaluation order. Capture group numbers follow this order:
     $1 is the first group of the first field that has a pattern, and so on. */
  var FIELDS = ["filetype", "filename", "url", "referrer", "tabUrl"];

  var FIELD_LABELS = {
    filetype: "File type",
    filename: "Filename",
    url: "File URL",
    referrer: "Referrer URL",
    tabUrl: "Tab URL"
  };

  var FIELD_HINTS = {
    filetype: "The file extension, without the dot. Example: ^(pdf|epub)$",
    filename: "The name Firefox would give the file. Example: -invoice-(\\d+)\\.pdf$",
    url: "The full address of the file. Example: ^https://cdn\\.example\\.com/",
    referrer: "The page the download started from. Example: ^https://shop\\.example\\.com/",
    tabUrl: "The address of the tab that started the download."
  };

  /* Extensions that a link click is worth intercepting for. A link with a
     `download` attribute is always intercepted, whatever its extension. */
  var DOWNLOAD_EXTENSIONS = [
    "7z", "aac", "apk", "appimage", "avi", "bin", "bz2", "cab", "csv", "deb",
    "dmg", "doc", "docm", "docx", "epub", "exe", "flac", "gif", "gz", "gzip",
    "img", "iso", "jar", "jpeg", "jpg", "json", "m4a", "m4v", "mkv", "mov",
    "mp3", "mp4", "mpeg", "mpg", "msi", "mobi", "msix", "odp", "ods", "odt",
    "ogg", "ogv", "opus", "otf", "pkg", "png", "ppt", "pptx", "psd", "rar",
    "rpm", "rtf", "svg", "tar", "tbz", "tgz", "torrent", "ttf", "txt", "wav",
    "webm", "webp", "whl", "wma", "wmv", "woff", "woff2", "xls", "xlsx",
    "xz", "zip", "zst"
  ];

  var DEFAULT_SETTINGS = {
    interceptClicks: true
  };

  function rule(id, name, match, target, enabled) {
    return {
      id: id,
      name: name,
      enabled: enabled !== false,
      match: match,
      flags: "i",
      target: target
    };
  }

  /* Shipped defaults. Order is the order of evaluation, so the specific
     extension rules come first and the broad example stays disabled. */
  var DEFAULT_RULES = [
    rule("r-installers", "Installers", { filetype: "^(exe|msi|msix|dmg|pkg|deb|rpm|appimage|apk)$" }, "Installers/"),
    rule("r-documents", "Documents", { filetype: "^(pdf|docx?|docm|xlsx?|pptx?|odt|ods|odp|epub|txt|rtf|csv)$" }, "Documents/"),
    rule("r-images", "Images", { filetype: "^(png|jpe?g|gif|webp|avif|svg|tiff?|psd)$" }, "Pictures/"),
    rule("r-archives", "Archives", { filetype: "^(zip|7z|rar|tar|gz|tgz|tbz|bz2|xz|zst|iso)$" }, "Archives/"),
    rule("r-audio", "Audio", { filetype: "^(mp3|flac|ogg|opus|m4a|wav|aac|wma)$" }, "Media/Audio/"),
    rule("r-video", "Video", { filetype: "^(mp4|m4v|mkv|webm|mov|avi|mpg|mpeg|wmv|ogv)$" }, "Media/Video/"),
    rule(
      "r-invoice-example",
      "Invoices, grouped by shop (example)",
      { referrer: "^https?://(?:www\\.)?([^/]+)/.*invoice" },
      "Invoices/$1/",
      false
    )
  ];

  function newRuleId() {
    return "r-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /* ---------------------------------------------------------------- names */

  function basenameOf(path) {
    if (!path) return "";
    var clean = String(path).replace(/\\/g, "/");
    var parts = clean.split("/");
    for (var i = parts.length - 1; i >= 0; i -= 1) {
      if (parts[i]) return parts[i];
    }
    return "";
  }

  function extensionOf(path) {
    var base = basenameOf(path);
    var dot = base.lastIndexOf(".");
    if (dot <= 0 || dot === base.length - 1) return "";
    return base.slice(dot + 1).toLowerCase();
  }

  /* The filename a URL implies: last path segment, decoded, without query. */
  function filenameFromUrl(url) {
    if (!url) return "";
    var stripped = String(url).split("#")[0].split("?")[0];
    var path = stripped;
    var scheme = stripped.indexOf("://");
    if (scheme !== -1) {
      var afterHost = stripped.indexOf("/", scheme + 3);
      path = afterHost === -1 ? "" : stripped.slice(afterHost);
    }
    /* A URL that ends in a slash names no file; the server decides the name
       later, through Content-Disposition, so there is nothing to guess. */
    if (/\/\s*$/.test(stripCredentials(path)) || !path) return "";
    var base = basenameOf(path);
    if (!base) return "";
    try {
      return decodeURIComponent(base);
    } catch (error) {
      return base;
    }
  }

  function stripCredentials(path) {
    return String(path).split("?")[0].split("#")[0];
  }

  function looksLikeDownload(url) {
    return DOWNLOAD_EXTENSIONS.indexOf(extensionOf(filenameFromUrl(url))) !== -1;
  }

  /* ------------------------------------------------------------- patterns */

  /* Accepts "pattern" or "/pattern/flags". Returns {source, flags}. */
  function parsePattern(text, fallbackFlags) {
    var raw = String(text == null ? "" : text);
    var flags = String(fallbackFlags || "");
    var trimmed = raw.trim();
    if (trimmed.length > 2 && trimmed.charAt(0) === "/") {
      var last = trimmed.lastIndexOf("/");
      if (last > 0) {
        var maybeFlags = trimmed.slice(last + 1);
        if (/^[a-z]*$/i.test(maybeFlags)) {
          return { source: trimmed.slice(1, last), flags: maybeFlags || flags };
        }
      }
    }
    return { source: raw, flags: flags };
  }

  function cleanFlags(text) {
    var seen = "";
    var input = String(text || "");
    for (var i = 0; i < input.length; i += 1) {
      var c = input.charAt(i).toLowerCase();
      if ("imsu".indexOf(c) !== -1 && seen.indexOf(c) === -1) seen += c;
    }
    return seen;
  }

  /* Compiles one rule. Never throws: problems land in `errors`. */
  function compileRule(source) {
    var rule = source || {};
    var errors = [];
    var fields = [];
    var flags = cleanFlags(rule.flags == null ? "" : rule.flags);
    var match = rule.match || {};

    FIELDS.forEach(function (field) {
      var text = match[field];
      if (text == null || String(text).trim() === "") return;
      var parsed = parsePattern(text, flags);
      try {
        fields.push({
          field: field,
          pattern: parsed.source.trim(),
          flags: cleanFlags(parsed.flags),
          regex: new RegExp(parsed.source, cleanFlags(parsed.flags))
        });
      } catch (error) {
        errors.push(FIELD_LABELS[field] + ": " + error.message);
      }
    });

    if (!fields.length && !errors.length) {
      errors.push("Set at least one match field.");
    }

    var target = rule.target == null ? "" : String(rule.target);
    if (!target.trim()) errors.push("Set a target path.");

    return {
      rule: {
        id: rule.id || "",
        name: String(rule.name || "Untitled rule"),
        enabled: rule.enabled !== false,
        match: match,
        flags: flags,
        target: target
      },
      fields: fields,
      errors: errors,
      target: target
    };
  }

  /* ------------------------------------------------------------- matching */

  function contextFor(input) {
    var data = input || {};
    var url = data.url ? String(data.url) : "";
    var givenName = data.filename ? String(data.filename) : "";
    var filename = basenameOf(givenName) || filenameFromUrl(url);
    var filetype = extensionOf(filename) || extensionOf(filenameFromUrl(url));
    return {
      filename: filename,
      filetype: filetype,
      url: url,
      referrer: data.referrer ? String(data.referrer) : "",
      tabUrl: data.tabUrl ? String(data.tabUrl) : ""
    };
  }

  function valueFor(context, field) {
    if (field === "filetype") return context.filetype;
    if (field === "filename") return context.filename;
    if (field === "url") return context.url;
    if (field === "referrer") return context.referrer;
    if (field === "tabUrl") return context.tabUrl;
    return "";
  }

  function tryRule(source, context) {
    var compiled = compileRule(source);
    var ruleId = compiled.rule.id;
    var result = {
      ruleId: ruleId,
      name: compiled.rule.name,
      enabled: compiled.rule.enabled,
      matched: false,
      path: null,
      target: compiled.target,
      captures: [],
      named: {},
      steps: [],
      errors: compiled.errors.slice()
    };

    if (!compiled.rule.enabled) {
      result.reason = "Rule is off.";
      return result;
    }
    if (compiled.errors.length) {
      result.reason = compiled.errors[0];
      return result;
    }

    var captures = [];
    var named = {};
    var full = "";

    for (var i = 0; i < compiled.fields.length; i += 1) {
      var field = compiled.fields[i];
      var value = valueFor(context, field.field);
      var match = field.regex.exec(value);
      var step = {
        field: field.field,
        pattern: field.pattern,
        flags: field.flags,
        value: value,
        matched: !!match,
        groups: match ? match.slice(1) : [],
        error: null
      };
      result.steps.push(step);
      if (!match) {
        result.reason = FIELD_LABELS[field.field] + " does not match.";
        return result;
      }
      if (!full) full = match[0];
      for (var g = 1; g < match.length; g += 1) {
        captures.push(match[g] == null ? "" : match[g]);
      }
      if (match.groups) {
        Object.keys(match.groups).forEach(function (key) {
          named[key] = match.groups[key] == null ? "" : match.groups[key];
        });
      }
    }

    result.matched = true;
    result.captures = captures;
    result.named = named;
    result.fullMatch = full;
    result.path = targetPath(compiled.target, captures, named, context, full);
    return result;
  }

  /* ---------------------------------------------------------- substitution */

  function substitute(template, captures, named, context, full) {
    var text = template == null ? "" : String(template);
    return text.replace(/\$(\$|file|ext|\{[a-zA-Z0-9_]+\}|<[a-zA-Z0-9_]+>|\d{1,2}|&)/g, function (whole, token) {
      if (token === "$") return "$";
      if (token === "file") return context ? context.filename : "";
      if (token === "ext") return context ? context.filetype : "";
      if (token === "&") return full || "";
      if (token.charAt(0) === "{" || token.charAt(0) === "<") {
        var name = token.slice(1, -1);
        return named && Object.prototype.hasOwnProperty.call(named, name) ? named[name] : "";
      }
      var index = parseInt(token, 10);
      if (!index) return "";
      return index <= captures.length ? captures[index - 1] : "";
    });
  }

  /* A target that ends with "/" (or has no filename at all) is a folder, and
     the original filename is kept. Anything else is the full new path. */
  function targetPath(template, captures, named, context, full) {
    var filled = substitute(template, captures, named, context, full).trim();
    if (!filled) return context.filename;
    if (filled.charAt(filled.length - 1) === "/") {
      return filled + context.filename;
    }
    return filled;
  }

  /* ------------------------------------------------------------ sanitising */

  var ILLEGAL_CHARS = /[<>:"|?*\u0000-\u001f\u007f]/g;
  var MAX_COMPONENT = 120;
  var MAX_PATH = 250;

  function trimComponent(part) {
    var text = part
      .replace(ILLEGAL_CHARS, "_")
      .replace(/%/g, "_")
      .replace(/\s+/g, " ")
      .trim();
    /* Firefox rejects components that start or end with a dot. */
    text = text.replace(/^\.+/, "").replace(/\.+$/, "").replace(/[ ]+$/, "");
    if (text.length > MAX_COMPONENT) {
      var dot = text.lastIndexOf(".");
      if (dot > 0 && text.length - dot <= 12) {
        text = text.slice(0, MAX_COMPONENT - (text.length - dot)) + text.slice(dot);
      } else {
        text = text.slice(0, MAX_COMPONENT);
      }
    }
    return text;
  }

  /* Mirrors what Firefox accepts for downloads.download({filename}):
     relative only, no "..", no dot-leading or dot-trailing parts, and no
     characters that Windows treats as illegal. */
  function sanitizePath(path, notes) {
    var list = notes || [];
    var raw = String(path == null ? "" : path).replace(/\\/g, "/");
    if (raw.charAt(0) === "/") {
      list.push("Leading slash removed: the path must stay inside Downloads.");
      raw = raw.replace(/^\/+/, "");
    }
    var parts = raw.split("/");
    var out = [];
    for (var i = 0; i < parts.length; i += 1) {
      var part = parts[i];
      if (!part.trim()) continue;
      if (part.trim() === "." || part.trim() === "..") {
        list.push("Unsafe folder \"" + part.trim() + "\" removed.");
        continue;
      }
      var clean = trimComponent(part);
      if (!clean) {
        list.push("Empty name removed.");
        continue;
      }
      if (clean !== part) list.push("\"" + part + "\" changed to \"" + clean + "\".");
      out.push(clean);
    }
    if (!out.length) return "";

    var joined = out.join("/");
    if (joined.length > MAX_PATH) {
      joined = joined.slice(0, MAX_PATH);
      joined = joined.replace(/[^/]*$/, "");
      if (joined.charAt(joined.length - 1) === "/") joined = joined.slice(0, -1);
      list.push("Path shortened to fit the length limit.");
    }
    return joined;
  }

  /* ------------------------------------------------------------ evaluation */

  /* Returns:
     {matched: rule|null, index, path, traces, context, notes} */
  function evaluate(rules, input) {
    var context = contextFor(input);
    var list = Array.isArray(rules) ? rules : [];
    var traces = [];

    for (var i = 0; i < list.length; i += 1) {
      var trace = tryRule(list[i], context);
      trace.index = i;
      traces.push(trace);
      if (trace.matched) {
        /* A target that ends in "/" keeps the original filename. When the
           filename is unknown (a URL that ends in a slash), there is no name to
           keep, and the file keeps the name Firefox gives it. */
        if (!context.filename && /\/\s*$/.test(trace.target)) {
          return {
            matched: trace,
            index: i,
            rule: list[i],
            rawPath: null,
            path: null,
            nameUnknown: true,
            notes: [
              "Firefox learns this filename only when the download starts, so a folder-only target cannot keep it."
            ],
            traces: traces,
            context: context
          };
        }

        var notes = [];
        var path = sanitizePath(trace.path, notes);
        if (!path) {
          notes.push("The path was empty after cleaning, so the original name is kept.");
          path = sanitizePath(context.filename, notes);
        }
        return {
          matched: trace,
          index: i,
          rule: list[i],
          rawPath: trace.path,
          path: path,
          notes: notes,
          traces: traces,
          context: context
        };
      }
    }
    return { matched: null, index: -1, rule: null, rawPath: null, path: null, notes: [], traces: traces, context: context };
  }

  /* The exact object handed to downloads.download(). */
  function planDownload(rules, input) {
    var result = evaluate(rules, input);
    return {
      result: result,
      filename: result.path || "",
      ruleName: result.matched ? result.matched.name : null
    };
  }

  /* ----------------------------------------------------------- state shape */

  function normalizeRule(source) {
    var rule = source || {};
    var match = {};
    var incoming = rule.match || {};
    FIELDS.forEach(function (field) {
      if (incoming[field] != null) match[field] = String(incoming[field]);
    });
    return {
      id: rule.id ? String(rule.id) : newRuleId(),
      name: rule.name ? String(rule.name) : "Untitled rule",
      enabled: rule.enabled !== false,
      match: match,
      flags: cleanFlags(rule.flags == null ? "i" : rule.flags) || "i",
      target: rule.target == null ? "" : String(rule.target)
    };
  }

  function normalizeState(raw) {
    var state = raw && typeof raw === "object" ? raw : null;
    if (!state || !Array.isArray(state.rules)) {
      return {
        version: 1,
        rules: clone(DEFAULT_RULES),
        settings: clone(DEFAULT_SETTINGS)
      };
    }
    return {
      version: 1,
      rules: state.rules.map(normalizeRule),
      settings: Object.assign(clone(DEFAULT_SETTINGS), state.settings || {})
    };
  }

  function enabledRules(rules) {
    return (Array.isArray(rules) ? rules : []).filter(function (rule) {
      return rule && rule.enabled !== false;
    });
  }

  var api = {
    FIELDS: FIELDS,
    FIELD_LABELS: FIELD_LABELS,
    FIELD_HINTS: FIELD_HINTS,
    DOWNLOAD_EXTENSIONS: DOWNLOAD_EXTENSIONS,
    DEFAULT_RULES: DEFAULT_RULES,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    MAX_COMPONENT: MAX_COMPONENT,
    basenameOf: basenameOf,
    extensionOf: extensionOf,
    filenameFromUrl: filenameFromUrl,
    looksLikeDownload: looksLikeDownload,
    parsePattern: parsePattern,
    cleanFlags: cleanFlags,
    compileRule: compileRule,
    contextFor: contextFor,
    substitute: substitute,
    targetPath: targetPath,
    sanitizePath: sanitizePath,
    tryRule: tryRule,
    evaluate: evaluate,
    planDownload: planDownload,
    normalizeRule: normalizeRule,
    normalizeState: normalizeState,
    enabledRules: enabledRules,
    newRuleId: newRuleId,
    clone: clone
  };

  root.RDO = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
