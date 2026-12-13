import { parseWeeks, mondayOf, generateICS, scheduledEventCount, scheduledWeek, findConflicts, normalizeBackup } from "./ics.js";
import { courseKey, exampleTable, previewCourses } from "./course-import.js";

const STORE_KEY = "kebiao2ics-v1";
const DAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const PALETTE = [
  ["#eef2ff", "#4338ca"],
  ["#ecfdf5", "#047857"],
  ["#fff7ed", "#c2410c"],
  ["#fdf2f8", "#be185d"],
  ["#f0f9ff", "#0369a1"],
  ["#fefce8", "#a16207"],
  ["#f5f3ff", "#6d28d9"],
  ["#fef2f2", "#b91c1c"],
];

const PRESETS = {
  std45: [
    ["08:00", "08:45"], ["08:55", "09:40"], ["10:00", "10:45"], ["10:55", "11:40"],
    ["14:00", "14:45"], ["14:55", "15:40"], ["16:00", "16:45"], ["16:55", "17:40"],
    ["19:00", "19:45"], ["19:55", "20:40"], ["20:50", "21:35"], ["21:45", "22:30"],
  ],
  std50: [
    ["08:30", "09:20"], ["09:30", "10:20"], ["10:40", "11:30"], ["11:40", "12:30"],
    ["14:00", "14:50"], ["15:00", "15:50"], ["16:10", "17:00"], ["17:10", "18:00"],
    ["19:00", "19:50"], ["20:00", "20:50"], ["21:00", "21:50"], ["21:55", "22:45"],
  ],
};

const SAMPLE_COURSES = [
  { name: "高等数学A", location: "教1-101", teacher: "张伟", day: 1, startPeriod: 1, endPeriod: 2, weeks: "1-16" },
  { name: "大学英语", location: "外语楼204", teacher: "李华", day: 1, startPeriod: 3, endPeriod: 4, weeks: "1-16" },
  { name: "数据结构", location: "计算机楼305", teacher: "王芳", day: 2, startPeriod: 3, endPeriod: 4, weeks: "1-8,10-16" },
  { name: "体育（篮球）", location: "东操场", teacher: "刘强", day: 3, startPeriod: 5, endPeriod: 6, weeks: "1-16" },
  { name: "数据结构实验", location: "实验楼B203", teacher: "王芳", day: 4, startPeriod: 7, endPeriod: 8, weeks: "2-16双" },
  { name: "线性代数", location: "教2-203", teacher: "陈明", day: 5, startPeriod: 1, endPeriod: 2, weeks: "1-15单" },
  { name: "形势与政策", location: "大礼堂", teacher: "", day: 5, startPeriod: 7, endPeriod: 8, weeks: "9-12" },
];

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

function defaultFirstMonday() {
  const now = new Date();
  const y = now.getFullYear();
  const anchor = now.getMonth() >= 5 ? `${y}-09-01` : `${y}-03-01`;
  return mondayOf(anchor);
}

function defaultState() {
  const now = new Date();
  const season = now.getMonth() >= 5 ? "秋" : "春";
  return {
    semester: {
      firstMonday: defaultFirstMonday(),
      calName: `${now.getFullYear()}${season}课表`,
      alarm: 15,
    },
    periods: PRESETS.std45.map(([start, end]) => ({ start, end })),
    courses: [],
    adjustments: [],
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    if (!s.semester || !Array.isArray(s.periods) || !Array.isArray(s.courses)) return defaultState();
    if (!Array.isArray(s.adjustments)) s.adjustments = [];
    return s;
  } catch {
    return defaultState();
  }
}

let state = loadState();
let editIndex = -1;
let staged = null;
let lastImport = null;

