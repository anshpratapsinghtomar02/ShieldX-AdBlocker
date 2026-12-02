(() => {
  "use strict";

  const api = globalThis.browser || globalThis.chrome;

  const masterToggle = document.getElementById("masterToggle");
  const heroCard = document.getElementById("heroCard");
  const statusTitle = document.getElementById("statusTitle");
  const statusSub = document.getElementById("statusSub");
  const siteHost = document.getElementById("siteHost");
  const whitelistBtn = document.getElementById("whitelistBtn");
  const zapperBtn = document.getElementById("zapperBtn");

  const pageBlocked = document.getElementById("pageBlocked");
  const totalBlocked = document.getElementById("totalBlocked");
  const dataSaved = document.getElementById("dataSaved");
  const mediaBlocked = document.getElementById("mediaBlocked");
  const trackerBlocked = document.getElementById("trackerBlocked");
  const privacySub = document.getElementById("privacySub");

  const customDomainForm = document.getElementById("customDomainForm");
  const customDomainInput = document.getElementById("customDomainInput");
  const customMsg = document.getElementById("customMsg");
  const customCount = document.getElementById("customCount");
  const customDomainList = document.getElementById("customDomainList");
  const zappedInfo = document.getElementById("zappedInfo");
  const clearZappedBtn = document.getElementById("clearZappedBtn");
  const resetStatsBtn = document.getElementById("resetStatsBtn");
  const tipBox = document.getElementById("tipBox");

  let dashboard = null;

  function formatNumber(n) {
    const val = Number(n || 0);
    if (val >= 1_000_000) return (val / 1_000_000).toFixed(1) + "M";
    if (val >= 10_000) return (val / 1_000).toFixed(1) + "K";
    return val.toLocaleString();
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 * 1024 * 1024) return (b / (1024 * 1024 * 1024)).toFixed(2) + " GB saved";
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + " MB saved";
    return Math.round(b / 1024) + " KB saved";
  }

  async function send(msg) {
    return api.runtime.sendMessage(msg);
  }

  function render() {
    if (!dashboard) return;
    const { settings, stats, activeTab } = dashboard;

    masterToggle.checked = Boolean(settings.enabled);
    heroCard.classList.toggle("is-off", !settings.enabled);
    heroCard.classList.toggle(
      "is-whitelisted",
      Boolean(settings.enabled && activeTab.isWhitelisted)
    );

    if (!settings.enabled) {
      statusTitle.textContent = "Protection Paused";
      statusSub.textContent = "All shields are turned off";
    } else if (activeTab.isWhitelisted) {
      statusTitle.textContent = "Site Whitelisted";
      statusSub.textContent = "Shields paused on this domain";
    } else {
      statusTitle.textContent = "Protection Active";
      statusSub.textContent = "Multi-layer shields operational";
    }

    const hasHost = Boolean(activeTab.host);
    siteHost.textContent = hasHost ? activeTab.host : "Browser Page";
    whitelistBtn.disabled = !hasHost || !settings.enabled;
    whitelistBtn.textContent = activeTab.isWhitelisted ? "Enable Here" : "Trust Site";
    zapperBtn.disabled = !hasHost || !settings.enabled || activeTab.isWhitelisted;

    // Stats
    pageBlocked.textContent = formatNumber(activeTab.stats?.total || 0);
    totalBlocked.textContent = formatNumber(stats.totalBlocked || 0);
    dataSaved.textContent = formatBytes(stats.bytesSaved || 0);
    mediaBlocked.textContent = formatNumber(
      (stats.ytAdsBlocked || 0) + (stats.spotifyAdsBlocked || 0)
    );
    trackerBlocked.textContent = formatNumber(
      (stats.trackersBlocked || 0) + (stats.popupsBlocked || 0)
    );
    privacySub.textContent = `${formatNumber(stats.privacyStripped || 0)} URLs cleaned`;

    // Shield toggles
    document.querySelectorAll("input[data-setting]").forEach((input) => {
      const key = input.dataset.setting;
      if (key.startsWith("ruleset:")) {
        const rs = key.slice(8);
        input.checked = Boolean(settings.rulesets?.[rs]);
      } else {
        input.checked = Boolean(settings[key]);
      }
      input.disabled = !settings.enabled;
    });

    // Custom blocklist
    const domains = settings.customBlocklist || [];
    customCount.textContent = String(domains.length);
    customDomainList.innerHTML = "";
    if (domains.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No custom blocked domains yet";
      customDomainList.appendChild(li);
    } else {
      for (const domain of domains) {
        const li = document.createElement("li");
        const span = document.createElement("span");
        span.textContent = domain;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "remove-btn";
        btn.textContent = "✕";
        btn.title = "Remove domain";
        btn.addEventListener("click", async () => {
          await send({ type: "SHIELDX_REMOVE_CUSTOM_DOMAIN", domain });
          await refresh();
        });
        li.appendChild(span);
        li.appendChild(btn);
        customDomainList.appendChild(li);
      }
    }

    // Zapped elements count
    const zCount = activeTab.zappedCount || 0;
    zappedInfo.textContent = `${zCount} zapped element${zCount === 1 ? "" : "s"} on this site`;
    clearZappedBtn.disabled = !hasHost || zCount === 0;

    if (tipBox) {
      if (hasHost && settings.enabled && !activeTab.isWhitelisted && !activeTab.contentReady) {
        tipBox.classList.add("warn");
        tipBox.innerHTML =
          "<strong>Action Needed:</strong> ShieldX isn't active on this tab yet. Allow <em>Always Allow on Every Website</em> in Safari Settings &rarr; Extensions &rarr; ShieldX and <strong>reload this tab</strong>.";
      } else {
        tipBox.classList.remove("warn");
        tipBox.innerHTML =
          "<strong>ShieldX Active:</strong> Page shields &amp; media interceptors are running on this tab.";
      }
    }
  }

  async function refresh() {
    try {
      const res = await send({ type: "SHIELDX_GET_DASHBOARD" });
      if (res?.ok) {
        dashboard = res;
        render();
      }
    } catch (err) {
      statusTitle.textContent = "Engine Unavailable";
      statusSub.textContent = "Reload extension in Safari";
      console.error("ShieldX popup error:", err);
    }
  }

  // Tabs
  document.querySelectorAll(".tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      tabBtn.classList.add("active");
      document.getElementById(`panel-${tabBtn.dataset.tab}`)?.classList.add("active");
    });
  });

  // Master switch
  masterToggle.addEventListener("change", async () => {
    await send({
      type: "SHIELDX_UPDATE_SETTINGS",
      patch: { enabled: masterToggle.checked },
    });
    await refresh();
  });

  // Individual shields
  document.querySelectorAll("input[data-setting]").forEach((input) => {
    input.addEventListener("change", async () => {
      const key = input.dataset.setting;
      const val = input.checked;
      const patch = key.startsWith("ruleset:")
        ? { rulesets: { [key.slice(8)]: val } }
        : { [key]: val };
      await send({ type: "SHIELDX_UPDATE_SETTINGS", patch });
      await refresh();
    });
  });

  // Whitelist current site
  whitelistBtn.addEventListener("click", async () => {
    const host = dashboard?.activeTab?.host;
    const tabId = dashboard?.activeTab?.id;
    if (!host) return;
    await send({ type: "SHIELDX_TOGGLE_WHITELIST", host, tabId });
    await refresh();
  });

  // Start visual element zapper on active tab
  zapperBtn.addEventListener("click", async () => {
    const tabId = dashboard?.activeTab?.id;
    if (typeof tabId !== "number" || tabId < 0) return;
    try {
      await api.tabs.sendMessage(tabId, { type: "SHIELDX_START_ZAPPER" });
      window.close();
    } catch (err) {
      statusSub.textContent = "Reload the page first to use Zapper";
      console.warn("ShieldX zapper start failed:", err);
    }
  });

  // Add custom blocked domain
  customDomainForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    customMsg.textContent = "";
    const domain = customDomainInput.value.trim();
    if (!domain) return;
    const res = await send({ type: "SHIELDX_ADD_CUSTOM_DOMAIN", domain });
    if (res?.ok) {
      customDomainInput.value = "";
      await refresh();
    } else {
      customMsg.textContent = res?.error || "Could not add domain";
    }
  });

  // Clear zapped rules for site
  clearZappedBtn.addEventListener("click", async () => {
    const host = dashboard?.activeTab?.host;
    if (!host) return;
    await send({ type: "SHIELDX_CLEAR_ZAPPED", host });
    await refresh();
  });

  // Reset stats
  resetStatsBtn.addEventListener("click", async () => {
    await send({ type: "SHIELDX_RESET_STATS" });
    await refresh();
  });

  refresh();
})();
