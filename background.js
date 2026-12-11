// SlumberTab — MV3 Service Worker
const DEFAULT_SETTINGS = {
  idleMinutes: 30,
  ignorePinned: true,
  ignoreAudible: true,
  ignoreFormDirty: true,
  autoTightenThreshold: 25,
  enabled: true,
  theme: "auto"
};

const DEFAULT_WHITELIST = ["localhost", "docs.google.com"];

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function isRestrictedUrl(url = "") {
  return !url || !/^https?:/i.test(url);
}

function hostnameOf(url = "") {
  try { return new URL(url).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; }
}

function isWhitelisted(url, whitelist = []) {
  if (!url) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const hostWithPath = host + parsed.pathname.toLowerCase();

  return whitelist.some((rule) => {
    if (typeof rule !== "string") return false;
    let clean = rule.trim().toLowerCase();
    if (!clean) return false;
    clean = clean.replace(/^https?:\/\//i, "").replace(/^www\./i, "");

    if (clean.includes("*")) {
      if (clean.startsWith("*.")) {
        const base = clean.slice(2).split("/")[0];
        if (base && (host === base || host.endsWith("." + base))) return true;
      }
      const target = clean.includes("/") ? hostWithPath : host;
      const rx = new RegExp(
        "^" + clean.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$",
        "i"
      );
      return rx.test(target);
    }

    const slashIdx = clean.indexOf("/");
    if (slashIdx !== -1) {
      const ruleHost = clean.slice(0, slashIdx);
      const rulePath = clean.slice(slashIdx);
      return (host === ruleHost || host.endsWith("." + ruleHost)) &&
        parsed.pathname.toLowerCase().startsWith(rulePath);
    }

    return host === clean || host.endsWith("." + clean);
  });
}

async function getState() {
  const res = await chrome.storage.local.get(["settings", "whitelist", "stats"]);
  const settings = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
  const whitelist = Array.isArray(res.whitelist) ? res.whitelist : [...DEFAULT_WHITELIST];
  let stats = res.stats || { date: todayKey(), snoozedToday: 0, streakDays: 1 };
  if (stats.date !== todayKey()) {
    stats = { date: todayKey(), snoozedToday: 0, streakDays: (stats.streakDays || 0) + 1 };
    await chrome.storage.local.set({ stats });
  }
  return { settings, whitelist, stats };
}

let activityLock = Promise.resolve();
function withActivityLock(fn) {
  const next = activityLock.then(fn, fn);
  activityLock = next.catch(() => {});
  return next;
}

async function getActivityMap() {
  const { tabActivity } = await chrome.storage.session.get("tabActivity");
  return tabActivity || {};
}

async function setActivityMap(map) {
  await chrome.storage.session.set({ tabActivity: map });
}

async function seedActivityAndBackfill() {
  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  await withActivityLock(async () => {
    const map = await getActivityMap();
    let changed = false;
    for (const t of tabs) {
      if (!map[t.id]) {
        map[t.id] = { lastActive: now, revisits: 0, formDirty: false };
        changed = true;
      }
    }
    if (changed) await setActivityMap(map);
  });

  for (const t of tabs) {
    if (!t.id || t.discarded || isRestrictedUrl(t.url)) continue;
    try {
      await chrome.scripting.executeScript({
        target: { tabId: t.id },
        files: ["content/form_guard.js"]
      });
    } catch {
      // Ignore tabs where scripting is disallowed (e.g. Chrome Web Store)
    }
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const { settings, whitelist, stats } = await getState();
  await chrome.storage.local.set({ settings, whitelist, stats });
  chrome.alarms.create("slumber_sweep", { periodInMinutes: 1 });
  await seedActivityAndBackfill();
});

chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create("slumber_sweep", { periodInMinutes: 1 });
  await seedActivityAndBackfill();
});

chrome.tabs.onCreated.addListener(async (tab) => {
  if (!tab.id) return;
  await withActivityLock(async () => {
    const map = await getActivityMap();
    map[tab.id] = { lastActive: Date.now(), revisits: 0, formDirty: false };
    await setActivityMap(map);
  });
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await withActivityLock(async () => {
    const map = await getActivityMap();
    const prev = map[tabId] || { lastActive: Date.now(), revisits: 0, formDirty: false };
    const withinHour = Date.now() - prev.lastActive < 3600000;
    map[tabId] = {
      lastActive: Date.now(),
      revisits: withinHour ? Math.min(prev.revisits + 1, 20) : 1,
      formDirty: prev.formDirty
    };
    await setActivityMap(map);
  });
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) {
    await withActivityLock(async () => {
      const map = await getActivityMap();
      map[tabId] = { lastActive: Date.now(), revisits: 0, formDirty: false };
      await setActivityMap(map);
    });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await withActivityLock(async () => {
    const map = await getActivityMap();
    if (map[tabId]) {
      delete map[tabId];
      await setActivityMap(map);
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "FORM_DIRTY" && sender.tab?.id) {
      const tabId = sender.tab.id;
      await withActivityLock(async () => {
        const map = await getActivityMap();
        const prev = map[tabId] || { lastActive: Date.now(), revisits: 0, formDirty: false };
        map[tabId] = { ...prev, formDirty: Boolean(msg.dirty) };
        await setActivityMap(map);
      });
      sendResponse({ ok: true });
    } else if (msg.type === "SNOOZE_OTHERS") {
      const count = await snoozeOthers(msg.windowId);
      sendResponse({ count });
    } else if (msg.type === "WAKE_ALL") {
      const count = await wakeAll(msg.windowId);
      sendResponse({ count });
    } else if (msg.type === "SNOOZE_ONE") {
      const ok = await safeDiscard(msg.tabId, Boolean(msg.force));
      sendResponse({ ok });
    } else if (msg.type === "WAKE_ONE") {
      let ok = false;
      try {
        await chrome.tabs.reload(msg.tabId);
        ok = true;
      } catch {
        ok = false;
      }
      sendResponse({ ok });
    }
  })();
  return true;
});

