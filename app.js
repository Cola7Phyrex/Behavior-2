const STORAGE_KEY = "behavior2.habits.v1";
const SYNC_SETTINGS_KEY = "behavior2.sync.settings.v1";
const DEFAULT_MILESTONES = {
  5: "初出茅庐",
  10: "坚持不懈",
  15: "势头渐起",
  20: "稳定输出",
  25: "习惯成形",
  50: "高度自律",
  100: "长期主义者",
};

const state = {
  habits: [],
  selectedHabitId: null,
  statsHabitId: null,
  activeTab: "checkin",
  chartRange: "week",
  holdTimer: null,
  holdTriggered: false,
  suppressChipClick: false,
  lastSavedAt: null,
  syncEndpoint: "",
  syncSecret: "",
  syncBusy: false,
  syncStatus: "未配置同步地址",
  syncHint: "",
  lastSyncAt: null,
};

const ui = {
  habitStrip: document.getElementById("habitStrip"),
  habitEmptyState: document.getElementById("habitEmptyState"),
  addHabitButton: document.getElementById("addHabitButton"),
  renameHabitButton: document.getElementById("renameHabitButton"),
  checkinButton: document.getElementById("checkinButton"),
  buttonStateLabel: document.getElementById("buttonStateLabel"),
  buttonDayLabel: document.getElementById("buttonDayLabel"),
  habitStatusText: document.getElementById("habitStatusText"),
  weekGrid: document.getElementById("weekGrid"),
  weekCaption: document.getElementById("weekCaption"),
  statsHabitStrip: document.getElementById("statsHabitStrip"),
  statsHabitEmptyState: document.getElementById("statsHabitEmptyState"),
  statsHabitTitle: document.getElementById("statsHabitTitle"),
  statsOverview: document.getElementById("statsOverview"),
  heatmap: document.getElementById("heatmap"),
  chartLabel: document.getElementById("chartLabel"),
  milestoneSummary: document.getElementById("milestoneSummary"),
  milestoneList: document.getElementById("milestoneList"),
  addMilestoneButton: document.getElementById("addMilestoneButton"),
  exportButton: document.getElementById("exportButton"),
  importInput: document.getElementById("importInput"),
  storageGrid: document.getElementById("storageGrid"),
  particleLayer: document.getElementById("particleLayer"),
  chartRangeToggle: document.getElementById("chartRangeToggle"),
  syncEndpointInput: document.getElementById("syncEndpointInput"),
  syncSecretInput: document.getElementById("syncSecretInput"),
  saveSyncSettingsButton: document.getElementById("saveSyncSettingsButton"),
  pushToMacButton: document.getElementById("pushToMacButton"),
  pullFromMacButton: document.getElementById("pullFromMacButton"),
  syncStatusText: document.getElementById("syncStatusText"),
  syncHintText: document.getElementById("syncHintText"),
  tabButtons: [...document.querySelectorAll(".tab-button")],
  panels: [...document.querySelectorAll(".tab-panel")],
};

init();

async function init() {
  loadState();
  loadSyncSettings();
  bindEvents();
  render();
  registerServiceWorker();
  hydrateInitialState();
}

function hydrateInitialState() {
  if (!state.habits.length) {
    createHabit("晨间拉伸");
  }
  render();
}

function bindEvents() {
  ui.addHabitButton.addEventListener("click", handleAddHabit);
  ui.renameHabitButton.addEventListener("click", handleRenameHabit);
  ui.checkinButton.addEventListener("pointerdown", startHoldCheckin);
  ui.checkinButton.addEventListener("pointerup", cancelHoldCheckin);
  ui.checkinButton.addEventListener("pointerleave", cancelHoldCheckin);
  ui.checkinButton.addEventListener("pointercancel", cancelHoldCheckin);
  ui.exportButton.addEventListener("click", exportData);
  ui.importInput.addEventListener("change", importData);
  ui.addMilestoneButton.addEventListener("click", handleAddMilestone);
  ui.saveSyncSettingsButton.addEventListener("click", handleSaveSyncSettings);
  ui.pushToMacButton.addEventListener("click", handlePushToMac);
  ui.pullFromMacButton.addEventListener("click", handlePullFromMac);

  ui.chartRangeToggle.addEventListener("click", (event) => {
    const button = event.target.closest("[data-range]");
    if (!button) return;
    state.chartRange = button.dataset.range;
    renderStats();
  });

  ui.tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.activeTab = button.dataset.target;
      renderTabs();
    });
  });

}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    applyPayloadToState(JSON.parse(raw));
  } catch (error) {
    console.error("Failed to load state", error);
  }
}

