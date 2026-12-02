(() => {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;
  if (!api || window.__shieldxIsolatedLoaded) return;
  window.__shieldxIsolatedLoaded = true;

  const host = (location.hostname || "").toLowerCase().replace(/^www\./, "");
  const isTopFrame = window === window.top;

  try {
    if (document.documentElement) {
      document.documentElement.dataset.shieldxIsolated = "1";
    }
  } catch (_) {}

  // Fallback if Safari didn't run manifest world:"MAIN"
  setTimeout(() => {
    if (document.documentElement?.dataset.shieldxMain === "1") return;
    try {
      api.runtime.sendMessage({ type: "SHIELDX_ENSURE_MAIN" }).catch?.(() => {});
    } catch (_) {}
    try {
      const s = document.createElement("script");
      s.src = api.runtime.getURL("content/inject-main.js");
      s.onload = () => s.remove();
      (document.head || document.documentElement)?.appendChild(s);
    } catch (_) {}
  }, 80);

  const BASE_COSMETIC_SELECTORS = [
    // Google Ads & GPT
    "ins.adsbygoogle",
    '[id^="google_ads_iframe"]',
    '[id^="div-gpt-ad"]',
    "[data-google-query-id]",
    "[data-ad-slot]",
    "[data-ad-client]",
    "amp-ad",
    "amp-sticky-ad",
    "amp-auto-ads",
    // Native Ad Networks
    "#taboola-below-article-thumbnails",
    '[id^="taboola-"]',
    ".trc_rbox_outer",
    ".OUTBRAIN",
    '[data-widget-id^="taboola"]',
    '[id^="mgid"]',
    ".mgbox",
    ".revcontent-widget",
    '[id^="rc-widget"]',
    // Ad Iframes
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="googleadservices.com"]',
    'iframe[src*="amazon-adsystem.com"]',
    'iframe[src*="taboola.com"]',
    'iframe[src*="outbrain.com"]',
    'iframe[src*="criteo.com"]',
    'iframe[src*="adnxs.com"]',
    'iframe[src*="exoclick.com"]',
    'iframe[src*="propellerads.com"]',
    'iframe[src*="adsterra.com"]',
    // YouTube
    "ytd-ad-slot-renderer",
    "ytd-banner-promo-renderer",
    "ytd-video-masthead-ad-v3-renderer",
    "ytd-primetime-promo-renderer",
    "ytd-statement-banner-renderer",
    "ytd-in-feed-ad-layout-renderer",
    "ytd-promoted-sparkles-web-renderer",
    "ytd-promoted-sparkles-text-search-renderer",
    "ytd-display-ad-renderer",
    "ytd-companion-slot-renderer",
    "ytd-action-companion-ad-renderer",
    "#masthead-ad",
    "#player-ads",
    "ytm-promoted-sparkles-web-renderer",
    "ytm-companion-slot-renderer",
    "ytmusic-mealbar-promo-renderer",
    ".ytp-ad-overlay-container",
    ".ytp-ad-text-overlay",
    "ytd-enforcement-message-view-model",
    // Spotify Web
    '[data-testid="ad-slot"]',
    '[data-testid="ad-info"]',
    '[data-testid="leaderboard-ad"]',
    '[data-testid="billboard-ad"]',
    '[data-testid="hpto-parent"]',
    '[data-testid="upgrade-button"]',
    'button[aria-label*="Explore Premium"]',
    ".Root__ads-container",
    '[aria-label*="Advertisement"]',
    // Social Promoted
    "shreddit-ad-post",
    'faceplate-tracker[source="ads"]',
    '[data-is-sponsored="true"]',
  ];

  const ANNOYANCE_SELECTORS = [
    "#onetrust-consent-sdk",
    "#CybotCookiebotDialog",
    "#CybotCookiebotDialogBodyUnderlay",
    ".qc-cmp2-container",
    "#didomi-host",
    ".fc-consent-root",
    '[id^="sp_message_container"]',
    ".osano-cm-window",
    "#usercentrics-root",
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    cosmetic: true,
    annoyances: true,
    youtube: true,
    spotify: true,
    popups: true,
    antiAdblock: true,
    stripParams: true,
    whitelist: [],
    zappedRules: {},
  };

  let state = Object.assign({}, DEFAULT_SETTINGS);
  let styleEl = null;
  let customStyleEl = null;
  const countedNodes = new WeakSet();
  let pendingStats = {};
  let flushTimer = null;

  function isSiteWhitelisted() {
    if (!host) return false;
    return (state.whitelist || []).some(
      (d) => host === d || host.endsWith("." + d)
    );
  }

  function isActive() {
    return Boolean(state.enabled && !isSiteWhitelisted());
  }

  function queueStat(category, count = 1) {
    if (!category || count <= 0) return;
    pendingStats[category] = (pendingStats[category] || 0) + count;
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        const batch = pendingStats;
        pendingStats = {};
        flushTimer = null;
        try {
          api.runtime.sendMessage({
            type: "SHIELDX_RECORD_EVENTS",
            events: batch,
            host,
          });
        } catch (_) {}
      }, 450);
    }
  }

  function syncToMainWorld() {
    const config = {
      enabled: state.enabled,
      whitelisted: isSiteWhitelisted(),
      youtube: state.youtube,
      spotify: state.spotify,
      popups: state.popups,
      antiAdblock: state.antiAdblock,
      stripParams: state.stripParams,
    };
    window.postMessage(
      { source: "shieldx-isolated", type: "SHIELDX_SYNC_CONFIG", config },
      "*"
    );
  }

  function applyCosmeticStyles() {
    const root = document.documentElement || document.head;
    if (!root) return;

    if (!isActive() || !state.cosmetic) {
      if (styleEl) {
        styleEl.remove();
        styleEl = null;
      }
      if (customStyleEl) {
        customStyleEl.remove();
        customStyleEl = null;
      }
      return;
    }

    const selectors = [...BASE_COSMETIC_SELECTORS];
    if (state.annoyances) {
      selectors.push(...ANNOYANCE_SELECTORS);
    }

    const css = `${selectors.join(",\n")} {\n  display: none !important;\n  visibility: hidden !important;\n  height: 0 !important;\n  min-height: 0 !important;\n  max-height: 0 !important;\n  overflow: hidden !important;\n  pointer-events: none !important;\n}`;

    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "shieldx-cosmetic-style";
      root.appendChild(styleEl);
    }
    if (styleEl.textContent !== css) {
      styleEl.textContent = css;
    }

    // Apply per-domain zapped selectors
    const zapped = (state.zappedRules && state.zappedRules[host]) || [];
    if (zapped.length > 0) {
      const customCss = `${zapped.join(",\n")} {\n  display: none !important;\n}`;
      if (!customStyleEl) {
        customStyleEl = document.createElement("style");
        customStyleEl.id = "shieldx-zapped-style";
        root.appendChild(customStyleEl);
      }
      if (customStyleEl.textContent !== customCss) {
        customStyleEl.textContent = customCss;
      }
    } else if (customStyleEl) {
      customStyleEl.remove();
      customStyleEl = null;
    }
  }

  function scanAndCleanDom() {
    if (!isActive() || !state.cosmetic || !document.body) return;

    const queryList = state.annoyances
      ? [...BASE_COSMETIC_SELECTORS, ...ANNOYANCE_SELECTORS]
      : BASE_COSMETIC_SELECTORS;

    let hiddenNow = 0;
    try {
      const matches = document.querySelectorAll(queryList.join(","));
      for (const el of matches) {
        if (!countedNodes.has(el)) {
          countedNodes.add(el);
          hiddenNow += 1;
        }
      }
    } catch (_) {}

    // Unlock scroll if annoyance overlay froze body scrolling
    if (state.annoyances && document.body) {
      const htmlStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      if (
        (htmlStyle.overflow === "hidden" || bodyStyle.overflow === "hidden") &&
        document.querySelector(ANNOYANCE_SELECTORS.join(","))
      ) {
        document.documentElement.style.setProperty("overflow", "auto", "important");
        document.body.style.setProperty("overflow", "auto", "important");
      }
    }

    if (hiddenNow > 0) {
      queueStat("cosmetic", hiddenNow);
    }

    // Spotify Web dynamic banner / right-panel ad card cleaner
    if (host === "open.spotify.com" && state.spotify) {
      document.querySelectorAll("button").forEach((btn) => {
        if (
          !countedNodes.has(btn) &&
          /^\s*explore premium\s*$/i.test(btn.textContent || "")
        ) {
          countedNodes.add(btn);
          btn.style.setProperty("display", "none", "important");
          queueStat("spotify", 1);
        }
      });

      document
        .querySelectorAll('aside, [aria-label="Now playing view"], [data-testid="NPV_Panel"]')
        .forEach((panel) => {
          const txt = panel.textContent || "";
          if (
            /your music will continue after/i.test(txt) ||
            /\badvertisement\s*[•·]/i.test(txt)
          ) {
            panel.querySelectorAll("img, a[href*='spotify.com'], [data-testid='ad-slot']").forEach((adEl) => {
              if (!countedNodes.has(adEl)) {
                countedNodes.add(adEl);
                adEl.style.setProperty("display", "none", "important");
                queueStat("spotify", 1);
              }
            });
          }
        });
    }
  }

  let scanPending = false;
  function scheduleScan() {
    if (scanPending) return;
    scanPending = true;
    requestAnimationFrame(() => {
      scanPending = false;
      scanAndCleanDom();
    });
  }

  function startObserver() {
    const root = document.documentElement;
    if (!root) {
      requestAnimationFrame(startObserver);
      return;
    }
    applyCosmeticStyles();
    const mo = new MutationObserver(() => {
      if (!styleEl || !styleEl.isConnected) applyCosmeticStyles();
      scheduleScan();
    });
    mo.observe(root, { childList: true, subtree: true });
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        applyCosmeticStyles();
        scanAndCleanDom();
      });
    } else {
      scanAndCleanDom();
    }
  }

  // Receive events from MAIN world
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "shieldx-main") {
      return;
    }
    if (event.data.type === "SHIELDX_EVENT") {
      queueStat(event.data.category || "ad", Number(event.data.count || 1));
    }
  });

  // Load state from storage
  async function loadConfig() {
    try {
      const data = await api.storage.local.get(Object.keys(DEFAULT_SETTINGS));
      state = Object.assign({}, DEFAULT_SETTINGS, data);
      syncToMainWorld();
      applyCosmeticStyles();
      scanAndCleanDom();
    } catch (_) {}
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let changed = false;
    for (const [k, change] of Object.entries(changes)) {
      if (k in DEFAULT_SETTINGS) {
        state[k] = change.newValue;
        changed = true;
      }
    }
    if (changed) {
      syncToMainWorld();
      applyCosmeticStyles();
      scanAndCleanDom();
    }
  });

  // =========================================================================
  // INTERACTIVE VISUAL ELEMENT ZAPPER (Top frame only)
  // =========================================================================
  let zapperActive = false;
  let highlightBox = null;
  let hudEl = null;
  let currentTarget = null;

  function buildCssSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) {
      return `#${CSS.escape(el.id)}`;
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.id && /^[a-zA-Z][\w-]*$/.test(cur.id)) {
        part = `#${CSS.escape(cur.id)}`;
        parts.unshift(part);
        break;
      }
      const clsList = Array.from(cur.classList || []).filter(
        (c) => c && !c.startsWith("shieldx-") && c.length < 32 && !/\d{4,}/.test(c)
      );
      if (clsList.length > 0) {
        part += "." + clsList.slice(0, 2).map((c) => CSS.escape(c)).join(".");
      } else if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter(
          (s) => s.tagName === cur.tagName
        );
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(" > ");
  }

  function stopZapper() {
    zapperActive = false;
    currentTarget = null;
    if (highlightBox) {
      highlightBox.remove();
      highlightBox = null;
    }
    if (hudEl) {
      hudEl.remove();
      hudEl = null;
    }
    document.removeEventListener("mousemove", onZapperMove, true);
    document.removeEventListener("click", onZapperClick, true);
    document.removeEventListener("keydown", onZapperKey, true);
  }

  function onZapperMove(e) {
    if (!zapperActive) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === highlightBox || el === hudEl || hudEl?.contains(el)) return;
    if (el === document.body || el === document.documentElement) return;
    currentTarget = el;
    const rect = el.getBoundingClientRect();
    Object.assign(highlightBox.style, {
      display: "block",
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  async function onZapperClick(e) {
    if (!zapperActive) return;
    if (hudEl && hudEl.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = currentTarget || e.target;
    const selector = buildCssSelector(target);
    stopZapper();

    if (selector && host) {
      const currentMap = Object.assign({}, state.zappedRules || {});
      const list = Array.isArray(currentMap[host]) ? [...currentMap[host]] : [];
      if (!list.includes(selector)) {
        list.push(selector);
        currentMap[host] = list;
        state.zappedRules = currentMap;
        await api.storage.local.set({ zappedRules: currentMap });
        applyCosmeticStyles();
        queueStat("cosmetic", 1);
      }
    }
  }

  function onZapperKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      stopZapper();
    }
  }

  function startZapper() {
    if (!isTopFrame || zapperActive || !document.body) return;
    zapperActive = true;

    highlightBox = document.createElement("div");
    Object.assign(highlightBox.style, {
      position: "fixed",
      zIndex: "2147483646",
      pointerEvents: "none",
      border: "2px solid #10b981",
      background: "rgba(16, 185, 129, 0.18)",
      borderRadius: "6px",
      boxShadow: "0 0 0 1px rgba(14, 165, 233, 0.5)",
      display: "none",
      transition: "all 60ms ease-out",
    });

    hudEl = document.createElement("div");
    hudEl.textContent = "🛡️ ShieldX Zapper · Click any ad/banner to hide forever · Esc to cancel";
    Object.assign(hudEl.style, {
      position: "fixed",
      top: "14px",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: "2147483647",
      background: "rgba(11, 16, 32, 0.94)",
      color: "#6ee7b7",
      border: "1px solid #10b981",
      borderRadius: "999px",
      padding: "9px 18px",
      fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: "12px",
      fontWeight: "600",
      boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
      pointerEvents: "none",
    });

    document.body.appendChild(highlightBox);
    document.body.appendChild(hudEl);

    document.addEventListener("mousemove", onZapperMove, true);
    document.addEventListener("click", onZapperClick, true);
    document.addEventListener("keydown", onZapperKey, true);
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === "SHIELDX_START_ZAPPER") {
      startZapper();
      sendResponse({ ok: true });
    } else if (msg.type === "SHIELDX_PING") {
      sendResponse({
        ok: true,
        host,
        mainWorldActive: document.documentElement?.dataset.shieldxMain === "1",
      });
    }
  });

  startObserver();
  loadConfig();
})();
