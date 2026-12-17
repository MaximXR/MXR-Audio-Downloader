(() => {
  "use strict";

  const { cleanTrackId, buildDownloadFilename, buildFallbackFilename } = globalThis.YaMusicFilename;
  const { YANDEX_HEADERS, normalizeCoverUrl, buildFileInfoUrl, parseApiTrackMetadata, mergeTrackMetadata } = globalThis.YaMusicApi;
  const {
    MAILRU_AJAX_HEADERS, extractFileHashFromUrl, normalizeMailruUrl,
    extractCoverFromStyle, buildPlaylistApiUrl, buildDirectStreamFallbackUrl, parsePlaylistResponse
  } = globalThis.YaMusicMailruApi;
  const { packageAudioBuffer } = globalThis.YaMusicTagger;
  const { VALID_LOCALES } = globalThis.YaMusicI18n;

  const OFFSCREEN_PATH = "offscreen/offscreen.html";
  const TRACK_META_TTL_MS = 15 * 60 * 1000;
  const MAX_TRACK_META_CACHE = 500;
  const PENDING_TTL_MS = 15 * 60 * 1000;
  const UUID_BASENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i;

  const STORAGE_DEFAULTS = {
    lang: "auto", format: "mp3", quality: "hq", tags: true,
    position: false, albumFolder: false, folder: false, path: "", cover: "400x400"
  };

  const promisify = (fn) => (...args) =>
    new Promise((resolve, reject) => {
      try {
        fn(...args, (result) => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(result);
        });
      } catch (err) {
        reject(err);
      }
    });

  const storage = {
    get: promisify(chrome.storage.local.get.bind(chrome.storage.local)),
    set: promisify(chrome.storage.local.set.bind(chrome.storage.local))
  };

  const nowMs = () => Date.now();

  let creatingOffscreenPromise = null;
  const pendingByUrl = new Map();
  const pendingById = new Map();
  const waitersById = new Map();
  const trackMetaCache = new Map();
  const localeCache = new Map();

  function resolveDownloadWaiters(downloadId) {
    const waiters = waitersById.get(downloadId);
    if (!waiters) return;
    waitersById.delete(downloadId);
    for (const done of waiters) done();
  }

  function sweepStalePending() {
    const cutoff = nowMs() - PENDING_TTL_MS;
    for (const [url, entry] of pendingByUrl.entries()) {
      if (entry.createdAt < cutoff) pendingByUrl.delete(url);
    }
  }

  async function revokeOffscreenBlob(blobUrl) {
    if (!blobUrl || !String(blobUrl).startsWith("blob:")) return;
    try {
      if (chrome.runtime.getContexts) {
        const ctx = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
        if (ctx.length === 0) return;
      }
      await chrome.runtime.sendMessage({ target: "offscreen", action: "revokeBlob", blobUrl });
    } catch {
      // Offscreen document already closed.
    }
  }

  // Register synchronously at top level so MV3 wakes reliably for filename & lifecycle events.
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const entry = pendingByUrl.get(item.url) || pendingById.get(item.id);
    if (entry?.filename) {
      suggest({ filename: entry.filename, conflictAction: entry.conflictAction || "overwrite" });
      return;
    }
    if (item.byExtensionId === chrome.runtime.id && item.filename && !UUID_BASENAME_RE.test(item.filename)) {
      suggest({ filename: item.filename, conflictAction: "overwrite" });
      return;
    }
    suggest();
  });

  chrome.downloads.onChanged.addListener((delta) => {
    const state = delta?.state?.current;
    if (state !== "complete" && state !== "interrupted") return;
    resolveDownloadWaiters(delta.id);
    const entry = pendingById.get(delta.id);
    if (!entry) return;
    pendingById.delete(delta.id);
    if (entry.blobUrl) {
      pendingByUrl.delete(entry.blobUrl);
      revokeOffscreenBlob(entry.blobUrl);
    }
  });

  async function waitForOffscreenReady(maxAttempts = 10) {
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const res = await chrome.runtime.sendMessage({ target: "offscreen", action: "ping" });
        if (res?.ok) return true;
      } catch {
        // Offscreen document may still be parsing scripts.
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    return false;
  }

  async function ensureOffscreenDocument() {
    if (!chrome.offscreen?.createDocument) return false;
    const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
    if (chrome.runtime.getContexts) {
      const existing = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
        documentUrls: [offscreenUrl]
      });
      if (existing.length > 0) return true;
    }
    if (!creatingOffscreenPromise) {
      creatingOffscreenPromise = chrome.offscreen
        .createDocument({
          url: OFFSCREEN_PATH,
          reasons: ["BLOBS"],
          justification: "Fetch audio streams, apply metadata tags, and create extension-origin Blob URLs with preserved filenames."
        })
        .catch((err) => {
          if (!String(err?.message || "").includes("Only a single offscreen")) {
            throw err;
          }
        })
        .then(() => waitForOffscreenReady())
        .finally(() => {
          creatingOffscreenPromise = null;
        });
    }
    return creatingOffscreenPromise;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(""));
  }

  async function fetchJsonDetailed(url, headers, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status || 0, data };
    } catch {
      return { ok: false, status: 0, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchJsonWithTimeout(url, headers, timeoutMs = 10000) {
    const res = await fetchJsonDetailed(url, headers, timeoutMs);
    return res.ok ? res.data : null;
  }

  async function fetchTrackMetadata(trackId, domMeta) {
    const cached = trackMetaCache.get(trackId);
    if (cached && cached.expiresAt > nowMs()) {
      return cached.meta;
    }

    const hasTitle = domMeta?.title && !/^unknown\s+track$/i.test(String(domMeta.title).trim());
    const hasArtist = domMeta?.artist && !/^unknown\s+artist$/i.test(String(domMeta.artist).trim());
    const needsTags = !domMeta?.album || !domMeta?.year || !domMeta?.coverUrl;
    if (hasTitle && hasArtist && !needsTags) {
      return null;
    }

    const timeoutMs = hasTitle && hasArtist ? 1500 : 4000;
    let parsed = null;

    const apiJson = await fetchJsonWithTimeout(
      `https://api.music.yandex.ru/tracks?track-ids=${encodeURIComponent(trackId)}`,
      YANDEX_HEADERS,
      timeoutMs
    );
    parsed = parseApiTrackMetadata(apiJson);

    if (!parsed && (!hasTitle || !hasArtist)) {
      const legacyJson = await fetchJsonWithTimeout(
        `https://music.yandex.ru/handlers/track.jsx?track=${encodeURIComponent(trackId)}&lang=ru`,
        { "X-Requested-With": "XMLHttpRequest" },
        timeoutMs
      );
      parsed = parseApiTrackMetadata(legacyJson);
    }

    if (parsed) {
      if (trackMetaCache.size >= MAX_TRACK_META_CACHE) trackMetaCache.delete(trackMetaCache.keys().next().value);
      trackMetaCache.set(trackId, { meta: parsed, expiresAt: nowMs() + TRACK_META_TTL_MS });
    }
    return parsed;
  }

  function startChromeDownload(url, filename) {
    const isBlob = String(url).startsWith("blob:");
    return new Promise((resolve) => {
      if (isBlob) {
        pendingByUrl.set(url, { filename, conflictAction: "overwrite", createdAt: nowMs() });
      }
      chrome.downloads.download({ url, filename, conflictAction: "overwrite" }, (downloadId) => {
        const errorMsg = chrome.runtime?.lastError?.message || "";
        if (!errorMsg && typeof downloadId === "number") {
          pendingById.set(downloadId, {
            filename,
            blobUrl: isBlob ? url : "",
            conflictAction: "overwrite"
          });
          resolve({ ok: true, downloadId, filename });
          return;
        }
        resolve({ ok: false, error: errorMsg || "Download failed" });
      });
    });
  }

  async function downloadWithFallback(url, filename, trackId, ext) {
    sweepStalePending();
    const candidates = [
      filename,
      buildFallbackFilename(filename, trackId, ext, 1),
      buildFallbackFilename(filename, trackId, ext, 2)
    ];
    const seen = new Set();

    for (const candidate of candidates) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      const res = await startChromeDownload(url, candidate);
      if (res.ok) return res;
      if (!/filename/i.test(res.error)) {
        pendingByUrl.delete(url);
        revokeOffscreenBlob(url);
        return res;
      }
    }

    pendingByUrl.delete(url);
    revokeOffscreenBlob(url);
    return { ok: false, error: "Unable to start download with valid filename" };
  }

  function safeDecodeUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
      return decodeURIComponent(rawUrl);
    } catch {
      return rawUrl;
    }
  }

  async function prepareAudioDataUrlFallback({ cdnUrl, coverUrl, format, meta, applyTags }) {
    const [audioRes, coverBuffer] = await Promise.all([
      fetch(cdnUrl),
      coverUrl
        ? fetch(coverUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
        : Promise.resolve(null)
    ]);
    if (!audioRes.ok) {
      const err = new Error(`Audio fetch failed (${audioRes.status})`);
      err.statusCode = audioRes.status;
      throw err;
    }
    const audioBuffer = await audioRes.arrayBuffer();

    const { buffer, mimeType, ext } = packageAudioBuffer({
      audioBuffer,
      coverBuffer,
      format,
      meta,
      applyTags
    });
    const base64 = arrayBufferToBase64(buffer);
    return { ok: true, url: `data:${mimeType};base64,${base64}`, ext };
  }

  async function findMailruPlaylistTrack(playlistId, fileHash) {
    if (!playlistId || !fileHash) return null;
    let offset = 0;
    for (let page = 0; page < 10; page++) {
      const json = await fetchJsonWithTimeout(buildPlaylistApiUrl(playlistId, offset, 100), MAILRU_AJAX_HEADERS, 8000);
      const parsed = parsePlaylistResponse(json);
      if (!parsed || parsed.tracks.length === 0) break;
      const match = parsed.tracks.find((t) => t.fileHash === fileHash);
      if (match) return match;
      if (parsed.nextOffset >= parsed.total || parsed.nextOffset <= offset) break;
      offset = parsed.nextOffset;
    }
    return null;
  }

  const PROVIDER_RESOLVERS = {
    yandex: async (domTrack, settings) => {
      const trackId = cleanTrackId(domTrack.trackId);
      if (!trackId) return { ok: false, error: "Invalid trackId" };

      const format = settings.format || "mp3";
      const quality = format === "flac" ? "lossless" : (settings.quality || "hq");
      const coverSize = settings.cover || "400x400";

      const fileInfoReq = await buildFileInfoUrl(trackId, format, quality);
      const [fileInfoRes, apiMeta] = await Promise.all([
        fetchJsonDetailed(fileInfoReq.url, YANDEX_HEADERS, 15000),
        fetchTrackMetadata(trackId, domTrack)
      ]);

      const rawCdnUrl = fileInfoRes.ok ? fileInfoRes.data?.downloadInfo?.url : null;
      if (!rawCdnUrl) {
        const statusCode = fileInfoRes.status || undefined;
        return {
          ok: false,
          statusCode,
          blocked: statusCode === 451 || statusCode === 403,
          errorKey: statusCode ? undefined : "errNoStreamUrl"
        };
      }

      const mergedMeta = mergeTrackMetadata({ ...domTrack, trackId }, apiMeta);
      const rawCoverUrl = normalizeCoverUrl(mergedMeta.coverUrl, coverSize);
      return {
        ok: true,
        trackId,
        format,
        cdnUrl: safeDecodeUrl(rawCdnUrl),
        coverUrl: safeDecodeUrl(rawCoverUrl),
        meta: mergedMeta
      };
    },

    mailru: async (domTrack) => {
      const fileHash = extractFileHashFromUrl(domTrack.fileHash || domTrack.trackId);
      const trackId = cleanTrackId(fileHash || domTrack.trackId);
      if (!trackId) return { ok: false, error: "Invalid Mail.ru trackId" };

      if (domTrack.isRestricted) {
        return {
          ok: false,
          blocked: true,
          statusCode: 451,
          reasonKey: "errBlockedReason"
        };
      }

      let resolved = domTrack;
      let streamUrl = normalizeMailruUrl(domTrack.streamUrl);
      if (!streamUrl && domTrack.playlistId && fileHash) {
        const apiTrack = await findMailruPlaylistTrack(domTrack.playlistId, fileHash);
        if (apiTrack) {
          if (apiTrack.isRestricted) {
            return {
              ok: false,
              blocked: true,
              statusCode: 451,
              reasonKey: "errBlockedReason"
            };
          }
          streamUrl = apiTrack.streamUrl;
          resolved = mergeTrackMetadata(domTrack, apiTrack);
        }
      }
      if (!streamUrl && fileHash) {
        streamUrl = buildDirectStreamFallbackUrl(fileHash);
      }
      if (!streamUrl) {
        return { ok: false, errorKey: "errNoMp3StreamUrl" };
      }

      const coverUrl = extractCoverFromStyle(resolved.coverUrl);
      const meta = {
        trackId,
        position: String(resolved.position || "").trim(),
        title: String(resolved.title || "").trim(),
        artist: String(resolved.artist || "").trim(),
        album: String(resolved.album || "").trim(),
        collectionTitle: String(resolved.collectionTitle || "").trim(),
        year: String(resolved.year || "").trim(),
        label: String(resolved.label || "").trim(),
        coverUrl
      };

      return {
        ok: true,
        trackId,
        format: "mp3",
        cdnUrl: streamUrl,
        coverUrl,
        meta
      };
    }
  };

  async function handleDownloadTrack(msg) {
    const domTrack = msg.track || {};
    const providerKey = PROVIDER_RESOLVERS[domTrack.provider] ? domTrack.provider : "yandex";
    const stored = await storage.get(Object.keys(STORAGE_DEFAULTS));
    const settings = { ...STORAGE_DEFAULTS };
    for (const [k, v] of Object.entries(stored || {})) if (v !== undefined) settings[k] = v;

    const resolved = await PROVIDER_RESOLVERS[providerKey](domTrack, settings);
    if (!resolved.ok) return resolved;

    const { trackId, format, cdnUrl, coverUrl, meta: mergedMeta } = resolved;
    const applyTags = settings.tags !== false;

    let prepared = null;
    if (await ensureOffscreenDocument().catch(() => false)) {
      try {
        const offRes = await chrome.runtime.sendMessage({
          target: "offscreen", action: "prepareBlob", cdnUrl, coverUrl, format, meta: mergedMeta, applyTags
        });
        if (!offRes?.ok || !offRes.blobUrl) {
          return {
            ok: false, error: offRes?.error || "Offscreen prepare failed",
            statusCode: offRes?.statusCode, blocked: Boolean(offRes?.blocked)
          };
        }
        prepared = { url: offRes.blobUrl, ext: offRes.ext || format };
      } catch {
        prepared = null;
      }
    }
    if (!prepared) {
      try {
        prepared = await prepareAudioDataUrlFallback({ cdnUrl, coverUrl, format, meta: mergedMeta, applyTags });
      } catch (err) {
        const statusCode = Number(err?.statusCode || 0);
        return {
          ok: false, error: err?.message || "Audio fetch failed",
          statusCode: statusCode || undefined, blocked: statusCode === 451 || statusCode === 403
        };
      }
    }

    const desiredFilename = buildDownloadFilename(mergedMeta, settings, prepared.ext);
    const dlResult = await downloadWithFallback(prepared.url, desiredFilename, trackId, prepared.ext);
    if (!dlResult.ok) return dlResult;

    return { ok: true, downloadId: dlResult.downloadId, filename: dlResult.filename };
  }

  const MESSAGE_HANDLERS = {
    downloadTrack: async (msg) => {
      try {
        return await handleDownloadTrack(msg);
      } catch (err) {
        return { ok: false, error: err?.message || "Download failed" };
      }
    },
    waitBrowserDownload: (msg) =>
      new Promise((resolve) => {
        const id = msg?.downloadId;
        if (typeof id !== "number") return resolve({ isFinished: true });
        let settled = false;
        let timer = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const set = waitersById.get(id);
          if (set) {
            set.delete(finish);
            if (set.size === 0) waitersById.delete(id);
          }
          resolve({ isFinished: true });
        };
        if (!waitersById.has(id)) waitersById.set(id, new Set());
        waitersById.get(id).add(finish);
        timer = setTimeout(finish, 120000);
        timer.unref?.();
        chrome.downloads.search({ id }, (items) => {
          void chrome.runtime?.lastError;
          const item = items?.[0];
          if (!item || item.state === "complete" || item.state === "interrupted") finish();
        });
      }),
    getLocaleMessages: async (msg) => {
      const lang = String(msg?.lang || "");
      if (!VALID_LOCALES.has(lang)) return { ok: false, error: "Unsupported locale" };
      if (localeCache.has(lang)) return { ok: true, dict: localeCache.get(lang) };
      try {
        const res = await fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`));
        if (!res.ok) return { ok: false, error: "Locale fetch failed" };
        const dict = await res.json();
        localeCache.set(lang, dict);
        return { ok: true, dict };
      } catch {
        return { ok: false, error: "Locale fetch failed" };
      }
    }
  };

  async function initStorageDefaults() {
    const current = await storage.get(Object.keys(STORAGE_DEFAULTS));
    const missing = {};
    for (const [key, val] of Object.entries(STORAGE_DEFAULTS)) {
      if (current?.[key] === undefined) missing[key] = val;
    }
    if (Object.keys(missing).length > 0) await storage.set(missing);
  }

  chrome.runtime.onConnect?.addListener((port) => {
    if (port.name === "offscreenKeepAlive") port.onDisconnect.addListener(() => void chrome.runtime?.lastError);
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target === "offscreen") return false;
    const handler = MESSAGE_HANDLERS[msg.message];
    if (!handler) return false;
    Promise.resolve(handler(msg, sender))
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Handler failed" }));
    return true;
  });

  chrome.runtime.onInstalled.addListener(() => { initStorageDefaults().catch(() => {}); });
})();
