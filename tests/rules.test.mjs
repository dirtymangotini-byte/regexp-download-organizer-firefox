/*
 * Rule engine tests. Run with: npm test   (or node --test tests/)
 */
import test from "node:test";
import assert from "node:assert/strict";
import RDO from "../lib/rules.js";

const rule = (match, target, extra) =>
  Object.assign({ id: extra && extra.id ? extra.id : RDO.newRuleId(), name: (extra && extra.name) || "test", enabled: true, flags: "i", match, target }, extra || {});

test("extensionOf reads the last dot, not a dotted folder", () => {
  assert.equal(RDO.extensionOf("report.PDF"), "pdf");
  assert.equal(RDO.extensionOf("archive.tar.gz"), "gz");
  assert.equal(RDO.extensionOf("/Downloads/2024.v1/file"), "");
  assert.equal(RDO.extensionOf("noext"), "");
  assert.equal(RDO.extensionOf(".hidden"), "");
});

test("basenameOf handles both separators and trailing slashes", () => {
  assert.equal(RDO.basenameOf("C:\\Users\\a\\file.zip"), "file.zip");
  assert.equal(RDO.basenameOf("https://x.test/a/b.pdf?x=1"), "b.pdf?x=1");
  assert.equal(RDO.basenameOf("folder/"), "folder");
});

test("filenameFromUrl drops query and hash and decodes", () => {
  assert.equal(RDO.filenameFromUrl("https://x.test/a/My%20File.pdf?token=1#p2"), "My File.pdf");
  assert.equal(RDO.filenameFromUrl("https://x.test/a/b/"), "");
  assert.equal(RDO.filenameFromUrl("https://x.test"), "");
  assert.equal(RDO.filenameFromUrl(""), "");
});

test("a folder-only target cannot apply when the filename is unknown", () => {
  const rules = [rule({ url: "^https://x\\.test/download/" }, "Downloads/")];
  const result = RDO.evaluate(rules, { url: "https://x.test/download/9911/" });
  assert.equal(result.matched.matched, true);
  assert.equal(result.path, null);
  assert.equal(result.nameUnknown, true);
  assert.ok(result.notes[0]);
});

test("a full target can name a file even when the URL does not", () => {
  const rules = [rule({ url: "/download/(\\d+)/" }, "Saved/$1.bin")];
  const result = RDO.evaluate(rules, { url: "https://x.test/download/9911/" });
  assert.equal(result.path, "Saved/9911.bin");
});

test("shipped defaults sort common file types into folders", () => {
  const cases = [
    ["manual.pdf", "Documents/manual.pdf"],
    ["setup.exe", "Installers/setup.exe"],
    ["holiday.JPG", "Pictures/holiday.JPG"],
    ["bundle.zip", "Archives/bundle.zip"],
    ["track.mp3", "Media/Audio/track.mp3"],
    ["clip.mp4", "Media/Video/clip.mp4"]
  ];
  for (const [name, expected] of cases) {
    const result = RDO.evaluate(RDO.DEFAULT_RULES, { filename: name, url: "https://x.test/" + name });
    assert.equal(result.path, expected, name);
  }
});

test("defaults leave unknown file types alone", () => {
  const result = RDO.evaluate(RDO.DEFAULT_RULES, { filename: "page.html", url: "https://x.test/page.html" });
  assert.equal(result.matched, null);
  assert.equal(result.path, null);
});

test("first matching rule wins, order matters", () => {
  const rules = [
    rule({ filetype: "^pdf$" }, "First/"),
    rule({ filetype: "^pdf$" }, "Second/")
  ];
  const result = RDO.evaluate(rules, { filename: "a.pdf" });
  assert.equal(result.path, "First/a.pdf");
  assert.equal(result.index, 0);
});

test("a disabled rule is skipped but still reported in the traces", () => {
  const rules = [
    rule({ filetype: "^pdf$" }, "Off/", { enabled: false }),
    rule({ filetype: "^pdf$" }, "On/")
  ];
  const result = RDO.evaluate(rules, { filename: "a.pdf" });
  assert.equal(result.path, "On/a.pdf");
  assert.equal(result.traces.length, 2);
  assert.equal(result.traces[0].matched, false);
  assert.equal(result.traces[0].reason, "Rule is off.");
});

