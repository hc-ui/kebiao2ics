import { test } from "node:test";
import assert from "node:assert/strict";
import * as calendar from "../ics.js";

function backup() {
  return {
    semester: { calName: "秋季", firstMonday: "2026-08-31", alarm: 15 },
    periods: [{ start: "08:00", end: "08:45" }],
    courses: [{ name: "控制", day: 1, startPeriod: 1, endPeriod: 1, weeks: "1-2" }],
    adjustments: [],
  };
}

function cfg(data) {
  return { ...data, firstMonday: data.semester.firstMonday, alarmMinutes: data.semester.alarm };
}

test("一份备份可直接恢复，旧版数字字符串和乱序周次统一规范化", () => {
  const data = backup();
  delete data.adjustments;
  Object.assign(data.courses[0], { day: "1", startPeriod: "1", endPeriod: "1", weeks: ["2", 1, 1] });
  const restored = calendar.normalizeBackup(data);
  assert.deepEqual(restored.courses[0], { ...backup().courses[0], weeks: "1,2" });
  assert.deepEqual(restored.adjustments, []);
  assert.deepEqual(data.courses[0].weeks, ["2", 1, 1]);
});

test("空课表、未填日期的调休行也可以恢复", () => {
  const data = backup();
  data.courses = [];
  data.adjustments.push({ date: "", mode: "off" });
  assert.deepEqual(calendar.normalizeBackup(data), data);
});

test("损坏的备份在替换课表之前被拒绝", () => {
  for (const change of [
    s => { s.semester.firstMonday = "2026-02-30"; },
    s => { s.semester.calName = {}; },
    s => { s.semester.alarm = -1; },
    s => { s.periods = []; },
    s => { s.periods[0].end = "07:59"; },
    s => { s.courses[0].endPeriod = 10000000; },
    s => { s.courses[0].day = 1.5; },
    s => { s.courses[0].day = true; },
    s => { s.courses[0].startPeriod = [1]; },
    s => { s.courses[0].weeks = []; },
    s => { s.adjustments = [{ date: "2026-09-04", mode: "swap", sourceDay: 0 }]; },
    s => { s.adjustments = [null]; },
  ]) {
    const data = backup();
    change(data);
    assert.throws(() => calendar.normalizeBackup(data), /备份|调休|节|课|日期|周数|提醒/);
  }
});

test("调休后预览数量与实际导出相符，同一天最后一条规则生效", () => {
  const data = backup();
  for (const [rule, expected] of [
    [{ date: "2026-08-31", mode: "off" }, 1],
    [{ date: "2026-09-06", mode: "swap", sourceDay: 1 }, 2],
    [{ date: "2026-09-06", mode: "off" }, 1],
  ]) {
    data.adjustments.push(rule);
    assert.equal(calendar.scheduledEventCount(cfg(data)), expected);
    assert.equal((calendar.generateICS(cfg(data)).match(/BEGIN:VEVENT/g) || []).length, expected);
  }
});

test("数组周次与表单周次使用相同的范围和去重规则", () => {
  const data = backup();
  const course = data.courses[0];
  course.weeks = ["2", "1", 1];
  assert.equal(calendar.countEvents([course]), 2);
  assert.deepEqual(calendar.findConflicts([course, { ...course, weeks: "2" }])[0].weeks, [2]);
  data.adjustments.push({ date: "2026-09-13", mode: "swap", sourceDay: 1 });
  assert.match(calendar.generateICS(cfg(data)), /20260913T080000/);
  for (const bad of [[0], [1.5], [31], [], [true], ["1-2"]]) {
    course.weeks = bad;
    assert.throws(() => calendar.generateICS(cfg(data)), /周数/);
  }
});

test("课程名中单独的回车不能破坏日历行", () => {
  const data = backup();
  data.courses[0].name = "控制\r工程";
  assert.ok(calendar.generateICS(cfg(data)).includes("SUMMARY:控制\\n工程\r\n"));
});
