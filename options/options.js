/* RegExp Download Organizer — options page behaviour. */
"use strict";

(function () {
  const RDO = globalThis.RDO;
  const STATE_KEY = "state";

  const byId = (id) => document.getElementById(id);

  const ui = {
    list: byId("rule-list"),
    empty: byId("rules-empty"),
    count: byId("rule-count"),
    status: byId("status-line"),
    addRule: byId("add-rule"),
    intercept: byId("intercept-toggle"),
    editor: byId("editor"),
    editorTitle: byId("editor-title"),
    form: byId("rule-form"),
    name: byId("f-name"),
    enabled: byId("f-enabled"),
    flags: byId("f-flags"),
    target: byId("f-target"),
    errors: byId("editor-errors"),
    cancel: byId("editor-cancel"),
    tokens: byId("target-tokens"),
    verdict: byId("verdict"),
    traces: byId("traces"),
    tracesDetails: byId("traces-details"),
    test: {
      filename: byId("t-filename"),
      url: byId("t-url"),
      referrer: byId("t-referrer"),
      tabUrl: byId("t-taburl")
    },
    tester: {
      pattern: byId("r-pattern"),
      flags: byId("r-flags"),
      sample: byId("r-sample"),
      out: byId("tester-out")
    },
    exportBtn: byId("export-rules"),
    importBtn: byId("import-rules"),
    importFile: byId("import-file"),
    resetBtn: byId("reset-rules"),
    lastResult: byId("last-result")
  };

  const matchInputs = {
    filetype: byId("f-filetype"),
    filename: byId("f-filename"),
    url: byId("f-url"),
    referrer: byId("f-referrer"),
    tabUrl: byId("f-taburl")
  };

  let state = null;
  let lastResult = null;
  let editingId = null;
  let testTimer = null;

  /* ------------------------------------------------------------- helpers */

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach((key) => {
        if (key === "class") node.className = props[key];
        else if (key === "text") node.textContent = props[key];
        else if (key === "html") node.innerHTML = props[key];
        else if (key === "dataset") Object.assign(node.dataset, props[key]);
        else if (key in node) node[key] = props[key];
        else node.setAttribute(key, props[key]);
      });
    }
    (children || []).forEach((child) => {
      if (child == null) return;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function plural(count, one, many) {
    return count === 1 ? one : many;
  }

  /* ---------------------------------------------------------------- state */

  async function load() {
    const stored = await browser.storage.local.get([STATE_KEY, "lastResult"]);
    state = RDO.normalizeState(stored[STATE_KEY]);
    lastResult = stored.lastResult || null;
    if (!stored[STATE_KEY]) await persist();
    renderAll();
  }

  async function persist() {
    await browser.storage.local.set({ [STATE_KEY]: state });
  }

  function renderAll() {
    renderRules();
    renderStatus();
    renderLastResult();
    runTest();
    runTester();
  }

  function renderStatus() {
    const enabled = RDO.enabledRules(state.rules).length;
    clear(ui.status);
    if (!state.settings.interceptClicks) {
      ui.status.className = "status status--warn";
      ui.status.append("Downloads are left alone: the switch in the header is off.");
    } else if (!enabled) {
      ui.status.className = "status status--warn";
      ui.status.append("No rule is on, so nothing is organized yet.");
    } else {
      ui.status.className = "status";
      ui.status.append(
        "Working: ",
        el("strong", { text: String(enabled) }),
        " " + plural(enabled, "rule is", "rules are") + " on, checked in order."
      );
    }
    ui.intercept.checked = Boolean(state.settings.interceptClicks);
  }

  /* ------------------------------------------------------------ rule list */

  function renderRules() {
    clear(ui.list);
    ui.count.textContent = state.rules.length + " " + plural(state.rules.length, "rule", "rules");
    ui.empty.hidden = state.rules.length > 0;

    state.rules.forEach((rule, index) => {
      const compiled = RDO.compileRule(rule);
      const chips = el("div", { class: "rule__chips" });
      const used = RDO.FIELDS.filter((field) => rule.match && rule.match[field]);
      used.forEach((field) => {
        chips.append(el("span", { class: "chip", text: field + ": " + rule.match[field] }));
      });
      if (!used.length) chips.append(el("span", { class: "chip chip--warn", text: "no match field" }));
      if (compiled.errors.length) {
        chips.append(el("span", { class: "chip chip--warn", text: compiled.errors.length + " problem" }));
      }

      const toggle = el("input", { type: "checkbox", checked: rule.enabled !== false, "aria-label": "Rule is on" });
      toggle.addEventListener("change", async (event) => {
        event.stopPropagation();
        const target = state.rules.find((item) => item.id === rule.id);
        if (!target) return;
        target.enabled = toggle.checked;
        await persist();
        renderAll();
      });

      const switchWrap = el(
        "label",
        { class: "switch", title: rule.enabled !== false ? "Turn this rule off" : "Turn this rule on" },
        [toggle, el("span", { class: "switch__track", "aria-hidden": "true" })]
      );
      switchWrap.addEventListener("click", (event) => event.stopPropagation());

      const up = el("button", { type: "button", class: "icon-btn", title: "Move up", "aria-label": "Move rule up", text: "↑" });
      up.disabled = index === 0;
      up.addEventListener("click", (event) => {
        event.stopPropagation();
        move(index, index - 1);
      });

      const down = el("button", {
        type: "button",
        class: "icon-btn",
        title: "Move down",
        "aria-label": "Move rule down",
        text: "↓"
      });
      down.disabled = index === state.rules.length - 1;
      down.addEventListener("click", (event) => {
        event.stopPropagation();
        move(index, index + 1);
      });

      const edit = el("button", { type: "button", class: "icon-btn", title: "Edit rule", "aria-label": "Edit rule", text: "✎" });
      edit.addEventListener("click", (event) => {
        event.stopPropagation();
        openEditor(rule);
      });

      const remove = el("button", {
        type: "button",
        class: "icon-btn icon-btn--danger",
        title: "Delete rule",
        "aria-label": "Delete rule",
        text: "✕"
      });
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        confirmDelete(rule);
      });

      const row = el(
        "li",
        {
          class:
            "rule" +
            (rule.enabled === false ? " rule--off" : "") +
            (compiled.errors.length ? " rule--broken" : ""),
          dataset: { id: rule.id },
          tabIndex: 0,
          role: "button",
          "aria-label": "Edit rule " + rule.name
        },
        [
          el("span", { class: "rule__num", text: String(index + 1) }),
          el("div", { class: "rule__body" }, [
            el("div", { class: "rule__name", text: rule.name }),
            el("div", { class: "rule__target", text: rule.target || "(no target)" }),
            chips
          ]),
          el("div", { class: "rule__tools" }, [switchWrap, up, down, edit, remove])
        ]
      );

      row.addEventListener("click", () => openEditor(rule));
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openEditor(rule);
        }
      });

      ui.list.append(row);
    });
  }

  async function move(from, to) {
    if (to < 0 || to >= state.rules.length) return;
    const [item] = state.rules.splice(from, 1);
    state.rules.splice(to, 0, item);
    await persist();
    renderAll();
  }

  async function confirmDelete(rule) {
    const ok = window.confirm("Delete the rule \"" + rule.name + "\"?");
    if (!ok) return;
    state.rules = state.rules.filter((item) => item.id !== rule.id);
    await persist();
    renderAll();
  }

  /* --------------------------------------------------------------- editor */

  function openEditor(rule) {
    editingId = rule ? rule.id : null;
    ui.editorTitle.textContent = rule ? "Edit rule" : "New rule";
    ui.name.value = rule ? rule.name : "";
    ui.enabled.checked = rule ? rule.enabled !== false : true;
    ui.flags.value = rule ? rule.flags || "i" : "i";
    ui.target.value = rule ? rule.target : "";
    RDO.FIELDS.forEach((field) => {
      matchInputs[field].value = rule && rule.match && rule.match[field] ? rule.match[field] : "";
    });
    ui.errors.textContent = "";
    ui.editor.showModal();
    ui.name.focus();
  }

  function insertToken(token) {
    const input = ui.target;
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    input.focus();
    input.setSelectionRange(start + token.length, start + token.length);
  }

  async function saveRule(event) {
    event.preventDefault();
    const match = {};
    RDO.FIELDS.forEach((field) => {
      const value = matchInputs[field].value;
      if (value.trim()) match[field] = value;
    });

    const draft = {
      id: editingId || RDO.newRuleId(),
      name: ui.name.value.trim() || "Untitled rule",
      enabled: ui.enabled.checked,
      match: match,
      flags: RDO.cleanFlags(ui.flags.value) || "i",
      target: ui.target.value
    };

    const compiled = RDO.compileRule(draft);
    if (compiled.errors.length) {
      clear(ui.errors);
      ui.errors.append(el("p", { text: "Fix these first:" }));
      const list = el("ul");
      compiled.errors.forEach((text) => list.append(el("li", { text })));
      ui.errors.append(list);
      return;
    }

    if (editingId) {
      const index = state.rules.findIndex((item) => item.id === editingId);
      if (index !== -1) state.rules[index] = draft;
    } else {
      state.rules.push(draft);
    }
    await persist();
    ui.editor.close();
    renderAll();
  }

  /* ----------------------------------------------------------------- test */

  function testInput() {
    return {
      filename: ui.test.filename.value.trim(),
      url: ui.test.url.value.trim(),
      referrer: ui.test.referrer.value.trim(),
      tabUrl: ui.test.tabUrl.value.trim()
    };
  }

  function renderVerdict() {
    const input = testInput();
    const result = RDO.evaluate(state.rules, input);
    clear(ui.verdict);
    ui.verdict.className = "verdict " + (result.matched ? "verdict--hit" : "verdict--miss");

    if (result.matched) {
      const head = el("div", { class: "verdict__rule" }, [
        el("span", { class: "verdict__badge", text: "Rule " + (result.index + 1) }),
        el("span", { class: "verdict__name", text: result.matched.name })
      ]);
      ui.verdict.append(head);
      if (result.path) {
        ui.verdict.append(
          el("div", { class: "verdict__path" }, [
            document.createTextNode("Downloads/"),
            el("strong", { text: result.path })
          ])
        );
      } else {
        ui.verdict.append(
          el("p", {
            class: "verdict__note",
            text: "This rule wins, but it has no filename to work with, so Firefox keeps the name it gets from the server and the file goes to your normal Downloads folder."
          })
        );
      }

      const captures = result.matched.captures || [];
      if (captures.length) {
        const box = el("div", { class: "captures" });
        captures.forEach((value, index) => {
          const item = el("span", { class: "capture" }, [
            el("b", { text: "$" + (index + 1) }),
            document.createTextNode(" ")
          ]);
          item.append(value ? document.createTextNode(value) : el("i", { text: "(empty)" }));
          box.append(item);
        });
        ui.verdict.append(box);
      }

      if (result.notes.length) {
        const list = el("ul", { class: "verdict__notes" });
        result.notes.forEach((note) => list.append(el("li", { text: "Firefox: " + note })));
        ui.verdict.append(list);
      } else {
        ui.verdict.append(
          el("p", {
            class: "verdict__note",
            text: "Firefox accepts this path as written. The file lands in your Downloads folder."
          })
        );
      }
    } else {
      ui.verdict.append(el("div", { class: "verdict__rule" }, [el("span", { class: "verdict__name", text: "No rule matched" })]));
      ui.verdict.append(
        el("p", {
          class: "verdict__note",
          text: "The file keeps its own name and goes to your normal Downloads folder. Check the fields below to see which pattern failed."
        })
      );
      if (input.filename && !RDO.contextFor(input).filetype) {
        ui.verdict.append(el("p", { class: "verdict__note", text: "The filename has no extension, so file-type rules cannot match it." }));
      }
    }
  }

  function renderTraces() {
    clear(ui.traces);
    const input = testInput();
    const result = RDO.evaluate(state.rules, input);

    if (!state.rules.length) {
      ui.traces.append(el("p", { class: "hint", text: "There are no rules to check." }));
      return;
    }

    const winner = result.matched ? result.index : -1;

    state.rules.forEach((rule, index) => {
      const compiled = RDO.compileRule(rule);
      const trace = result.traces.find((item) => item.ruleId === rule.id) || {
        steps: [],
        matched: false,
        errors: compiled.errors,
        reason: ""
      };
      const notChecked = winner !== -1 && index > winner;
      const stateLabel =
        rule.enabled === false ? "off" : notChecked ? "not checked" : trace.matched ? "wins" : "skipped";
      const stateClass =
        rule.enabled === false || notChecked
          ? "trace__state"
          : trace.matched
          ? "trace__state trace__state--hit"
          : "trace__state trace__state--bad";

      const fields = el("div", { class: "trace__fields" });
      RDO.FIELDS.forEach((field) => {
        if (notChecked) return;
        const step = (trace.steps || []).find((item) => item.field === field);
        if (!step) return;
        fields.append(
          el("span", {
            class: "fieldmark" + (step.matched ? "" : " fieldmark--no"),
            text: (step.matched ? "✓ " : "✗ ") + field,
            title: step.pattern
          })
        );
      });

      const body = el("div", null, [
        el("div", { class: "trace__head" }, [
          el("span", { class: "trace__name", text: rule.name }),
          el("span", { class: stateClass, text: stateLabel })
        ]),
        fields
      ]);

      if (trace.reason && !notChecked) body.append(el("p", { class: "trace__reason", text: trace.reason }));
      if (notChecked) {
        body.append(el("p", { class: "trace__reason", text: "An earlier rule won, so this one was not tested." }));
      }
      if (compiled.errors.length && !notChecked) {
        const list = el("ul", { class: "trace__reason" });
        compiled.errors.forEach((text) => list.append(el("li", { text })));
        body.append(list);
      }
      if (trace.matched && result.rawPath) {
        body.append(el("p", { class: "trace__reason", text: "Target becomes: " + result.rawPath }));
      }

      ui.traces.append(
        el("div", { class: "trace" + (trace.matched ? " trace--hit" : "") }, [
          el("span", { class: "trace__num", text: String(index + 1) }),
          body
        ])
      );
    });

    if (winner !== -1 && winner < state.rules.length - 1) {
      const after = state.rules.length - 1 - winner;
      ui.traces.append(
        el("p", {
          class: "hint",
          text:
            "Rule " +
            (winner + 1) +
            " matched, so " +
            after +
            " " +
            plural(after, "rule", "rules") +
            " below it " +
            plural(after, "was", "were") +
            " not checked. Move a rule up to give it priority."
        })
      );
    }
  }

  function runTest() {
    renderVerdict();
    renderTraces();
  }

  function scheduleTest() {
    if (testTimer) clearTimeout(testTimer);
    testTimer = setTimeout(() => {
      testTimer = null;
      runTest();
    }, 140);
  }

  /* --------------------------------------------------------------- tester */

  function runTester() {
    const out = ui.tester.out;
    clear(out);
    const pattern = ui.tester.pattern.value;
    const sample = ui.tester.sample.value;
    if (!pattern.trim()) {
      out.append(el("span", { class: "hint", text: "Type a pattern to test it against a URL or filename." }));
      return;
    }

    let regex;
    try {
      regex = new RegExp(pattern, RDO.cleanFlags(ui.tester.flags.value));
    } catch (error) {
      out.append(el("span", { class: "bad", text: "Invalid pattern: " }), document.createTextNode(error.message));
      return;
    }

    const match = regex.exec(sample);
    if (!match) {
      out.append(el("span", { class: "bad", text: "No match." }), document.createTextNode(" The pattern is valid, but this text does not match."));
      return;
    }

    out.append(
      el("span", { class: "ok", text: "Match." }),
      document.createTextNode(" Found at position " + match.index + ", length " + match[0].length + ".")
    );

    const before = sample.slice(0, match.index);
    const hit = sample.slice(match.index, match.index + match[0].length);
    const after = sample.slice(match.index + match[0].length);
    out.append(el("div", null, [document.createTextNode(before), el("mark", { text: hit }), document.createTextNode(after)]));

    const groups = match.slice(1);
    if (groups.length) {
      groups.forEach((value, index) => {
        out.append(el("span", { class: "tester__group", text: "$" + (index + 1) + " = " + (value == null ? "(no match)" : "\"" + value + "\"") }));
      });
    } else {
      out.append(el("span", { class: "tester__group", text: "No capture groups. Add ( ) to capture part of the match." }));
    }
  }

  /* ------------------------------------------------------------ last run */

  function renderLastResult() {
    const node = ui.lastResult;
    node.className = "last-result";
    if (!lastResult) {
      node.textContent = "No download has been organized yet.";
      return;
    }
    if (lastResult.ok) {
      node.textContent =
        "Last organized: Downloads/" +
        (lastResult.path || "?") +
        (lastResult.rule ? "  ·  rule " + lastResult.rule : "");
    } else {
      node.className = "last-result last-result--bad";
      node.textContent =
        "Last attempt failed: " +
        (lastResult.error || "unknown reason") +
        (lastResult.path ? "  (wanted Downloads/" + lastResult.path + ")" : "");
    }
  }

  /* ----------------------------------------------------------------- io */

  function exportRules() {
    const payload = {
      format: "regexp-download-organizer",
      version: 1,
      exported: new Date().toISOString(),
      rules: state.rules,
      settings: state.settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: "regexp-download-organizer-rules.json" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function importRules(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (error) {
      window.alert("That file is not valid JSON.");
      return;
    }

    const incoming = Array.isArray(data) ? data : data && Array.isArray(data.rules) ? data.rules : null;
    if (!incoming || !incoming.length) {
      window.alert("No rules found. Use a file exported from this page, or an array of rules.");
      return;
    }

    const ok = window.confirm(
      "Import " + incoming.length + " " + plural(incoming.length, "rule", "rules") + "? This replaces your current rules."
    );
    if (!ok) return;

    state.rules = incoming.map((item) => RDO.normalizeRule(item));
    if (data && data.settings && typeof data.settings === "object") {
      state.settings = Object.assign({}, state.settings, {
        interceptClicks: data.settings.interceptClicks !== false
      });
    }
    await persist();
    renderAll();
  }

  async function resetRules() {
    const ok = window.confirm("Replace your rules with the built-in defaults?");
    if (!ok) return;
    state = RDO.normalizeState(null);
    await persist();
    renderAll();
  }

  /* -------------------------------------------------------------- wiring */

  ui.addRule.addEventListener("click", () => openEditor(null));
  ui.form.addEventListener("submit", saveRule);
  ui.cancel.addEventListener("click", () => ui.editor.close());
  ui.tokens.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-token]");
    if (button) insertToken(button.dataset.token);
  });

  ui.intercept.addEventListener("change", async () => {
    state.settings.interceptClicks = ui.intercept.checked;
    await persist();
    renderStatus();
  });

  Object.keys(ui.test).forEach((key) => {
    ui.test[key].addEventListener("input", scheduleTest);
  });

  [ui.tester.pattern, ui.tester.flags, ui.tester.sample].forEach((input) => {
    input.addEventListener("input", runTester);
  });

  ui.exportBtn.addEventListener("click", exportRules);
  ui.importBtn.addEventListener("click", () => ui.importFile.click());
  ui.importFile.addEventListener("change", async () => {
    const file = ui.importFile.files && ui.importFile.files[0];
    if (file) await importRules(file);
    ui.importFile.value = "";
  });
  ui.resetBtn.addEventListener("click", resetRules);

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.state && changes.state.newValue) {
      state = RDO.normalizeState(changes.state.newValue);
      renderRules();
      renderStatus();
      runTest();
    }
    if (changes.lastResult) {
      lastResult = changes.lastResult.newValue || null;
      renderLastResult();
    }
  });

  load().catch((error) => {
    ui.status.textContent = "Could not read the stored rules: " + error.message;
  });
})();
