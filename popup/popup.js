// SlumberTab Popup Controller
const $ = (id) => document.getElementById(id);

const DEFAULT_SETTINGS = {
  idleMinutes: 30,
  ignorePinned: true,
  ignoreAudible: true,
  ignoreFormDirty: true,
  autoTightenThreshold: 25,
  enabled: true,
  theme: "auto"
};

let toastTimer = null;
function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1900);
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function isRestrictedUrl(url = "") {
  return !url || !/^https?:/i.test(url);
}

function hostOf(url = "") {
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

function getTabBadge(tab, settings, whitelist, activity) {
  if (tab.active) return { label: "Active", cls: "pill", protected: true };
  if (isRestrictedUrl(tab.url)) return { label: "Internal", cls: "pill muted", protected: true };
  if (settings.ignorePinned && tab.pinned) return { label: "Pinned", cls: "pill", protected: true };
  if (settings.ignoreAudible && tab.audible) return { label: "Audio", cls: "pill accent", protected: true };
  if (settings.ignoreFormDirty && activity?.formDirty) return { label: "Unsaved Form", cls: "pill warn", protected: true };
  if (isWhitelisted(tab.url, whitelist)) return { label: "Whitelisted", cls: "pill accent", protected: true };
  const idleMin = activity?.lastActive ? Math.max(0, Math.floor((Date.now() - activity.lastActive) / 60000)) : 0;
  return { label: idleMin > 0 ? `Idle ${idleMin}m` : "Awake", cls: "pill muted", protected: false };
}

async function render() {
  const [{ settings = {}, whitelist = [], stats = {} }, { tabActivity = {} }, tabs] = await Promise.all([
    chrome.storage.local.get(["settings", "whitelist", "stats"]),
    chrome.storage.session.get("tabActivity"),
    chrome.tabs.query({ currentWindow: true })
  ]);

  const s = { ...DEFAULT_SETTINGS, ...settings };
  document.documentElement.dataset.theme = s.theme;

  $("masterToggle").checked = s.enabled;
  $("shieldPinned").checked = s.ignorePinned;
  $("shieldAudible").checked = s.ignoreAudible;
  $("shieldForm").checked = s.ignoreFormDirty;
  if (document.activeElement !== $("autoTightenInput")) {
    $("autoTightenInput").value = s.autoTightenThreshold;
  }
  $("todayBadge").textContent = `${stats.snoozedToday || 0} snoozed today`;

  document.querySelectorAll("#timerGroup .seg-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.min) === Number(s.idleMinutes));
  });

  const awakeTabs = tabs.filter((t) => !t.discarded);
  const napping = tabs.length - awakeTabs.length;
  $("awakeCount").textContent = awakeTabs.length;
  $("napCount").textContent = napping;
  $("ramSaved").textContent = tabs.length;
  $("memEstimateNote").textContent = napping > 0
    ? `${napping} napping · est. ~${napping * 50}–${napping * 80} MB freed`
    : "Napping tabs release memory natively (~50+ MB est./tab)";

  $("awakeListBadge").textContent = awakeTabs.length;
  const awakeList = $("awakeTabsList");
  awakeList.textContent = "";
  if (!awakeTabs.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "All tabs in this window are napping.";
    awakeList.appendChild(empty);
  } else {
    awakeTabs.forEach((tab) => {
      const row = document.createElement("div");
      row.className = "list-item";

      const title = document.createElement("span");
      title.className = "tab-title truncate";
      title.textContent = tab.title || hostOf(tab.url) || tab.url || "Untitled";
      title.title = tab.url || "";

      const meta = document.createElement("div");
      meta.className = "tab-meta";

      const info = getTabBadge(tab, s, whitelist, tabActivity[tab.id]);
      const badge = document.createElement("span");
      badge.className = info.cls;
      badge.textContent = info.label;
      meta.appendChild(badge);

      if (!isRestrictedUrl(tab.url)) {
        const snoozeBtn = document.createElement("button");
        snoozeBtn.className = "btn btn-xs";
        snoozeBtn.textContent = "Snooze";
        snoozeBtn.title = info.protected ? "Force snooze this tab now" : "Snooze tab now";
        snoozeBtn.addEventListener("click", async () => {
          const res = await chrome.runtime.sendMessage({ type: "SNOOZE_ONE", tabId: tab.id, force: true });
          showToast(res?.ok ? "Tab tucked to sleep" : "Cannot snooze this tab");
          render();
        });
        meta.appendChild(snoozeBtn);
      }

      row.append(title, meta);
      awakeList.appendChild(row);
    });
  }

  const chips = $("whitelistChips");
  chips.textContent = "";
  if (!whitelist.length) {
    const em = document.createElement("span");
    em.className = "sub";
    em.textContent = "No protected domains yet.";
    chips.appendChild(em);
  } else {
    whitelist.forEach((domain) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      const txt = document.createElement("span");
      txt.textContent = domain;
      const del = document.createElement("button");
      del.textContent = "×";
      del.setAttribute("aria-label", `Remove ${domain}`);
      del.addEventListener("click", async () => {
        const next = whitelist.filter((d) => d !== domain);
        await chrome.storage.local.set({ whitelist: next });
        showToast(`Removed ${domain}`);
        render();
      });
      chip.append(txt, del);
      chips.appendChild(chip);
    });
  }
}