function loadSyncSettings() {
  try {
    const raw = localStorage.getItem(SYNC_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.syncEndpoint = typeof parsed.syncEndpoint === "string" ? parsed.syncEndpoint : "";
      state.syncSecret = typeof parsed.syncSecret === "string" ? parsed.syncSecret : "";
    }
  } catch (error) {
    console.error("Failed to load sync settings", error);
  }
  updateSyncHint();
}

function saveState(options = {}) {
  const savedAt = new Date().toISOString();
  state.lastSavedAt = savedAt;
  const payload = serializeState({ savedAt });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  if (!options.skipSync) {
    state.syncStatus = resolveSyncEndpoint()
      ? "本地已保存。配置可用后可手动同步到 Mac。"
      : "本地已保存";
    renderDataTab();
  }
}

function createHabit(name) {
  const habit = {
    id: `habit_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
    name,
    createdAt: new Date().toISOString(),
    records: [],
    milestones: { ...DEFAULT_MILESTONES },
    totalAdjust: 0,
  };
  state.habits.unshift(habit);
  state.selectedHabitId = habit.id;
  state.statsHabitId = habit.id;
  saveState();
  return habit;
}

function getSelectedHabit() {
  return state.habits.find((habit) => habit.id === state.selectedHabitId) || null;
}

function getStatsHabit() {
  return state.habits.find((habit) => habit.id === state.statsHabitId) || null;
}

function handleAddHabit() {
  const name = window.prompt("输入新的习惯名称");
  if (!name || !name.trim()) return;
  createHabit(name.trim());
  render();
}

function handleRenameHabit() {
  const habit = getSelectedHabit();
  if (!habit) return;
  const action = window.prompt("输入新名称，或输入 DELETE 删除该习惯", habit.name);
  if (!action) return;
  if (action.trim().toUpperCase() === "DELETE") {
    const confirmed = window.confirm(`删除习惯「${habit.name}」？此操作不会删除导出的备份文件。`);
    if (!confirmed) return;
    state.habits = state.habits.filter((item) => item.id !== habit.id);
    state.selectedHabitId = state.habits[0]?.id || null;
    if (state.statsHabitId === habit.id) {
      state.statsHabitId = state.habits[0]?.id || null;
    }
    saveState();
    render();
    return;
  }
  habit.name = action.trim();
  saveState();
  render();
}

function startHoldCheckin(event) {
  if (!getSelectedHabit()) return;
  event.preventDefault();
  state.holdTriggered = false;
  ui.checkinButton.classList.add("is-holding");
  state.holdTimer = window.setTimeout(() => {
    state.holdTriggered = true;
    toggleTodayRecord();
    ui.checkinButton.classList.remove("is-holding");
  }, 1000);
}

function cancelHoldCheckin() {
  window.clearTimeout(state.holdTimer);
  state.holdTimer = null;
  ui.checkinButton.classList.remove("is-holding");
  window.setTimeout(() => {
    state.holdTriggered = false;
  }, 50);
}

function toggleTodayRecord(date = todayKey()) {
  const habit = getSelectedHabit();
  if (!habit) return;
  toggleRecordForHabit(habit.id, date, true);
}

function render() {
  renderTabs();
  renderHabits();
  renderCheckin();
  renderWeek();
  renderStats();
  renderDataTab();
}

function renderTabs() {
  ui.tabButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.target === state.activeTab);
  });
  ui.panels.forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.tab === state.activeTab);
  });
}

function renderHabits() {
  const selectedHabit = getSelectedHabit();
  ui.habitStrip.innerHTML = "";
  ui.habitEmptyState.hidden = state.habits.length > 0;
  const template = document.getElementById("habitChipTemplate");
  state.habits.forEach((habit) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.querySelector(".habit-chip-name").textContent = habit.name;
    node.classList.toggle("is-active", habit.id === selectedHabit?.id);
    node.classList.toggle("is-complete", isHabitCompleteOn(habit, todayKey()));
    node.addEventListener("click", () => {
      if (state.suppressChipClick) {
        state.suppressChipClick = false;
        return;
      }
      if (habit.id === state.selectedHabitId) {
        handleRenameHabit();
        return;
      }
      state.selectedHabitId = habit.id;
      saveState();
      render();
    });
    node.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      state.selectedHabitId = habit.id;
      handleRenameHabit();
    });
    let longPressTimer;
    node.addEventListener("pointerdown", () => {
      state.suppressChipClick = false;
      longPressTimer = window.setTimeout(() => {
        state.suppressChipClick = true;
        const confirmed = window.confirm(`删除习惯「${habit.name}」？`);
        if (confirmed) {
          state.habits = state.habits.filter((item) => item.id !== habit.id);
          state.selectedHabitId = state.habits[0]?.id || null;
          if (state.statsHabitId === habit.id) {
            state.statsHabitId = state.habits[0]?.id || null;
          }
          saveState();
          render();
        }
      }, 700);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((name) => {
      node.addEventListener(name, () => window.clearTimeout(longPressTimer));
    });
    ui.habitStrip.appendChild(node);
  });
}

function renderCheckin() {
  const habit = getSelectedHabit();
  const isComplete = habit ? isHabitCompleteOn(habit, todayKey()) : false;
  ui.renameHabitButton.textContent = habit ? habit.name : "请选择一个习惯";
  ui.buttonDayLabel.textContent = new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date());
  ui.buttonStateLabel.textContent = isComplete ? "Done" : "Hold";
  ui.habitStatusText.textContent = habit
    ? isComplete ? "今天已完成，长按 1 秒可取消。" : "长按 1 秒记录今天完成。"
    : "先创建一个习惯，再开始打卡。";
  ui.checkinButton.classList.toggle("is-complete", isComplete);
  ui.checkinButton.disabled = !habit;
}

function renderWeek() {
  const habit = getSelectedHabit();
  const weekDates = getWeekDates(new Date());
  ui.weekGrid.innerHTML = "";
  ui.weekCaption.textContent = `${formatDate(weekDates[0]).slice(5)} - ${formatDate(weekDates[6]).slice(5)}`;
  weekDates.forEach((date) => {
    const key = formatDate(date);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-tile";
    if (habit && isHabitCompleteOn(habit, key)) button.classList.add("is-complete");
    if (key === todayKey()) button.classList.add("is-today");
    button.innerHTML = `<span>${date.getDate()}</span>`;
    button.addEventListener("click", () => {
      if (!habit) return;
      toggleTodayRecord(key);
    });
    ui.weekGrid.appendChild(button);
  });
}

function renderStats() {
  renderStatsHabits();
  renderOverviewCards();
  renderHeatmap();
  renderMilestones();
  [...ui.chartRangeToggle.querySelectorAll(".segmented-button")].forEach((button) => {
    button.classList.toggle("is-active", button.dataset.range === state.chartRange);
  });
}

function renderStatsHabits() {
  const statsHabit = getStatsHabit();
  ui.statsHabitStrip.innerHTML = "";
  ui.statsHabitEmptyState.hidden = state.habits.length > 0;
  const template = document.getElementById("habitChipTemplate");
  state.habits.forEach((habit) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.querySelector(".habit-chip-name").textContent = habit.name;
    node.classList.toggle("is-active", habit.id === statsHabit?.id);
    node.addEventListener("click", () => {
      state.statsHabitId = habit.id;
      saveState();
      renderStats();
      renderDataTab();
    });
    ui.statsHabitStrip.appendChild(node);
  });
}

function renderOverviewCards() {
  ui.statsOverview.innerHTML = "";
  const habit = getStatsHabit();
  ui.statsHabitTitle.textContent = habit ? `${habit.name} 的统计` : "当前习惯统计";
  if (!habit) return;
  const template = document.getElementById("metricCardTemplate");
  const total = getHabitTotal(habit);
  [
    { label: "本周", value: `${countRecordsInRange(habit, "week")}/7` },
    { label: "本月", value: `${countRecordsInRange(habit, "month")}` },
    { label: "今年", value: `${countRecordsInRange(habit, "year")}` },
    { label: "累计", value: `${total}`, action: () => editTotal(habit) },
  ].forEach((item) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.innerHTML = `<span>${item.label}</span><strong class="number-roll">${item.value}</strong>`;
    if (item.action) {
      node.addEventListener("click", item.action);
    } else {
      node.disabled = true;
    }
    ui.statsOverview.appendChild(node);
  });
}

function renderHeatmap() {
  const habit = getStatsHabit();
  ui.heatmap.innerHTML = "";
  if (!habit) {
    ui.chartLabel.textContent = "请先选择习惯";
    return;
  }
  const days = getRangeDays(state.chartRange);
  ui.chartLabel.textContent = `${habit.name} · ${state.chartRange === "week" ? "最近 7 天" : state.chartRange === "month" ? "最近 30 天" : "最近 12 个月"}`;
  days.forEach((day) => {
    const key = typeof day === "string" ? day : formatDate(day);
    const cell = document.createElement("div");
    cell.className = "heat-cell";
    const complete = state.chartRange === "year"
      ? countMonthCompletions(habit, key)
      : isHabitCompleteOn(habit, key) ? 1 : 0;
    const level = state.chartRange === "year"
      ? Math.min(3, Math.ceil(complete / 5))
      : complete;
    cell.dataset.level = String(level);
    cell.innerHTML = state.chartRange === "year"
      ? `<strong>${key.slice(5, 7)}月</strong><br>${complete} 次`
      : `<strong>${key.slice(5)}</strong><br>${complete ? "完成" : "未打卡"}`;
    if (state.chartRange !== "year") {
      cell.role = "button";
      cell.tabIndex = 0;
      cell.addEventListener("click", () => toggleRecordForHabit(habit.id, key, false));
    }
    ui.heatmap.appendChild(cell);
  });
}

function renderMilestones() {
  const habit = getStatsHabit();
  ui.milestoneSummary.innerHTML = "";
  ui.milestoneList.innerHTML = "";
  if (!habit) return;
  const total = getHabitTotal(habit);
  const milestones = getSortedMilestones(habit);
  if (!milestones.length) {
    const summary = document.createElement("div");
    summary.className = "milestone-chip";
    summary.innerHTML = `<strong>暂无里程碑</strong><p>点击右上角“新增”，为这个习惯设置评价等级。</p>`;
    ui.milestoneSummary.appendChild(summary);
    return;
  }
  const current = [...milestones].reverse().find(([count]) => total >= count);
  const summary = document.createElement("div");
  summary.className = `milestone-chip${current ? " current" : ""}`;
  summary.innerHTML = current
    ? `<strong>${current[1]}</strong><p>已达成 ${current[0]} 次里程碑，累计 ${total} 次。</p>`
    : `<strong>尚未解锁</strong><p>当前累计 ${total} 次，距离第一个里程碑还差 ${milestones[0][0] - total} 次。</p>`;
  ui.milestoneSummary.appendChild(summary);

  milestones.forEach(([count, text]) => {
    const item = document.createElement("article");
    item.className = "milestone-item";
    item.innerHTML = `
      <div class="milestone-row">
        <strong>${count} 次</strong>
        <button class="mini-button" type="button">编辑</button>
      </div>
      <p>${text}</p>
    `;
    item.querySelector("button").addEventListener("click", () => editMilestone(habit, count));
    ui.milestoneList.appendChild(item);
  });
}

function renderDataTab() {
  ui.storageGrid.innerHTML = "";
  ui.syncEndpointInput.value = state.syncEndpoint;
  ui.syncSecretInput.value = state.syncSecret;
  ui.syncStatusText.textContent = state.syncStatus;
  ui.syncHintText.textContent = state.syncHint;

  const completed = state.habits.reduce((sum, habit) => sum + getRawCompletedCount(habit), 0);
  const items = [
    { label: "习惯数量", value: state.habits.length },
    { label: "总打卡记录", value: completed },
    { label: "本地占用", value: `${Math.round((localStorage.getItem(STORAGE_KEY)?.length || 0) / 1024)} KB` },
    {
      label: "最近保存",
      value: formatDateTimeLabel(state.lastSavedAt),
    },
    {
      label: "最近同步",
      value: formatDateTimeLabel(state.lastSyncAt),
    },
    {
      label: "同步方式",
      value: resolveSyncEndpoint() ? "手动双向同步" : "未启用",
    },
  ];
  items.forEach((item) => {
    const node = document.createElement("div");
    node.className = "storage-item";
    node.innerHTML = `<span>${item.label}</span><strong class="number-roll">${item.value}</strong>`;
    ui.storageGrid.appendChild(node);
  });
}

function editTotal(habit) {
  const value = window.prompt(`输入习惯「${habit.name}」的累计总次数`, String(getHabitTotal(habit)));
  if (value === null) return;
  const next = Number(value);
  if (!Number.isFinite(next) || next < 0) {
    window.alert("请输入有效的非负数字");
    return;
  }
  habit.totalAdjust = next - getRawCompletedCount(habit);
  saveState();
  renderStats();
  renderDataTab();
}

function handleAddMilestone() {
  const habit = getStatsHabit();
  if (!habit) return;
  const count = Number(window.prompt("输入新的里程碑次数"));
  if (!Number.isFinite(count) || count <= 0) return;
  const text = window.prompt("输入里程碑评价文字");
  if (!text || !text.trim()) return;
  habit.milestones[String(count)] = text.trim();
  saveState();
  renderStats();
  renderDataTab();
}

function editMilestone(habit, count) {
  const current = habit.milestones[String(count)];
  const nextText = window.prompt(`编辑 ${count} 次评价，留空则删除`, current);
  if (nextText === null) return;
  if (!nextText.trim()) {
    const confirmed = window.confirm(`删除 ${count} 次里程碑？`);
    if (!confirmed) return;
    delete habit.milestones[String(count)];
  } else {
    habit.milestones[String(count)] = nextText.trim();
  }
  saveState();
  renderStats();
  renderDataTab();
}

function exportData() {
  const blob = new Blob([JSON.stringify({
    ...serializeState(),
    exportedAt: new Date().toISOString(),
  }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `habit-tracker-${todayKey()}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importData(event) {
  const [file] = event.target.files || [];
  if (!file) return;
  try {
    const raw = await file.text();
    const parsed = JSON.parse(raw);
    if (!window.confirm("导入将覆盖当前本地数据，是否继续？")) return;
    applyPayloadToState(parsed);
    saveState();
    render();
  } catch (error) {
    window.alert("导入失败，文件格式不正确");
  } finally {
    event.target.value = "";
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js");
      if (registration.waiting) {
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
      }
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            installing.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
      registration.update().catch(() => {});
    } catch (error) {
      console.error("SW registration failed", error);
    }
  });
}

