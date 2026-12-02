const api = globalThis.browser || globalThis.chrome;

const ALL_RULESETS = [
  "ad_rules",
  "tracker_rules",
  "annoyance_rules",
  "privacy_rules",
];

const ALL_SUB_RESOURCES = [
  "script",
  "xmlhttprequest",
  "image",
  "sub_frame",
  "media",
  "ping",
  "stylesheet",
  "font",
  "websocket",
  "other",
];

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "ultra",
  rulesets: {
    ad_rules: true,
    tracker_rules: true,
    annoyance_rules: true,
    privacy_rules: true,
  },
  cosmetic: true,
  annoyances: true,
  youtube: true,
  spotify: true,
  popups: true,
  antiAdblock: true,
  stripParams: true,
  whitelist: [],
  customBlocklist: [],
  zappedRules: {},
};

const DEFAULT_STATS = {
  totalBlocked: 0,
  adsBlocked: 0,
  trackersBlocked: 0,
  ytAdsBlocked: 0,
  spotifyAdsBlocked: 0,
  popupsBlocked: 0,
  privacyStripped: 0,
  bytesSaved: 0,
};

const tabCounts = new Map();
let cachedSettings = null;
let cachedStats = null;
let statsFlushTimer = null;

function emptyTabStats() {
  return {
    total: 0,
    ads: 0,
    trackers: 0,
    yt: 0,
    spotify: 0,
    popups: 0,
    privacy: 0,
    cosmetic: 0,
    dnrSeen: 0,
  };
}

function getHostname(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

function normalizeDomain(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split("?")[0]
    .replace(/[^a-z0-9.-]/g, "");
}

async function ensureInitialized() {
  const data = await api.storage.local.get(null);
  let dirty = false;
  const next = {};

  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in data)) {
      next[k] = structuredClone(v);
      dirty = true;
    }
  }
  if (!data.stats) {
    next.stats = Object.assign({}, DEFAULT_STATS);
    dirty = true;
  }

  if (dirty) {
    await api.storage.local.set(next);
  }

  const merged = Object.assign({}, DEFAULT_SETTINGS, data, next);
  cachedSettings = merged;
  cachedStats = Object.assign({}, DEFAULT_STATS, data.stats || next.stats || {});
  return { settings: cachedSettings, stats: cachedStats };
}

async function getState() {
  if (!cachedSettings || !cachedStats) {
    return ensureInitialized();
  }
  return { settings: cachedSettings, stats: cachedStats };
}

function scheduleStatsPersist() {
  if (statsFlushTimer) return;
  statsFlushTimer = setTimeout(async () => {
    statsFlushTimer = null;
    if (cachedStats) {
      try {
        await api.storage.local.set({ stats: cachedStats });
      } catch (_) {}
    }
  }, 600);
}

function recordCount(tabId, category, count = 1) {
  if (!cachedStats) return;
  const n = Math.max(1, Number(count) || 1);

  cachedStats.totalBlocked += n;
  cachedStats.bytesSaved += n * (category === "youtube" ? 180000 : 42000);

  if (category === "tracker" || category === "trackers") {
    cachedStats.trackersBlocked += n;
  } else if (category === "youtube" || category === "yt") {
    cachedStats.ytAdsBlocked += n;
    cachedStats.adsBlocked += n;
  } else if (category === "spotify") {
    cachedStats.spotifyAdsBlocked += n;
    cachedStats.adsBlocked += n;
  } else if (category === "popup" || category === "popups") {
    cachedStats.popupsBlocked += n;
    cachedStats.adsBlocked += n;
  } else if (category === "privacy") {
    cachedStats.privacyStripped += n;
  } else {
    cachedStats.adsBlocked += n;
  }
  scheduleStatsPersist();

  if (typeof tabId === "number" && tabId >= 0) {
    const entry = tabCounts.get(tabId) || emptyTabStats();
    entry.total += n;
    if (category === "tracker" || category === "trackers") entry.trackers += n;
    else if (category === "youtube" || category === "yt") entry.yt += n;
    else if (category === "spotify") entry.spotify += n;
    else if (category === "popup" || category === "popups") entry.popups += n;
    else if (category === "privacy") entry.privacy += n;
    else if (category === "cosmetic") entry.cosmetic += n;
    else entry.ads += n;
    tabCounts.set(tabId, entry);
    updateBadge(tabId);
  }
}

async function updateBadge(tabId, urlHint) {
  if (typeof tabId !== "number" || tabId < 0) return;
  try {
    const { settings } = await getState();
    let host = urlHint ? getHostname(urlHint) : "";
    if (!host) {
      try {
        const tab = await api.tabs.get(tabId);
        host = getHostname(tab?.url || "");
      } catch (_) {}
    }

    const whitelisted =
      host &&
      (settings.whitelist || []).some(
        (d) => host === d || host.endsWith("." + d)
      );

    if (!settings.enabled || whitelisted) {
      await api.action.setBadgeText({ tabId, text: whitelisted ? "OK" : "OFF" });
      await api.action.setBadgeBackgroundColor({
        tabId,
        color: whitelisted ? "#3b82f6" : "#64748b",
      });
      return;
    }

    const counts = tabCounts.get(tabId);
    const total = counts ? counts.total : 0;
    const text = total > 0 ? (total > 999 ? "999+" : String(total)) : "";
    await api.action.setBadgeText({ tabId, text });
    await api.action.setBadgeBackgroundColor({ tabId, color: "#10b981" });
  } catch (_) {}
}

