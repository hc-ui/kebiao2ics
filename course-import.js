/** Parse copied spreadsheet rows locally. No writes until the user approves the preview. */
import { parseWeeks, findConflicts } from "./ics.js";

export const exampleTable = [
  "课程名\t星期\t节次\t周数\t地点\t老师",
  "自动控制原理\t周一\t1-2\t1-16\t教一 203\t陈老师",
  "控制实验\t周三\t5-6\t2-16双\t实验楼 301\t王老师",
  "工程数学\t周四\t3-4\t1-8,10-16\t教二 108\t李老师",
].join("\n");

const STANDARD = ["name", "day", "period", "weeks", "location", "teacher"];
const COLUMNS = {
  name: ["课程名", "课程名称", "课程", "科目"],
  day: ["星期", "上课星期", "星期几", "周几"],
  period: ["节次", "上课节次", "节数", "第几节"],
  start: ["开始节次", "开始节", "起始节次", "起始节"],
  end: ["结束节次", "结束节", "终止节次", "终止节"],
  weeks: ["周数", "周次", "上课周数", "上课周次", "教学周"],
  location: ["地点", "教室", "上课地点", "上课教室"],
  teacher: ["教师", "老师", "任课教师", "任课老师", "授课教师"],
};
const field = new Map(Object.entries(COLUMNS).flatMap(([k, labels]) => labels.map(label => [label, k])));

// TSV from Excel/WPS or comma-separated CSV. Keep source line numbers even
// when a quoted cell spans multiple lines. Never split a quoted week list.
function rowsOf(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("请先粘贴课程表");
  if (text.length > 300000) throw new Error("内容过长，请分批粘贴课程行");
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = text.split("\n").find(line => line.trim()).includes("\t") ? "\t" : ",";
  const rows = [];
  let cells = [], value = "", quoted = false, closed = false, line = 1, start = 1;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? "\n";
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (ch === "\n") { line++; value += " "; }
      else value += ch;
    } else if (ch === delimiter || ch === "\n") {
      cells.push(value.trim());
      value = "";
      closed = false;
      if (ch === "\n") {
        if (cells.some(Boolean)) rows.push({ line: start, cells });
        cells = [];
        start = ++line;
      }
    } else if (closed) {
      if (!/\s/.test(ch)) throw new Error("第 " + line + " 行引号后有多余内容");
    } else if (ch === '"' && !value.trim()) {
      quoted = true;
      value = "";
    } else value += ch;
  }
  if (quoted) throw new Error("第 " + start + " 行的双引号没有闭合");
  if (!rows.length) throw new Error("未找到课程行");
  if (rows.length > 501) throw new Error("每批最多 500 门课程，请分批粘贴");
  return { rows, delimiter };
}

function readLayout(rows) {
  const first = rows[0];
  const layout = first.cells.map(cell => field.get(cell.replace(/\s/g, "")));
  const known = layout.filter(Boolean);
  if (known.length < 2 || !known.some(k => ["day", "period", "weeks", "start", "end"].includes(k))) return null;
  const prefix = "第 " + first.line + " 行表头";
  if (new Set(known).size !== known.length) throw new Error(prefix + "中有重复列");
  if (!known.includes("name") || !known.includes("day") || !known.includes("weeks")) {
    throw new Error(prefix + "应包含课程名、星期和周数");
  }
  if (known.includes("period") ? known.includes("start") || known.includes("end")
    : !known.includes("start") || !known.includes("end")) {
    throw new Error(prefix + "请使用「节次」一列，或「开始节次」「结束节次」两列");
  }
  rows.shift();
  return layout;
}

function dayOf(raw) {
  const d = raw.normalize("NFKC").replace(/\s/g, "").replace(/^(?:周|星期|礼拜)/, "").replace("天", "日");
  if (/^[1-7]$/.test(d)) return Number(d);
  if (/^[一二三四五六日]$/.test(d)) return "一二三四五六日".indexOf(d) + 1;
  throw new Error("星期应为周一至周日或 1–7");
}

function periodsOf(data, total) {
  const value = (data.period ?? ("第" + data.start.replace(/^第|节$/g, "") + "-" +
    data.end.replace(/^第|节$/g, ""))).normalize("NFKC").replace(/\s/g, "");
  const m = value.match(/^第?(\d+)(?:[-~至到—–](\d+))?节?$/);
  if (!m) throw new Error("节次应写成 1-2 或第 3 节");
  const startPeriod = Number(m[1]), endPeriod = Number(m[2] ?? m[1]);
  if (startPeriod < 1 || endPeriod < startPeriod || endPeriod > total) {
    throw new Error("请按顺序填写第 1–" + total + " 节，或先修改作息表");
  }
  return { startPeriod, endPeriod };
}

export function courseKey(c) {
  const weeks = parseWeeks(Array.isArray(c.weeks) ? c.weeks.join(",") : c.weeks);
  return JSON.stringify([c.name.trim(), Number(c.day), Number(c.startPeriod), Number(c.endPeriod),
    weeks, (c.location ?? "").trim(), (c.teacher ?? "").trim()]);
}

export function previewCourses(text, { periods, courses }) {
  const { rows, delimiter } = rowsOf(text);
  const header = readLayout(rows);
  if (!rows.length) throw new Error("表头下方还没有课程");
  if (rows.length > 500) throw new Error("每批最多 500 门课程，请分批粘贴");
  const layout = header || STANDARD;
  const seen = new Map(courses.map(c => [courseKey(c), "现有课表"]));
  const additions = [], duplicates = [], errors = [], lineNumbers = [];
  for (const { line, cells } of rows) {
    try {
      if (header ? cells.length !== layout.length : cells.length < 4 || cells.length > 6) {
        throw new Error("列数不符，请检查表头和分隔符。CSV 中含逗号的周数需用英文双引号包住");
      }
      const data = {};
      layout.forEach((col, i) => { if (col) data[col] = cells[i] ?? ""; });
      if (!data.name) throw new Error("课程名不能为空");
      const { name, location = "", teacher = "", weeks } = data;
      if (name.length > 40 || location.length > 40 || teacher.length > 30) {
        throw new Error("课程名和地点最多 40 字，老师最多 30 字");
      }
      if (/\0/.test(cells.join(""))) throw new Error("含无效字符，请粘贴纯文本");
      if (!header && delimiter === "," && /^\d+[-~]\d+[单双周]*$/.test(location)) {
        throw new Error("地点看起来像分段周数，请加表头或用英文双引号包住完整周数");
      }
      const course = { name, location, teacher, day: dayOf(data.day), ...periodsOf(data, periods.length), weeks };
      const id = courseKey(course);
      if (seen.has(id)) {
        duplicates.push({ line, name, source: seen.get(id) });
      } else {
        additions.push(course);
        lineNumbers.push(line);
        seen.set(id, "第 " + line + " 行");
      }
    } catch (err) {
      errors.push({ line, message: err.message });
    }
  }
  const all = courses.concat(additions);
  const conflicts = findConflicts(all).filter(c => c.b >= courses.length).map(({ a, b, weeks }) =>
    ({ line: lineNumbers[b - courses.length], name: all[b].name, other: all[a].name, weeks }));
  return { additions, errors, duplicates, conflicts, lineNumbers, ignored: layout.filter(c => !c).length };
}