function burstParticles() {
  const rect = ui.checkinButton.getBoundingClientRect();
  const hostRect = ui.particleLayer.getBoundingClientRect();
  for (let index = 0; index < 18; index += 1) {
    const particle = document.createElement("span");
    particle.className = "particle";
    particle.style.left = `${rect.left - hostRect.left + rect.width / 2}px`;
    particle.style.top = `${rect.top - hostRect.top + rect.height / 2}px`;
    particle.style.setProperty("--dx", `${(Math.random() - 0.5) * 180}px`);
    particle.style.setProperty("--dy", `${(Math.random() - 0.5) * 180}px`);
    ui.particleLayer.appendChild(particle);
    window.setTimeout(() => particle.remove(), 900);
  }
}

function countRecordsInRange(habit, range) {
  const now = new Date();
  return habit.records.filter((record) => {
    if (!record.completed) return false;
    const date = new Date(`${record.date}T00:00:00`);
    if (range === "week") {
      return getWeekDates(now).some((item) => formatDate(item) === record.date);
    }
    if (range === "month") {
      return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
    }
    return date.getFullYear() === now.getFullYear();
  }).length;
}

function toggleRecordForHabit(habitId, date, withEffects = true) {
  const habit = state.habits.find((item) => item.id === habitId);
  if (!habit) return;
  const record = habit.records.find((item) => item.date === date);
  if (record) {
    record.completed = !record.completed;
  } else {
    habit.records.push({ date, completed: true });
  }
  if (withEffects) {
    if (navigator.vibrate) navigator.vibrate(28);
    burstParticles();
  }
  saveState();
  render();
}

