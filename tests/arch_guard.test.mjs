import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

const LINE_BUDGETS = {
  "AGENTS.md": 140,
  "manifest.json": 100,
  "sw.js": 16,
  "background/bg.js": 560,
  "content/content.js": 540,
  "content/mailru.js": 580,
  "offscreen/offscreen.html": 16,
  "offscreen/offscreen.js": 145,
  "options/options.html": 95,
  "options/options.js": 95,
  "shared/filename.js": 170,
  "shared/i18n.js": 120,
  "shared/yamusic-api.js": 155,
  "shared/mailru-api.js": 145,
  "shared/download-queue.js": 325,
  "shared/audio-tagger.js": 550
};

// Dynamic variants (`_yamusic_toast--${variant}`) and host theme selector.
const CSS_ALLOWLIST = new Set([
  ".ym-dark-theme",
  "._yamusic_toast--warning",
  "._yamusic_toast--error",
  "._yamusic_toast--success"
]);

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function walkFiles(dirRel = ".") {
  const out = [];
  const full = path.join(ROOT, dirRel);
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "dist" || entry.name === "node_modules") continue;
    const rel = dirRel === "." ? entry.name : path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(rel));
    } else {
      out.push(rel.replace(/\\/g, "/"));
    }
  }
  return out;
}

