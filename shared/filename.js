(function (root) {
  "use strict";

  const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  const WHITESPACE_CONTROL_RE = /[\r\n\t]+/g;
  const CONTROL_AND_ZERO_WIDTH_RE = /[\x00-\x1F\x7F\u200B-\u200D\uFEFF]/g;
  const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*]/g;
  const ABS_PATH_RE = /^[a-zA-Z]:|^:|^(?:\\\\|\/\/)/;
  const TRAVERSAL_RE = /^\.\.(?:[/\\]|$)|[/\\]\.\.(?:[/\\]|$)/;
  const FORBIDDEN_SUBFOLDER_CHAR_RE = /[<>:"|?*@#$;=%^~`!{}\[\]\x00-\x1F\x7F\u200B-\u200D\uFEFF]/;
  const MAX_STEM_BYTES = 180;
  const MAX_FOLDER_BYTES = 120;

  function truncateUtf8(str, maxBytes) {
    if (!str || maxBytes <= 0) return "";
    const encoder = new TextEncoder();
    if (encoder.encode(str).length <= maxBytes) return str;
    let out = "";
    let used = 0;
    for (const ch of str) {
      const len = encoder.encode(ch).length;
      if (used + len > maxBytes) break;
      out += ch;
      used += len;
    }
    return out.replace(/[.\s]+$/g, "");
  }

  function sanitizeSegment(raw, maxBytes = MAX_STEM_BYTES) {
    if (raw === null || raw === undefined) return "";
    let value = String(raw)
      .replace(WHITESPACE_CONTROL_RE, " ")
      .replace(CONTROL_AND_ZERO_WIDTH_RE, "")
      .replace(INVALID_FILENAME_CHARS_RE, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+/, "")
      .replace(/[.\s]+$/g, "");

    if (!value || value === "." || value === "..") return "";
    value = truncateUtf8(value, maxBytes);
    if (!value || value === "." || value === "..") return "";
    if (WINDOWS_RESERVED_RE.test(value)) {
      value = `_${value}`;
    }
    return value;
  }

  function sanitizeFolderPath(rawPath) {
    if (!rawPath) return "";
    const segments = String(rawPath)
      .split(/[/\\]+/)
      .map((part) => sanitizeSegment(part, MAX_FOLDER_BYTES))
      .filter(Boolean);
    return segments.join("/");
  }

  function parseSubfolderInput(rawValue) {
    const trimmed = String(rawValue || "").trim();
    if (!trimmed) return { valid: true, path: "" };
    if (ABS_PATH_RE.test(trimmed)) return { valid: false, reason: "absolute" };
    if (TRAVERSAL_RE.test(trimmed)) return { valid: false, reason: "traversal" };
    if (FORBIDDEN_SUBFOLDER_CHAR_RE.test(trimmed) || /[/\\]{2,}/.test(trimmed)) {
      return { valid: false, reason: "invalid_chars" };
    }
    const parts = trimmed.replace(/^[/\\]|[/\\]$/g, "").split(/[/\\]/);
    if (parts.some((seg) => seg && (seg === "." || WINDOWS_RESERVED_RE.test(seg.trim())))) {
      return { valid: false, reason: "reserved" };
    }
    return { valid: true, path: sanitizeFolderPath(trimmed) };
  }

  function cleanTrackId(trackId) {
    const base = String(trackId || "").split(/[?#]/)[0].trim();
    const match = base.match(/[a-z0-9_-]+/i);
    return match ? truncateUtf8(match[0], 40) : (sanitizeSegment(base, 40) || "audio");
  }

  function isPlaceholder(value, kind) {
    const trimmed = String(value || "").trim();
    if (!trimmed) return true;
    if (kind === "title") return /^unknown\s+track$/i.test(trimmed);
    if (kind === "artist") return /^unknown\s+artist$/i.test(trimmed);
    return false;
  }

  function parseTrackPosition(position) {
    const num = parseInt(String(position || "").trim(), 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }

  function buildTrackStem(meta) {
    const rawArtist = isPlaceholder(meta?.artist, "artist") ? "" : meta.artist;
    const rawTitle = isPlaceholder(meta?.title, "title") ? "" : meta.title;
    const artist = sanitizeSegment(rawArtist, 90);
    const title = sanitizeSegment(rawTitle, 110);
    const safeId = cleanTrackId(meta?.trackId);

    let stem = "";
    if (artist && title) {
      stem = `${artist} - ${title}`;
    } else if (title) {
      stem = title;
    } else if (artist) {
      stem = `${artist} - Track ${safeId}`;
    } else {
      stem = `Track ${safeId}`;
    }

    const pos = parseTrackPosition(meta?.position);
    return { stem: truncateUtf8(stem, MAX_STEM_BYTES), pos };
  }

  function sanitizeExtension(ext) {
    const cleaned = String(ext || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "");
    return cleaned || "mp3";
  }

  function buildDownloadFilename(meta, settings = {}, ext = "mp3") {
    const safeExt = sanitizeExtension(ext);
    const { stem, pos } = buildTrackStem(meta);
    const prefix = settings?.position === true && pos > 0 ? `${pos}. ` : "";
    const fullStem = truncateUtf8(`${prefix}${stem}`, MAX_STEM_BYTES) || `Track_${cleanTrackId(meta?.trackId)}`;
    const filePart = `${fullStem}.${safeExt}`;

    const folderParts = [];
    if (settings?.folder === true) {
      const folderPart = sanitizeFolderPath(settings.path);
      if (folderPart) folderParts.push(folderPart);
    }
    if (settings?.albumFolder === true) {
      const rawAlbum = meta?.collectionTitle || meta?.album || "";
      const albumPart = sanitizeSegment(rawAlbum, MAX_FOLDER_BYTES);
      if (albumPart) folderParts.push(albumPart);
    }

    return folderParts.length > 0 ? `${folderParts.join("/")}/${filePart}` : filePart;
  }

  function buildFallbackFilename(filename, trackId, ext, attempt) {
    const safeExt = sanitizeExtension(ext);
    const safeId = cleanTrackId(trackId);
    if (attempt === 1) {
      const base = String(filename || "").split("/").pop() || "";
      const stem = sanitizeSegment(base.replace(/\.[^.]+$/, ""), 100);
      if (stem) return `${stem}.${safeExt}`;
    }
    return `Track_${safeId}.${safeExt}`;
  }

  const api = {
    sanitizeSegment,
    sanitizeFolderPath,
    parseSubfolderInput,
    cleanTrackId,
    isPlaceholder,
    parseTrackPosition,
    buildDownloadFilename,
    buildFallbackFilename
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.YaMusicFilename = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