test("every filled field must match", () => {
  const rules = [rule({ filetype: "^pdf$", referrer: "^https://shop\\.test/" }, "Shop/")];
  const hit = RDO.evaluate(rules, { filename: "a.pdf", referrer: "https://shop.test/orders" });
  const miss = RDO.evaluate(rules, { filename: "a.pdf", referrer: "https://other.test/orders" });
  assert.equal(hit.path, "Shop/a.pdf");
  assert.equal(miss.matched, null);
  const failed = miss.traces[0].steps.find((step) => !step.matched);
  assert.equal(failed.field, "referrer");
});

test("capture groups are numbered across fields in field order", () => {
  // filetype has 1 group, filename has 2: they become $1, $2 and $3.
  const rules = [rule({ filetype: "^(pdf|epub)$", filename: "-([0-9]{4})\\.(\\w+)$" }, "Books/$1/$2-$3.pdf")];
  const result = RDO.evaluate(rules, { filename: "report-2024.pdf" });
  assert.deepEqual(result.matched.captures, ["pdf", "2024", "pdf"]);
  assert.equal(result.matched.steps[0].field, "filetype");
  assert.equal(result.matched.steps[1].field, "filename");
  assert.equal(result.path, "Books/pdf/2024-pdf.pdf");
});

test("capture numbering is stable and substitution fills each token", () => {
  const rules = [rule({ filetype: "(pdf)", filename: "invoice-(\\d+)" }, "Files/$1/$2.pdf")];
  const result = RDO.evaluate(rules, { filename: "invoice-4711.pdf" });
  assert.deepEqual(result.matched.captures, ["pdf", "4711"]);
  assert.equal(result.path, "Files/pdf/4711.pdf");
});

test("a target that ends with a slash keeps the original filename", () => {
  const rules = [rule({ referrer: "^https?://(?:www\\.)?([^/]+)/" }, "Sites/$1/")];
  const result = RDO.evaluate(rules, {
    filename: "paper.pdf",
    referrer: "https://www.arxiv.org/abs/1234"
  });
  assert.equal(result.path, "Sites/arxiv.org/paper.pdf");
});

test("substitute understands $$, $file, $ext, $& and unknown groups", () => {
  const context = { filename: "photo.JPG", filetype: "jpg" };
  assert.equal(RDO.substitute("$$5", ["x"], {}, context, "whole"), "$5");
  assert.equal(RDO.substitute("$file", [], {}, context, ""), "photo.JPG");
  assert.equal(RDO.substitute("$ext", [], {}, context, ""), "jpg");
  assert.equal(RDO.substitute("$&", [], {}, context, "matched text"), "matched text");
  assert.equal(RDO.substitute("$9", ["one"], {}, context, ""), "");
  assert.equal(RDO.substitute("$1-$3", ["a", "b"], {}, context, ""), "a-");
});

test("named groups work with $<name> and ${name}", () => {
  const rules = [rule({ url: "/orders/(?<order>\\d+)/" }, "Orders/$<order>/")];
  const result = RDO.evaluate(rules, { url: "https://x.test/orders/9911/file.pdf", filename: "file.pdf" });
  assert.equal(result.path, "Orders/9911/file.pdf");
});

test("invalid patterns are reported, not thrown, and the rule is skipped", () => {
  const rules = [rule({ filename: "([" }, "Bad/"), rule({ filename: "^ok$" }, "Good/")];
  const result = RDO.evaluate(rules, { filename: "ok" });
  assert.equal(result.path, "Good/ok");
  assert.equal(result.traces[0].matched, false);
  assert.match(result.traces[0].errors[0], /Filename/);
});

test("a rule with no match field is invalid", () => {
  const compiled = RDO.compileRule(rule({}, "Somewhere/"));
  assert.deepEqual(compiled.errors, ["Set at least one match field."]);
});

test("a rule with no target is invalid", () => {
  const compiled = RDO.compileRule(rule({ filetype: "pdf" }, "   "));
  assert.deepEqual(compiled.errors, ["Set a target path."]);
});

test("sanitisePath blocks traversal, absolute paths and dot names", () => {
  const notes = [];
  assert.equal(RDO.sanitizePath("/etc/passwd", notes), "etc/passwd");
  assert.equal(RDO.sanitizePath("../../secret/x.pdf", notes), "secret/x.pdf");
  assert.equal(RDO.sanitizePath("Docs/.hidden/x.pdf", notes), "Docs/hidden/x.pdf");
  assert.equal(RDO.sanitizePath("Docs/name./x.", notes), "Docs/name/x");
  assert.ok(notes.length > 0);
});

