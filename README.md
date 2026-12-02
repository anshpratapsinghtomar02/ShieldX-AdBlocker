# 🛡️ ShieldX v2.0 — Multi-Layer Safari & Chromium Ad Blocker

**ShieldX** is a Manifest V3 (MV3) multi-layer ad, tracker, popup, and annoyance blocker built for **Safari** and **Chromium-based browsers** (Chrome, Brave, Arc, Edge).

---

## ✨ Features

- **4 Modular `declarativeNetRequest` Rulesets (449 Static Rules):**
  - **Ad Network Shield (`rules/ad-rules.json`):** 277 rules targeting major ad servers, SSPs, native widgets (Taboola, Outbrain, MGID), video ad SDKs, and popunder/redirect networks.
  - **Tracker & Pixel Blocker (`rules/tracker-rules.json`):** 111 rules blocking behavioral analytics, session-replay recorders, and tracking pixels.
  - **Cookie & Annoyance Killer (`rules/annoyance-rules.json`):** 59 rules blocking consent SDKs, anti-adblock scripts, crypto miners, and push-spam popups.
  - **URL Tracking Parameter Stripper (`rules/privacy-rules.json`):** Strips 37 tracking parameters (`utm_*`, `fbclid`, `gclid`, `ttclid`, `mc_eid`, `igshid`, plus YouTube `si`/`pp`).
- **YouTube Deep Ad Blocker (`content/inject-main.js`):**
  - Strips `adPlacements`, `playerAds`, `adSlots`, and promoted feed renderers from `fetch`, `XMLHttpRequest`, `JSON.parse`, `ytInitialPlayerResponse`, and `ytInitialData`.
  - Automatic fallback video-ad muter & fast-forward skipper + YouTube anti-adblock modal removal.
- **Spotify Web Player Blocker (`open.spotify.com`):**
  - Intercepts `/ad-logic/` and `/ads/` requests cleanly, hooks active HTML5 media streams (`Audio`, `createElement`, `HTMLMediaElement.prototype.play`) to auto-mute and skip audio ads, and hides promo banners.
- **Interactive Visual Element Zapper (`content/content-isolated.js`):**
  - Click **Zap Ad** in the popup, hover over any banner/overlay on any site, and click to permanently hide it for that domain.
- **Per-Site Whitelisting & Custom Blocklist:**
  - 1-click **Trust Site** toggle (dynamic DNR `allow` rules) and user-managed custom domain blocklist (dynamic DNR `block` rules).
- **Live Dashboard & Badge Counter:**
  - Tracks per-tab and total blocked ads, YouTube/Spotify ads neutralized, trackers, cleaned URLs, and estimated data saved.

---

## 📦 Installation

### Safari (macOS)
1. Enable Safari's Developer menu: **Safari → Settings → Advanced → Show features for web developers**.
2. Enable unsigned extensions: **Develop → Allow Unsigned Extensions**.
3. Load the `Shield X` folder via **Develop → Web Extension** (or wrap with `xcrun safari-web-extension-converter` if using Xcode).
4. Open **Safari → Settings → Extensions → ShieldX** and set permissions to **Always Allow on Every Website**.

### Chrome / Brave / Arc / Edge
1. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `Shield X` folder.

---

## 📁 Project Structure

```text
Shield X/
├── manifest.json
├── background.js
├── popup.html
├── popup.css
├── popup.js
├── content/
│   ├── inject-main.js        # MAIN world hooks (YouTube, Spotify, popups, anti-adblock)
│   └── content-isolated.js   # Cosmetic CSS, DOM cleaner, Element Zapper
├── rules/
│   ├── ad-rules.json         # 277 ad network & popunder rules
│   ├── tracker-rules.json    # 111 tracker & pixel rules
│   ├── annoyance-rules.json  # 59 annoyance & anti-adblock rules
│   └── privacy-rules.json    # URL tracking parameter stripping rules
└── icons/
    ├── icon-16.png
    ├── icon-32.png
    ├── icon-48.png
    └── icon-128.png
```

---

## ⚠️ Disclaimer

This project is built for personal privacy and educational purposes. Browser extensions only operate within browser tabs (e.g., `open.spotify.com` in Safari/Chrome) and do not modify standalone native desktop apps.

## 📄 License

MIT License — see [LICENSE](LICENSE).