function save() {
  if (staged) resetImport("课表设置已更改，请重新预览。");
  if (lastImport && (state.courses.length !== lastImport.after.length ||
      state.courses.some((c, i) => c !== lastImport.after[i]))) {
    lastImport = null;
    $("bulkDone").hidden = true;
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    $("storageNote").hidden = true;
  } catch {
    $("storageNote").hidden = false;
  }
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function courseColor(i) {
  return PALETTE[i % PALETTE.length];
}

// ---------------------------------------------------------------------------
// 学期设置
// ---------------------------------------------------------------------------

function renderSemester() {
  $("firstMonday").value = state.semester.firstMonday;
  $("calName").value = state.semester.calName;
  $("alarm").value = String(state.semester.alarm);
}

$("firstMonday").addEventListener("change", () => {
  const v = $("firstMonday").value;
  if (!v) {
    $("firstMonday").value = state.semester.firstMonday;
    return;
  }
  const snapped = mondayOf(v);
  state.semester.firstMonday = snapped;
  $("firstMonday").value = snapped;
  save();
  refreshOutputs();
});
$("calName").addEventListener("input", () => {
  state.semester.calName = $("calName").value;
  save();
});
$("alarm").addEventListener("change", () => {
  state.semester.alarm = Number($("alarm").value);
  save();
});

// ---------------------------------------------------------------------------
// 作息时间表
// ---------------------------------------------------------------------------

function renderPeriods() {
  const box = $("periodsList");
  box.innerHTML = state.periods
    .map(
      (p, i) => `
      <div class="period-row" data-i="${i}">
        <b>第${i + 1}节</b>
        <input type="time" class="pstart" value="${esc(p.start)}">
        <span>–</span>
        <input type="time" class="pend" value="${esc(p.end)}">
      </div>`
    )
    .join("");
  box.querySelectorAll(".period-row").forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelector(".pstart").addEventListener("change", (e) => {
      state.periods[i].start = e.target.value;
      save();
      refreshOutputs();
    });
    row.querySelector(".pend").addEventListener("change", (e) => {
      state.periods[i].end = e.target.value;
      save();
      refreshOutputs();
    });
  });
  fillPeriodSelects();
}

$("addPeriod").addEventListener("click", () => {
  const last = state.periods[state.periods.length - 1];
  const toMin = (t) => {
    const m = String(t).match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const toHHMM = (min) => {
    const v = ((min % 1440) + 1440) % 1440;
    return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
  };
  let start = "08:00";
  let end = "08:45";
  const ls = last ? toMin(last.start) : null;
  const le = last ? toMin(last.end) : null;
  if (ls !== null && le !== null && le > ls) {
    // 课间默认 10 分钟，时长沿用上一节
    start = toHHMM(le + 10);
    end = toHHMM(le + 10 + (le - ls));
  } else if (le !== null) {
    start = toHHMM(le + 10);
    end = toHHMM(le + 55);
  }
  state.periods.push({ start, end });
  save();
  renderPeriods();
});
$("delPeriod").addEventListener("click", () => {
  if (state.periods.length <= 1) return;
  const n = state.periods.length;
  if (state.courses.some((c) => c.endPeriod >= n)) {
    alert(`有课程用到第 ${n} 节，先修改那门课的节次再删。`);
    return;
  }
  state.periods.pop();
  save();
  renderPeriods();
});
document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = PRESETS[btn.dataset.preset];
    if (state.courses.some(c => c.endPeriod > preset.length)) {
      alert(`有课程超过第 ${preset.length} 节，请先调整课程再切换作息表。`);
      return;
    }
    state.periods = preset.map(([start, end]) => ({ start, end }));
    save();
    renderPeriods();
    refreshOutputs();
  });
});

// ---------------------------------------------------------------------------
// 节假日调休
// ---------------------------------------------------------------------------

