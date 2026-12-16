# MXR Audio Downloader

[Русский](#русский) | [English](#english)

---

## Русский

Быстрое 20-поточное расширение для браузеров на базе Chromium (Manifest V3), которое позволяет скачивать треки, альбомы, плейлисты, чарты и аудиокниги с **Яндекс Музыки** и **Mail.ru Music** с нормальными именами файлов, обложками, тегами и сортировкой по папкам.

Проект развился на базе нашего раннего опыта доработки оригинального расширения `YandexMusic.pro`, но был полностью пересобран как самостоятельное открытое расширение — с новым кодом оркестрации, минимальными разрешениями и без каких-либо сторонних трекеров, рекламы и скрытых обращений к внешним серверам.

### Какие проблемы решает проект?
1. **Корректные имена файлов вместо случайных UUID**: браузер часто сохраняет Blob-загрузки с техническими идентификаторами; расширение формирует читаемые имена (`Исполнитель - Название.mp3` / `.flac`) и принудительно закрепляет их на уровне `chrome.downloads.onDeterminingFilename`.
2. **Поддержка Яндекс Музыки и Mail.ru Music**: скачивание как отдельных композиций и текущего трека из плеера, так и целых альбомов, плейлистов и аудиокниг без лишнего захвата трека из нижней панели плеера.
3. **Удобная структура папок и до 20 потоков**: параллельная очередь на 20 загрузок с кнопкой мгновенной остановки, итоговыми тост-уведомлениями (`HTTP 451`, ограничения правообладателя) и опцией создания отдельной папки для каждого альбома или плейлиста.
4. **Компактный popup настроек и приватность**: настройки открываются прямо в окне у иконки расширения (без переброса на отдельную страницу и без скроллбара), а в манифесте запрашиваются только права, реально нужные для скачивания аудио с поддерживаемых доменов.

### Установка и скачивание
Готовый релиз можно скачать со страницы релизов:
👉 **[Последние релизы](https://github.com/MaximXR/MXR-Audio-Downloader/releases)**

1. Скачайте архив `mxr-audio-downloader-*.zip` из последнего релиза и распакуйте его в удобную папку.
2. Откройте в браузере страницу `chrome://extensions/` и включите **Режим разработчика** (справа вверху).
3. Нажмите **Загрузить распакованное расширение** и выберите распакованную папку.
4. Закрепите иконку **MXR Audio Downloader** на панели браузера — клик по ней сразу открывает настройки.

### Основные возможности
- **20-поточная очередь с управляемой остановкой**: быстрое пакетное скачивание альбомов и плейлистов со счётчиком прогресса и возможностью прервать оставшуюся очередь.
- **MP3 (192 / 320 kbps) и FLAC**: запись ID3v2-тегов (MP3) и демультиплексирование MP4→FLAC с VorbisComment, а также вшивание обложек (от 400×400 до 1000×1000).
- **Умное именование и подпапки**: настраиваемая нумерация треков, базовая папка в каталоге загрузок и автоматическое создание подпапки для каждого альбома/плейлиста.
- **Тост-уведомления**: наглядные всплывающие карточки об ошибках сети, недоступных треках (`HTTP 451` / `IsRestricted`) и итоговой статистике после завершения пакета.

### Системные требования и совместимость
- Совместимость: Google Chrome, Microsoft Edge, Brave, Yandex Browser и другие браузеры на Chromium 109+ (Manifest V3).
- Поддерживаемые сайты: `music.yandex.ru` (`.com`, `.kz`, `.by`, `.uz`) и `my.mail.ru/music`.

### От автора: сделано с душой ❤️
Расширение сделано для тех, кому хочется просто и быстро сохранять любимую музыку и аудиокниги в аккуратно разложенную локальную фонотеку без лишних расширений и телеметрии.

Если проект сэкономил вам время или оказался полезен:
- **Поддержите проект звездой** 🌟 на [GitHub](https://github.com/MaximXR/MXR-Audio-Downloader) — это помогает другим пользователям узнать о проекте.
- **Делитесь идеями и замечаниями** в Issues.

---

## English

A fast 20-thread Chromium browser extension (Manifest V3) for downloading tracks, albums, playlists, charts, and audiobooks from **Yandex Music** and **Mail.ru Music** with clean filenames, embedded cover art, metadata tags, and optional per-album subfolders.

Originally built upon lessons from our early fork of `YandexMusic.pro`, this project was rebuilt as an independent open-source extension with minimal permissions and zero external trackers, analytics endpoints, or third-party links.

### What Problems Does It Solve?
1. **Readable Filenames Instead of UUIDs**: Chrome frequently saves blob URLs with random UUID names; the extension formats clean names (`Artist - Title.mp3` / `.flac`) and locks them via `chrome.downloads.onDeterminingFilename`.
2. **Yandex Music & Mail.ru Music Support**: Download single rows, the currently playing track from the player bar, or full albums/playlists/audiobooks (excluding active player leakage during batch runs).
3. **20-Thread Queue & Folder Organization**: Up to 20 concurrent downloads with instant cancellation, clear toast alerts on failures (`HTTP 451` / restricted items), and optional automatic album/playlist subfolders.
4. **Compact Popup Settings & Privacy**: Clicking the toolbar icon opens settings cleanly in an inline popup (without jumping to a separate tab or showing a scrollbar), using strictly scoped host permissions for supported music domains only.

### Installation & Download
Download the latest release from GitHub Releases:
👉 **[Download Latest Release](https://github.com/MaximXR/MXR-Audio-Downloader/releases)**

1. Download `mxr-audio-downloader-*.zip` from the latest release and extract it to a local folder.
2. Open `chrome://extensions/` in your browser and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.
4. Pin **MXR Audio Downloader** to the toolbar to adjust format, tags, and folder settings in one click.

### Key Features
- **20-Concurrent Download Queue**: Fast batch downloads for playlists, albums, and audiobooks with live progress and instant stop support.
- **MP3 (192 / 320 kbps) & FLAC**: Writes ID3v2 tags for MP3 and demuxes MP4-FLAC streams into standard FLAC with VorbisComment tags and embedded album artwork (400×400 to 1000×1000).
- **Flexible Filenames & Folders**: Optional track numbering, custom base folder inside Downloads, and per-album/playlist subfolder creation.
- **Out-of-Flow Toast Alerts**: Clear error cards for network errors, copyright blocks (`HTTP 451` / `IsRestricted`), and batch summaries.

### Prerequisites & Compatibility
- Compatibility: Google Chrome, Microsoft Edge, Brave, Yandex Browser, and other Chromium 109+ browsers (Manifest V3).
- Supported sites: `music.yandex.ru` (`.com`, `.kz`, `.by`, `.uz`) and `my.mail.ru/music`.

### From the Author: Crafted with Care ❤️
Built for anyone who wants a clean, fast, and private way to archive music and audiobooks locally with proper tags and tidy folders.

If this project saved you time or improved your workflow:
- **Star this repository** 🌟 on [GitHub](https://github.com/MaximXR/MXR-Audio-Downloader) to help other users discover it.
- **Share feedback or ideas** in Issues.
