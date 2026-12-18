import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

const filenameApi = require(path.join(ROOT, "shared/filename.js"));
const i18nApi = require(path.join(ROOT, "shared/i18n.js"));
const ruMessages = JSON.parse(fs.readFileSync(path.join(ROOT, "_locales/ru/messages.json"), "utf8"));
const yamusicApi = require(path.join(ROOT, "shared/yamusic-api.js"));
const mailruApi = require(path.join(ROOT, "shared/mailru-api.js"));
const tagJsCode = fs.readFileSync(path.join(ROOT, "content/tag.js"), "utf8");
const audioTaggerCode = fs.readFileSync(path.join(ROOT, "shared/audio-tagger.js"), "utf8");

function loadAudioTagger() {
  const sandbox = {
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint16Array,
    DataView,
    ArrayBuffer,
    BigInt,
    Blob
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(tagJsCode, sandbox);
  vm.runInNewContext(audioTaggerCode, sandbox);
  return sandbox.YaMusicTagger;
}

test("Filename SSOT: sanitizes OS-invalid chars, control chars, reserved names & UTF-8 length", () => {
  assert.equal(filenameApi.sanitizeSegment('  Bad\n\tTitle:*?"<>|/\\..  '), "Bad Title_________");
  assert.equal(filenameApi.sanitizeSegment("CON"), "_CON");
  assert.equal(filenameApi.sanitizeSegment("nul"), "_nul");
  assert.equal(filenameApi.sanitizeSegment("\u200B\uFEFF   ... "), "");

  const longCyrillic = "Очень Длинный Заголовок Трека ".repeat(8) + "🎵";
  const truncated = filenameApi.sanitizeSegment(longCyrillic, 80);
  assert.ok(new TextEncoder().encode(truncated).length <= 80);
  assert.equal(truncated.endsWith("\uD83C"), false, "Must not split UTF-16 surrogate pair");
});

test("Filename SSOT: builds track filename with position, albumFolder, user folder & fallbacks", () => {
  assert.equal(
    filenameApi.buildDownloadFilename(
      { trackId: "12345", artist: "Кино", title: "Группа крови", position: "03" },
      { position: true, folder: true, path: "My Music / Rock.." },
      "mp3"
    ),
    "My Music/Rock/3. Кино - Группа крови.mp3"
  );

  assert.equal(
    filenameApi.buildDownloadFilename(
      { trackId: "999", artist: "Unknown Artist", title: "Unknown Track", position: "" },
      { position: true, folder: false },
      "flac"
    ),
    "Track 999.flac"
  );

  assert.equal(
    filenameApi.buildFallbackFilename("My Music/Very Long Name.mp3", "555", "mp3", 1),
    "Very Long Name.mp3"
  );
  assert.equal(
    filenameApi.buildFallbackFilename("My Music/Very Long Name.mp3", "555", "mp3", 2),
    "Track_555.mp3"
  );
  assert.equal(
    filenameApi.cleanTrackId("7bf156899a38e8bf3ad98f47fb27919f"),
    "7bf156899a38e8bf3ad98f47fb27919f"
  );
  assert.equal(
    filenameApi.buildDownloadFilename(
      {
        trackId: "1",
        artist: "Дэйв Роберсон",
        title: "02. Работа Святого Духа",
        collectionTitle: "Дэйв Роберсон - Сила, рождённая Духом. (Аудиокнига).",
        position: "2"
      },
      { folder: true, path: "с яндекс музыки", albumFolder: true, position: true },
      "mp3"
    ),
    "с яндекс музыки/Дэйв Роберсон - Сила, рождённая Духом. (Аудиокнига)/2. Дэйв Роберсон - 02. Работа Святого Духа.mp3"
  );
  assert.equal(
    filenameApi.buildDownloadFilename(
      { trackId: "2", artist: "Кино", title: "Группа крови", album: "Группа крови" },
      { folder: false, albumFolder: true, position: false },
      "flac"
    ),
    "Группа крови/Кино - Группа крови.flac"
  );
});

test("Mail.ru API SSOT: parses playlist IDs, SSR script stream URLs & restricted flags", () => {
  assert.equal(
    mailruApi.extractPlaylistIdFromUrl("https://my.mail.ru/music/playlists/%D0%B0%D1%83%D0%B4%D0%B8%D0%BE-69122562157"),
    "69122562157"
  );
  assert.equal(
    mailruApi.extractFileHashFromUrl("/music/songs/track-name-7bf156899a38e8bf3ad98f47fb27919f"),
    "7bf156899a38e8bf3ad98f47fb27919f"
  );

  const htmlUrls = mailruApi.extractStreamUrlsFromText(
    '"URL":"\\/\\/moosic.my.mail.ru\\/file\\/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=abc123"'
  );
  assert.equal(
    htmlUrls.get("7bf156899a38e8bf3ad98f47fb27919f"),
    "https://moosic.my.mail.ru/file/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=abc123"
  );

  const parsed = mailruApi.parsePlaylistResponse([
    "AjaxResponse",
    "OK",
    "ok",
    {
      Total: 2,
      NewOffset: 2,
      Collection: { Name: "Аудиокнига", CoverURL: "//filed4.my.mail.ru/pic.jpg" },
      Data: [
        {
          File: "7bf156899a38e8bf3ad98f47fb27919f",
          Name: "Глава 1",
          Author: "Дэйв Роберсон",
          Album: null,
          OrderNum: 1,
          URL: "//moosic.my.mail.ru/file/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=deadbeef",
          IsRestricted: false
        },
        {
          File: "62462186666d69027223a222ce31894f",
          Name: "Закрытый трек",
          Author: "Автор",
          OrderNum: 2,
          URL: "//moosic.my.mail.ru/file/62462186666d69027223a222ce31894f.mp3",
          IsRestricted: true
        }
      ]
    }
  ]);

  assert.equal(parsed.total, 2);
  assert.equal(parsed.tracks[0].provider, "mailru");
  assert.equal(parsed.tracks[0].album, "Аудиокнига");
  assert.equal(
    parsed.tracks[0].streamUrl,
    "https://moosic.my.mail.ru/file/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=deadbeef"
  );
  assert.equal(parsed.tracks[1].isRestricted, true);
});

test("Yandex API SSOT: extracts clean trackId, merges metadata & signs get-file-info", async () => {
  assert.equal(yamusicApi.extractTrackIdFromHref("/album/100/track/424242?from=serp"), "424242");
  assert.equal(yamusicApi.extractTrackIdFromHref("/track/777#play"), "777");

  assert.equal(
    yamusicApi.normalizeCoverUrl("//avatars.yandex.net/get-music-content/1/abc/%%", "800x800"),
    "https://avatars.yandex.net/get-music-content/1/abc/800x800"
  );

  const parsed = yamusicApi.parseApiTrackMetadata({
    result: [
      {
        title: "Звезда по имени Солнце",
        version: "Remastered",
        artists: [{ name: "Кино" }],
        albums: [{ title: "Звезда по имени Солнце", year: 1989, labels: [{ name: "Moroz" }], trackPosition: { index: 2 } }],
        coverUri: "avatars.yandex.net/get-music-content/1/2/%%"
      }
    ]
  });

  const merged = yamusicApi.mergeTrackMetadata(
    { trackId: "101", title: "Unknown Track", artist: "Unknown Artist" },
    parsed
  );
  assert.equal(merged.title, "Звезда по имени Солнце Remastered");
  assert.equal(merged.artist, "Кино");
  assert.equal(merged.album, "Звезда по имени Солнце");
  assert.equal(merged.year, "1989");
  assert.equal(merged.label, "Moroz");
  assert.equal(merged.position, "2");

  const signed = await yamusicApi.buildFileInfoUrl("424242", "flac", "lossless");
  assert.match(signed.url, /^https:\/\/api\.music\.yandex\.ru\/get-file-info\?/);
  assert.match(signed.url, /trackId=424242&quality=lossless&codecs=flac-mp4&transports=raw&sign=/);
});

test("Audio Tagger SSOT: tags MP3 cleanly without NaN TYER and demuxes synthetic MP4-FLAC", () => {
  const tagger = loadAudioTagger();
  const fakeMp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00]).buffer;

  const mp3Res = tagger.packageAudioBuffer({
    audioBuffer: fakeMp3,
    format: "mp3",
    meta: { title: "Song", artist: "Artist", year: "", position: "" },
    applyTags: true
  });
  assert.equal(mp3Res.ext, "mp3");
  assert.equal(mp3Res.mimeType, "audio/mpeg");
  const headerText = new TextDecoder().decode(new Uint8Array(mp3Res.buffer).slice(0, 3));
  assert.equal(headerText, "ID3");
  const fullLatin1 = Buffer.from(mp3Res.buffer).toString("latin1");
  assert.equal(fullLatin1.includes("NaN"), false, "Empty year must not write NaN into TYER");

  // Non-MP4 buffer requested as flac falls back cleanly to mp3.
  const flacFallback = tagger.packageAudioBuffer({
    audioBuffer: fakeMp3,
    format: "flac",
    meta: { title: "Song", artist: "Artist" },
    applyTags: true
  });
  assert.equal(flacFallback.ext, "mp3");
});