function renderAdjustments() {
  const box = $("adjustList");
  if (!state.adjustments.length) {
    box.innerHTML = '<p class="note" style="margin:6px 0">还没有调休规则。放假停课、节后补课都在这里配置。</p>';
    refreshOutputs();
    return;
  }
  const dayOpts = (sel) =>
    DAY_NAMES.slice(1)
      .map((d, i) => `<option value="${i + 1}"${sel === i + 1 ? " selected" : ""}>按${d}的课上</option>`)
      .join("");
  box.innerHTML = state.adjustments
    .map(
      (r, i) => `
      <div class="adjust-row" data-i="${i}">
        <input type="date" class="adate" value="${esc(r.date || "")}">
        <select class="amode">
          <option value="off"${r.mode === "off" ? " selected" : ""}>当天停课</option>
          ${dayOpts(r.mode === "swap" ? Number(r.sourceDay) : 0)}
        </select>
        <button type="button" class="mini danger adel">删除</button>
      </div>`
    )
    .join("");
  box.querySelectorAll(".adjust-row").forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelector(".adate").addEventListener("change", (e) => {
      state.adjustments[i].date = e.target.value;
      save();
      refreshOutputs();
    });
    row.querySelector(".amode").addEventListener("change", (e) => {
      const v = e.target.value;
      if (v === "off") {
        state.adjustments[i] = { date: state.adjustments[i].date, mode: "off" };
      } else {
        state.adjustments[i] = { date: state.adjustments[i].date, mode: "swap", sourceDay: Number(v) };
      }
      save();
      refreshOutputs();
    });
    row.querySelector(".adel").addEventListener("click", () => {
      state.adjustments.splice(i, 1);
      save();
      renderAdjustments();
    });
  });
  refreshOutputs();
}

$("addAdjust").addEventListener("click", () => {
  state.adjustments.push({ date: "", mode: "off" });
  save();
  renderAdjustments();
  $("adjustDetails").open = true;
});

// ---------------------------------------------------------------------------
// 课程表单
// ---------------------------------------------------------------------------

function fillDaySelect() {
  $("cDay").innerHTML = DAY_NAMES.slice(1)
    .map((d, i) => `<option value="${i + 1}">${d}</option>`)
    .join("");
}

function fillPeriodSelects() {
  const n = state.periods.length;
  const opts = (sel) => {
    const cur = Number(sel.value) || 1;
    sel.innerHTML = Array.from({ length: n }, (_, i) => `<option value="${i + 1}">第${i + 1}节</option>`).join("");
    sel.value = String(Math.min(cur, n));
  };
  opts($("cStart"));
  opts($("cEnd"));
}

$("cWeeks").addEventListener("input", () => {
  const hint = $("weeksHint");
  const v = $("cWeeks").value.trim();
  if (!v) {
    hint.textContent = "支持：1-16 · 1至16 · 全周 · 前8周 · 1-8,10-16 · 2-16双";
    hint.style.color = "";
    return;
  }
  try {
    const weeks = parseWeeks(v);
    hint.textContent = `共 ${weeks.length} 周（第 ${weeks[0]}–${weeks[weeks.length - 1]} 周）`;
    hint.style.color = "var(--ok)";
  } catch (e) {
    hint.textContent = e.message;
    hint.style.color = "var(--danger)";
  }
});

$("courseForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("cName").value.trim();
  const weeksStr = $("cWeeks").value.trim();
  if (!name || !weeksStr) return;
  try {
    parseWeeks(weeksStr);
  } catch (err) {
    alert(err.message);
    return;
  }
  let sp = Number($("cStart").value);
  let ep = Number($("cEnd").value);
  if (ep < sp) [sp, ep] = [ep, sp];
  const course = {
    name,
    location: $("cLoc").value.trim(),
    teacher: $("cTeacher").value.trim(),
    day: Number($("cDay").value),
    startPeriod: sp,
    endPeriod: ep,
    weeks: weeksStr,
  };
  const id = courseKey(course);
  if (state.courses.some((c, index) => index !== editIndex && courseKey(c) === id)) {
    alert("这门课已在课表中，星期、节次、周次、地点和老师都相同。");
    return;
  }
  if (editIndex >= 0) {
    state.courses[editIndex] = course;
  } else {
    state.courses.push(course);
  }
  exitEditMode();
  save();
  renderCourses();
  refreshOutputs();
});