function getHabitTotal(habit) {
  return getRawCompletedCount(habit) + (habit.totalAdjust || 0);
}

function getRawCompletedCount(habit) {
  return habit.records.filter((record) => record.completed).length;
}

function isHabitCompleteOn(habit, date) {
  return Boolean(habit.records.find((record) => record.date === date && record.completed));
}

function getSortedMilestones(habit) {
  return Object.entries(habit.milestones || {})
    .map(([count, text]) => [Number(count), text])
    .filter(([count]) => Number.isFinite(count))
    .sort((a, b) => a[0] - b[0]);
}

function getRangeDays(range) {
  if (range === "week") {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      return date;
    });
  }
  if (range === "month") {
    return Array.from({ length: 30 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (29 - index));
      return date;
    });
  }
  const result = [];
  const now = new Date();
  for (let index = 11; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    result.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  }
  return result;
}

function countMonthCompletions(habit, monthKey) {
  return habit.records.filter((record) => record.completed && record.date.startsWith(monthKey)).length;
}

function getWeekDates(baseDate) {
  const date = new Date(baseDate);
  const day = date.getDay();
  const mondayDelta = day === 0 ? -6 : 1 - day;
  const monday = new Date(date);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(date.getDate() + mondayDelta);
  return Array.from({ length: 7 }, (_, index) => {
    const item = new Date(monday);
    item.setDate(monday.getDate() + index);
    return item;
  });
}