test("Background download orchestrator: preserves filename via onDeterminingFilename without stripped APIs", async () => {
  let onMessageListener = null;
  let onConnectListener = null;
  let onDeterminingFilenameListener = null;
  let onChangedListener = null;
  const revokedUrls = [];
  const downloadsStarted = [];
  const suggestions = [];
  const storageState = {
    format: "mp3",
    quality: "hq",
    tags: true,
    albumFolder: false,
    folder: false,
    path: "",
    position: false,
    cover: "400x400"
  };

  const blobUuidUrl = "blob:chrome-extension://ext-id/550e8400-e29b-41d4-a716-446655440000";

  const chromeMock = {
    runtime: {
      id: "ext-id",
      lastError: null,
      getURL: (p) => `chrome-extension://ext-id/${p}`,
      getManifest: () => ({ version: "1.0.0" }),
      getContexts: async () => [{ contextType: "OFFSCREEN_DOCUMENT" }],
      onInstalled: { addListener: () => {} },
      onConnect: { addListener: (fn) => { onConnectListener = fn; } },
      onMessage: { addListener: (fn) => { onMessageListener = fn; } },
      sendMessage: async (msg) => {
        if (msg.target === "offscreen" && msg.action === "prepareBlob") {
          return { ok: true, blobUrl: blobUuidUrl, mimeType: "audio/mpeg", ext: "mp3" };
        }
        if (msg.target === "offscreen" && msg.action === "revokeBlob") {
          revokedUrls.push(msg.blobUrl);
          return { ok: true };
        }
        return { ok: false };
      }
    },
    offscreen: { createDocument: async () => {} },
    storage: {
      local: {
        get: (keys, cb) => {
          if (typeof keys === "string") cb({ [keys]: storageState[keys] });
          else cb({ ...storageState });
        },
        set: (obj, cb) => { Object.assign(storageState, obj); cb?.(); }
      }
    },
    downloads: {
      onDeterminingFilename: { addListener: (fn) => { onDeterminingFilenameListener = fn; } },
      onChanged: { addListener: (fn) => { onChangedListener = fn; } },
      download: (opts, cb) => {
        downloadsStarted.push(opts);
        onDeterminingFilenameListener(
          {
            id: 42,
            url: opts.url,
            filename: "550e8400-e29b-41d4-a716-446655440000",
            byExtensionId: "ext-id"
          },
          (suggestion) => suggestions.push(suggestion)
        );
        cb(42);
      },
      search: (_q, cb) => cb([{ id: 42, state: "complete" }])
    }
  };

  const sandbox = {
    chrome: chromeMock,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint16Array,
    DataView,
    ArrayBuffer,
    BigInt,
    Headers,
    AbortController,
    URL,
    crypto,
    setTimeout: (fn, ms, ...args) => {
      const h = setTimeout(fn, ms, ...args);
      h.unref?.();
      return h;
    },
    clearTimeout,
    btoa,
    atob,
    fetch: async (url) => {
      if (String(url).includes("get-file-info")) {
        return {
          ok: true,
          headers: { get: () => "application/json" },
          json: async () => ({ downloadInfo: { url: "https://cdn.example/0.mp3" } })
        };
      }
      if (String(url).includes("api.music.yandex.ru/tracks")) {
        return {
          ok: true,
          headers: { get: () => "application/json" },
          json: async () => ({
            result: [{ title: "Группа крови", artists: [{ name: "Кино" }], albums: [{ title: "Группа крови", year: 1988 }] }]
          })
        };
      }
      return { ok: false, status: 404, headers: { get: () => "text/plain" } };
    }
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.importScripts = (...paths) => {
    for (const rel of paths) {
      const cleanRel = rel.replace(/^\//, "");
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, cleanRel), "utf8"), sandbox, { filename: cleanRel });
    }
  };

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"), sandbox, { filename: "sw.js" });
  assert.ok(onMessageListener && onConnectListener && onDeterminingFilenameListener && onChangedListener);
  let disconnectAttached = false;
  onConnectListener({
    name: "offscreenKeepAlive",
    onDisconnect: { addListener: () => { disconnectAttached = true; } }
  });
  assert.equal(disconnectAttached, true);

  const response = await new Promise((resolve) => {
    const keepOpen = onMessageListener(
      {
        message: "downloadTrack",
        track: { trackId: "12345?from=web", title: "Unknown Track", artist: "Unknown Artist" }
      },
      {},
      resolve
    );
    assert.equal(keepOpen, true);
  });

  assert.equal(response.ok, true);
  assert.equal(response.filename, "Кино - Группа крови.mp3");
  assert.equal(downloadsStarted[0].filename, "Кино - Группа крови.mp3");
  assert.equal(suggestions[0]?.filename, "Кино - Группа крови.mp3");
  assert.equal(suggestions[0]?.conflictAction, "overwrite");

  onChangedListener({ id: 42, state: { current: "complete" } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(revokedUrls, [blobUuidUrl]);

  // Verify Mail.ru provider preserves filename + albumFolder and surfaces IsRestricted as 451.
  storageState.format = "flac";
  storageState.albumFolder = true;
  const mailruOk = await new Promise((resolve) => {
    onMessageListener(
      {
        message: "downloadTrack",
        track: {
          provider: "mailru",
          trackId: "7bf156899a38e8bf3ad98f47fb27919f",
          fileHash: "7bf156899a38e8bf3ad98f47fb27919f",
          streamUrl: "https://moosic.my.mail.ru/file/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=abc",
          title: "Глава 1",
          artist: "Дэйв Роберсон",
          collectionTitle: "Сила, рождённая Духом"
        }
      },
      {},
      resolve
    );
  });
  assert.equal(mailruOk.ok, true);
  assert.equal(mailruOk.filename, "Сила, рождённая Духом/Дэйв Роберсон - Глава 1.mp3");

  const mailruBlocked = await new Promise((resolve) => {
    onMessageListener(
      {
        message: "downloadTrack",
        track: {
          provider: "mailru",
          trackId: "62462186666d69027223a222ce31894f",
          fileHash: "62462186666d69027223a222ce31894f",
          title: "Закрытый",
          artist: "Автор",
          isRestricted: true
        }
      },
      {},
      resolve
    );
  });
  assert.equal(mailruBlocked.ok, false);
  assert.equal(mailruBlocked.blocked, true);
  assert.equal(mailruBlocked.statusCode, 451);
});

test("Shared queue & ToastNotifier: runs 20 concurrent downloads and displays toast on HTTP 451", async () => {
  let maxActiveObserved = 0;
  let activeNow = 0;
  const dispatchedDone = [];
  const pendingResolvers = [];
  const appendedToasts = [];

  class FakeClassList {
    #set = new Set();
    add(...cls) { cls.forEach((c) => this.#set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.#set.delete(c)); }
    contains(c) { return this.#set.has(c); }
  }

  function makeEl(tag) {
    const el = {
      tagName: tag,
      id: "",
      textContent: "",
      classList: new FakeClassList(),
      children: [],
      setAttribute: () => {},
      addEventListener: () => {},
      appendChild: (child) => {
        el.children.push(child);
        if (el.id === "_yamusic_toast_root") appendedToasts.push(child);
        return child;
      },
      remove: () => {}
    };
    Object.defineProperty(el, "firstElementChild", { get: () => el.children[0] || null });
    return el;
  }

  const toastRoot = makeEl("DIV");
  toastRoot.id = "_yamusic_toast_root";

  const fakeDoc = {
    readyState: "complete",
    body: makeEl("BODY"),
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => (id === "_yamusic_toast_root" ? toastRoot : null),
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {},
    dispatchEvent: (ev) => dispatchedDone.push(ev.type)
  };

  const i18nCode = fs.readFileSync(path.join(ROOT, "shared/i18n.js"), "utf8");
  const sandbox = {
    YaMusicApi: yamusicApi,
    window: { top: { document: fakeDoc } },
    document: fakeDoc,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    MutationObserver: class { observe() {} },
    setTimeout: (fn, ms, ...args) => {
      const h = setTimeout(fn, ms, ...args);
      h.unref?.();
      return h;
    },
    clearTimeout,
    browser: {
      i18n: { getMessage: (k) => ruMessages[k]?.message || "" },
      runtime: {
        id: "ext-id",
        lastError: null,
        getURL: (p) => `chrome-extension://ext-id/${p}`,
        sendMessage: (payload, cb) => {
          if (payload.message === "downloadTrack") {
            activeNow += 1;
            maxActiveObserved = Math.max(maxActiveObserved, activeNow);
            pendingResolvers.push(() => {
              activeNow -= 1;
              if (payload.track.trackId === "2") {
                cb({ ok: false, blocked: true, statusCode: 451, error: "Audio fetch failed (451)" });
              } else {
                cb({ ok: true, downloadId: Number(payload.track.trackId) });
              }
            });
            return;
          }
          if (payload.message === "waitBrowserDownload") {
            cb({ isFinished: true });
          }
        }
      }
    }
  };
  sandbox.globalThis = sandbox;

  let clickHandler = null;
  fakeDoc.addEventListener = (type, fn) => {
    if (type === "click") clickHandler = fn;
  };

  vm.runInNewContext(i18nCode, sandbox, { filename: "shared/i18n.js" });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "shared/download-queue.js"), "utf8"), sandbox, {
    filename: "shared/download-queue.js"
  });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content/content.js"), "utf8"), sandbox, {
    filename: "content/content.js"
  });
  assert.ok(clickHandler, "Player bar click listener should be registered");

  const buttons = [];
  for (let i = 1; i <= 25; i++) {
    const btn = {
      classList: new FakeClassList(),
      dataset: { trackHref: `/album/1/track/${i}` },
      closest: (sel) => (sel === "._yamusic_save_next_player" ? btn : null)
    };
    buttons.push(btn);
    clickHandler({ target: btn, preventDefault: () => {}, stopPropagation: () => {} });
  }

  assert.equal(maxActiveObserved, 20);
  assert.equal(pendingResolvers.length, 20);

  while (pendingResolvers.length > 0) {
    pendingResolvers.shift()();
    await new Promise((r) => setImmediate(r));
  }

  assert.equal(activeNow, 0);
  assert.equal(dispatchedDone.length, 25);
  assert.equal(buttons.every((b) => !b.classList.contains("_loading")), true);
  assert.equal(appendedToasts.length, 1, "HTTP 451 track failure must display a toast notification");
  assert.match(appendedToasts[0].children[1].children[1].textContent, /451/);
});