function enterEditMode(i) {
  editIndex = i;
  const c = state.courses[i];
  $("cName").value = c.name;
  $("cLoc").value = c.location || "";
  $("cTeacher").value = c.teacher || "";
  $("cDay").value = String(c.day);
  $("cStart").value = String(c.startPeriod);
  $("cEnd").value = String(c.endPeriod);
  $("cWeeks").value = c.weeks;
  $("cWeeks").dispatchEvent(new Event("input"));
  $("courseSubmit").textContent = "保存修改";
  $("courseCancel").hidden = false;
  renderCourses();
  $("cName").focus();
}

function exitEditMode() {
  editIndex = -1;
  $("courseForm").reset();
  $("cWeeks").dispatchEvent(new Event("input"));
  $("courseSubmit").textContent = "添加课程";
  $("courseCancel").hidden = true;
}

$("courseCancel").addEventListener("click", () => {
  exitEditMode();
  renderCourses();
});

// 批量导入只追加课程。保留单门课编辑框和当前作息，不覆盖未提交的输入。
function resetImport(message = "") {
  staged = null;
  $("bulkResult").textContent = message;
  $("bulkApply").hidden = true;
}

$("bulkText").addEventListener("input", () => resetImport());
$("bulkCancel").onclick = () => {
  resetImport();
  $("bulk").open = false;
};
$("bulkExample").onclick = () => {
  if ($("bulkText").value.trim() && !confirm("使用示例替换粘贴区内的文字？当前课表保持不变。")) return;
  $("bulkText").value = exampleTable;
  resetImport();
  $("bulkText").focus();
};

$("bulkPreview").onclick = () => {
  resetImport();
  const box = $("bulkResult");
  try {
    const text = $("bulkText").value;
    const { additions, lineNumbers, duplicates, errors, conflicts, ignored } = previewCourses(text, state);
    const rows = additions.map((c, i) => {
      const detail = [DAY_NAMES[c.day], "第 " + c.startPeriod +
        (c.startPeriod === c.endPeriod ? "" : "–" + c.endPeriod) + " 节",
        c.weeks + " · 共 " + parseWeeks(c.weeks).length + " 周", c.location, c.teacher].filter(Boolean);
      return "<li><b>第 " + lineNumbers[i] + " 行　" + esc(c.name) + "</b><span>" +
        esc(detail.join("　")) + "</span></li>";
    });
    const messages = errors.map(e => '<li class="error">第 ' + e.line + " 行 · " + esc(e.message) + "</li>");
    for (const d of duplicates) messages.push("<li>第 " + d.line + " 行 · " + esc(d.name) +
      " 与" + d.source + "重复，跳过</li>");
    let summary = "可添加 " + additions.length + " 门 · 跳过 " + duplicates.length +
      " 条重复 · " + errors.length + " 行有误";
    if (ignored) summary += " · 忽略 " + ignored + " 个未识别列";
    if (errors.length) summary += "。请修改后重新预览，当前课表未变。";
    const warnings = conflicts.slice(0, 4).map(c => "第 " + c.line + " 行「" + c.name + "」与「" +
      c.other + "」在第 " + c.weeks.join("、") + " 周重叠。");
    if (conflicts.length > 4) warnings.push("另有 " + (conflicts.length - 4) + " 处重叠。");
    box.innerHTML = "<p><b>" + summary + "</b></p>" +
      (warnings.length ? '<p class="conflict-warn">' + esc(warnings.join(" ")) + "</p>" : "") +
      "<ul>" + messages.concat(rows).join("") + "</ul>";
    if (errors.length || !additions.length) return;
    const total = scheduledEventCount({ ...calendarConfig(), courses: state.courses.concat(additions) });
    staged = { text, additions };
    $("bulkApply").textContent = "确认添加 " + additions.length + " 门（共 " + total + " 个日程）";
    $("bulkApply").hidden = false;
  } catch (err) {
    box.innerHTML = '<p class="error">' + esc(err.message) + "</p>";
  }
};