async function updateSettings(patch) {
  const { settings = {} } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings, ...patch } });
  render();
}

async function addDomainFromInput() {
  let raw = $("domInput").value.trim().toLowerCase();
  raw = raw.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  if (!raw) return showToast("Enter a domain (e.g. notion.so)");
  const { whitelist = [] } = await chrome.storage.local.get("whitelist");
  if (!whitelist.includes(raw)) {
    whitelist.push(raw);
    await chrome.storage.local.set({ whitelist });
    $("domInput").value = "";
    showToast(`Protected ${raw}`);
    render();
  } else {
    showToast(`${raw} already protected`);
  }
}

$("masterToggle").addEventListener("change", (e) => {
  updateSettings({ enabled: e.target.checked });
  showToast(e.target.checked ? "Auto-Suspend Active" : "Auto-Suspend Paused");
});

$("shieldPinned").addEventListener("change", (e) => updateSettings({ ignorePinned: e.target.checked }));
$("shieldAudible").addEventListener("change", (e) => updateSettings({ ignoreAudible: e.target.checked }));
$("shieldForm").addEventListener("change", (e) => updateSettings({ ignoreFormDirty: e.target.checked }));

$("autoTightenInput").addEventListener("change", (e) => {
  const val = Math.min(200, Math.max(5, Math.round(Number(e.target.value) || 25)));
  e.target.value = val;
  updateSettings({ autoTightenThreshold: val });
  showToast(`Auto-tighten at ${val} tabs`);
});

document.querySelectorAll("#timerGroup .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    updateSettings({ idleMinutes: Number(btn.dataset.min) });
    showToast(`Sleep timer: ${btn.textContent}`);
  });
});

$("snoozeOthersBtn").addEventListener("click", async () => {
  const win = await chrome.windows.getCurrent();
  const res = await chrome.runtime.sendMessage({ type: "SNOOZE_OTHERS", windowId: win.id });
  showToast(`Tucked ${res?.count || 0} tab(s) to sleep`);
  render();
});

$("wakeAllBtn").addEventListener("click", async () => {
  const win = await chrome.windows.getCurrent();
  const res = await chrome.runtime.sendMessage({ type: "WAKE_ALL", windowId: win.id });
  showToast(`Woke ${res?.count || 0} tab(s)`);
  render();
});

$("protectCurrentBtn").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = hostOf(tab?.url);
  if (!host) return showToast("Cannot protect internal page");
  const { whitelist = [] } = await chrome.storage.local.get("whitelist");
  if (!whitelist.includes(host)) {
    whitelist.push(host);
    await chrome.storage.local.set({ whitelist });
    showToast(`Protected ${host}`);
    render();
  } else {
    showToast(`${host} already protected`);
  }
});

$("addDomBtn").addEventListener("click", addDomainFromInput);
$("domInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addDomainFromInput();
  }
});

$("clearWhitelistBtn").addEventListener("click", () => {
  $("clearWhitelistConfirm").classList.remove("hidden");
});
$("cancelClearWhitelistBtn").addEventListener("click", () => {
  $("clearWhitelistConfirm").classList.add("hidden");
});
$("confirmClearWhitelistBtn").addEventListener("click", async () => {
  $("clearWhitelistConfirm").classList.add("hidden");
  await chrome.storage.local.set({ whitelist: [] });
  showToast("Protected sites cleared");
  render();
});

$("resetStatsBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ stats: { date: todayKey(), snoozedToday: 0, streakDays: 1 } });
  showToast("Stats reset");
  render();
});

$("resetSettingsBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
  showToast("Settings restored to defaults");
  render();
});

$("themeBtn").addEventListener("click", async () => {
  const { settings = {} } = await chrome.storage.local.get("settings");
  const next = settings.theme === "dark" ? "light" : settings.theme === "light" ? "auto" : "dark";
  await updateSettings({ theme: next });
  showToast(`Theme: ${next}`);
});

$("exportBtn").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(null);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "slumbertab-backup.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Backup exported");
});

$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const update = {};
    if (parsed.settings && typeof parsed.settings === "object") {
      update.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
    }
    if (Array.isArray(parsed.whitelist)) {
      update.whitelist = parsed.whitelist.filter((d) => typeof d === "string" && d.trim());
    }
    await chrome.storage.local.set(update);
    showToast("Backup imported!");
    render();
  } catch {
    showToast("Invalid JSON backup");
  }
  e.target.value = "";
});

render();