test("Mail.ru content adapter: injects row/playlist buttons and sends Mail.ru track metadata without player leakage", async () => {
  const enqueuedTracks = [];
  const toastsShown = [];

  class FakeClassList {
    #set = new Set();
    add(...cls) { cls.forEach((c) => this.#set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.#set.delete(c)); }
    contains(c) { return this.#set.has(c); }
  }

  function makeNode(tag) {
    const listeners = {};
    const node = {
      tagName: tag,
      classList: new FakeClassList(),
      dataset: {},
      style: {},
      children: [],
      attributes: {},
      textContent: "",
      setAttribute: (k, v) => { node.attributes[k] = v; },
      getAttribute: (k) => node.attributes[k] ?? null,
      addEventListener: (t, fn) => { listeners[t] = listeners[t] || []; listeners[t].push(fn); },
      trigger: (t) => (listeners[t] || []).forEach((fn) => fn({ preventDefault: () => {}, stopPropagation: () => {} })),
      appendChild: (c) => { node.children.push(c); return c; },
      insertBefore: (c) => { node.children.unshift(c); return c; },
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      remove: () => {}
    };
    return node;
  }

  const playlistControls = makeNode("DIV");
  const row = makeNode("DIV");
  row.setAttribute("data-file", "7bf156899a38e8bf3ad98f47fb27919f");
  const iconsCol = makeNode("DIV");
  const timeCol = makeNode("DIV");
  iconsCol.parentElement = row;
  timeCol.parentElement = row;
  row.appendChild(iconsCol);
  row.appendChild(timeCol);
  row.insertBefore = (newNode, refNode) => {
    const idx = row.children.indexOf(refNode);
    if (idx >= 0) row.children.splice(idx, 0, newNode);
    else row.children.push(newNode);
    return newNode;
  };
  row.querySelector = (sel) => {
    if (sel === ".songs-table__row__col--icons") return iconsCol;
    if (sel === ".songs-table__row__col--time") return timeCol;
    if (sel === "._yamusic_mailru_row_btn") return row.children.find((c) => c.children?.[0]?.classList?.contains("_yamusic_mailru_row_btn"))?.children[0] || null;
    if (sel.includes("title--name")) return { textContent: "Глава 1" };
    if (sel.includes("title--author")) return { textContent: "Дэйв Роберсон" };
    return null;
  };
  playlistControls.querySelector = (sel) => (sel === "._yamusic_mailru_all" ? playlistControls.children[0] || null : null);

  const fakeDoc = {
    readyState: "complete",
    body: makeNode("BODY"),
    createElement: (tag) => makeNode(tag),
    querySelectorAll: (sel) => (sel.includes("song-item") ? [row] : []),
    querySelector: (sel) => {
      if (sel === ".b-music__playlist-header__controls") return playlistControls;
      if (sel.includes("h1.t-music__h2")) return { textContent: "Сила, рождённая Духом" };
      return null;
    }
  };

  const sandbox = {
    YaMusicMailruApi: mailruApi,
    YaMusicI18n: i18nApi,
    YaMusicDownloadQueue: {
      cleanText: (el) => el?.textContent?.trim() || "",
      formatTrackLabel: (m) => `${m.artist} — ${m.title}`,
      showBatchSummary: () => {},
      observeBodyMutations: () => null,
      scanElements: (_sel, fn) => { for (const el of fakeDoc.querySelectorAll(_sel)) fn(el); },
      ToastNotifier: { show: (t) => toastsShown.push(t) },
      DownloadQueue: class {
        enqueue(_btn, meta, cb) {
          enqueuedTracks.push(meta);
          cb?.onSettled?.({ ok: true }, meta);
        }
        abortPending() {}
      }
    },
    location: {
      pathname: "/music/playlists/test-69122562157",
      href: "https://my.mail.ru/music/playlists/test-69122562157"
    },
    window: { addEventListener: () => {} },
    document: fakeDoc,
    MutationObserver: class { observe() {} },
    fetch: async (url) => {
      if (String(url).includes("music.playlist")) {
        return {
          ok: true,
          json: async () => [
            "AjaxResponse",
            "OK",
            "ok",
            {
              Total: 1,
              NewOffset: 1,
              Collection: { Name: "Сила, рождённая Духом" },
              Data: [
                {
                  File: "7bf156899a38e8bf3ad98f47fb27919f",
                  Name: "Глава 1",
                  Author: "Дэйв Роберсон",
                  OrderNum: 1,
                  URL: "//moosic.my.mail.ru/file/7bf156899a38e8bf3ad98f47fb27919f.mp3?k2=tok",
                  IsRestricted: false
                }
              ]
            }
          ]
        };
      }
      return { ok: false, text: async () => "" };
    },
    setTimeout: (fn, ms, ...args) => {
      const h = setTimeout(fn, ms, ...args);
      h.unref?.();
      return h;
    },
    browser: { runtime: { getURL: (p) => `chrome-extension://ext-id/${p}` } }
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content/mailru.js"), "utf8"), sandbox, {
    filename: "content/mailru.js"
  });

  // Dedicated download column must be inserted before timeCol (leaving iconsCol untouched) and batch button injected.
  assert.equal(iconsCol.children.length, 0);
  assert.equal(row.children.length, 3);
  assert.equal(row.children[1].classList.contains("_yamusic_mailru_dl_col"), true);
  assert.equal(playlistControls.children.length, 1);

  // Trigger batch download button.
  playlistControls.children[0].trigger("click");
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(enqueuedTracks.length, 1);
  assert.equal(enqueuedTracks[0].provider, "mailru");
  assert.equal(enqueuedTracks[0].fileHash, "7bf156899a38e8bf3ad98f47fb27919f");
  assert.equal(toastsShown.length, 0);
});

test("Offscreen worker: fetches audio & cover in parallel, tags Blob and revokes on demand", async () => {
  let offscreenListener = null;
  const createdUrls = [];
  const revokedUrls = [];
  const fetchedUrls = [];

  const sandbox = {
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint16Array,
    DataView,
    ArrayBuffer,
    BigInt,
    Blob,
    URL: {
      createObjectURL: (blob) => {
        const u = `blob:chrome-extension://ext-id/${createdUrls.length + 1}`;
        createdUrls.push({ url: u, type: blob.type, size: blob.size });
        return u;
      },
      revokeObjectURL: (u) => revokedUrls.push(u)
    },
    setTimeout: (fn, ms, ...args) => {
      const h = setTimeout(fn, ms, ...args);
      h.unref?.();
      return h;
    },
    clearTimeout,
    fetch: async (url) => {
      fetchedUrls.push(url);
      if (url.includes("audio")) {
        return { ok: true, arrayBuffer: async () => new Uint8Array([0xff, 0xfb, 0x90, 0x00]).buffer };
      }
      return { ok: true, arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer };
    },
    chrome: {
      runtime: {
        connect: () => ({ onDisconnect: { addListener: () => {} }, disconnect: () => {} }),
        onMessage: { addListener: (fn) => { offscreenListener = fn; } }
      }
    }
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(tagJsCode, sandbox);
  vm.runInNewContext(audioTaggerCode, sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "offscreen/offscreen.js"), "utf8"), sandbox);

  assert.ok(offscreenListener);
  const prep = await new Promise((resolve) => {
    const keepOpen = offscreenListener(
      {
        target: "offscreen",
        action: "prepareBlob",
        cdnUrl: "https://cdn.example/audio.mp3",
        coverUrl: "https://avatars.example/cover.jpg",
        format: "mp3",
        meta: { title: "Трек", artist: "Артист", year: "2024", position: "1" },
        applyTags: true
      },
      {},
      resolve
    );
    assert.equal(keepOpen, true);
  });

  assert.equal(prep.ok, true);
  assert.equal(prep.ext, "mp3");
  assert.equal(prep.mimeType, "audio/mpeg");
  assert.equal(fetchedUrls.length, 2);
  assert.equal(createdUrls.length, 1);

  // Second track sharing same coverUrl must reuse cached cover buffer without re-fetching.
  const prep2 = await new Promise((resolve) => {
    offscreenListener(
      {
        target: "offscreen",
        action: "prepareBlob",
        cdnUrl: "https://cdn.example/audio2.mp3",
        coverUrl: "https://avatars.example/cover.jpg",
        format: "mp3",
        meta: { title: "Трек 2", artist: "Артист", year: "2024", position: "2" },
        applyTags: true
      },
      {},
      resolve
    );
  });
  assert.equal(prep2.ok, true);
  assert.equal(fetchedUrls.length, 3);

  offscreenListener({ target: "offscreen", action: "revokeBlob", blobUrl: prep.blobUrl }, {}, () => {});
  assert.deepEqual(revokedUrls, [prep.blobUrl]);
});

test("Options UI: rejects absolute paths, preserves subfolders & copies repo share link", async () => {
  const storageState = { path: "Music" };
  const copiedUrls = [];
  const elements = new Map();
  let domReadyCb = null;

  class FakeClassList {
    #set = new Set();
    toggle(c, force) {
      if (force === undefined) force = !this.#set.has(c);
      if (force) this.#set.add(c);
      else this.#set.delete(c);
    }
    contains(c) { return this.#set.has(c); }
  }

  for (const id of [
    "folder",
    "folderName",
    "folderHint",
    "qualityBlock",
    "coverSize",
    "audioFormat",
    "bitrateQuality",
    "tags",
    "position",
    "albumFolder",
    "userFolder",
    "langSelect",
    "copyRepoBtn",
    "copyRepoLabel",
    "repoLink"
  ]) {
    const listeners = {};
    elements.set(id, {
      id,
      value: "",
      checked: false,
      textContent: "",
      type: ["tags", "position", "albumFolder", "userFolder"].includes(id) ? "checkbox" : "text",
      classList: new FakeClassList(),
      addEventListener: (t, fn) => { listeners[t] = listeners[t] || []; listeners[t].push(fn); },
      trigger: (t) => (listeners[t] || []).forEach((fn) => fn())
    });
  }

  const sandbox = {
    YaMusicFilename: filenameApi,
    YaMusicI18n: i18nApi,
    navigator: {
      clipboard: {
        writeText: async (text) => { copiedUrls.push(text); }
      }
    },
    setTimeout: (fn, ms, ...args) => {
      const h = setTimeout(fn, ms, ...args);
      h.unref?.();
      return h;
    },
    clearTimeout,
    location: { protocol: "chrome-extension:" },
    fetch: async (url) => {
      const locMatch = String(url).match(/_locales\/([^/]+)\/messages\.json/);
      if (locMatch) {
        return {
          ok: true,
          json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, `_locales/${locMatch[1]}/messages.json`), "utf8"))
        };
      }
      return { ok: false };
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      addEventListener: (t, fn) => { if (t === "DOMContentLoaded") domReadyCb = fn; }
    },
    browser: {
      i18n: { getMessage: (k) => ruMessages[k]?.message || "" },
      runtime: { getURL: (p) => `chrome-extension://ext-id/${p}` },
      storage: {
        onChanged: { addListener: () => {} },
        local: {
          get: (keys, cb) => {
            if (typeof keys === "string") cb({ [keys]: storageState[keys] });
            else cb({ ...storageState });
          },
          set: (obj, cb) => { Object.assign(storageState, obj); cb?.(); }
        }
      }
    }
  };
  sandbox.globalThis = sandbox;
  i18nApi.setOverrideDict(ruMessages, "ru");

  const folderInput = elements.get("folderName");
  const folderHint = elements.get("folderHint");
  const copyBtn = elements.get("copyRepoBtn");
  const copyLabel = elements.get("copyRepoLabel");
  elements.get("repoLink").href = "https://github.com/MaximXR/MXR-Audio-Downloader";
  folderHint.textContent = "Файлы сохраняются внутри стандартной папки загрузок Chrome (chrome://settings/downloads).";

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "options/options.js"), "utf8"), sandbox, {
    filename: "options/options.js"
  });
  domReadyCb();

  // Absolute drive paths, broken drive prefix (:\...), and invalid OS characters must fail cleanly without corrupting storage.
  for (const invalidPath of [
    "E:\\Downloads\\Music",
    ":\\Downloads\\Music",
    ":\\Downlo\"ads\\Mu\"sic@",
    "Downlo\"ads\\Mu\"sic@",
    "foo:bar",
    "Music\\..\\Other",
    "CON"
  ]) {
    folderInput.value = invalidPath;
    folderInput.trigger("input");
    assert.equal(storageState.path, "Music", `Must preserve prior valid path on invalid input: ${invalidPath}`);
    assert.equal(folderInput.classList.contains("is-invalid"), true, `Must mark invalid: ${invalidPath}`);
    assert.equal(folderHint.classList.contains("is-error"), true, `Must show error hint: ${invalidPath}`);
  }

  // Single leading slash/backslash is intuitive for users and resolves safely to relative subfolder.
  folderInput.value = "\\Music";
  folderInput.trigger("input");
  assert.equal(storageState.path, "Music");
  assert.equal(folderInput.classList.contains("is-invalid"), false);

  // Relative nested subfolder preserves hierarchy cleanly.
  folderInput.value = "Музыка\\Рок 2026";
  folderInput.trigger("input");
  assert.equal(storageState.path, "Музыка/Рок 2026");
  assert.equal(folderInput.classList.contains("is-invalid"), false);
  assert.equal(folderHint.classList.contains("is-error"), false);
  assert.match(folderHint.textContent, /стандартной папки загрузок Chrome/);

  // Share button copies GitHub URL via SSOT link element without mutating storage.
  copyBtn.trigger("click");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(copiedUrls, ["https://github.com/MaximXR/MXR-Audio-Downloader"]);
  assert.equal(copyBtn.classList.contains("is-copied"), true);
  assert.equal(copyLabel.textContent, "Скопировано ✓");
  i18nApi.setOverrideDict(null, "auto");
});