$("bulkApply").onclick = () => {
  if (!staged || staged.text !== $("bulkText").value) return resetImport("请重新预览。");
  const before = state.courses;
  state.courses = before.concat(staged.additions);
  lastImport = { before, after: state.courses.slice(), text: staged.text };
  $("bulkMessage").textContent = "已添加 " + staged.additions.length + " 门课程";
  $("bulkDone").hidden = false;
  $("bulkText").value = "";
  $("bulk").open = false;
  resetImport();
  save();
  renderCourses();
  refreshOutputs();
};

$("bulkUndo").onclick = () => {
  if (!lastImport) return;
  if (editIndex >= lastImport.before.length) {
    if (!confirm("正在编辑本次导入的课程，撤销会丢弃未保存的修改。继续吗？")) return;
    exitEditMode();
  }
  state.courses = lastImport.before;
  if (!$("bulkText").value.trim()) $("bulkText").value = lastImport.text;
  $("bulk").open = true;
  save();
  renderCourses();
  refreshOutputs();
};

$("loadSample").addEventListener("click", () => {
  const seen = new Set(state.courses.map(courseKey));
  const sample = SAMPLE_COURSES.filter(c => !seen.has(courseKey(c)));
  if (!sample.length) return alert("示例课程已全部添加。");
  if (state.courses.length && !confirm("载入示例会追加 " + sample.length + " 门课程，继续？")) return;
  state.courses.push(...sample.map(c => ({ ...c })));
  save();
  renderCourses();
  refreshOutputs();
});

$("clearAll").addEventListener("click", () => {
  if (!state.courses.length) return;
  if (!confirm("确定清空全部课程？（学期设置和作息表保留）")) return;
  state.courses = [];
  exitEditMode();
  save();
  renderCourses();
  refreshOutputs();
});

// ---------------------------------------------------------------------------
// 课程列表
// ---------------------------------------------------------------------------

function renderCourses() {
  const ul = $("courseList");
  const view = state.courses
    .map((c, i) => ({ c, i }))
    .sort((x, y) => x.c.day - y.c.day || x.c.startPeriod - y.c.startPeriod);
  ul.innerHTML = view
    .map(({ c, i }) => {
      const [, deep] = courseColor(i);
      let weeksLabel = String(c.weeks);
      try {
        const w = parseWeeks(c.weeks);
        weeksLabel += (/周$/.test(weeksLabel) ? "" : "周") + " · 共 " + w.length + " 次";
      } catch { /* 显示原文 */ }
      return `
      <li class="course-item${i === editIndex ? " editing" : ""}" style="--cc:${deep}">
        <span class="cname">${esc(c.name)}</span>
        <span class="cmeta">${DAY_NAMES[c.day]} ${c.startPeriod === c.endPeriod ? `第${c.startPeriod}节` : `第${c.startPeriod}-${c.endPeriod}节`} · ${esc(weeksLabel)}${c.location ? " · " + esc(c.location) : ""}${c.teacher ? " · " + esc(c.teacher) : ""}</span>
        <span class="ops">
          <button type="button" class="mini" data-edit="${i}">编辑</button>
          <button type="button" class="mini danger" data-del="${i}">删除</button>
        </span>
      </li>`;
    })
    .join("");
  ul.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => enterEditMode(Number(b.dataset.edit))));
  ul.querySelectorAll("[data-del]").forEach((b) =>
    b.addEventListener("click", () => {
      state.courses.splice(Number(b.dataset.del), 1);
      if (editIndex >= 0) exitEditMode();
      save();
      renderCourses();
      refreshOutputs();
    })
  );
}

// ---------------------------------------------------------------------------
// 课表预览
// ---------------------------------------------------------------------------

const weekPicker = $("previewWeek");
for (let w = 1; w <= 30; w++) weekPicker.add(new Option("第 " + w + " 周", w));
weekPicker.onchange = () => renderPreview();
$("prevWeek").onclick = () => {
  weekPicker.selectedIndex = Math.max(0, weekPicker.selectedIndex - 1);
  renderPreview();
};
$("nextWeek").onclick = () => {
  weekPicker.selectedIndex = Math.min(30, weekPicker.selectedIndex + 1);
  renderPreview();
};

