# 课表转日历 kebiao2ics

[![CI](https://github.com/hc-ui/kebiao2ics/actions/workflows/ci.yml/badge.svg)](https://github.com/hc-ui/kebiao2ics/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

从 Excel 或 WPS 粘贴课程，按周核对上课日期，下载 `.ics` 导入手机日历。也可以逐门添加。

**[在线使用 →](https://hc-ui.github.io/kebiao2ics/)** 免安装，课表不离开你的浏览器。

Works with iPhone / Android / Apple Watch / Outlook / Google Calendar. Nothing is uploaded.

## 为什么做这个

- 教务系统只给你一张网页课表或 Excel，**不提供日历订阅**；
- 课程表 App 要装、要登录、要权限、有广告，毕业就卸载；
- 手机系统日历 + Apple Watch / 桌面小组件明明就够用，缺的只是**一个能把课表塞进去的入口**。

GitHub 上已有的课表转 ics 工具，要么只适配某一所学校的教务系统，要么需要你自己改 Python 代码。`kebiao2ics` 是给**所有学校、不会写代码的同学**用的：打开网页，5 分钟把课表填进去，下载 .ics 导入日历，整学期的课全部各就各位。

## 功能

- **批量录入**。粘贴表格或 CSV 文本，先预览，再确认添加。提示错误行、重复课程和时间冲突。
- **单双周**：`2-16双`、`1-15单` 直接写
- **分段周数**：`1-8,10-16`（第 9 周停课）这类写法直接支持
- **自定义作息时间**：每节课几点上由你定，内置两套常用预设，适配任何学校
- **上课提醒**：每节课提前 5–30 分钟弹通知（可关）
- **按周预览**。常规课表显示周数，切换到某一周可查看实际日期、停课和补课。重叠课程分别列出。
- **时间冲突提醒**：两门课同一天节次重叠、周数又有交集时自动警告（单双周交替不误报），录错立刻能发现
- **节假日调休**：内置「某天停课」和「某天按另一个星期的课表上课」（如 10 月 8 日补周五的课），假期调课不用再去日历里手动挪
- **本地保存**：课表保存在当前浏览器内。换设备或清理浏览器数据前请导出 JSON 备份。恢复时会先校验再替换，校验失败会保留当前课表。
- **稳定事件 ID**：相同课程和周次使用稳定编号。建议为每学期单建一个日历，方便整批替换和清理。
- **隐私**：纯静态页面，无后端、无统计、无 Cookie，课表数据不离开你的设备

## 使用步骤

1. 打开 [hc-ui.github.io/kebiao2ics](https://hc-ui.github.io/kebiao2ics/)
2. 设置**第一周周一**的日期（开学那周的周一）
3. 需要的话在「作息时间表」里改成你学校的上课时间
4. 逐门添加课程，或在「从 Excel / WPS 批量粘贴课程」里粘贴并确认
5. 点「生成并下载 .ics」
6. 按页面里的教程导入 iPhone / 安卓 / 电脑日历

### 批量录入

在网页第 2 步下载 [CSV 模板](assets/course-template.csv)，或点击「填入示例」。每行表示一次固定的上课安排。同一门课周一和周三都上，写成两行。

| 课程名 | 星期 | 节次 | 周数 | 地点 | 老师 |
| --- | --- | --- | --- | --- | --- |
| 自动控制原理 | 周一 | 1-2 | 1-16 | 教一 203 | 陈老师 |
| 控制实验 | 星期三 | 第5-6节 | 2-16双 | 实验楼 301 | 王老师 |
| 工程数学 | 周四 | 3-4 | 1-8,10-16 | 教二 108 | 李老师 |

复制单元格后直接粘贴，最后两列可省略。带中文表头可调整列顺序，也可拆分为「开始节次」「结束节次」两列。CSV 文本中含英文逗号的单元格要用英文双引号包住，例如 `"1-8,10-16"`。

![批量导入预览](assets/batch-preview.png)

每批最多 500 行课程。有错误时请按提示改好再导入。课程名、星期、节次、实际周数、地点和老师都相同会跳过重复行。时间冲突会提示，确认后才会追加。下次改动课程列表或刷新前可以撤销最近一次导入。

### 周数写法速查

| 写法 | 含义 |
|------|------|
| `1-16` / `1至16` / `全周` | 第 1 到 16 周 |
| `前8周` | 第 1 到 8 周 |
| `1-8,10-16` | 跳过第 9 周 |
| `2-16双` | 双周 |
| `1-15单` | 单周 |
| `3,5,9` | 只有这几周 |
| `第1-16周` | 「第 / 周」字样与空格会被自动忽略 |

## 常见问题

**节假日调课怎么办**？在「节假日调休」里给放假日选「当天停课」，给补课日选「按周几的课上」。第 3 步选具体周次核对，第 4 步下载整学期课表。重新导入前请检查旧课表，尤其是本次已取消的日程。

**为什么不做成订阅链接（webcal）？** 订阅链接需要服务器存你的课表。本工具选择纯本地方案：没有账号、没有服务器、没有隐私问题，代价是调课后需要重新导入一次。

**支持教务系统的课表吗**？可以复制每行一条安排的课程明细。周一至周日横排的大课表需要先整理成上面的明细格式。网页不会登录教务系统，也不直接读取 `.xlsx` 文件。

## 本地开发

纯原生 HTML/CSS/JS，无构建步骤：

```bash
git clone https://github.com/hc-ui/kebiao2ics.git
cd kebiao2ics
python -m http.server 8000   # 或任何静态服务器
# 打开 http://localhost:8000
```

周数、预览和日历生成共用 `ics.js`，表格解析在 `course-import.js`。本地验证可运行以下命令。

```bash
npm test
npm run lint
```

## English

A zero-install, browser-only tool that converts Chinese university class schedules into `.ics` calendar files.

- Handles the quirks of Chinese timetables: odd/even weeks (单双周), split week ranges (`1-8,10-16`), numbered class periods with per-school time tables
- Detects time conflicts between courses (same day, overlapping periods, intersecting weeks — alternating odd/even weeks don't false-positive)
- Built-in holiday rescheduling: mark a date as "no classes" or "follows another weekday's timetable", which is how Chinese universities handle holiday make-up days
- Per-class reminders via `VALARM`; stable UIDs so re-imports update instead of duplicating
- Fully client-side: no backend, no tracking, your schedule never leaves the device
- Core logic (`ics.js`) is a dependency-free ES module with a `node --test` suite; RFC 5545 compliant output (proper escaping, 75-octet line folding, `Asia/Shanghai` VTIMEZONE)

## License

[MIT](LICENSE)