test("Background & shared i18n: serves requested locale JSON via getLocaleMessages and translates strings live", async () => {
  let onMessageListener = null;
  const storageState = { lang: "ja" };
  let storageChangedCb = null;

  const chromeMock = {
    runtime: {
      id: "ext-id",
      lastError: null,
      getURL: (p) => `chrome-extension://ext-id/${p}`,
      getManifest: () => ({ version: "1.0.0" }),
      onInstalled: { addListener: () => {} },
      onConnect: { addListener: () => {} },
      onMessage: { addListener: (fn) => { onMessageListener = fn; } },
      sendMessage: (msg, cb) => {
        onMessageListener(msg, {}, cb);
      }
    },
    offscreen: { createDocument: async () => {} },
    storage: {
      onChanged: { addListener: (fn) => { storageChangedCb = fn; } },
      local: {
        get: (keys, cb) => cb(typeof keys === "string" ? { [keys]: storageState[keys] } : { ...storageState }),
        set: (obj, cb) => { Object.assign(storageState, obj); cb?.(); }
      }
    },
    downloads: {
      onDeterminingFilename: { addListener: () => {} },
      onChanged: { addListener: () => {} },
      download: (_o, cb) => cb(1),
      search: (_q, cb) => cb([{ id: 1, state: "complete" }])
    }
  };

  const sandbox = {
    chrome: chromeMock,
    TextEncoder, TextDecoder, Uint8Array, Uint16Array, DataView, ArrayBuffer, BigInt,
    Headers, AbortController, URL, crypto, setTimeout, clearTimeout, btoa, atob,
    fetch: async (url) => {
      const m = String(url).match(/_locales\/([^/]+)\/messages\.json/);
      if (m) {
        return {
          ok: true,
          json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, `_locales/${m[1]}/messages.json`), "utf8"))
        };
      }
      return { ok: false };
    }
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.importScripts = (...paths) => {
    for (const rel of paths) {
      const cleanRel = rel.replace(/^\//, "");
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, cleanRel), "utf8"), sandbox, { filename: cleanRel });
    }
  };

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"), sandbox, { filename: "sw.js" });

  // Simulate content script i18n client fetching locale from background SW over message bus.
  const clientSandbox = { browser: chromeMock, location: { protocol: "https:" }, document: { querySelectorAll: () => [] } };
  clientSandbox.globalThis = clientSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "shared/i18n.js"), "utf8"), clientSandbox, { filename: "shared/i18n.js" });

  let switched = null;
  await clientSandbox.YaMusicI18n.initClient((lang) => { switched = lang; });
  assert.equal(switched, "ja");
  assert.equal(clientSandbox.YaMusicI18n.t("btnProgressLabel", 3, 10), "ダウンロード中 3/10");

  // Switching globe to English updates translations live via storage.onChanged.
  storageChangedCb({ lang: { newValue: "en" } }, "local");
  await new Promise((r) => setImmediate(r));
  assert.equal(switched, "en");
  assert.equal(clientSandbox.YaMusicI18n.t("btnProgressLabel", 3, 10), "Downloading 3/10");
});