function normalizeHabits(habits) {
  return habits.map((habit, index) => ({
    id: habit.id || `habit_import_${index}_${Date.now()}`,
    name: habit.name || `未命名习惯 ${index + 1}`,
    createdAt: habit.createdAt || new Date().toISOString(),
    records: Array.isArray(habit.records) ? habit.records.filter((record) => record?.date) : [],
    milestones: { ...DEFAULT_MILESTONES, ...(habit.milestones || {}) },
    totalAdjust: Number.isFinite(habit.totalAdjust) ? habit.totalAdjust : 0,
  }));
}

function todayKey() {
  return formatDate(new Date());
}

function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function serializeState(overrides = {}) {
  return {
    habits: state.habits,
    selectedHabitId: state.selectedHabitId,
    statsHabitId: state.statsHabitId,
    savedAt: overrides.savedAt || state.lastSavedAt || new Date().toISOString(),
  };
}

function applyPayloadToState(payload) {
  state.habits = normalizeHabits(Array.isArray(payload?.habits) ? payload.habits : []);
  state.selectedHabitId = payload?.selectedHabitId || state.habits[0]?.id || null;
  state.statsHabitId = payload?.statsHabitId || state.selectedHabitId;
  state.lastSavedAt = payload?.savedAt || null;
}

function handleSaveSyncSettings() {
  state.syncEndpoint = normalizeSyncEndpoint(ui.syncEndpointInput.value);
  state.syncSecret = ui.syncSecretInput.value.trim();
  localStorage.setItem(SYNC_SETTINGS_KEY, JSON.stringify({
    syncEndpoint: state.syncEndpoint,
    syncSecret: state.syncSecret,
  }));
  updateSyncHint();
  state.syncStatus = resolveSyncEndpoint() ? "同步配置已保存" : "未配置同步地址";
  renderDataTab();
}

