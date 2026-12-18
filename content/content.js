(() => {
  "use strict";

  const extApi = globalThis.browser || globalThis.chrome;
  const { t, applyDom, initClient, getAssetUrl } = globalThis.YaMusicI18n;
  const { extractTrackIdFromHref } = globalThis.YaMusicApi;
  const { cleanText, joinTexts, formatTrackLabel, showBatchSummary, observeBodyMutations, scanElements, DownloadQueue } =
    globalThis.YaMusicDownloadQueue;

  let isBatchFrame = false;
  try { isBatchFrame = window.self !== window.top && window.frameElement?.id === "_yamusic_iframe"; } catch {}

  const TRACK_ROW_SELECTOR = '.d-track, .track, div[class*="Track_root"]';
  const BATCH_TRACK_BUTTON_SELECTOR =
    'div._yamusic_save_next:not(._yamusic_save_next_player):not([class*="TrackModal_root__"] div._yamusic_save_next):not([class*="PlayerBar"] div._yamusic_save_next)';
  const HEADER_CONTROLS_SELECTOR =
    'div[class*="PageHeaderPlaylist_mainControls__"], div[class*="CommonPageHeader_controls__"], div[class*="PageHeaderArtist_controls__"], div[class*="ArtistTracksPage_content__"], div[class*="ChartTracksPage_content__"]';

  let headerCache = { href: "", meta: null };

  function getPageHeaderMeta() {
    const href = location.href;
    if (headerCache.href === href && headerCache.meta?.collectionTitle) {
      return headerCache.meta;
    }
    const headerArtist = joinTexts(document.querySelectorAll("span[class*='PageHeaderAlbumMeta_artistLabel__']"));
    const album = joinTexts(document.querySelectorAll("span[class*='PageHeaderTitle_font_short__']"), " ");
    const pageHeading =
      cleanText(
        document.querySelector(
          '[class*="PageHeaderTitle_root"] h1, h1[class*="PageHeaderTitle"], [class*="PageHeaderBase_title"] h1'
        )
      ) || album;
    let collectionTitle = "";
    if (/\/album\//.test(location.pathname)) {
      collectionTitle =
        album && headerArtist && !album.toLowerCase().includes(headerArtist.toLowerCase())
          ? `${headerArtist} - ${album}`
          : album;
    } else if (/\/(?:playlists|artist)\/|\/chart(?:\/|$)/.test(location.pathname)) {
      collectionTitle = pageHeading;
    }
    const meta = {
      headerArtist,
      album,
      collectionTitle,
      year: cleanText(document.querySelector("div[class*='PageHeaderAlbumMeta_year_dot__']")),
      label: cleanText(document.querySelector('a[class*="CommonAlbumPage_labelLink__"] span')),
      headerCoverUrl: document.querySelector("img[class*='PageHeaderCover_coverImage__']")?.getAttribute("src") || ""
    };
    headerCache = { href, meta };
    return meta;
  }

  function appendVersion(title, version) {
    if (!title) return version || "";
    if (!version) return title;
    return title.toLowerCase().includes(version.toLowerCase()) ? title : `${title} ${version}`;
  }

  class TrackExtractor {
    static extractFromRow(rowEl) {
      if (!rowEl) return null;

      const linkHref =
        rowEl.querySelector("a[class*='Meta_albumLink__']")?.getAttribute("href") ||
        rowEl.querySelector("a[href*='/track/']")?.getAttribute("href") ||
        "";
      const trackId =
        extractTrackIdFromHref(linkHref) ||
        rowEl.getAttribute("data-track-id") ||
        rowEl.getAttribute("track-id") ||
        "";

      if (!trackId) return null;

      const position = cleanText(
        rowEl.querySelector("div[class*='PlayButtonWithPosition_root'], .d-track__index")
      );
      const baseTitle =
        cleanText(rowEl.querySelector("span[class*='Meta_title__'], .d-track__title")) ||
        cleanText(rowEl.querySelector("a[class*='Meta_albumLink__'], a[href*='/track/']"));
      const version = cleanText(rowEl.querySelector("span[class*='Meta_version__'], .d-track__version"));
      const title = appendVersion(baseTitle, version);

      const artistNodes = rowEl.querySelectorAll(
        "span[class*='Meta_artistCaption__'], .d-track__artists a, a[href*='/artist/']"
      );
      const { headerArtist, album, collectionTitle, year, label, headerCoverUrl } = getPageHeaderMeta();
      const artist = joinTexts(artistNodes) || headerArtist;

      const coverEl = rowEl.querySelector(
        "img[class*='PlayButtonWithCover_coverImage__'], img[class*='EntityCover_image__'], img.d-track__cover"
      );
      const coverUrl = coverEl?.getAttribute("src") || headerCoverUrl;

      return { trackId, position, title, artist, album, collectionTitle, year, label, coverUrl };
    }

    static extractFromPlayerBar(btnEl) {
      const trackId = extractTrackIdFromHref(btnEl?.dataset?.trackHref);
      if (!trackId) return null;

      const desc = document.querySelector(
        '[class*="PlayerBarDesktopWithBackgroundProgressBar_description__"], [class*="PlayerBar_description__"]'
      );
      const baseTitle = cleanText(desc?.querySelector('[class*="Meta_title__"], a[href*="/track/"]'));
      const version = cleanText(desc?.querySelector('[class*="Meta_version__"]'));
      const title = appendVersion(baseTitle, version);
      const artist = joinTexts(desc?.querySelectorAll('[class*="Meta_artistCaption__"], a[href*="/artist/"]'));
      const coverEl = document.querySelector(
        '[class*="PlayerBarDesktopWithBackgroundProgressBar_cover__"], [class*="PlayerBar_cover__"]'
      );

      return {
        trackId,
        position: "",
        title,
        artist,
        album: "",
        year: "",
        label: "",
        coverUrl: coverEl?.src || ""
      };
    }
  }

  class UiFactory {
    static createTrackButton(controlsEl) {
      if (controlsEl.querySelector("._yamusic_save_next")) return null;
      const iconUrl = getAssetUrl("images/save_icon.svg", extApi);
      if (!iconUrl) return null;
      const firstBtn = controlsEl.querySelector("button");
      const btn = document.createElement("div");
      btn.classList.add("_yamusic_save_next");
      btn.dataset.i18nTitle = "btnDownloadTitle";
      btn.title = t("btnDownloadTitle");
      btn.style.backgroundImage = `url('${iconUrl}')`;
      controlsEl.insertBefore(btn, firstBtn || null);
      return btn;
    }

    static bindTrackButton(btn, extractFn, queue) {
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        if (btn.classList.contains("_loading")) return;
        const meta = extractFn();
        if (meta) queue.enqueue(btn, meta);
      });
    }

    static createAllButton(containerEl) {
      if (containerEl.querySelector("._yamusic_save_all")) return null;
      const iconUrl = getAssetUrl("images/save_icon.svg", extApi);
      if (!iconUrl) return null;

      const playControl = document.querySelector(
        '[class*="CommonPageHeader_playControl"], [class*="PageHeaderArtist_playControl"]'
      );
      const trailerControl = document.querySelector(
        '[class*="PageHeaderPlaylist_trailerControl"], [class*="PageHeaderArtist_trailerControl"]'
      );
      const tracksPageContent = document.querySelector(
        '[class*="ArtistTracksPage_content__"], [class*="ChartTracksPage_content__"]'
      );
      if (!playControl && !tracksPageContent) return null;

      const btn = document.createElement("button");
      btn.classList.add("_yamusic_save_all");
      btn.type = "button";
      btn.dataset.i18nTitle = "btnDownloadAllTitle";
      btn.title = t("btnDownloadAllTitle");

      const isArtistHeader = containerEl.matches('[class*="PageHeaderArtist_controls__"]');
      if (playControl) {
        if (isArtistHeader) {
          containerEl.style.gridTemplateAreas = '"play download trailer like pinOrDonate menu"';
          playControl.style.gridArea = "play";
          btn.style.gridArea = "download";
          if (trailerControl) trailerControl.style.gridArea = "trailer";
          playControl.style.marginRight = "0";
          if (trailerControl) trailerControl.style.marginLeft = "0";
        } else {
          playControl.style.order = "1";
          btn.style.order = "2";
          if (trailerControl) {
            trailerControl.style.order = "3";
            trailerControl.style.marginLeft = "1px";
          }
          playControl.style.marginRight = "1px";
        }
      }

      const iconEl = document.createElement("span");
      iconEl.classList.add("_yamusic_save_icon");
      iconEl.style.backgroundImage = `url('${iconUrl}')`;

      const labelEl = document.createElement("span");
      labelEl.dataset.i18n = "btnDownloadLabel";
      labelEl.textContent = t("btnDownloadLabel");
      btn.appendChild(iconEl);
      btn.appendChild(labelEl);

      let aborted = false;
      let frameEl = null;
      let onFileDone = null;
      let onMouseEnter = null;
      let onMouseLeave = null;

      const cleanupListeners = () => {
        if (onFileDone) window.top.document.removeEventListener("_yamusic_file_done", onFileDone);
        if (onMouseEnter) btn.removeEventListener("mouseenter", onMouseEnter);
        if (onMouseLeave) btn.removeEventListener("mouseleave", onMouseLeave);
      };

      const resetLabelLater = () => {
        setTimeout(() => {
          if (!btn.classList.contains("_processing") && !btn.classList.contains("_can-abort")) {
            const pageContent = document.querySelector(
              '[class*="ArtistTracksPage_content__"], [class*="ChartTracksPage_content__"]'
            );
            const isHeaderless =
              !document.querySelector('[class*="CommonPageHeader_playControl"], [class*="PageHeaderArtist_playControl"]') &&
              pageContent;
            const key = isHeaderless ? "btnDownloadAllLabel" : "btnDownloadLabel";
            labelEl.dataset.i18n = key;
            labelEl.textContent = t(key);
          }
        }, 3000);
      };

      btn.addEventListener("click", async () => {
        if (btn.classList.contains("_can-abort")) {
          aborted = true;
          cleanupListeners();
          if (frameEl) {
            frameEl.remove();
            frameEl = null;
          }
          btn.classList.remove("_processing", "_can-abort");
          delete labelEl.dataset.i18n;
          labelEl.textContent = t("btnStoppedLabel");
          btn.dataset.i18nTitle = "btnDownloadAllTitle";
          btn.title = t("btnDownloadAllTitle");
          resetLabelLater();
          return;
        }

        if (btn.classList.contains("_processing") || btn.classList.contains("_success")) return;

        aborted = false;
        btn.classList.add("_processing");
        delete labelEl.dataset.i18n;

        const pageUrl = location.href;
        if (!/\/(?:playlists|album|artist)\/|\/chart(?:\/|$)/.test(pageUrl)) {
          labelEl.textContent = t("btnWrongPageLabel");
          btn.classList.remove("_processing");
          return;
        }

        labelEl.textContent = t("btnLoadingListLabel");
        document.getElementById("_yamusic_iframe")?.remove();

        const iframe = document.createElement("iframe");
        iframe.id = "_yamusic_iframe";
        frameEl = iframe;
        iframe.src = pageUrl;
        document.body.appendChild(iframe);

        await new Promise((resolve) => {
          iframe.onload = resolve;
          setTimeout(resolve, 7000);
        });
        if (aborted) return;

        const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
        const frameWin = iframe.contentWindow;
        if (!frameDoc || !frameWin) {
          labelEl.textContent = t("btnAccessErrorLabel");
          btn.classList.remove("_processing");
          iframe.remove();
          frameEl = null;
          return;
        }

        let prevCount = 0;
        let stableTicks = 0;
        while (stableTicks < 3) {
          if (aborted) return;
          const count = frameDoc.querySelectorAll(BATCH_TRACK_BUTTON_SELECTOR).length;
          if (count === prevCount && count > 0) stableTicks += 1;
          else {
            stableTicks = 0;
            prevCount = count;
          }
          await new Promise((r) => setTimeout(r, count > 0 ? 600 : 800));
        }

        const trackButtons = frameDoc.querySelectorAll(BATCH_TRACK_BUTTON_SELECTOR);
        if (trackButtons.length === 0) {
          labelEl.textContent = t("btnNoTracksLabel");
          btn.classList.remove("_processing");
          iframe.remove();
          frameEl = null;
          return;
        }

        btn.classList.add("_can-abort");
        btn.dataset.i18nTitle = "btnStopTitle";
        btn.title = t("btnStopTitle");

        let completedCount = 0;
        const failedEntries = [];
        const totalCount = trackButtons.length;
        let hovering = false;

        const updateProgressLabel = () => {
          if (!btn.classList.contains("_can-abort")) return;
          if (hovering) {
            labelEl.textContent = t("btnStopLabel");
          } else {
            const current = completedCount < totalCount ? completedCount + 1 : totalCount;
            labelEl.textContent = t("btnProgressLabel", current, totalCount);
          }
        };

        onFileDone = (ev) => {
          completedCount += 1;
          if (ev?.detail && ev.detail.ok === false) {
            failedEntries.push({
              label: formatTrackLabel(ev.detail.trackMeta)
            });
          }
          updateProgressLabel();
        };
        onMouseEnter = () => {
          hovering = true;
          updateProgressLabel();
        };
        onMouseLeave = () => {
          hovering = false;
          updateProgressLabel();
        };

        window.top.document.addEventListener("_yamusic_file_done", onFileDone);
        btn.addEventListener("mouseenter", onMouseEnter);
        btn.addEventListener("mouseleave", onMouseLeave);
        labelEl.textContent = t("btnProgressLabel", 1, totalCount);

        for (const trackBtn of trackButtons) {
          if (aborted) {
            cleanupListeners();
            return;
          }
          try {
            trackBtn.click();
          } catch {
            trackBtn.dispatchEvent(new frameWin.MouseEvent("click", { bubbles: true, cancelable: true, view: frameWin }));
          }
          await new Promise((r) => setTimeout(r, 20));
        }

        while (completedCount < totalCount) {
          if (aborted) {
            cleanupListeners();
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }

        cleanupListeners();
        frameEl?.remove();
        frameEl = null;
        btn.classList.remove("_processing", "_can-abort");
        btn.classList.add("_success");
        btn.dataset.i18nTitle = "btnDownloadAllTitle";
        btn.title = t("btnDownloadAllTitle");
        labelEl.dataset.i18n = "btnDoneLabel";
        labelEl.textContent = t("btnDoneLabel");
        showBatchSummary(totalCount, failedEntries);
      });

      if (playControl) {
        playControl.after(btn);
      } else if (tracksPageContent) {
        labelEl.dataset.i18n = "btnDownloadAllLabel";
        labelEl.textContent = t("btnDownloadAllLabel");
        document
          .querySelector(
            'div[class*="ArtistTracksPage_root__"] > header > div[class*="TextHeader_staticItem__"] > h1, div[class*="ChartTracksPage_root__"] > header > div[class*="TextHeader_staticItem__"] > h1'
          )
          ?.after(btn);
      }

      return btn;
    }
  }

  class TrackScanner {
    static #headerControlsEl = null;

    static scan(queue, roots = null, includeHeader = true) {
      if (extApi && !extApi.runtime) return;
      scanElements(TRACK_ROW_SELECTOR, (row) => TrackScanner.#attachToRow(row, queue), roots);

      if (!includeHeader) return;
      if (!TrackScanner.#headerControlsEl?.isConnected) {
        TrackScanner.#headerControlsEl = document.querySelector(HEADER_CONTROLS_SELECTOR);
      }
      const headerControls = TrackScanner.#headerControlsEl;
      if (headerControls && !headerControls.classList.contains("_yamusic_all_ready")) {
        headerControls.classList.add("_yamusic_all_ready");
        UiFactory.createAllButton(headerControls);
      }
    }

    static #attachToRow(row, queue) {
      if (row.tagName !== "DIV" && row.tagName !== "SECTION") return;
      if (row.classList.contains("_yamusic_ready")) return;
      if (row.closest('[class*="PlayerBar"]')) return;
      const controls = row.querySelector("div[class*='ControlsBar_root'], div[class*='PlayerBarDesktop_meta']");
      if (!controls) return;

      if (!controls.querySelector("._yamusic_save_next")) {
        const btn = UiFactory.createTrackButton(controls);
        if (btn) {
          UiFactory.bindTrackButton(btn, () => TrackExtractor.extractFromRow(row), queue);
        }
      }
      row.classList.add("_yamusic_ready");
    }
  }

  class App {
    #queue = new DownloadQueue();
    #playerMetaEl = null;
    #playerDescEl = null;
    #playUseEl = null;

    #findPlayStateUse() {
      if (this.#playUseEl?.isConnected) return this.#playUseEl;
      this.#playUseEl = null;
      for (const useEl of document.querySelectorAll('[class*="BaseSonataControlsDesktop_sonataButton__"] use')) {
        const ref = useEl.href?.baseVal || useEl.getAttribute("xlink:href") || useEl.getAttribute("href") || "";
        if (ref.includes("play") || ref.includes("pause")) {
          this.#playUseEl = useEl;
          return useEl;
        }
      }
      return null;
    }

    #syncPlayerBarButton() {
      if (isBatchFrame || (extApi && !extApi.runtime)) return;
      if (!this.#playerMetaEl?.isConnected) {
        this.#playerMetaEl = document.querySelector('[class*="PlayerBarDesktopWithBackgroundProgressBar_meta__"]');
      }
      if (!this.#playerMetaEl) return;

      if (!this.#playerDescEl?.isConnected) {
        this.#playerDescEl = document.querySelector('[class*="PlayerBarDesktopWithBackgroundProgressBar_description__"]');
      }
      if (!this.#playerDescEl) return;

      const trackLink = this.#playerDescEl.querySelector('a[href*="/track/"]');
      const stateIcon = this.#findPlayStateUse();

      if (!trackLink || !stateIcon || stateIcon.closest("button")?.disabled) {
        this.#playerMetaEl.querySelector("._yamusic_save_next_player")?.remove();
        return;
      }

      const href = trackLink.getAttribute("href");
      const existing = this.#playerMetaEl.querySelector("._yamusic_save_next_player");
      if (existing) {
        if (existing.dataset.trackHref !== href) {
          existing.dataset.trackHref = href;
          existing.classList.remove("_loading");
        }
        return;
      }

      const iconUrl = getAssetUrl("images/save_icon.svg", extApi);
      if (!iconUrl) return;
      const btn = document.createElement("div");
      btn.classList.add("_yamusic_save_next", "_yamusic_save_next_player");
      btn.dataset.i18nTitle = "btnPlayerDownloadTitle";
      btn.title = t("btnPlayerDownloadTitle");
      btn.dataset.trackHref = href;
      btn.style.webkitMaskImage = `url('${iconUrl}')`;
      btn.style.maskImage = `url('${iconUrl}')`;
      this.#playerMetaEl.insertBefore(btn, this.#playerMetaEl.firstChild);
    }

    #init() {
      if (extApi && !extApi.runtime) return;
      TrackScanner.scan(this.#queue, null, !isBatchFrame);
      this.#syncPlayerBarButton();

      if (!isBatchFrame) {
        document.addEventListener(
          "click",
          (event) => {
            const btn = event.target.closest("._yamusic_save_next_player");
            if (!btn) return;
            event.preventDefault();
            event.stopPropagation();
            if (btn.classList.contains("_loading")) return;

            const meta = TrackExtractor.extractFromPlayerBar(btn);
            if (meta) this.#queue.enqueue(btn, meta);
          },
          { capture: true }
        );
        window.addEventListener?.("pagehide", () => document.getElementById("_yamusic_iframe")?.remove());
      }

      observeBodyMutations((roots) => {
        TrackScanner.scan(this.#queue, roots, !isBatchFrame);
        this.#syncPlayerBarButton();
      });
    }

    launch() {
      if (!isBatchFrame) initClient(() => applyDom(document));
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => this.#init());
      else this.#init();
    }
  }

  new App().launch();
})();