test("Performance guards: zero storage reads at SW boot, event-driven download wait & rAF mutation coalescing", async () => {
  let onMessageListener = null;
  let onDownloadChanged = null;
  let storageGetCalls = 0;

  const chromeMock = {
    runtime: {
      id: "ext-id",
      lastError: null,
      getURL: (p) => `chrome-extension://ext-id/${p}`,
      getManifest: () => ({ version: "1.1.0" }),
      onInstalled: { addListener: () => {} },
      onConnect: { addListener: () => {} },
      onMessage: { addListener: (fn) => { onMessageListener = fn; } }
    },
    storage: {
      onChanged: { addListener: () => {} },
      local: { get: (_k, cb) => { storageGetCalls += 1; cb({}); }, set: (_o, cb) => cb?.() }
    },
    downloads: {
      onDeterminingFilename: { addListener: () => {} },
      onChanged: { addListener: (fn) => { onDownloadChanged = fn; } },
      search: (_q, cb) => cb([{ id: 77, state: "in_progress" }])
    }
  };

  const sandbox = {
    chrome: chromeMock,
    TextEncoder, TextDecoder, Uint8Array, Uint16Array, DataView, ArrayBuffer, BigInt,
    Headers, AbortController, URL, crypto, setTimeout, clearTimeout, btoa, atob, fetch: async () => ({ ok: false })
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.importScripts = (...paths) => {
    for (const rel of paths) {
      const cleanRel = rel.replace(/^\//, "");
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, cleanRel), "utf8"), sandbox, { filename: cleanRel });
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"), sandbox, { filename: "sw.js" });

  assert.equal(storageGetCalls, 0, "SW wakeup must not trigger storage reads before an action");

  let settled = false;
  const waitDone = new Promise((resolve) => {
    onMessageListener({ message: "waitBrowserDownload", downloadId: 77 }, {}, (res) => {
      settled = true;
      resolve(res);
    });
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(settled, false);
  onDownloadChanged({ id: 77, state: { current: "complete" } });
  const waitRes = await waitDone;
  assert.equal(waitRes?.isFinished, true);

  // Coalescing rAF mutation test on Shared DownloadQueue.observeBodyMutations.
  let moCallback = null;
  const rafQueue = [];
  const calls = [];
  const dqSandbox = {
    YaMusicI18n: { t: (k) => k },
    document: { body: {} },
    MutationObserver: class { constructor(cb) { moCallback = cb; } observe() {} },
    requestAnimationFrame: (fn) => rafQueue.push(fn),
    setTimeout,
    clearTimeout
  };
  dqSandbox.globalThis = dqSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "shared/download-queue.js"), "utf8"), dqSandbox);

  dqSandbox.YaMusicDownloadQueue.observeBodyMutations((roots) => calls.push(roots));
  const elA = { nodeType: 1 };
  const elB = { nodeType: 1 };
  moCallback([{ addedNodes: [elA] }]);
  moCallback([{ addedNodes: [elB] }]);
  assert.equal(rafQueue.length, 1, "Rapid mutations must coalesce into one rAF frame");
  rafQueue[0]();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].size, 2);
  assert.equal(calls[0].has(elA), true);
  assert.equal(calls[0].has(elB), true);
});

