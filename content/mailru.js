(() => {
  "use strict";

  const extApi = globalThis.browser || globalThis.chrome;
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

  const {
    cleanText,
    formatTrackLabel,
    showBatchSummary,
    ToastNotifier,
    DownloadQueue
  } = globalThis.YaMusicDownloadQueue;

  const ROW_SELECTOR = ".song-item.song.songs-table[data-file]";
  const MUSIC_PATH_RE = /^\/(?:music|mail\/[^/]+\/music)(?:\/|$)/;

  const streamUrlCache = new Map();
  const trackMetaCache = new Map();
  const hydratedUrls = new Set();
  let lastSeenHref = "";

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
        streamUrlCache.set(hash, url);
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
        if (track.fileHash && track.streamUrl) {
          streamUrlCache.set(track.fileHash, track.streamUrl);
        }
        if (track.fileHash) {
          trackMetaCache.set(track.fileHash, track);
        }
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
    hydratedUrls.add(href);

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
        for (const [hash, url] of extractStreamUrlsFromText(html)) {
          streamUrlCache.set(hash, url);
        }
      }
    }
  }

  function buildSaveIconMaskStyle(el) {
    const iconUrl = extApi.runtime.getURL("images/save_icon.svg");
    el.style.webkitMaskImage = `url('${iconUrl}')`;
    el.style.maskImage = `url('${iconUrl}')`;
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
    static createPillButton(extraClass, defaultText, title) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.classList.add("_yamusic_save_all", "_yamusic_mailru_pill", extraClass);
      btn.title = title;

      const icon = document.createElement("span");
      icon.classList.add("_yamusic_save_icon");
      icon.style.backgroundImage = `url('chrome-extension://${extApi.runtime.id}/images/save_icon.svg')`;

      const label = document.createElement("span");
      label.classList.add("_yamusic_mailru_pill_label");
      label.textContent = defaultText;

      btn.appendChild(icon);
      btn.appendChild(label);
      return { btn, label };
    }

    static attachRowButton(row, queue) {
      if (row.closest(".l-music__player")) return;
      if (row.querySelector("._yamusic_mailru_row_btn")) return;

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
      btn.title = "Скачать MP3";
      btn.setAttribute("aria-label", "Скачать MP3");
      buildSaveIconMaskStyle(btn);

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
    }

    static attachSongHeaderButton(headerEl, queue) {
      const controls = headerEl.querySelector(".b-music__song--header__controls");
      if (!controls || controls.querySelector("._yamusic_mailru_song_btn")) return;

      const { btn } = MailruUi.createPillButton("_yamusic_mailru_song_btn", "Скачать MP3", "Скачать трек");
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

      const { btn, label } = MailruUi.createPillButton(
        "_yamusic_mailru_all",
        "Скачать все",
        "Скачать все треки плейлиста"
      );

      let running = false;
      let aborted = false;
      let resolveBatch = null;

      const setIdleState = (text, cls = "") => {
        running = false;
        btn.disabled = false;
        btn.classList.remove("_processing", "_can-abort", "_success");
        if (cls) btn.classList.add(cls);
        btn.title = "Скачать все треки плейлиста";
        label.textContent = text;
      };

      btn.addEventListener("click", async () => {
        if (running) {
          aborted = true;
          btn.disabled = true;
          label.textContent = "Остановка...";
          queue.abortPending();
          resolveBatch?.();
          return;
        }

        aborted = false;
        running = true;
        btn.classList.add("_processing");
        label.textContent = "Загрузка списка...";

        const data = await fetchAllPlaylistTracks(playlistId);
        if (aborted) {
          setIdleState("Остановлено");
          return;
        }
        if (!data || data.tracks.length === 0) {
          setIdleState("Треки не найдены");
          ToastNotifier.show({
            title: "Плейлист пуст или недоступен",
            detail: "Не удалось получить список треков Mail.ru",
            variant: "error"
          });
          setTimeout(() => !running && setIdleState("Скачать все"), 2500);
          return;
        }

        const tracks = data.tracks;
        const total = tracks.length;
        let settled = 0;
        const failedEntries = [];

        btn.classList.add("_can-abort");
        btn.title = "Остановить скачивание";
        label.textContent = `⏹ Стоп · 0/${total}`;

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
                  label.textContent = `⏹ Стоп · ${settled}/${total}`;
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
            title: `Остановлено: скачано ${okCount} из ${total}`,
            variant: "warning"
          });
          setIdleState("Остановлено");
          setTimeout(() => !running && setIdleState("Скачать все"), 2500);
          return;
        }

        const okCount = Math.max(0, total - failedEntries.length);
        setIdleState(`Готово (${okCount}/${total})`, "_success");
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
      btn.title = "Скачать текущий трек (MP3)";
      btn.setAttribute("aria-label", "Скачать текущий трек");
      btn.dataset.fileHash = meta.fileHash;
      buildSaveIconMaskStyle(btn);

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

    #scan() {
      if (!isMusicContext()) return;

      if (location.href !== lastSeenHref) {
        lastSeenHref = location.href;
        hydrateCurrentPageMetadata();
      }

      for (const row of document.querySelectorAll(ROW_SELECTOR)) {
        MailruUi.attachRowButton(row, this.#queue);
      }

      const playlistControls = document.querySelector(".b-music__playlist-header__controls");
      if (playlistControls) {
        MailruUi.attachPlaylistBatchButton(playlistControls, this.#queue);
      }

      const songHeader = document.querySelector(".b-music__section.b-music__song--header.song[data-file]");
      if (songHeader) {
        MailruUi.attachSongHeaderButton(songHeader, this.#queue);
      }

      MailruUi.syncPlayerButton(this.#queue);
    }

    launch() {
      const start = () => {
        this.#scan();
        new MutationObserver(() => this.#scan()).observe(document.body, {
          childList: true,
          subtree: true
        });
        window.addEventListener("popstate", () => this.#scan());
      };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
      } else {
        start();
      }
    }
  }

  new MailruApp().launch();
})();