async function syncBlockingEngine() {
  if (!api.declarativeNetRequest) return;
  const { settings } = await getState();

  // 1. Sync static rulesets
  const toEnable = [];
  const toDisable = [];
  for (const id of ALL_RULESETS) {
    const wantOn =
      settings.enabled &&
      Boolean(settings.rulesets ? settings.rulesets[id] : true) &&
      (id !== "privacy_rules" || settings.stripParams !== false) &&
      (id !== "annoyance_rules" || settings.annoyances !== false);
    if (wantOn) toEnable.push(id);
    else toDisable.push(id);
  }

  try {
    await api.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: toEnable,
      disableRulesetIds: toDisable,
    });
  } catch (err) {
    // Fallback if a browser rejects privacy_rules queryTransform
    try {
      await api.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: toEnable.filter((id) => id !== "privacy_rules"),
        disableRulesetIds: [...toDisable, "privacy_rules"],
      });
    } catch (e2) {
      console.warn("ShieldX ruleset sync error:", err, e2);
    }
  }

  // 2. Sync dynamic rules (whitelist allow rules + custom user blocklist)
  try {
    const existing = await api.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing.map((r) => r.id);
    const addRules = [];

    if (settings.enabled) {
      // Whitelist allow rules (IDs 10000+)
      let allowId = 10000;
      for (const rawDomain of settings.whitelist || []) {
        const domain = normalizeDomain(rawDomain);
        if (!domain) continue;
        addRules.push({
          id: allowId++,
          priority: 100,
          action: { type: "allow" },
          condition: {
            initiatorDomains: [domain],
            resourceTypes: [...ALL_SUB_RESOURCES, "main_frame"],
          },
        });
      }

      // Custom domain blocklist (IDs 20000+)
      let blockId = 20000;
      for (const rawDomain of settings.customBlocklist || []) {
        const domain = normalizeDomain(rawDomain);
        if (!domain) continue;
        addRules.push({
          id: blockId++,
          priority: 10,
          action: { type: "block" },
          condition: {
            urlFilter: `||${domain}^`,
            resourceTypes: ALL_SUB_RESOURCES,
          },
        });
      }
    }

    await api.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules,
    });
  } catch (err) {
    console.warn("ShieldX dynamic rules sync error:", err);
  }
}

// Track DNR matches when feedback API is active
if (api.declarativeNetRequest?.onRuleMatchedDebug?.addListener) {
  try {
    api.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
      const ruleset = info?.rule?.rulesetId || "";
      const tabId = info?.request?.tabId;
      let category = "ad";
      if (ruleset === "tracker_rules") category = "tracker";
      else if (ruleset === "privacy_rules") category = "privacy";
      else if (ruleset === "annoyance_rules") category = "ad";
      recordCount(tabId, category, 1);
    });
  } catch (_) {}
}

// Reconcile matched rules via getMatchedRules for browsers where debug listener isn't fired
async function reconcileMatchedRulesForTab(tabId) {
  if (!api.declarativeNetRequest?.getMatchedRules || typeof tabId !== "number" || tabId < 0) {
    return;
  }
  try {
    const res = await api.declarativeNetRequest.getMatchedRules({ tabId });
    const count = Array.isArray(res?.rulesMatchedInfo) ? res.rulesMatchedInfo.length : 0;
    const entry = tabCounts.get(tabId) || emptyTabStats();
    if (count > entry.dnrSeen) {
      const delta = count - entry.dnrSeen;
      entry.dnrSeen = count;
      tabCounts.set(tabId, entry);
      recordCount(tabId, "ad", delta);
    }
  } catch (_) {}
}

api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" && changeInfo.url) {
    tabCounts.set(tabId, emptyTabStats());
    updateBadge(tabId, changeInfo.url);
  } else if (changeInfo.status === "complete") {
    reconcileMatchedRulesForTab(tabId);
    updateBadge(tabId, tab?.url);
  }
});

api.tabs.onRemoved.addListener((tabId) => {
  tabCounts.delete(tabId);
});

api.tabs.onActivated.addListener(({ tabId }) => {
  reconcileMatchedRulesForTab(tabId);
  updateBadge(tabId);
});

api.runtime.onInstalled.addListener(async () => {
  await ensureInitialized();
  await syncBlockingEngine();
});

api.runtime.onStartup?.addListener(async () => {
  await ensureInitialized();
  await syncBlockingEngine();
});