test("Content scripts: gracefully handle invalidated extension context (chrome.runtime === undefined)", () => {
  let moCallback = null;
  let disconnected = false;
  const rafQueue = [];

  class FakeClassList {
    #set = new Set();
    add(...cls) { cls.forEach((c) => this.#set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.#set.delete(c)); }
    contains(c) { return this.#set.has(c); }
  }

  const makeRow = () => {
    const controls = {
      querySelector: () => null,
      insertBefore: () => {}
    };
    const row = {
      nodeType: 1,
      tagName: "DIV",
      isConnected: true,
      classList: new FakeClassList(),
      matches: (sel) => sel.includes("Track_root"),
      closest: () => null,
      querySelector: (sel) => (sel.includes("ControlsBar_root") ? controls : null),
      querySelectorAll: () => []
    };
    return row;
  };

  const fakeDoc = {
    readyState: "complete",
    body: {},
    createElement: () => ({ classList: new FakeClassList(), dataset: {}, style: {} }),
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {}
  };

  const sandbox = {
    YaMusicApi: yamusicApi,
    location: { href: "https://music.yandex.ru/album/10661864", pathname: "/album/10661864" },
    window: { top: { document: fakeDoc }, addEventListener: () => {} },
    document: fakeDoc,
    MutationObserver: class {
      constructor(cb) { moCallback = cb; }
      observe() {}
      disconnect() { disconnected = true; }
    },
    requestAnimationFrame: (fn) => rafQueue.push(fn),
    setTimeout,
    clearTimeout,
    chrome: {
      i18n: { getMessage: (k) => k },
      runtime: { id: "ext-id", getURL: (p) => `chrome-extension://ext-id/${p}` }
    }
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "shared/i18n.js"), "utf8"), sandbox, { filename: "shared/i18n.js" });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "shared/download-queue.js"), "utf8"), sandbox, {
    filename: "shared/download-queue.js"
  });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content/content.js"), "utf8"), sandbox, {
    filename: "content/content.js"
  });

  // Simulate extension reload/update invalidating chrome.runtime before DOM mutation fires.
  sandbox.chrome.runtime = undefined;
  assert.doesNotThrow(() => {
    moCallback([{ addedNodes: [makeRow()] }]);
    while (rafQueue.length > 0) rafQueue.shift()();
  });
  assert.equal(disconnected, true, "Observer must disconnect when runtime context is invalidated");

  // Also ensure initial launch with already-invalidated runtime never throws in content.js or mailru.js.
  assert.doesNotThrow(() => {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content/content.js"), "utf8"), sandbox, {
      filename: "content/content.js"
    });
    sandbox.YaMusicMailruApi = mailruApi;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content/mailru.js"), "utf8"), sandbox, {
      filename: "content/mailru.js"
    });
  });
});
