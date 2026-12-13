import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exampleTable, previewCourses } from "../course-import.js";
import { parseWeeks, scheduledWeek, scheduledEventCount, generateICS } from "../ics.js";

const periods = Array.from({ length: 8 }, (_, i) => {
  const hour = String(i + 8).padStart(2, "0");
  return { start: hour + ":00", end: hour + ":45" };
});
function preview(text, courses = []) {
  return previewCourses(text, { periods, courses });
}

test("可下载的 CSV 模板与网页示例生成同一份课表", () => {
  const template = readFileSync(new URL("../assets/course-template.csv", import.meta.url), "utf8");
  const imported = preview(template);
  assert.deepEqual(imported.errors, []);
  assert.equal(imported.additions.length, 3);
  const combined = preview(exampleTable, imported.additions);
  assert.equal(combined.duplicates.length, 3);
  assert.equal(combined.additions.length, 0);
});

test("从 WPS 按表头重排，识别全角字符、单双周及分段周数", () => {
  const text = "\ufeff学分\t教师\t课程名称\t上课周次\t教室\t星期几\t上课节次\r\n" +
    "2\t许老师\t现代控制\t第１～１６周（双周）\t教二\t星期天\t第３至４节\r\n" +
    "3\t\t工程数学\t1-3,5-7\t\t二\t5";
  const result = preview(text);
  assert.deepEqual(result.errors, []);
  assert.equal(result.ignored, 1);
  assert.deepEqual(result.lineNumbers, [2, 3]);
  assert.deepEqual(result.additions[0], {
    name: "现代控制", day: 7, startPeriod: 3, endPeriod: 4, location: "教二",
    teacher: "许老师", weeks: "第１～１６周（双周）",
  });
  assert.deepEqual(parseWeeks(result.additions[0].weeks), [2, 4, 6, 8, 10, 12, 14, 16]);
  assert.deepEqual(parseWeeks(result.additions[1].weeks), [1, 2, 3, 5, 6, 7]);
  assert.equal(result.additions[1].startPeriod, result.additions[1].endPeriod);
});

test("表头可使用开始节次和结束节次，默认格式可不写地点和老师", () => {
  const first = preview("课程,上课星期,开始节,结束节,周数\n信号,周一,第1节,第2节,全周");
  const second = preview("信号\t1\t1-2\t全周");
  assert.deepEqual(first.errors, []);
  assert.deepEqual(first.additions, second.additions);
  assert.equal(second.additions.length, 1);
  assert.equal(preview(exampleTable).additions.length, 3);
});

test("CSV 双引号、英文逗号、跨行单元格和错误行号", () => {
  const result = preview('课程名,星期,节次,周数,地点\n"Data, ""AI""",周三,1-2,"1-2,5","东区\nA102"\n\nD,星期八,2,1,教室');
  assert.equal(result.additions[0].name, 'Data, "AI"');
  assert.equal(result.additions[0].location, "东区 A102");
  assert.equal(result.additions[0].weeks, "1-2,5");
  assert.equal(result.errors[0].line, 5);
  assert.match(result.errors[0].message, /星期/);
});

test("相同实际周数去重，保留不同教师或地点，不修改现有课表", () => {
  const current = preview("实验\t周一\t1-2\t1-6单\t实验室\t张").additions;
  const old = JSON.stringify(current);
  const result = preview([
    "实验\t星期一\t1-2\t1,3,5\t实验室\t张",
    "实验\t1\t1-2\t1-5单\t实验室\t李",
    "实验\t1\t1-2\t1,3,5\t实验室\t李",
    "实验\t1\t1-2\t1,3,5\t教室\t张",
  ].join("\n"), current);
  assert.equal(JSON.stringify(current), old);
  assert.equal(result.additions.length, 2);
  assert.deepEqual(result.duplicates.map(d => [d.line, d.source]), [[1, "现有课表"], [3, "第 2 行"]]);
  assert.equal(result.conflicts.length, 3);
  assert.deepEqual(result.conflicts[0].weeks, [1, 3, 5]);
});

