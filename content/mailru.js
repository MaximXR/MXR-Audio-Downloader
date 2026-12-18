(() => {
  "use strict";

  const extApi = globalThis.browser || globalThis.chrome;
  const { t, applyDom, initClient, getAssetUrl } = globalThis.YaMusicI18n;
  const {
    MAILRU_AJAX_HEADERS,
    extractPlaylistIdFromUrl,
    extractFileHashFromUrl,
    normalizeMailruUrl,
    extractCoverFromStyle,
    extractStreamUrlsFromText,
    buildPlaylistApiUrl,
    parsePlaylistResponse
  } = globalThis.YaMusicMailruApi;

  const { cleanText, formatTrackLabel, showBatchSummary, observeBodyMutations, scanElements, ToastNotifier, DownloadQueue } =
    globalThis.YaMusicDownloadQueue;

  const ROW_SELECTOR = ".song-item.song.songs-table[data-file]";
  const MUSIC_PATH_RE = /^\/(?:music|mail\/[^/]+\/music)(?:\/|$)/;
  const MAX_TRACK_CACHE = 800;
  const MAX_HYDRATED_URLS = 50;

  const streamUrlCache = new Map();
  const trackMetaCache = new Map();
  const hydratedUrls = new Set();
  let lastSeenHref = "";

  function putCapped(collection, key, val, limit = MAX_TRACK_CACHE) {
    if (!key) return;
    if (collection.size >= limit && !collection.has(key)) collection.delete(collection.keys().next().value);
    if (collection instanceof Set) collection.add(key);
    else collection.set(key, val);
  }

  function isMusicContext() {
    return (
      MUSIC_PATH_RE.test(location.pathname) ||
      Boolean(document.querySelector(".b-music__songs, .b-music__song--header, .l-music__player"))
    );
  }

  function scanScriptsForStreamUrls() {
    for (const script of document.querySelectorAll("script")) {
      const txt = script.textContent;
      if (!txt || !txt.includes("moosic.my.mail.ru")) continue;
      for (const [hash, url] of extractStreamUrlsFromText(txt)) {
        putCapped(streamUrlCache, hash, url);
      }
    }
  }

  async function fetchAllPlaylistTracks(playlistId) {
    if (!playlistId) return null;
    const allTracks = [];
    let collectionTitle = "";
    let collectionCover = "";
    let offset = 0;

    for (let page = 0; page < 50; page++) {
      const res = await fetch(buildPlaylistApiUrl(playlistId, offset, 100), {
        headers: MAILRU_AJAX_HEADERS,
        credentials: "include"
      }).catch(() => null);
      if (!res || !res.ok) return null;

      const json = await res.json().catch(() => null);
      const parsed = parsePlaylistResponse(json);
      if (!parsed) return null;

      if (!collectionTitle && parsed.collectionTitle) collectionTitle = parsed.collectionTitle;
      if (!collectionCover && parsed.collectionCover) collectionCover = parsed.collectionCover;

      for (const track of parsed.tracks) {
        if (track.fileHash && track.streamUrl) putCapped(streamUrlCache, track.fileHash, track.streamUrl);
        if (track.fileHash) putCapped(trackMetaCache, track.fileHash, track);
        allTracks.push(track);
      }

      if (parsed.nextOffset >= parsed.total || parsed.nextOffset <= offset || parsed.tracks.length === 0) {
        break;
      }
      offset = parsed.nextOffset;
    }

    return { collectionTitle, collectionCover, tracks: allTracks };
  }

  async function hydrateCurrentPageMetadata() {
    const href = location.href;
    if (hydratedUrls.has(href)) return;
    putCapped(hydratedUrls, href, null, MAX_HYDRATED_URLS);

    scanScriptsForStreamUrls();

    const playlistId = extractPlaylistIdFromUrl(href);
    if (playlistId) {
      await fetchAllPlaylistTracks(playlistId);
      return;
    }

    const songHash = extractFileHashFromUrl(href);
    if (songHash && !streamUrlCache.has(songHash)) {
      const html = await fetch(href, { credentials: "include" })
        .then((r) => (r.ok ? r.text() : ""))
        .catch(() => "");
      if (html) {
        for (const [hash, url] of extractStreamUrlsFromText(html)) putCapped(streamUrlCache, hash, url);
      }
    }
  }

  function buildSaveIconMaskStyle(el) {
    const iconUrl = getAssetUrl("images/save_icon.svg", extApi);
    if (!iconUrl) return false;
    el.style.webkitMaskImage = `url('${iconUrl}')`;
    el.style.maskImage = `url('${iconUrl}')`;
    return true;
  }

  function readInlineSongData(row) {
    const raw = row?.querySelector("script.data-song")?.textContent;
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  class MailruExtractor {
    static fromRow(row) {
      const fileHash = extractFileHashFromUrl(row?.getAttribute("data-file"));
      if (!fileHash) return null;

      const inlineData = readInlineSongData(row);
      const cached = trackMetaCache.get(fileHash);
      const inMainPlaylist = Boolean(row.closest(".b-music__section__content__playlist-songs"));
      const playlistId = inMainPlaylist
        ? extractPlaylistIdFromUrl(location.href)
        : String(inlineData?.playlistId || "");
      const playlistTitle = inMainPlaylist
        ? cleanText(document.querySelector(".b-music__playlist-header h1.t-music__h2"))
        : "";

      const title =
        cleanText(row.querySelector('.songs-table__row__col__title--name, [itemprop="name"]')) ||
        String(inlineData?.name || "").trim() ||
        cached?.title ||
        "";
      const artist =
        cleanText(row.querySelector('.songs-table__row__col__title--author, [itemprop="byArtist"]')) ||
        String(inlineData?.author || "").trim() ||
        cached?.artist ||
        "";
      const rowCover = extractCoverFromStyle(
        row.querySelector(".songs-table__row__col__cover")?.style?.backgroundImage
      );
      const headerCover = inMainPlaylist
        ? extractCoverFromStyle(document.querySelector(".b-music__playlist-header__cover")?.style?.backgroundImage)
        : "";
      const inlineUrl = inlineData?.url ? normalizeMailruUrl(inlineData.url) : "";

      return {
        provider: "mailru",
        trackId: fileHash,
        fileHash,
        playlistId,
        streamUrl: streamUrlCache.get(fileHash) || inlineUrl || cached?.streamUrl || "",
        title,
        artist,
        album: cached?.album || playlistTitle || "",
        collectionTitle: playlistTitle || cached?.collectionTitle || "",
        position: cached?.position || "",
        year: "",
        label: "",
        coverUrl: rowCover || cached?.coverUrl || inlineData?.albumCoverURL || headerCover || "",
        isRestricted:
          row.classList.contains("is-restricted") ||
          row.dataset.restricted === "1" ||
          Boolean(cached?.isRestricted)
      };
    }

    static fromSongHeader(headerEl) {
      const fileHash = extractFileHashFromUrl(headerEl?.getAttribute("data-file") || location.href);
      if (!fileHash) return null;

      const cached = trackMetaCache.get(fileHash);
      const title = cleanText(headerEl.querySelector('h1.t-music__h2, [itemprop="name"]')) || cached?.title || "";
      const artist =
        cleanText(headerEl.querySelector('.b-music__song--header__owner__name, [itemprop="byArtist"]')) ||
        cached?.artist ||
        "";
      const coverUrl =
        extractCoverFromStyle(headerEl.querySelector(".b-music__songs--tile__item__cover")?.style?.backgroundImage) ||
        cached?.coverUrl ||
        "";

      return {
        provider: "mailru",
        trackId: fileHash,
        fileHash,
        playlistId: "",
        streamUrl: streamUrlCache.get(fileHash) || cached?.streamUrl || "",
        title,
        artist,
        album: cached?.album || "",
        position: "",
        year: "",
        label: "",
        coverUrl,
        isRestricted: Boolean(cached?.isRestricted)
      };
    }

    static fromPlayerBar(playerEl) {
      const titleLink = playerEl.querySelector("a.l-music__player__song__name--initial");
      const activeRow = document.querySelector(".song-item.active[data-file], .song-item.playing[data-file]");
      const songHeader = document.querySelector(".b-music__song--header[data-file]");

      const fileHash =
        extractFileHashFromUrl(titleLink?.getAttribute("href")) ||
        extractFileHashFromUrl(activeRow?.getAttribute("data-file")) ||
        extractFileHashFromUrl(songHeader?.getAttribute("data-file"));

      if (!fileHash) return null;

      const cached = trackMetaCache.get(fileHash);
      const title = cleanText(titleLink) || cached?.title || "";
      const artist = cleanText(playerEl.querySelector("a.l-music__player__song__author")) || cached?.artist || "";
      const coverUrl =
        extractCoverFromStyle(playerEl.querySelector(".l-music__player__song__cover")?.style?.backgroundImage) ||
        cached?.coverUrl ||
        "";

      return {
        provider: "mailru",
        trackId: fileHash,
        fileHash,
        playlistId: extractPlaylistIdFromUrl(location.href),
        streamUrl: streamUrlCache.get(fileHash) || cached?.streamUrl || "",
        title,
        artist,
        album: cached?.album || "",
        position: "",
        year: "",
        label: "",
        coverUrl,
        isRestricted: Boolean(cached?.isRestricted)
      };
    }
  }

  class MailruUi {
    static createPillButton(extraClass, defaultTextKey, titleKey) {
      const iconUrl = getAssetUrl("images/save_icon.svg", extApi);
      if (!iconUrl) return null;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.classList.add("_yamusic_save_all", "_yamusic_mailru_pill", extraClass);
      btn.dataset.i18nTitle = titleKey;
      btn.title = t(titleKey);

      const icon = document.createElement("span");
      icon.classList.add("_yamusic_save_icon");
      icon.style.backgroundImage = `url('${iconUrl}')`;

      const label = document.createElement("span");
      label.classList.add("_yamusic_mailru_pill_label");
      label.dataset.i18n = defaultTextKey;
      label.textContent = t(defaultTextKey);

      btn.appendChild(icon);
      btn.appendChild(label);
      return { btn, label };
    }

    static attachRowButton(row, queue) {
      if (row.classList.contains("_yamusic_ready")) return;
      if (row.closest(".l-music__player")) return;
      if (row.querySelector("._yamusic_mailru_row_btn")) {
        row.classList.add("_yamusic_ready");
        return;
      }

      const timeCol = row.querySelector(".songs-table__row__col--time");
      const iconsCol = row.querySelector(".songs-table__row__col--icons");
      const rowContainer = timeCol?.parentElement || iconsCol?.parentElement || row.querySelector(".songs-table__row");
      if (!rowContainer) return;

      const col = document.createElement("div");
      col.classList.add("songs-table__row__col", "_yamusic_mailru_dl_col");

      const btn = document.createElement("div");
      btn.setAttribute("role", "button");
      btn.tabIndex = 0;
      btn.classList.add("_yamusic_save_next", "_yamusic_mailru_row_btn");
      btn.dataset.i18nTitle = "btnDownloadMp3";
      btn.dataset.i18nAriaLabel = "btnDownloadMp3";
      btn.title = t("btnDownloadMp3");
      btn.setAttribute("aria-label", t("btnDownloadMp3"));
      if (!buildSaveIconMaskStyle(btn)) return;

      const triggerDownload = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (btn.classList.contains("_loading")) return;
        const meta = MailruExtractor.fromRow(row);
        if (meta) queue.enqueue(btn, meta);
      };

      btn.addEventListener("mousedown", (event) => event.stopPropagation());
      btn.addEventListener("click", triggerDownload);
      btn.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") triggerDownload(event);
      });

      col.appendChild(btn);
      if (timeCol && timeCol.parentElement === rowContainer) {
        rowContainer.insertBefore(col, timeCol);
      } else {
        rowContainer.appendChild(col);
      }
      row.classList.add("_yamusic_ready");
    }

    static attachSongHeaderButton(headerEl, queue) {
      const controls = headerEl.querySelector(".b-music__song--header__controls");
      if (!controls || controls.querySelector("._yamusic_mailru_song_btn")) return;

      const pill = MailruUi.createPillButton("_yamusic_mailru_song_btn", "btnDownloadMp3", "btnDownloadTrackTitle");
      if (!pill) return;
      const { btn } = pill;
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (btn.classList.contains("_loading")) return;
        const meta = MailruExtractor.fromSongHeader(headerEl);
        if (meta) queue.enqueue(btn, meta);
      });

      controls.appendChild(btn);
    }

    static attachPlaylistBatchButton(controlsEl, queue) {
      if (controlsEl.querySelector("._yamusic_mailru_all")) return;
      const playlistId = extractPlaylistIdFromUrl(location.href);
      if (!playlistId) return;

      const pill = MailruUi.createPillButton(
        "_yamusic_mailru_all",
        "btnDownloadAllShort",
        "btnDownloadPlaylistTitle"
      );
      if (!pill) return;
      const { btn, label } = pill;

      let running = false;
      let aborted = false;
      let resolveBatch = null;

      const setIdleState = (textKeyOrText, cls = "", isKey = false) => {
        running = false;
        btn.disabled = false;
        btn.classList.remove("_processing", "_can-abort", "_success");
        if (cls) btn.classList.add(cls);
        btn.dataset.i18nTitle = "btnDownloadPlaylistTitle";
        btn.title = t("btnDownloadPlaylistTitle");
        if (isKey) {
          label.dataset.i18n = textKeyOrText;
          label.textContent = t(textKeyOrText);
        } else {
          delete label.dataset.i18n;
          label.textContent = textKeyOrText;
        }
      };

      btn.addEventListener("click", async () => {
        if (running) {
          aborted = true;
          btn.disabled = true;
          delete label.dataset.i18n;
          label.textContent = t("btnStoppingLabel");
          queue.abortPending();
          resolveBatch?.();
          return;
        }

        aborted = false;
        running = true;
        btn.classList.add("_processing");
        delete label.dataset.i18n;
        label.textContent = t("btnLoadingPlaylistLabel");

        const data = await fetchAllPlaylistTracks(playlistId);
        if (aborted) {
          setIdleState("btnStoppedShort", "", true);
          return;
        }
        if (!data || data.tracks.length === 0) {
          setIdleState("btnNoTracksLabel", "", true);
          ToastNotifier.show({
            title: t("toastPlaylistEmptyTitle"),
            detail: t("toastPlaylistEmptyDetail"),
            variant: "error"
          });
          setTimeout(() => !running && setIdleState("btnDownloadAllShort", "", true), 2500);
          return;
        }

        const tracks = data.tracks;
        const total = tracks.length;
        let settled = 0;
        const failedEntries = [];

        btn.classList.add("_can-abort");
        btn.dataset.i18nTitle = "btnStopTitle";
        btn.title = t("btnStopTitle");
        label.textContent = t("btnMailruStopProgress", 0, total);

        await new Promise((resolve) => {
          resolveBatch = resolve;
          const finishIfDone = () => {
            if (aborted || settled >= total) resolve();
          };

          for (const track of tracks) {
            if (aborted) break;
            const rowBtn = document.querySelector(
              `.b-music__section__content__playlist-songs .song-item[data-file="${track.fileHash}"] ._yamusic_mailru_row_btn`
            );
            const activeBtn = rowBtn && !rowBtn.classList.contains("_loading") ? rowBtn : null;
            queue.enqueue(activeBtn, track, {
              onSettled: (res, meta) => {
                settled += 1;
                if (!res?.ok) {
                  failedEntries.push({ label: formatTrackLabel(meta) });
                }
                if (!aborted) {
                  label.textContent = t("btnMailruStopProgress", settled, total);
                }
                finishIfDone();
              }
            });
          }
          finishIfDone();
        });
        resolveBatch = null;

        if (aborted) {
          const okCount = Math.max(0, settled - failedEntries.length);
          ToastNotifier.show({
            title: t("toastStoppedSummary", okCount, total),
            variant: "warning"
          });
          setIdleState("btnStoppedShort", "", true);
          setTimeout(() => !running && setIdleState("btnDownloadAllShort", "", true), 2500);
          return;
        }

        const okCount = Math.max(0, total - failedEntries.length);
        setIdleState(t("btnDoneCountLabel", okCount, total), "_success");
        showBatchSummary(total, failedEntries);
      });

      controlsEl.appendChild(btn);
    }

    static syncPlayerButton(queue) {
      const player = document.querySelector(".l-music__player");
      const controls = player?.querySelector(".l-music__player__controls-song");
      if (!player || !controls) return;

      const meta = MailruExtractor.fromPlayerBar(player);
      const existing = controls.querySelector("._yamusic_mailru_player_btn");
      if (!meta) {
        existing?.remove();
        return;
      }

      if (existing) {
        if (existing.dataset.fileHash !== meta.fileHash) {
          existing.dataset.fileHash = meta.fileHash;
          existing.classList.remove("_loading");
        }
        return;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.classList.add(
        "l-music__player__controls-song__item",
        "_yamusic_save_next",
        "_yamusic_mailru_player_btn"
      );
      btn.dataset.i18nTitle = "btnPlayerDownloadMp3Title";
      btn.dataset.i18nAriaLabel = "btnPlayerDownloadTitle";
      btn.title = t("btnPlayerDownloadMp3Title");
      btn.setAttribute("aria-label", t("btnPlayerDownloadTitle"));
      btn.dataset.fileHash = meta.fileHash;
      if (!buildSaveIconMaskStyle(btn)) return;

      btn.addEventListener("mousedown", (event) => event.stopPropagation());
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (btn.classList.contains("_loading")) return;
        const freshMeta = MailruExtractor.fromPlayerBar(player);
        if (freshMeta) queue.enqueue(btn, freshMeta);
      });

      controls.appendChild(btn);
    }
  }

  class MailruApp {
    #queue = new DownloadQueue();
    #i18nInitialized = false;
    #playlistControlsEl = null;
    #songHeaderEl = null;

    #scan(roots = null) {
      if ((extApi && !extApi.runtime) || !isMusicContext()) return;
      if (!this.#i18nInitialized) {
        this.#i18nInitialized = true;
        initClient(() => applyDom(document));
      }

      if (location.href !== lastSeenHref) {
        lastSeenHref = location.href;
        hydrateCurrentPageMetadata();
      }

      scanElements(ROW_SELECTOR, (row) => MailruUi.attachRowButton(row, this.#queue), roots);

      if (!this.#playlistControlsEl?.isConnected) {
        this.#playlistControlsEl = document.querySelector(".b-music__playlist-header__controls");
      }
      if (this.#playlistControlsEl) MailruUi.attachPlaylistBatchButton(this.#playlistControlsEl, this.#queue);

      if (!this.#songHeaderEl?.isConnected) {
        this.#songHeaderEl = document.querySelector(".b-music__section.b-music__song--header.song[data-file]");
      }
      if (this.#songHeaderEl) MailruUi.attachSongHeaderButton(this.#songHeaderEl, this.#queue);

      MailruUi.syncPlayerButton(this.#queue);
    }

    launch() {
      const start = () => {
        if (extApi && !extApi.runtime) return;
        this.#scan();
        observeBodyMutations((roots) => this.#scan(roots));
        window.addEventListener("popstate", () => this.#scan());
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
      else start();
    }
  }

  new MailruApp().launch();
})();