function getProtectionReason(tab, settings, whitelist, activityEntry) {
  if (!tab) return "Protected";
  if (tab.active) return "Active";
  if (isRestrictedUrl(tab.url)) return "Internal";
  if (settings.ignorePinned && tab.pinned) return "Pinned";
  if (settings.ignoreAudible && tab.audible) return "Audio";
  if (settings.ignoreFormDirty && activityEntry?.formDirty) return "Unsaved Form";
  if (isWhitelisted(tab.url, whitelist)) return "Whitelisted";
  return "";
}

async function safeDiscard(tabId, force = false) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || tab.discarded || isRestrictedUrl(tab.url)) return false;
    if (!force && tab.active) return false;
    if (force && tab.active) {
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      const idx = tabs.findIndex((t) => t.id === tab.id);
      const adjacent = tabs[idx + 1] || tabs[idx - 1];
      if (!adjacent) return false;
      await chrome.tabs.update(adjacent.id, { active: true });
    }
    await chrome.tabs.discard(tabId);
    const { stats } = await getState();
    stats.snoozedToday += 1;
    await chrome.storage.local.set({ stats });
    return true;
  } catch {
    return false;
  }
}

async function snoozeOthers(windowId) {
  const { settings, whitelist } = await getState();
  const map = await getActivityMap();
  const tabs = await chrome.tabs.query({ windowId });
  let count = 0;
  for (const t of tabs) {
    if (t.discarded) continue;
    const reason = getProtectionReason(t, settings, whitelist, map[t.id]);
    if (reason) continue;
    if (await safeDiscard(t.id, false)) count++;
  }
  return count;
}

async function wakeAll(windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  const sleeping = tabs.filter((t) => t.discarded);
  let count = 0;
  for (let i = 0; i < sleeping.length; i++) {
    try {
      await chrome.tabs.reload(sleeping[i].id);
      count++;
    } catch {}
    if (i < sleeping.length - 1 && sleeping.length > 2) {
      await new Promise((r) => setTimeout(r, 60));
    }
  }
  return count;
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "slumber_sweep") return;
  const { settings, whitelist } = await getState();
  if (!settings.enabled) return;

  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  const thresholdTabs = Math.max(5, Number(settings.autoTightenThreshold) || 25);
  const baseMinutes = tabs.length >= thresholdTabs
    ? Math.max(5, Math.round(settings.idleMinutes * 0.5))
    : settings.idleMinutes;

  const toDiscard = [];

  await withActivityLock(async () => {
    const map = await getActivityMap();
    let changed = false;

    for (const t of tabs) {
      if (!map[t.id]) {
        map[t.id] = { lastActive: now, revisits: 0, formDirty: false };
        changed = true;
      }
      if (t.discarded) continue;
      const info = map[t.id];
      const reason = getProtectionReason(t, settings, whitelist, info);
      if (reason) continue;

      const graceMultiplier = info.revisits >= 3 ? 2.5 : 1;
      const thresholdMs = baseMinutes * 60000 * graceMultiplier;
      if (now - info.lastActive >= thresholdMs) {
        toDiscard.push(t.id);
      }
    }

    if (changed) {
      await setActivityMap(map);
    }
  });

  for (const tabId of toDiscard) {
    await safeDiscard(tabId, false);
  }
});

chrome.commands.onCommand.addListener(async (cmd) => {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!active) return;

  if (cmd === "snooze-current") {
    const { settings, whitelist } = await getState();
    const map = await getActivityMap();
    const isProtected =
      isRestrictedUrl(active.url) ||
      (settings.ignorePinned && active.pinned) ||
      (settings.ignoreAudible && active.audible) ||
      (settings.ignoreFormDirty && map[active.id]?.formDirty) ||
      isWhitelisted(active.url, whitelist);

    if (isProtected) {
      chrome.action.setBadgeBackgroundColor({ color: "#F59E0B" });
      chrome.action.setBadgeText({ text: "SHLD", tabId: active.id });
      setTimeout(() => chrome.action.setBadgeText({ text: "", tabId: active.id }).catch(() => {}), 1500);
      return;
    }

    const tabs = await chrome.tabs.query({ windowId: active.windowId });
    const idx = tabs.findIndex((t) => t.id === active.id);
    const adjacent = tabs[idx + 1] || tabs[idx - 1];
    if (adjacent) {
      await chrome.tabs.update(adjacent.id, { active: true });
      await safeDiscard(active.id, false);
    }
  } else if (cmd === "wake-all") {
    await wakeAll(active.windowId);
  }
});
