(function (root) {
  "use strict";

  const MAILRU_AJAX_HEADERS = Object.freeze({
    "X-Requested-With": "XMLHttpRequest",
    Referer: "https://my.mail.ru/"
  });

  function extractPlaylistIdFromUrl(url) {
    if (!url) return "";
    const pathOnly = String(url).split(/[?#]/)[0];
    const match = pathOnly.match(/\/music\/playlists\/.*-(\d+)\/?$/);
    return match ? match[1] : "";
  }

  function extractFileHashFromUrl(url) {
    if (!url) return "";
    const clean = String(url).split(/[?#]/)[0];
    const songMatch = clean.match(/([a-f0-9]{32})(?:\.mp3)?\/?$/i);
    return songMatch ? songMatch[1].toLowerCase() : "";
  }

  function normalizeMailruUrl(rawUrl) {
    if (!rawUrl) return "";
    let url = String(rawUrl).replace(/\\\//g, "/").trim();
    if (!url) return "";
    if (url.startsWith("//")) return `https:${url}`;
    if (!/^https?:\/\//i.test(url)) return `https://${url}`;
    return url;
  }

  function extractCoverFromStyle(styleOrUrl) {
    if (!styleOrUrl) return "";
    const str = String(styleOrUrl);
    const cssMatch = str.match(/url\((["']?)(.*?)\1\)/i);
    return normalizeMailruUrl(cssMatch ? cssMatch[2] : str);
  }

  function extractStreamUrlsFromText(text) {
    const map = new Map();
    if (!text) return map;
    const normalized = String(text).replace(/\\\//g, "/");
    const re = /(?:https?:)?\/\/moosic\.my\.mail\.ru\/file\/([a-f0-9]{32})\.mp3(?:\?k2=[a-f0-9]+)?/gi;
    for (const match of normalized.matchAll(re)) {
      const hash = match[1].toLowerCase();
      const fullUrl = normalizeMailruUrl(match[0]);
      const prev = map.get(hash);
      if (!prev || (!prev.includes("k2=") && fullUrl.includes("k2="))) {
        map.set(hash, fullUrl);
      }
    }
    return map;
  }

  function buildPlaylistApiUrl(playlistId, offset = 0, limit = 100) {
    const cleanId = String(playlistId || "").replace(/\D/g, "");
    return `https://my.mail.ru/cgi-bin/my/ajax?xemail=&ajax_call=1&func_name=music.playlist&mna=&mnb=&arg_playlist_id=${encodeURIComponent(cleanId)}&arg_limit=${limit}&arg_ret_json=1&arg_offset=${offset}`;
  }

  function buildDirectStreamFallbackUrl(fileHash) {
    const cleanHash = extractFileHashFromUrl(fileHash);
    return cleanHash ? `https://moosic.my.mail.ru/file/${cleanHash}.mp3` : "";
  }

  function parsePlaylistResponse(payload) {
    if (!Array.isArray(payload) || payload[1] !== "OK" || !payload[3]) return null;
    const body = payload[3];
    const collection = body.Collection || {};
    const collectionTitle = String(
      collection.Name || collection.Name_Text_HTML || collection.URLID || ""
    ).trim();
    const collectionCover = normalizeMailruUrl(
      collection.CoverURLRaw || collection.CoverURL || ""
    );
    const rawTracks = Array.isArray(body.Data) ? body.Data : [];

    const tracks = rawTracks.map((item, idx) => {
      const fileHash = String(item.File || "").toLowerCase();
      const streamUrl = normalizeMailruUrl(item.URL || "");
      const coverUrl = normalizeMailruUrl(
        item.TrackCoverURL || item.AlbumCoverURL || collectionCover || ""
      );
      return {
        provider: "mailru",
        trackId: fileHash || String(item.TrackID || item.UserTrackID || idx + 1),
        fileHash,
        streamUrl,
        title: String(item.Name || "").trim(),
        artist: String(item.Author || "").trim(),
        album: String(item.Album || collectionTitle || "").trim(),
        collectionTitle,
        position: item.OrderNum ? String(item.OrderNum) : String(Number(body.offset || 0) + idx + 1),
        year: "",
        label: "",
        coverUrl,
        isRestricted: Boolean(item.IsRestricted)
      };
    });

    return {
      total: Number(body.Total || tracks.length),
      nextOffset: Number(body.NewOffset || tracks.length),
      collectionTitle,
      collectionCover,
      tracks
    };
  }

  const api = {
    MAILRU_AJAX_HEADERS,
    extractPlaylistIdFromUrl,
    extractFileHashFromUrl,
    normalizeMailruUrl,
    extractCoverFromStyle,
    extractStreamUrlsFromText,
    buildPlaylistApiUrl,
    buildDirectStreamFallbackUrl,
    parsePlaylistResponse
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.YaMusicMailruApi = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