function normalizeSyncEndpoint(value) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.pathname === "/" || !url.pathname) {
      url.pathname = "/api/sync";
    }
    return url.toString();
  } catch (error) {
    window.alert("同步地址格式不正确");
    return state.syncEndpoint;
  }
}

function resolveSyncEndpoint() {
  return state.syncEndpoint || "";
}

function updateSyncHint() {
  if (!resolveSyncEndpoint()) {
    state.syncHint = "留空表示当前只使用本地存储。等 Mac 后端支持 HTTPS 后，再填写同步地址。";
    return;
  }
  if (window.location.protocol === "https:" && resolveSyncEndpoint().startsWith("http://") && !resolveSyncEndpoint().startsWith("http://localhost") && !resolveSyncEndpoint().startsWith("http://127.0.0.1")) {
    state.syncHint = "当前页面是 HTTPS，浏览器通常会拦截对 HTTP 私网接口的请求。请把 Mac 同步后端升级为 HTTPS 后再使用这里的手动同步。";
    return;
  }
  state.syncHint = "当前已配置同步地址。只有在你能访问该后端时，手动同步按钮才会生效。";
}

function ensureSyncEndpoint() {
  if (!resolveSyncEndpoint()) {
    state.syncStatus = "请先填写同步地址";
    renderDataTab();
    return false;
  }
  return true;
}