test("预览只显示与新增课程相关的冲突，单双周交替不误报", () => {
  const current = preview("A,周二,1-2,1-4单\nB,周二,2-3,1-4单").additions;
  const result = preview("C,周二,1-2,2-4双\nD,周二,3-4,3", current);
  assert.deepEqual(result.conflicts, [{ name: "D", other: "B", line: 2, weeks: [3] }]);
});

for (const [label, value, expected] of [
  ["缺少课程名", ",1,1,1", /课程名/],
  ["无效星期", "X,8,1,1", /星期/],
  ["节次倒序", "X,2,3-1,1", /按顺序/],
  ["节次超界", "X,2,9,1", /作息/],
  ["日期误作节次", "X,2,3月4日,1", /节次/],
  ["错误周数", "X,7,2,31", /周数/],
  ["错误列数", "X,7,3", /列数/],
  ["周数未加引号", "X,7,2,1-8,10-16,教一", /双引号/],
  ["课程名过长", "X".repeat(41) + ",7,2,1", /40/],
  ["控制字符", "X\0,7,2,1", /无效/],
]) {
  test("逐行反馈 · " + label, () => {
    const result = preview("有效,周一,1,2\n" + value);
    assert.equal(result.additions.length, 1);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].line, 2);
    assert.match(result.errors[0].message, expected);
  });
}

test("不能猜测缺列、歧义表头、未闭合引号和空数据", () => {
  assert.throws(() => preview("课程,星期,周数\nA,1,2"), /节次/);
  assert.throws(() => preview("课程,星期,节次,周数,教师,老师"), /重复/);
  assert.throws(() => preview("课程,星期,上课节次,开始节,结束节,周数"), /节次/);
  assert.throws(() => preview("课程,星期,上课节次,周数\n"), /没有课程/);
  assert.throws(() => preview("课程,星期,节次\n课,1,2"), /周数/);
  assert.throws(() => preview('课,周一,1,"1-8,10-16'), /闭合/);
  assert.throws(() => preview('"课"错,周一,1,1'), /引号/);
  assert.throws(() => preview("\r\n "), /粘贴/);
  assert.throws(() => preview("X,1,2,3\n".repeat(501)), /500/);
});

test("周预览与实际 ICS 逐日核对，含跨月、单双周、停课和周六补课", () => {
  const cfg = {
    periods, firstMonday: "2026-08-31",
    courses: preview("甲,周一,1-2,1-4\n乙,星期三,1,1-4单\n丙,周三,1,1-4双\n丁,周六,3,1").additions,
    adjustments: [
      { mode: "off", date: "2026-08-31" },
      { mode: "off", date: "2026-09-05" },
      { mode: "swap", date: "2026-09-05", sourceDay: 1 },
      { mode: "swap", date: "2026-09-13", sourceDay: 3 },
    ],
  };
  const days = scheduledWeek(cfg, 1);
  assert.equal(days[0].rule.mode, "off");
  assert.deepEqual(days[0].courses, []);
  assert.equal(days[5].date, "2026-09-05");
  assert.deepEqual(days[5].courses, [0]);
  assert.deepEqual(scheduledWeek(cfg, 2)[6].courses, [2]);
  const all = Array.from({ length: 4 }, (_, i) => scheduledWeek(cfg, i + 1)).flat();
  const expected = all.flatMap(d => d.courses.map(i => d.date.replaceAll("-", "") + cfg.courses[i].name));
  const actual = generateICS(cfg).split("BEGIN:VEVENT\r\n").slice(1).map(e =>
    e.match(/DTSTART;TZID=Asia\/Shanghai:(\d{8})/)[1] + e.match(/SUMMARY:([^\r]+)/)[1]);
  assert.equal(expected.length, scheduledEventCount(cfg));
  assert.deepEqual(expected.sort(), actual.sort());
  assert.throws(() => scheduledWeek(cfg, 0), /请选择/);
  assert.throws(() => scheduledWeek(cfg, 31), /请选择/);
});