// Initialize immediately on service worker wake
ensureInitialized().then(() => syncBlockingEngine());

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  (async () => {
    const { settings, stats } = await getState();

    if (msg.type === "SHIELDX_RECORD_EVENTS") {
      const tabId = sender?.tab?.id;
      const events = msg.events || {};
      for (const [cat, count] of Object.entries(events)) {
        recordCount(tabId, cat, count);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "SHIELDX_ENSURE_MAIN") {
      const tabId = sender?.tab?.id;
      if (typeof tabId === "number" && tabId >= 0 && api.scripting?.executeScript) {
        try {
          await api.scripting.executeScript({
            target: { tabId, allFrames: true },
            world: "MAIN",
            files: ["content/inject-main.js"],
          });
        } catch (_) {}
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "SHIELDX_GET_DASHBOARD") {
      let activeTab = null;
      try {
        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        activeTab = tabs[0] || null;
      } catch (_) {}

      const tabId = activeTab?.id ?? -1;
      const host = getHostname(activeTab?.url || "");
      let contentReady = false;
      let mainWorldActive = false;

      if (tabId >= 0 && host) {
        await reconcileMatchedRulesForTab(tabId);
        try {
          const ping = await api.tabs.sendMessage(tabId, { type: "SHIELDX_PING" });
          contentReady = Boolean(ping?.ok);
          mainWorldActive = Boolean(ping?.mainWorldActive);
        } catch (_) {}
      }
      const tabStats = tabCounts.get(tabId) || emptyTabStats();
      const isWhitelisted =
        Boolean(host) &&
        (settings.whitelist || []).some(
          (d) => host === d || host.endsWith("." + d)
        );
      const zappedCount = host
        ? ((settings.zappedRules && settings.zappedRules[host]) || []).length
        : 0;

      sendResponse({
        ok: true,
        settings,
        stats: cachedStats,
        activeTab: {
          id: tabId,
          host,
          url: activeTab?.url || "",
          isWhitelisted,
          contentReady,
          mainWorldActive,
          zappedCount,
          stats: tabStats,
        },
      });
      return;
    }

    if (msg.type === "SHIELDX_UPDATE_SETTINGS") {
      const patch = msg.patch || {};
      const updated = Object.assign({}, settings, patch);
      if (patch.rulesets) {
        updated.rulesets = Object.assign({}, settings.rulesets, patch.rulesets);
      }
      cachedSettings = updated;
      const toSave = patch.rulesets
        ? Object.assign({}, patch, { rulesets: updated.rulesets })
        : patch;
      await api.storage.local.set(toSave);
      await syncBlockingEngine();

      try {
        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        if (tabs[0]?.id >= 0) await updateBadge(tabs[0].id, tabs[0].url);
      } catch (_) {}

      sendResponse({ ok: true, settings: cachedSettings });
      return;
    }

    if (msg.type === "SHIELDX_TOGGLE_WHITELIST") {
      const host = normalizeDomain(msg.host);
      if (!host) {
        sendResponse({ ok: false, error: "Invalid domain" });
        return;
      }
      const list = [...(settings.whitelist || [])];
      const idx = list.indexOf(host);
      let isWhitelisted = false;
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(host);
        isWhitelisted = true;
      }
      cachedSettings.whitelist = list;
      await api.storage.local.set({ whitelist: list });
      await syncBlockingEngine();

      if (typeof msg.tabId === "number" && msg.tabId >= 0) {
        await updateBadge(msg.tabId);
      }
      sendResponse({ ok: true, isWhitelisted, whitelist: list });
      return;
    }

    if (msg.type === "SHIELDX_ADD_CUSTOM_DOMAIN") {
      const domain = normalizeDomain(msg.domain);
      if (!domain || !domain.includes(".")) {
        sendResponse({ ok: false, error: "Enter a valid domain (e.g. ads.example.com)" });
        return;
      }
      const list = [...(settings.customBlocklist || [])];
      if (!list.includes(domain)) {
        list.unshift(domain);
        cachedSettings.customBlocklist = list;
        await api.storage.local.set({ customBlocklist: list });
        await syncBlockingEngine();
      }
      sendResponse({ ok: true, customBlocklist: list });
      return;
    }

    if (msg.type === "SHIELDX_REMOVE_CUSTOM_DOMAIN") {
      const domain = normalizeDomain(msg.domain);
      const list = (settings.customBlocklist || []).filter((d) => d !== domain);
      cachedSettings.customBlocklist = list;
      await api.storage.local.set({ customBlocklist: list });
      await syncBlockingEngine();
      sendResponse({ ok: true, customBlocklist: list });
      return;
    }

    if (msg.type === "SHIELDX_CLEAR_ZAPPED") {
      const host = normalizeDomain(msg.host);
      const zappedRules = Object.assign({}, settings.zappedRules || {});
      if (host && host in zappedRules) {
        delete zappedRules[host];
        cachedSettings.zappedRules = zappedRules;
        await api.storage.local.set({ zappedRules });
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "SHIELDX_RESET_STATS") {
      cachedStats = Object.assign({}, DEFAULT_STATS);
      tabCounts.clear();
      await api.storage.local.set({ stats: cachedStats });
      sendResponse({ ok: true, stats: cachedStats });
      return;
    }

    sendResponse({ ok: false, error: "Unknown action" });
  })();

  return true;
});
