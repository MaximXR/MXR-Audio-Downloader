try {
  importScripts(
    "/shared/filename.js",
    "/shared/i18n.js",
    "/shared/yamusic-api.js",
    "/shared/mailru-api.js",
    "/content/tag.js",
    "/shared/audio-tagger.js",
    "/background/bg.js"
  );
} catch (err) {
  console.error("SW bootstrap error:", err);
}