async function handlePushToMac() {
  if (!ensureSyncEndpoint()) return;
  if (state.syncBusy) return;
  state.syncBusy = true;
  state.syncStatus = "正在读取 Mac 当前数据...";
  renderDataTab();

  try {
    const localPayload = serializeState();
    const remotePayload = await fetchRemotePayload(resolveSyncEndpoint());
    const remoteSummary = summarizePayload(remotePayload);
    const confirmed = window.confirm(
      `把当前设备本地数据覆盖写入 Mac？\n\n本地：${describeSummary(summarizePayload(localPayload))}\nMac：${describeSummary(remoteSummary)}`
    );
    if (!confirmed) {
      state.syncStatus = "已取消推送到 Mac";
      return;
    }

    await pushLocalState(resolveSyncEndpoint(), localPayload);
    state.lastSyncAt = new Date().toISOString();
    state.syncStatus = `已推送到 Mac · 本地 ${formatDateTimeLabel(localPayload.savedAt)}`;
  } catch (error) {
    state.syncStatus = `推送失败：${error.message}`;
  } finally {
    state.syncBusy = false;
    renderDataTab();
  }
}

async function handlePullFromMac() {
  if (!ensureSyncEndpoint()) return;
  if (state.syncBusy) return;
  state.syncBusy = true;
  state.syncStatus = "正在读取 Mac 当前数据...";
  renderDataTab();

  try {
    const localPayload = serializeState();
    const remotePayload = await fetchRemotePayload(resolveSyncEndpoint());
    const remoteSummary = summarizePayload(remotePayload);
    if (!remotePayload.savedAt) {
      state.syncStatus = "Mac 上还没有可拉取的数据";
      return;
    }

    const confirmed = window.confirm(
      `用 Mac 数据覆盖当前设备本地数据？\n\nMac：${describeSummary(remoteSummary)}\n本地：${describeSummary(summarizePayload(localPayload))}`
    );
    if (!confirmed) {
      state.syncStatus = "已取消从 Mac 拉取";
      return;
    }

    applyPayloadToState(remotePayload);
    saveState({ skipSync: true });
    render();
    state.lastSyncAt = new Date().toISOString();
    state.syncStatus = `已从 Mac 拉取 · Mac ${formatDateTimeLabel(remotePayload.savedAt)}`;
  } catch (error) {
    state.syncStatus = `拉取失败：${error.message}`;
  } finally {
    state.syncBusy = false;
    renderDataTab();
  }
}

async function fetchRemotePayload(endpoint) {
  const remoteResult = await requestSync(endpoint, { method: "GET" });
  return normalizeRemotePayload(remoteResult.data);
}

function summarizePayload(payload) {
  const habits = Array.isArray(payload?.habits) ? payload.habits : [];
  const records = habits.reduce((sum, habit) => (
    sum + (Array.isArray(habit.records) ? habit.records.filter((record) => record?.completed).length : 0)
  ), 0);
  return {
    habits: habits.length,
    records,
    savedAt: payload?.savedAt || null,
  };
}

function describeSummary(summary) {
  return `${summary.habits} 个习惯，${summary.records} 条完成记录，最近保存 ${formatDateTimeLabel(summary.savedAt)}`;
}

async function pushLocalState(endpoint, payload) {
  await requestSync(endpoint, {
    method: "PUT",
    body: payload,
  });
}

async function requestSync(url, options = {}) {
  const headers = {};
  if (state.syncSecret) {
    headers["X-Behavior2-Secret"] = state.syncSecret;
  }
  if (options.body) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });
  if (!response.ok) {
    const message = response.status === 401
      ? "访问密钥不正确"
      : response.status === 403
        ? "请求来源被后端拒绝"
        : `服务端返回 ${response.status}`;
    throw new Error(message);
  }
  return response.json();
}

function normalizeRemotePayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { habits: [], selectedHabitId: null, statsHabitId: null, savedAt: null };
  }
  return {
    habits: Array.isArray(payload.habits) ? payload.habits : [],
    selectedHabitId: payload.selectedHabitId || null,
    statsHabitId: payload.statsHabitId || payload.selectedHabitId || null,
    savedAt: payload.savedAt || null,
  };
}

function formatDateTimeLabel(value) {
  if (!value) return "未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