function renderPreview() {
  const box = $("preview");
  const empty = $("previewEmpty");
  $("weekTools").hidden = !state.courses.length;
  $("scrollHint").hidden = true;
  $("parityNote").hidden = true;
  box.hidden = true;
  empty.hidden = false;
  empty.textContent = "添加课程后这里会显示一周课表。";
  if (!state.courses.length) return;

  const week = Number(weekPicker.value);
  $("prevWeek").disabled = !week;
  $("nextWeek").disabled = week >= 30;
  let dates = null;
  let slots = [];
  if (week) {
    try {
      dates = scheduledWeek(calendarConfig(), week);
    } catch (err) {
      empty.textContent = err.message;
      $("weekLabel").textContent = "";
      return;
    }
    slots = dates.flatMap(d => d.courses.map(idx => ({ ...state.courses[idx], day: d.day, idx })));
    $("weekLabel").textContent = dates[0].date + " 至 " + dates[6].date + " · " + slots.length + " 个日程";
  } else {
    slots = state.courses.map((c, idx) => ({ ...c, idx }));
    $("weekLabel").textContent = "选择具体周次，查看停课和补课后的实际安排。";
  }
  empty.hidden = true;
  box.hidden = false;

  const days = (dates || slots.some(c => c.day >= 6)) ? 7 : 5;
  const maxP = Math.max(4, ...slots.map(c => c.endPeriod));
  box.style.gridTemplateColumns = "52px repeat(" + days + ", minmax(84px, 1fr))";
  box.style.gridTemplateRows = (dates ? "56px" : "30px") + " repeat(" + maxP + ", minmax(46px,auto))";
  const cells = [];
  for (let d = 1; d <= days; d++) {
    const date = dates?.[d - 1];
    const r = date?.rule;
    const status = r ? (r.mode === "off" ? "停课" : "按" + DAY_NAMES[r.sourceDay] + "上课") : "";
    const title = DAY_NAMES[d] + (date ? " " + date.date.slice(5).replace("-", "/") : "");
    cells.push('<div class="pv-head' + (r ? " changed" : "") + '" style="grid-column:' +
      (d + 1) + ';grid-row:1">' + title + (status ? "<small>" + status + "</small>" : "") + "</div>");
  }
  for (let p = 1; p <= maxP; p++) {
    const t = state.periods[p - 1];
    cells.push('<div class="pv-time" style="grid-column:1;grid-row:' + (p + 1) + '"><b>' +
      p + "</b>" + (t ? "<span>" + esc(t.start) + "</span>" : "") + "</div>");
  }

  // Stack intersecting intervals in the same column instead of painting one over another.
  const groups = [];
  for (const c of slots.sort((a, b) => a.day - b.day || a.startPeriod - b.startPeriod)) {
    const last = groups[groups.length - 1];
    if (last && c.day === last.day && c.startPeriod <= last.end) {
      last.courses.push(c);
      last.end = Math.max(last.end, c.endPeriod);
    } else {
      groups.push({ day: c.day, start: c.startPeriod, end: c.endPeriod, courses: [c] });
    }
  }
  for (const group of groups) {
    const blocks = group.courses.map(c => {
      const [bg, deep] = courseColor(c.idx);
      const info = [c.location];
      if (group.courses.length > 1) info.push("第" + c.startPeriod +
        (c.startPeriod === c.endPeriod ? "" : "–" + c.endPeriod) + "节");
      if (!dates) info.push(c.weeks + (/周$/.test(c.weeks) ? "" : "周"));
      return '<div class="pv-block" style="background:' + bg + ";color:" + deep + '"><span class="n">' +
        esc(c.name) + '</span><span class="l">' + esc(info.filter(Boolean).join(" · ")) + "</span></div>";
    });
    cells.push('<div class="pv-stack" style="grid-column:' + (Number(group.day) + 1) +
      ";grid-row:" + (Number(group.start) + 1) + " / " + (Number(group.end) + 2) + '">' + blocks.join("") + "</div>");
  }
  box.innerHTML = cells.join("");
  if (dates && !slots.length) {
    empty.textContent = "这周没有排课。";
    empty.hidden = false;
  }
  updateScrollHint();
  $("parityNote").hidden = !!dates || !slots.some(c => /单|双/.test(c.weeks));
}

