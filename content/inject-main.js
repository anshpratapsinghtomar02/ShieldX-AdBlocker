(() => {
  "use strict";

  if (window.__shieldxMainLoaded) return;
  window.__shieldxMainLoaded = true;

  try {
    if (document.documentElement) {
      document.documentElement.dataset.shieldxMain = "1";
    } else {
      document.addEventListener(
        "readystatechange",
        () => {
          if (document.documentElement) {
            document.documentElement.dataset.shieldxMain = "1";
          }
        },
        { once: true }
      );
    }
  } catch (_) {}

  const DEFAULT_CFG = {
    enabled: true,
    whitelisted: false,
    youtube: true,
    spotify: true,
    popups: true,
    antiAdblock: true,
    stripParams: true,
  };

  function loadInitialConfig() {
    try {
      const raw = sessionStorage.getItem("__shieldx_cfg");
      if (raw) {
        return Object.assign({}, DEFAULT_CFG, JSON.parse(raw));
      }
    } catch (_) {}
    return Object.assign({}, DEFAULT_CFG);
  }

  let cfg = loadInitialConfig();

  function isActive() {
    return Boolean(cfg.enabled && !cfg.whitelisted);
  }

  function report(category, count = 1, detail = "") {
    try {
      window.postMessage(
        { source: "shieldx-main", type: "SHIELDX_EVENT", category, count, detail },
        "*"
      );
    } catch (_) {}
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "shieldx-isolated") {
      return;
    }
    if (event.data.type === "SHIELDX_SYNC_CONFIG" && event.data.config) {
      cfg = Object.assign({}, DEFAULT_CFG, event.data.config);
      try {
        sessionStorage.setItem("__shieldx_cfg", JSON.stringify(cfg));
      } catch (_) {}
    }
  });

  const host = (location.hostname || "").toLowerCase();
  const isYouTube =
    host === "youtube.com" ||
    host.endsWith(".youtube.com") ||
    host === "youtube-nocookie.com" ||
    host.endsWith(".youtube-nocookie.com");
  const isSpotify = host === "open.spotify.com" || host.endsWith(".spotify.com");

  // =========================================================================
  // 1. URL TRACKING PARAMETER CLEANER (Fallback + SPA Navigation)
  // =========================================================================
  const TRACKING_PARAMS = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_source_platform",
    "utm_creative_format",
    "utm_marketing_tactic",
    "fbclid",
    "gclid",
    "gclsrc",
    "dclid",
    "gbraid",
    "wbraid",
    "msclkid",
    "yclid",
    "mc_cid",
    "mc_eid",
    "igshid",
    "igsh",
    "_hsenc",
    "_hsmi",
    "hsCtaTracking",
    "mkt_tok",
    "vero_id",
    "oly_enc_id",
    "oly_anon_id",
    "__s",
    "rb_clickid",
    "s_kwcid",
    "wickedid",
    "twclid",
    "ttclid",
    "li_fat_id",
    "sc_cid",
    "yadclid",
  ]);

  function cleanCurrentUrl() {
    if (!isActive() || !cfg.stripParams) return;
    try {
      const url = new URL(location.href);
      let removed = 0;
      for (const key of Array.from(url.searchParams.keys())) {
        if (TRACKING_PARAMS.has(key) || (isYouTube && (key === "si" || key === "pp"))) {
          url.searchParams.delete(key);
          removed += 1;
        }
      }
      if (removed > 0) {
        history.replaceState(history.state, "", url.toString());
        report("privacy", removed, "param-strip");
      }
    } catch (_) {}
  }
  cleanCurrentUrl();

  // =========================================================================
  // 2. YOUTUBE DEEP AD BLOCKER (Player JSON + Fetch/XHR + Skipper + Anti-Nag)
  // =========================================================================
  const YT_AD_KEYS = new Set([
    "adPlacements",
    "playerAds",
    "adSlots",
    "adBreakHeartbeatParams",
    "adBreakParams",
  ]);

  const YT_AD_RENDERERS = new Set([
    "adSlotRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "promotedVideoRenderer",
    "compactPromotedVideoRenderer",
    "displayAdRenderer",
    "bannerPromoRenderer",
    "statementBannerRenderer",
    "mealbarPromoRenderer",
    "brandVideoSingletonRenderer",
    "brandVideoShelfRenderer",
    "inFeedAdLayoutRenderer",
    "actionCompanionAdRenderer",
    "carouselAdRenderer",
    "searchPyvRenderer",
    "primetimePromoRenderer",
    "videoMastheadAdV3Renderer",
    "enforcementMessageViewModel",
  ]);

  function isAdItem(item) {
    if (!item || typeof item !== "object") return false;
    for (const key of YT_AD_RENDERERS) {
      if (key in item) return true;
    }
    if (item.richItemRenderer && item.richItemRenderer.content) {
      const content = item.richItemRenderer.content;
      for (const key of YT_AD_RENDERERS) {
        if (key in content) return true;
      }
    }
    if (
      item.feedEntryRenderer &&
      item.feedEntryRenderer.item &&
      isAdItem(item.feedEntryRenderer.item)
    ) {
      return true;
    }
    return false;
  }

  function sanitizeYouTubePayload(node, depth = 0, stats = { stripped: 0 }) {
    if (!node || typeof node !== "object" || depth > 18) return stats.stripped;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        const el = node[i];
        if (isAdItem(el)) {
          node.splice(i, 1);
          stats.stripped += 1;
        } else if (el && typeof el === "object") {
          sanitizeYouTubePayload(el, depth + 1, stats);
        }
      }
      return stats.stripped;
    }

    for (const key of Object.keys(node)) {
      if (YT_AD_KEYS.has(key)) {
        if (Array.isArray(node[key]) ? node[key].length > 0 : node[key] != null) {
          stats.stripped += 1;
        }
        delete node[key];
        continue;
      }
      if (YT_AD_RENDERERS.has(key)) {
        delete node[key];
        stats.stripped += 1;
        continue;
      }
      const val = node[key];
      if (val && typeof val === "object") {
        sanitizeYouTubePayload(val, depth + 1, stats);
      }
    }
    return stats.stripped;
  }

  if (isYouTube) {
    // 2a. Fast-path JSON.parse hook scoped strictly to YouTube ad payloads
    const origParse = JSON.parse;
    JSON.parse = function (text, reviver) {
      const parsed = origParse.call(this, text, reviver);
      if (
        isActive() &&
        cfg.youtube &&
        typeof text === "string" &&
        (text.includes('"adPlacements"') ||
          text.includes('"playerAds"') ||
          text.includes('"adSlots"') ||
          text.includes('"adSlotRenderer"') ||
          text.includes('"promotedSparklesWebRenderer"'))
      ) {
        const stripped = sanitizeYouTubePayload(parsed);
        if (stripped > 0) report("youtube", stripped, "json-parse");
      }
      return parsed;
    };

    // 2b. Intercept window.ytInitialPlayerResponse and window.ytInitialData
    for (const propName of ["ytInitialPlayerResponse", "ytInitialData"]) {
      let cached = window[propName];
      if (cached && typeof cached === "object" && isActive() && cfg.youtube) {
        const n = sanitizeYouTubePayload(cached);
        if (n > 0) report("youtube", n, propName);
      }
      try {
        Object.defineProperty(window, propName, {
          configurable: true,
          enumerable: true,
          get() {
            return cached;
          },
          set(val) {
            if (val && typeof val === "object" && isActive() && cfg.youtube) {
              const n = sanitizeYouTubePayload(val);
              if (n > 0) report("youtube", n, propName);
            }
            cached = val;
          },
        });
      } catch (_) {}
    }

    // 2c. Live fallback player ad skipper + anti-adblock enforcement bypass
    let savedMute = null;
    let savedVolume = null;
    let lastSkipReport = 0;

    function handleYouTubePlayerTick() {
      if (!isActive() || !cfg.youtube) return;

      const player = document.querySelector(".html5-video-player");
      const video = document.querySelector(".html5-video-player video.html5-main-video");

      if (player && video) {
        const adShowing =
          player.classList.contains("ad-showing") ||
          player.classList.contains("ad-interrupting");

        if (adShowing) {
          if (savedMute === null) {
            savedMute = video.muted;
            savedVolume = video.volume;
          }
          video.muted = true;

          // Click any skip button immediately
          const skipBtns = document.querySelectorAll(
            ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-overlay-close-button, button[id^='skip-button']"
          );
          skipBtns.forEach((btn) => {
            try {
              btn.click();
            } catch (_) {}
          });

          // Fast-forward ad stream to end
          if (Number.isFinite(video.duration) && video.duration > 0.4) {
            if (video.currentTime < video.duration - 0.15) {
              video.currentTime = Math.max(0, video.duration - 0.05);
            }
          } else {
            video.playbackRate = 16;
          }

          const now = Date.now();
          if (now - lastSkipReport > 1500) {
            lastSkipReport = now;
            report("youtube", 1, "video-skip");
          }
        } else if (savedMute !== null) {
          video.muted = savedMute;
          if (typeof savedVolume === "number") video.volume = savedVolume;
          if (video.playbackRate > 4) video.playbackRate = 1;
          savedMute = null;
          savedVolume = null;
        }
      }

      // Kill YouTube anti-adblock popup modal & resume playback if paused
      const enforcement = document.querySelector(
        "ytd-enforcement-message-view-model, tp-yt-paper-dialog:has(ytd-enforcement-message-view-model)"
      );
      if (enforcement) {
        enforcement.remove();
        document
          .querySelectorAll("tp-yt-iron-overlay-backdrop")
          .forEach((b) => b.remove());
        if (video && video.paused) {
          video.play().catch(() => {});
        }
        report("antiAdblock", 1, "yt-enforcement");
      }
    }

    const startYouTubeObserver = () => {
      const target = document.documentElement || document.body;
      if (!target) {
        requestAnimationFrame(startYouTubeObserver);
        return;
      }
      const mo = new MutationObserver(() => handleYouTubePlayerTick());
      mo.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      setInterval(handleYouTubePlayerTick, 300);
    };
    startYouTubeObserver();
  }

  // =========================================================================
  // 3. SPOTIFY WEB PLAYER DEEP AD BLOCKER (open.spotify.com)
  // =========================================================================
  const SPOTIFY_AD_URL_RE =
    /(\/ad-logic\/|\/ads\/v\d|adevent\.spotify\.com|pixel\.spotify\.com|analytics\.spotify\.com|\/gabo-receiver-service\/)/i;

  if (isSpotify) {
    const activeMedia = new Set();
    const savedState = new WeakMap();
    let lastSpotifyReport = 0;

    function registerMedia(el) {
      if (!el || !(el instanceof HTMLMediaElement)) return;
      activeMedia.add(el);
      el.addEventListener(
        "ended",
        () => {
          if (!el.isConnected) activeMedia.delete(el);
        },
        { passive: true }
      );
    }

    // Capture detached Audio() instances & createElement('audio'|'video')
    const origAudio = window.Audio;
    if (typeof origAudio === "function") {
      window.Audio = function (src) {
        const audio = new origAudio(src);
        registerMedia(audio);
        return audio;
      };
      window.Audio.prototype = origAudio.prototype;
    }

    const origCreateElement = document.createElement.bind(document);
    document.createElement = function (tagName, options) {
      const el = origCreateElement(tagName, options);
      if (
        typeof tagName === "string" &&
        (tagName.toLowerCase() === "audio" || tagName.toLowerCase() === "video")
      ) {
        registerMedia(el);
      }
      return el;
    };

    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      registerMedia(this);
      if (isActive() && cfg.spotify && isSpotifyAdPlaying()) {
        muteAndFastForwardMedia(this);
      }
      return origPlay.apply(this, arguments);
    };

    function isSpotifyAdPlaying() {
      if (/advertisement/i.test(document.title || "")) {
        return true;
      }
      if (
        document.querySelector(
          '[data-testid="ad-slot"], [data-testid="ad-info"], a[href*="spotify.com/ad"], [aria-label*="Advertisement"]'
        )
      ) {
        return true;
      }
      const nowPlaying = document.querySelector('[data-testid="now-playing-widget"]');
      if (nowPlaying && /\badvertisement\b/i.test(nowPlaying.textContent || "")) {
        return true;
      }
      const npv = document.querySelector('aside, [aria-label="Now playing view"]');
      if (
        npv &&
        (/your music will continue after/i.test(npv.textContent || "") ||
          /\badvertisement\s*[•·]/i.test(npv.textContent || ""))
      ) {
        return true;
      }
      return false;
    }

    function muteAndFastForwardMedia(m) {
      if (!savedState.has(m)) {
        savedState.set(m, {
          muted: m.muted,
          volume: m.volume,
          playbackRate: m.playbackRate || 1,
        });
      }
      try {
        m.muted = true;
        m.volume = 0;
        if (Number.isFinite(m.duration) && m.duration > 0.5 && m.duration <= 95) {
          if (m.currentTime < m.duration - 0.25) {
            m.currentTime = m.duration - 0.1;
          }
        } else {
          m.playbackRate = 16;
        }
      } catch (_) {}
    }

    function restoreMedia(m) {
      const prev = savedState.get(m);
      if (!prev) return;
      try {
        m.muted = prev.muted;
        m.volume = prev.volume;
        m.playbackRate = prev.playbackRate;
      } catch (_) {}
      savedState.delete(m);
    }

    function getAllMedia() {
      document.querySelectorAll("audio, video").forEach(registerMedia);
      return Array.from(activeMedia);
    }

    function handleSpotifyTick() {
      if (!isActive() || !cfg.spotify) return;
      const adActive = isSpotifyAdPlaying();
      const mediaEls = getAllMedia();
      const muteBtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');

      if (adActive) {
        mediaEls.forEach(muteAndFastForwardMedia);

        if (muteBtn) {
          const label = (muteBtn.getAttribute("aria-label") || "").toLowerCase();
          if (label === "mute" && muteBtn.dataset.shieldxMuted !== "1") {
            muteBtn.dataset.shieldxMuted = "1";
            try {
              muteBtn.click();
            } catch (_) {}
          }
        }

        const now = Date.now();
        if (now - lastSpotifyReport > 2500) {
          lastSpotifyReport = now;
          report("spotify", 1, "audio-ad-blocked");
        }
      } else {
        mediaEls.forEach(restoreMedia);
        if (muteBtn && muteBtn.dataset.shieldxMuted === "1") {
          muteBtn.dataset.shieldxMuted = "0";
          const label = (muteBtn.getAttribute("aria-label") || "").toLowerCase();
          if (label === "unmute") {
            try {
              muteBtn.click();
            } catch (_) {}
          }
        }
      }
    }

    const startSpotifyObserver = () => {
      const target = document.documentElement || document.body;
      if (!target) {
        requestAnimationFrame(startSpotifyObserver);
        return;
      }
      const mo = new MutationObserver(() => handleSpotifyTick());
      mo.observe(target, { childList: true, subtree: true, characterData: true });
      setInterval(handleSpotifyTick, 250);
    };
    startSpotifyObserver();
  }

  // =========================================================================
  // 4. SHARED FETCH & XMLHTTPREQUEST INTERCEPTOR (YouTube + Spotify)
  // =========================================================================
  if (isYouTube || isSpotify) {
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
      const urlStr = typeof input === "string" ? input : input?.url || "";

      if (isActive()) {
        // Short-circuit YouTube ad/telemetry endpoints cleanly
        if (
          isYouTube &&
          cfg.youtube &&
          /(\/pagead\/|\/api\/stats\/ads|\/ptracking|\/get_midroll_info)/i.test(urlStr)
        ) {
          report("youtube", 1, "fetch-ad-endpoint");
          return new Response("{}", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }

        // Short-circuit Spotify Web ad-logic endpoints with clean empty JSON
        if (isSpotify && cfg.spotify && SPOTIFY_AD_URL_RE.test(urlStr)) {
          report("spotify", 1, "fetch-ad-logic");
          return new Response(JSON.stringify({ ad_slots: [], ads: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
      }

      const response = await origFetch(input, init);

      if (
        isActive() &&
        isYouTube &&
        cfg.youtube &&
        /\/youtubei\/v1\/(player|next|browse|search)/i.test(urlStr)
      ) {
        try {
          const clone = response.clone();
          const data = await clone.json();
          const stripped = sanitizeYouTubePayload(data);
          if (stripped > 0) {
            report("youtube", stripped, "fetch-youtubei");
            const headers = new Headers(response.headers);
            headers.delete("content-length");
            return new Response(JSON.stringify(data), {
              status: response.status,
              statusText: response.statusText,
              headers,
            });
          }
        } catch (_) {}
      }

      return response;
    };

    const origXhrOpen = XMLHttpRequest.prototype.open;
    const origXhrSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__shieldxUrl = typeof url === "string" ? url : String(url || "");
      return origXhrOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
      const urlStr = this.__shieldxUrl || "";
      if (isActive() && isSpotify && cfg.spotify && SPOTIFY_AD_URL_RE.test(urlStr)) {
        try {
          Object.defineProperty(this, "readyState", { get: () => 4 });
          Object.defineProperty(this, "status", { get: () => 200 });
          Object.defineProperty(this, "responseText", { get: () => '{"ad_slots":[],"ads":[]}' });
          Object.defineProperty(this, "response", {
            get: () =>
              this.responseType === "json"
                ? { ad_slots: [], ads: [] }
                : '{"ad_slots":[],"ads":[]}',
          });
          setTimeout(() => {
            try {
              this.dispatchEvent(new Event("readystatechange"));
              this.dispatchEvent(new Event("load"));
              this.dispatchEvent(new Event("loadend"));
            } catch (_) {}
          }, 0);
          report("spotify", 1, "xhr-ad-logic");
          return;
        } catch (_) {}
      }
      if (isActive() && isYouTube && cfg.youtube && /\/youtubei\/v1\/(player|next|browse|search)/i.test(urlStr)) {
        this.addEventListener("readystatechange", function () {
          if (this.readyState === 4 && this.status === 200) {
            try {
              const raw = this.responseType === "json" ? this.response : origParseSafe(this.responseText);
              if (raw && typeof raw === "object") {
                const stripped = sanitizeYouTubePayload(raw);
                if (stripped > 0) {
                  report("youtube", stripped, "xhr-youtubei");
                  const serialized = JSON.stringify(raw);
                  Object.defineProperty(this, "responseText", { get: () => serialized });
                  Object.defineProperty(this, "response", {
                    get: () => (this.responseType === "json" ? raw : serialized),
                  });
                }
              }
            } catch (_) {}
          }
        });
      }
      return origXhrSend.apply(this, arguments);
    };

    if (typeof navigator.sendBeacon === "function") {
      const origBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        const u = String(url || "");
        if (
          isActive() &&
          ((isSpotify && cfg.spotify && SPOTIFY_AD_URL_RE.test(u)) ||
            (isYouTube && cfg.youtube && /(\/pagead\/|\/api\/stats\/ads|\/ptracking)/i.test(u)))
        ) {
          report(isSpotify ? "spotify" : "youtube", 1, "beacon-blocked");
          return true;
        }
        return origBeacon(url, data);
      };
    }
  }

  function origParseSafe(str) {
    try {
      return typeof str === "string" ? JSON.parse(str) : null;
    } catch (_) {
      return null;
    }
  }

  // =========================================================================
  // 5. POPUP / POPUNDER / CLICKJACKING OVERLAY SHIELD
  // =========================================================================
  const POPUP_AD_URL_RE =
    /(popads|popcash|propellerads|adsterra|exoclick|trafficjunky|juicyads|hilltopads|clickadu|admaven|monetag|alwingulla|onclickalgo|tsyndicate|doubleclick\.net|googleadservices\.com|outbrain\.com|taboola\.com|mgid\.com|revcontent\.com)/i;

  const origWindowOpen = window.open;
  let lastPopupAttempt = 0;

  window.open = function (url, target, features) {
    if (isActive() && cfg.popups) {
      const urlStr = String(url || "");
      const now = Date.now();
      const rapidBurst = now - lastPopupAttempt < 1200;
      lastPopupAttempt = now;

      const isKnownAdPopup = POPUP_AD_URL_RE.test(urlStr);
      const isSuspiciousBlankPopup =
        (urlStr === "" || urlStr === "about:blank") &&
        typeof features === "string" &&
        /width=|height=|menubar=no|toolbar=no/i.test(features);

      if (isKnownAdPopup || isSuspiciousBlankPopup || rapidBurst) {
        report("popup", 1, urlStr.slice(0, 80));
        return {
          closed: false,
          focus() {},
          blur() {},
          close() {},
          postMessage() {},
          document: { write() {}, close() {}, open() {} },
          location: { href: urlStr, replace() {}, assign() {} },
        };
      }
    }
    return origWindowOpen.apply(this, arguments);
  };

  // Block transparent full-screen clickjacking overlays
  document.addEventListener(
    "click",
    (e) => {
      if (!isActive() || !cfg.popups) return;
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (el.tagName === "A" || el.tagName === "DIV" || el.tagName === "SPAN") {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const isTransparentOverlay =
          (style.position === "fixed" || style.position === "absolute") &&
          parseFloat(style.opacity || "1") <= 0.08 &&
          rect.width > window.innerWidth * 0.65 &&
          rect.height > window.innerHeight * 0.65 &&
          Number(style.zIndex || 0) >= 100;

        if (isTransparentOverlay) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          el.remove();
          report("popup", 1, "transparent-overlay");
        }
      }
    },
    true
  );

  // =========================================================================
  // 6. ANTI-ADBLOCK DEFUSER & SAFE GOOGLE IMA STUB
  // =========================================================================
  function installAntiAdblockStubs() {
    if (!isActive() || !cfg.antiAdblock) return;

    const flags = {
      canRunAds: true,
      isAdBlockActive: false,
      adBlockEnabled: false,
      adblock: false,
      abp: false,
      adsBlocked: false,
    };

    for (const [k, v] of Object.entries(flags)) {
      if (!(k in window)) {
        try {
          Object.defineProperty(window, k, {
            configurable: true,
            get: () => v,
            set: () => {},
          });
        } catch (_) {}
      }
    }

    const noopDetector = {
      onDetected() {
        return this;
      },
      onNotDetected(fn) {
        if (typeof fn === "function") {
          try {
            setTimeout(fn, 10);
          } catch (_) {}
        }
        return this;
      },
      checkOnLoad() {
        return this;
      },
      setOption() {
        return this;
      },
      emitEvent() {
        return this;
      },
      clearEvent() {},
    };

    for (const name of ["blockAdBlock", "fuckAdBlock", "sniffAdBlock"]) {
      if (!(name in window)) {
        try {
          Object.defineProperty(window, name, {
            configurable: true,
            get: () => noopDetector,
            set: () => {},
          });
        } catch (_) {}
      }
    }

    // Minimal google.ima stub when imasdk.googleapis.com is blocked by DNR
    if (!window.google) window.google = {};
    if (!window.google.ima) {
      const noop = () => {};
      class StubAdsManager {
        addEventListener() {}
        removeEventListener() {}
        init() {}
        start() {}
        stop() {}
        destroy() {}
        resize() {}
        setVolume() {}
        getRemainingTime() {
          return 0;
        }
      }
      class StubAdsLoader {
        constructor() {
          this._listeners = {};
        }
        addEventListener(type, cb) {
          this._listeners[type] = this._listeners[type] || [];
          this._listeners[type].push(cb);
        }
        removeEventListener() {}
        requestAds() {
          const cbs = this._listeners["adsManagerLoaded"] || [];
          const evt = {
            getAdsManager: () => new StubAdsManager(),
          };
          setTimeout(() => cbs.forEach((cb) => { try { cb(evt); } catch (_) {} }), 15);
        }
        contentComplete() {}
        destroy() {}
      }
      window.google.ima = {
        AdDisplayContainer: function () {
          return { initialize: noop, destroy: noop };
        },
        AdsLoader: StubAdsLoader,
        AdsRequest: function () {},
        AdsRenderingSettings: function () {},
        ImaSdkSettings: function () {
          return { setVpaidMode: noop, setLocale: noop };
        },
        AdEvent: { Type: { COMPLETE: "complete", ALL_ADS_COMPLETED: "allAdsCompleted", CONTENT_RESUME_REQUESTED: "contentResumeRequested", LOADED: "loaded", STARTED: "started" } },
        AdErrorEvent: { Type: { AD_ERROR: "adError" } },
        AdsManagerLoadedEvent: { Type: { ADS_MANAGER_LOADED: "adsManagerLoaded" } },
        ViewMode: { NORMAL: "normal", FULLSCREEN: "fullscreen" },
      };
    }
  }

  installAntiAdblockStubs();
})();