function extractCssSelectors(cssText) {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = new Set();
  for (const match of withoutComments.matchAll(/([^{}]+)\{/g)) {
    const prelude = match[1].replace(/@[^{]+/g, "").trim();
    if (!prelude) continue;
    for (const token of prelude.matchAll(/([.#][a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
      selectors.add(token[1]);
    }
  }
  return [...selectors];
}

test("Arch-Guard 1: SSOT Routing & zero duplicate message handlers", () => {
  const bg = readText("background/bg.js");
  const queue = readText("shared/download-queue.js");
  const content = readText("content/content.js");
  const mailru = readText("content/mailru.js");

  const handlerBlock = bg.match(/const MESSAGE_HANDLERS = \{([\s\S]*?)\n  \};/);
  assert.ok(handlerBlock, "MESSAGE_HANDLERS table must exist in background/bg.js");

  const registered = [...handlerBlock[1].matchAll(/^\s{4}([a-zA-Z0-9_]+)\s*:/gm)].map((m) => m[1]);
  assert.equal(new Set(registered).size, registered.length, "Duplicate message handlers in MESSAGE_HANDLERS");

  const clientCorpus = [queue, content, mailru, readText("shared/i18n.js")].join("\n");
  const sentFromClients = [...clientCorpus.matchAll(/send(?:Runtime)?Message\(\{\s*message:\s*"([^"]+)"/g)].map((m) => m[1]);
  for (const msgName of sentFromClients) {
    assert.ok(registered.includes(msgName), `Client script sends unregistered message: ${msgName}`);
  }
});

test("Arch-Guard 2: Zero orphan CSS classes & IDs", () => {
  const contentCss = extractCssSelectors(readText("content/content.css"));
  const contentCorpus = [
    readText("content/content.js"),
    readText("content/mailru.js"),
    readText("shared/download-queue.js")
  ].join("\n");

  for (const sel of contentCss) {
    if (CSS_ALLOWLIST.has(sel)) continue;
    const raw = sel.slice(1);
    assert.ok(contentCorpus.includes(raw), `Orphan selector in content/content.css: ${sel}`);
  }

  const optionsCss = extractCssSelectors(readText("options/options.css"));
  const optionsCorpus = readText("options/options.html") + "\n" + readText("options/options.js");
  for (const sel of optionsCss) {
    const raw = sel.slice(1);
    assert.ok(optionsCorpus.includes(raw), `Orphan selector in options/options.css: ${sel}`);
  }
});

test("Arch-Guard 3: Module line budgets", () => {
  for (const [relPath, budget] of Object.entries(LINE_BUDGETS)) {
    const lines = readText(relPath).split(/\r?\n/).length;
    assert.ok(lines <= budget, `${relPath} has ${lines} lines (budget <= ${budget})`);
  }
});

test("Arch-Guard 4: Topology, minimal permissions, popup UX & zero trackers", () => {
  const content = readText("content/content.js");
  const mailru = readText("content/mailru.js");
  const queue = readText("shared/download-queue.js");
  const bg = readText("background/bg.js");
  const offscreen = readText("offscreen/offscreen.js");
  const optionsHtml = readText("options/options.html");
  const manifest = JSON.parse(readText("manifest.json"));

  for (const [name, src] of [["content.js", content], ["mailru.js", mailru], ["download-queue.js", queue]]) {
    assert.equal(src.includes("chrome.downloads"), false, `${name} must not call chrome.downloads`);
    assert.equal(src.includes("URL.createObjectURL"), false, `${name} must not create web-origin blob URLs`);
  }
  assert.ok(
    content.includes(":not(._yamusic_save_next_player)"),
    "Yandex batch selector must exclude player bar download button"
  );
  assert.ok(
    mailru.includes(".b-music__section__content__playlist-songs"),
    "Mail.ru batch UI must scope playlist buttons to playlist section"
  );
  assert.ok(bg.includes("chrome.downloads.onDeterminingFilename.addListener"), "bg.js must enforce filenames via onDeterminingFilename");
  assert.ok(bg.includes("chrome.runtime.onConnect"), "bg.js must accept offscreenKeepAlive ports");
  assert.ok(offscreen.includes("lastError"), "offscreen.js must read chrome.runtime.lastError on port disconnect");
  assert.ok(bg.includes("buildDownloadFilename"), "bg.js must use SSOT YaMusicFilename.buildDownloadFilename");
  assert.equal(/Math\.random\(\)\s*\)\s*\.\$\{/.test(bg), false, "bg.js must not generate random numeric filenames");
  assert.ok(
    readText("options/options.js").includes("parseSubfolderInput"),
    "options.js must delegate folder validation to SSOT YaMusicFilename.parseSubfolderInput"
  );
  assert.ok(offscreen.includes('msg.target !== "offscreen"'), "offscreen.js must isolate messages by target");

  assert.equal(manifest.action?.default_popup, "options/options.html", "Toolbar icon must open compact popup directly");
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("downloads"));
  assert.ok(manifest.permissions.includes("offscreen"));
  for (const forbiddenPerm of [
    "management",
    "tabs",
    "scripting",
    "alarms",
    "declarativeNetRequest",
    "declarativeNetRequestFeedback",
    "webNavigation",
    "webRequest",
    "unlimitedStorage",
    "notifications"
  ]) {
    assert.equal(manifest.permissions.includes(forbiddenPerm), false, `Forbidden permission: ${forbiddenPerm}`);
  }
  assert.equal((manifest.host_permissions || []).includes("<all_urls>"), false, "Must not request <all_urls>");

  const runtimeFiles = walkFiles(".").filter(
    (f) => /\.(js|html)$/.test(f) && !f.startsWith("content/tag.js")
  );
  for (const relPath of runtimeFiles) {
    const src = readText(relPath);
    assert.equal(
      /yandexmusic\.pro|configanalytics\.icu|rdtds\.net|uninstallSelf|openOptionsPage|setUninstallURL|chrome\.action\.onClicked/i.test(src),
      false,
      `Forbidden upstream link, tracker, or popup workaround in ${relPath}`
    );
  }
  assert.equal(optionsHtml.includes("support@"), false, "No third-party support emails in options.html");
});

test("Arch-Guard 5: Encoding (0 BOM), docs portability & JS syntax", () => {
  const allFiles = walkFiles(".");
  for (const relPath of allFiles) {
    const raw = fs.readFileSync(path.join(ROOT, relPath));
    assert.equal(
      raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf,
      false,
      `UTF-8 BOM detected in ${relPath}`
    );

    if (relPath.endsWith(".md")) {
      const md = raw.toString("utf8");
      const linkTargets = [...md.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
      for (const target of linkTargets) {
        assert.equal(/^file:\/\/|^[A-Za-z]:[\\/]/i.test(target), false, `Forbidden absolute link in ${relPath}: ${target}`);
      }
    }

    if (relPath.endsWith(".js") && !relPath.startsWith("content/tag.js")) {
      execFileSync(process.execPath, ["--check", path.join(ROOT, relPath)], { stdio: "pipe" });
    }
  }
});

test("Arch-Guard 6: Chrome _locales parity (11 languages) & zero dangling i18n keys", () => {
  const { VALID_LOCALES } = JSON.parse(
    JSON.stringify({ VALID_LOCALES: ["ru", "en", "zh_CN", "uk", "tr", "de", "es", "fr", "pt_BR", "ja", "pl"] })
  );
  const localesDir = path.join(ROOT, "_locales");
  const actualLocales = fs.readdirSync(localesDir).sort();
  assert.deepEqual(actualLocales, [...VALID_LOCALES].sort(), "_locales dirs must match supported Chrome locales");

  const enDict = JSON.parse(readText("_locales/en/messages.json"));
  const enKeys = Object.keys(enDict).sort();
  const extractPlaceholders = (str) => [...String(str).matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();

  for (const loc of actualLocales) {
    const dict = JSON.parse(readText(`_locales/${loc}/messages.json`));
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `Locale ${loc} key mismatch with en`);
    for (const key of enKeys) {
      assert.equal(typeof dict[key]?.message, "string", `${loc}.${key}.message must be a string`);
      assert.ok(dict[key].message.trim().length > 0, `${loc}.${key}.message must not be empty`);
      assert.deepEqual(
        extractPlaceholders(dict[key].message),
        extractPlaceholders(enDict[key].message),
        `Placeholder mismatch in ${loc}.${key}`
      );
    }
  }

  assert.ok(readText("build.bat").includes("_locales"), "build.bat must copy _locales into release archive");

  const manifestRaw = readText("manifest.json");
  for (const m of manifestRaw.matchAll(/__MSG_([a-zA-Z0-9_]+)__/g)) {
    assert.ok(enDict[m[1]], `Missing manifest i18n key: ${m[1]}`);
  }
  const html = readText("options/options.html");
  for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) {
    assert.ok(enDict[m[1]], `Missing options.html i18n key: ${m[1]}`);
  }
  for (const rel of ["options/options.js", "shared/download-queue.js", "content/content.js", "content/mailru.js", "background/bg.js"]) {
    const src = readText(rel);
    for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z0-9_]+)"|(?:errorKey|reasonKey|i18nTitle|i18nAriaLabel)\s*[:=]\s*"([a-zA-Z0-9_]+)"/g)) {
      const key = m[1] || m[2];
      assert.ok(enDict[key], `Missing i18n key '${key}' referenced in ${rel}`);
    }
  }
});