function updateScrollHint() {
  const box = $("preview");
  $("scrollHint").hidden = box.hidden || box.scrollWidth <= box.clientWidth;
}
window.addEventListener("resize", updateScrollHint);

// ---------------------------------------------------------------------------
// 统计与生成
// ---------------------------------------------------------------------------

function calendarConfig() {
  return {
    calendarName: state.semester.calName || "我的课表",
    firstMonday: state.semester.firstMonday,
    periods: state.periods,
    courses: state.courses,
    alarmMinutes: state.semester.alarm,
    adjustments: state.adjustments.filter(r => r.date),
  };
}

function renderStats() {
  const el = $("stats");
  if (!state.courses.length) {
    el.innerHTML = "还没有课程。添加课程或点上方「载入示例课表」试试。";
    return;
  }
  let events;
  try {
    events = scheduledEventCount(calendarConfig());
  } catch (err) {
    el.textContent = err.message;
    return;
  }
  let minW = Infinity, maxW = 0;
  for (const c of state.courses) {
    try {
      const w = parseWeeks(c.weeks);
      minW = Math.min(minW, w[0]);
      maxW = Math.max(maxW, w[w.length - 1]);
    } catch { /* 忽略 */ }
  }
  const range = maxW ? `覆盖第 <b>${minW}–${maxW}</b> 周` : "";
  const adjCount = state.adjustments.filter((r) => r.date).length;
  const adjLabel = adjCount ? ` · 含 <b>${adjCount}</b> 条调休规则` : "";
  let html = `共 <b>${state.courses.length}</b> 门课 · 将生成 <b>${events}</b> 个日程${adjLabel} · ${range}`;

  const conflicts = findConflicts(state.courses);
  if (conflicts.length) {
    const items = conflicts.slice(0, 3).map(({ a, b, weeks }) => {
      const A = state.courses[a];
      const B = state.courses[b];
      const wLabel = weeks.length > 4 ? `${weeks.slice(0, 4).join("、")} 等 ${weeks.length} 周` : `${weeks.join("、")} 周`;
      return `「${esc(A.name)}」和「${esc(B.name)}」在${DAY_NAMES[A.day]}第 ${wLabel}时间重叠`;
    });
    const more = conflicts.length > 3 ? `，另有 ${conflicts.length - 3} 处` : "";
    html += `<span class="conflict-warn">注意：${items.join("；")}${more}，请核对星期 / 节次 / 周数。</span>`;
  }
  el.innerHTML = html;
}

function refreshOutputs() {
  renderPreview();
  renderStats();
}

$("generate").addEventListener("click", () => {
  const err = $("genError");
  err.hidden = true;
  try {
    const ics = generateICS(calendarConfig());
    const safeName = (state.semester.calName || "课表").replace(/[\\/:*?"<>|]/g, "_");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${safeName}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});

// ---------------------------------------------------------------------------
// 备份 / 恢复
// ---------------------------------------------------------------------------

$("exportJson").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  a.download = `kebiao2ics-备份-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});

$("importJson").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const s = normalizeBackup(JSON.parse(await file.text()));
    if (state.courses.length && !confirm(`恢复将用备份中的 ${s.courses.length} 门课替换当前 ${state.courses.length} 门课和学期设置，继续？`)) return;
    state = s;
    save();
    exitEditMode();
    renderSemester();
    renderPeriods();
    renderCourses();
    renderAdjustments();
  } catch (err) {
    alert(`恢复失败：${err.message}`);
  } finally {
    e.target.value = "";
  }
});

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

if (/MicroMessenger|\bQQ\//i.test(navigator.userAgent)) {
  $("wxTip").hidden = false;
}

fillDaySelect();
renderSemester();
renderPeriods();
renderCourses();
renderAdjustments();