test("sanitisePath replaces characters Firefox rejects", () => {
  assert.equal(RDO.sanitizePath('Docs/a<b>c:d"e|f?g*.pdf'), "Docs/a_b_c_d_e_f_g_.pdf");
  assert.equal(RDO.sanitizePath("Docs/100%.pdf"), "Docs/100_.pdf");
  assert.equal(RDO.sanitizePath("Tabs\tname.pdf"), "Tabs_name.pdf");
});

test("a path that cleans to nothing falls back to the original name", () => {
  const rules = [rule({ filetype: "pdf" }, "../")];
  const result = RDO.evaluate(rules, { filename: "safe.pdf" });
  assert.equal(result.path, "safe.pdf");
  assert.ok(result.notes.some((note) => /Unsafe folder/i.test(note)));
});

test("unicode and spaces survive the sanitiser", () => {
  const rules = [rule({ filetype: "^pdf$" }, "Café notes/Работа/")];
  const result = RDO.evaluate(rules, { filename: "résumé final.pdf" });
  assert.equal(result.path, "Café notes/Работа/résumé final.pdf");
});

test("filename comes from the URL when the click has no name", () => {
  const rules = [rule({ filetype: "^zip$" }, "Archives/")];
  const result = RDO.evaluate(rules, { url: "https://x.test/dl/Pack%20One.zip?x=1" });
  assert.equal(result.context.filename, "Pack One.zip");
  assert.equal(result.path, "Archives/Pack One.zip");
});

test("filetype is found from the URL when the name has no extension", () => {
  const rules = [rule({ filetype: "^pdf$" }, "Documents/")];
  const result = RDO.evaluate(rules, { filename: "download", url: "https://x.test/a.pdf" });
  assert.equal(result.path, "Documents/download");
});

test("planDownload returns the exact filename for downloads.download", () => {
  const rules = [rule({ filetype: "^pdf$" }, "PDFs/")];
  const plan = RDO.planDownload(rules, { filename: "a.pdf", url: "https://x.test/a.pdf" });
  assert.equal(plan.filename, "PDFs/a.pdf");
  assert.equal(plan.ruleName, "test");
});

test("planDownload returns an empty filename when nothing matches", () => {
  const plan = RDO.planDownload([], { filename: "a.pdf" });
  assert.equal(plan.filename, "");
  assert.equal(plan.ruleName, null);
});

test("normalizeState fills defaults and keeps stored rules", () => {
  const fresh = RDO.normalizeState(null);
  assert.equal(fresh.rules.length, RDO.DEFAULT_RULES.length);
  assert.equal(fresh.settings.interceptClicks, true);

  const stored = RDO.normalizeState({ rules: [{ name: "Only name" }], settings: { interceptClicks: false } });
  assert.equal(stored.rules.length, 1);
  assert.equal(stored.rules[0].flags, "i");
  assert.equal(stored.rules[0].enabled, true);
  assert.ok(stored.rules[0].id);
  assert.equal(stored.settings.interceptClicks, false);
});

test("normalizeRule drops unknown match fields", () => {
  const normalized = RDO.normalizeRule({ match: { filetype: "pdf", nonsense: "x" } });
  assert.deepEqual(Object.keys(normalized.match), ["filetype"]);
});

test("flags are cleaned: only i, m, s, u survive", () => {
  assert.equal(RDO.cleanFlags("gimy"), "im");
  assert.equal(RDO.cleanFlags("II"), "i");
});

test("/pattern/flags form is accepted in a match field", () => {
  const compiled = RDO.compileRule(rule({ filename: "/^report-(\\d+)$/m" }, "R/"));
  assert.equal(compiled.errors.length, 0);
  assert.equal(compiled.fields[0].flags, "m");
  assert.equal(compiled.fields[0].regex.source, "^report-(\\d+)$");
});

test("looksLikeDownload knows common file extensions", () => {
  assert.equal(RDO.looksLikeDownload("https://x.test/a/file.zip?x=1"), true);
  assert.equal(RDO.looksLikeDownload("https://x.test/a/page.html"), false);
  assert.equal(RDO.looksLikeDownload("https://x.test/a/"), false);
});
