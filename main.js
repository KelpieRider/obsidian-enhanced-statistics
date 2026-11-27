const { MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, normalizePath } = require("obsidian");

const DEFAULT_SETTINGS = {
  statisticsEnabled: true,
  displayMode: "thousands",
  headingStats: true,
  refreshSeconds: 15,
  fileExplorerWrap: true,
  wrapMinChars: 20,
  wrapOnEdit: true,
  folderWorkspacesEnabled: true,
  sectionMoverEnabled: true,
  sectionMoverBlankLines: 3,
  folderMetricsEnabled: true,
  childCountEnabled: true,
  folderMetricsN: 10,
  folderMetricsM: 20,
  jdCheckEnabled: true,
  jdCheckDepth: 2,
  jdCheckOnlyNumberedRegions: true,
  phenologyEnabled: true,
  phenologyGrowthN: 30,
  phenologyHeatN: 30,
  shareEnabled: true,
};

const WRAP_STYLE_ID = "valar-nav-wrap-style";
const WRAP_CLASS = "valar-nav-wrap";
const WRAP_EDIT_CLASS = "valar-nav-wrap-on-edit";
const FOLDER_METRICS_STYLE_ID = "valar-folder-metrics-style";
const JD_CHECK_STYLE_ID = "valar-jd-check-style";

const EMPTY_LEAF_TYPE = "empty";

// 以文件为主体的视图类型；其余（搜索、图谱、大纲、反链等）都是面板/工具视图。
const FILE_VIEW_TYPES = new Set([
  "markdown",
  "canvas",
  "image",
  "pdf",
  "audio",
  "video",
  "excalidraw",
  "kanban",
  "bases",
]);

const NON_WHITESPACE = /\S/u;
const LETTER_OR_NUMBER = /[\p{L}\p{N}\p{M}]/u;

/**
 * 字符数包含非空白符号；词数按 CJK 单字和连续字母/数字统计。
 */
function countText(text) {
  let characterCount = 0;
  let wordCount = 0;
  let inNonCjkWord = false;

  for (const character of text) {
    const codePoint = character.codePointAt(0);

    if (NON_WHITESPACE.test(character)) characterCount += 1;

    if (isCjk(codePoint)) {
      wordCount += 1;
      inNonCjkWord = false;
      continue;
    }

    if (isLetterOrNumber(character)) {
      if (!inNonCjkWord) wordCount += 1;
      inNonCjkWord = true;
    } else if (character !== "'" && character !== "’") {
      inNonCjkWord = false;
    }
  }

  return { characterCount, wordCount };
}

function isCjk(codePoint) {
  return (
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0x20000 && codePoint <= 0x323af) ||
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x31f0 && codePoint <= 0x31ff) ||
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x3130 && codePoint <= 0x318f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af)
  );
}

function isLetterOrNumber(character) {
  return LETTER_OR_NUMBER.test(character);
}

function formatCount(value, mode) {
  return mode === "exact"
    ? value.toLocaleString("zh-CN")
    : `${(value / 1000).toFixed(1)}千`;
}

/**
 * 统计当前页面中的一至五级 Markdown 标题。
 * 代码围栏中的内容不算标题；至少显示到三级，四、五级只显示到页面实际用到的最深级别。
 */
function countHeadings(text) {
  const counts = [0, 0, 0, 0, 0];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let fenceMarker;
  let fenceLength = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);

    if (fenceMarker) {
      if (fence && fence[1][0] === fenceMarker && fence[1].length >= fenceLength) {
        fenceMarker = undefined;
        fenceLength = 0;
      }
      continue;
    }

    if (fence) {
      fenceMarker = fence[1][0];
      fenceLength = fence[1].length;
      continue;
    }

    const atxHeading = /^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(line);
    if (atxHeading) {
      const level = atxHeading[1].length;
      if (level <= counts.length) counts[level - 1] += 1;
      continue;
    }

    if (index + 1 < lines.length && line.trim()) {
      const setextHeading = /^ {0,3}(=+|-+)[ \t]*$/.exec(lines[index + 1]);
      if (setextHeading) {
        counts[setextHeading[1][0] === "=" ? 0 : 1] += 1;
        index += 1;
      }
    }
  }

  let deepestLevel = 3;
  for (let index = counts.length - 1; index >= 2; index -= 1) {
    if (counts[index] > 0) {
      deepestLevel = index + 1;
      break;
    }
  }
  return counts.slice(0, deepestLevel);
}

function formatHeadingCount(counts) {
  return counts.join("/");
}

/**
 * 定位光标所在行对应的标题，并返回从一级标题到该标题的层级链。
 * 若光标不在标题行（ATX 标题行或其下划线）上，返回 null。
 */
function getHeadingChainAt(text, targetLine) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const chain = [];
  let fenceMarker;
  let fenceLength = 0;
  let targetLevel = 0;

  const limit = Math.min(Math.max(targetLine, 0), lines.length - 1);

  for (let index = 0; index <= limit; index += 1) {
    const line = lines[index];
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);

    if (fenceMarker) {
      if (fence && fence[1][0] === fenceMarker && fence[1].length >= fenceLength) {
        fenceMarker = undefined;
        fenceLength = 0;
      }
      continue;
    }

    if (fence) {
      fenceMarker = fence[1][0];
      fenceLength = fence[1].length;
      continue;
    }

    const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*?)|[ \t]*)$/.exec(line);
    if (atx) {
      const level = atx[1].length;
      const title = (atx[2] || "").replace(/\s+#+\s*$/, "").trim();
      while (chain.length > 0 && chain[chain.length - 1].level >= level) {
        chain.pop();
      }
      chain.push({ level, title });
      if (index === targetLine) targetLevel = level;
      continue;
    }

    if (index + 1 < lines.length && line.trim()) {
      const setext = /^ {0,3}(=+|-+)[ \t]*$/.exec(lines[index + 1]);
      if (setext) {
        const level = setext[1][0] === "=" ? 1 : 2;
        const title = line.trim();
        while (chain.length > 0 && chain[chain.length - 1].level >= level) {
          chain.pop();
        }
        chain.push({ level, title });
        if (index === targetLine || index + 1 === targetLine) targetLevel = level;
        continue;
      }
    }
  }

  if (!targetLevel) return null;

  const titles = chain
    .filter((item) => item.level <= targetLevel && item.title)
    .map((item) => item.title);

  return titles;
}

// ===== 章节挪动（从 Section Mover 合并而来） =====
function smHeadingLevel(line) {
  const match = line.match(/^ {0,3}(#{1,6})\s/);
  return match ? match[1].length : null;
}

function smHeadingText(line) {
  return line
    .replace(/^ {0,3}#{1,6}\s+/, "")
    .replace(/\s+#+\s*$/, "")
    .trim();
}

function smComputeCodeMask(lines) {
  const mask = new Array(lines.length).fill(false);
  let inside = false;
  let fenceChar = "";
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (!inside) {
      const match = trimmed.match(/^(`{3,}|~{3,})/);
      if (match) {
        inside = true;
        fenceChar = match[1][0];
        fenceLen = match[1].length;
        mask[i] = true;
      }
    } else {
      mask[i] = true;
      const match = trimmed.match(new RegExp(`^(${fenceChar}{3,})`));
      if (match && match[1].length >= fenceLen) inside = false;
    }
  }
  return mask;
}

/** 提取本页大纲：按文档顺序返回标题层级与文字，忽略代码块里的假标题。 */
function smExtractOutline(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const mask = smComputeCodeMask(lines);
  const outline = [];
  for (let i = 0; i < lines.length; i++) {
    if (mask[i]) continue;
    const level = smHeadingLevel(lines[i]);
    if (level !== null) {
      outline.push({ level, title: smHeadingText(lines[i]) });
    }
  }
  return outline;
}

/** 一行是否像 Markdown 表格行（包含竖线）。 */
function smIsTableLine(line) {
  return typeof line === "string" && line.includes("|");
}

/** 找到光标所在的连续表格块行范围（上下都要求包含竖线）。 */
function smFindTableBlock(lines, cursorLine) {
  let start = cursorLine;
  while (start > 0 && smIsTableLine(lines[start - 1])) start--;
  let end = cursorLine + 1;
  while (end < lines.length && smIsTableLine(lines[end])) end++;
  return { start, end };
}

/** 解析 Markdown 表格：去掉分隔行，返回表头与数据行。 */
function smParseMarkdownTable(lines) {
  const rows = [];
  for (const raw of lines) {
    let line = raw.trim();
    if (line.startsWith("|")) line = line.slice(1);
    if (line.endsWith("|")) line = line.slice(0, -1);
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells.length === 0) continue;
    if (cells.every((cell) => /^:?-{1,}:?$/.test(cell))) continue;
    rows.push(cells);
  }
  if (rows.length === 0) return null;
  return { header: rows[0], body: rows.slice(1) };
}

function smFindSection(lines, cursorLine, codeMask) {
  const mask = codeMask || smComputeCodeMask(lines);
  const current = Math.max(0, Math.min(cursorLine, lines.length - 1));
  let start = -1;
  for (let i = current; i >= 0; i--) {
    if (!mask[i] && smHeadingLevel(lines[i]) !== null) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;
  const level = smHeadingLevel(lines[start]);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const headingLevelHere = mask[i] ? null : smHeadingLevel(lines[i]);
    if (headingLevelHere !== null && headingLevelHere <= level) {
      end = i;
      break;
    }
  }
  return { start, end, level, title: smHeadingText(lines[start]) };
}

function smTrimLeadingBlanks(lines) {
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  return lines.slice(i);
}

function smTrimTrailingBlanks(lines) {
  let i = lines.length;
  while (i > 0 && lines[i - 1].trim() === "") i--;
  return lines.slice(0, i);
}

function smNormalizeBlock(lines) {
  return smTrimTrailingBlanks(smTrimLeadingBlanks(lines));
}

function smJoinWithBlank(parts) {
  const out = [];
  for (const part of parts) {
    const block = smNormalizeBlock(part);
    if (block.length === 0) continue;
    if (out.length > 0 && out[out.length - 1].trim() !== "") out.push("");
    out.push(...block);
  }
  return out;
}

function smBlankLines(count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push("");
  return out;
}

function smFrontmatterEndLine(lines) {
  if (lines.length > 0 && lines[0].trim() === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") return i + 1;
    }
  }
  return 0;
}

function smFirstHeadingLineAtOrAbove(lines, from, level, codeMask) {
  const mask = codeMask || smComputeCodeMask(lines);
  for (let i = from; i < lines.length; i++) {
    const headingLevelHere = mask[i] ? null : smHeadingLevel(lines[i]);
    if (headingLevelHere !== null && headingLevelHere <= level) return i;
  }
  return -1;
}

function smCountLeadingBlanks(lines) {
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  return i;
}

function smCountTrailingBlanks(lines) {
  let i = lines.length;
  while (i > 0 && lines[i - 1].trim() === "") i--;
  return lines.length - i;
}

/** 移除章节：只修剪移除处的接缝，保留文件开头和末尾原本的空行。 */
function smRemoveSection(lines, section) {
  const before = smTrimTrailingBlanks(lines.slice(0, section.start));
  const after = smTrimLeadingBlanks(lines.slice(section.end));
  const out = [...before];
  if (
    out.length > 0 &&
    after.length > 0 &&
    out[out.length - 1].trim() !== ""
  ) {
    out.push("");
  }
  out.push(...after);
  return out;
}

function smMoveToBottom(lines, section, blankCount) {
  if (section.end === lines.length) {
    return { lines, changed: false, headingLine: section.start };
  }
  const block = smNormalizeBlock(lines.slice(section.start, section.end));
  const body = smRemoveSection(lines, section);
  const belowExisting = smCountTrailingBlanks(body);
  const bodyCore = body.slice(0, body.length - belowExisting);
  const gapAbove = blankCount;
  const gapBelow = Math.max(belowExisting, blankCount);
  const out = [
    ...bodyCore,
    ...smBlankLines(gapAbove),
    ...block,
    ...smBlankLines(gapBelow)
  ];
  const headingLine = bodyCore.length + gapAbove;
  return { lines: out, changed: true, headingLine };
}

function smMoveToTop(lines, section, blankCount) {
  const frontmatterEnd = smFrontmatterEndLine(lines);
  const mask = smComputeCodeMask(lines);
  const anchor = smFirstHeadingLineAtOrAbove(lines, frontmatterEnd, section.level, mask);
  if (anchor === section.start) {
    return { lines, changed: false, headingLine: section.start };
  }
  const block = smNormalizeBlock(lines.slice(section.start, section.end));
  const body = smRemoveSection(lines, section);
  const bodyFrontmatterEnd = smFrontmatterEndLine(body);
  const bodyAnchor = smFirstHeadingLineAtOrAbove(body, bodyFrontmatterEnd, section.level);
  const insertIndex = bodyAnchor >= 0 ? bodyAnchor : body.length;
  const head = body.slice(0, insertIndex);
  const tail = body.slice(insertIndex);
  const aboveExisting = smCountTrailingBlanks(head);
  const belowExisting = smCountLeadingBlanks(tail);
  const headCore = head.slice(0, head.length - aboveExisting);
  const tailCore = tail.slice(belowExisting);
  const gapAbove = Math.max(aboveExisting, blankCount);
  const gapBelow = Math.max(belowExisting, blankCount);
  const out = [
    ...headCore,
    ...smBlankLines(gapAbove),
    ...block,
    ...smBlankLines(gapBelow),
    ...tailCore
  ];
  const headingLine = headCore.length + gapAbove;
  return { lines: out, changed: true, headingLine };
}

function smClampBlankLines(value) {
  const count = Math.round(Number(value));
  if (!Number.isFinite(count)) return 3;
  return Math.max(0, Math.min(10, count));
}

// ===== JD 编号检查 =====
const JD_NAME_RE = /^(0[1-9]|[1-9][0-9])@@(0[1-9]|[1-9][0-9])_.+$/;

module.exports = class ValarStyleEnhancementPlugin extends Plugin {
  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData() || {}) };
    this.normaliseSettings();
    this.isDirty = true;
    this.refreshInProgress = false;
    this.refreshQueued = false;
    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("valar-style-enhancement");
    this.registerDomEvent(this.statusBarItem, "click", () => {
      void this.toggleDisplayMode();
    });

    this.addSettingTab(new ValarStyleEnhancementSettingTab(this.app, this));
    this.addCommand({
      id: "toggle-display-mode",
      name: "切换字数显示方式（单独字数 / 千字）",
      callback: () => void this.toggleDisplayMode(),
    });

    this.addCommand({
      id: "organize-tabs",
      name: "刷新并保存布局",
      callback: () => void this.runFolderWorkspaces(),
    });

    this.addCommand({
      id: "move-section-to-bottom",
      name: "章节挪动至页底",
      editorCallback: (editor) => this.runSectionMove(editor, "bottom"),
    });

    this.addCommand({
      id: "move-section-to-top",
      name: "章节挪动至页顶",
      editorCallback: (editor) => this.runSectionMove(editor, "top"),
    });

    this.addCommand({
      id: "section-to-note",
      name: "章节变页面",
      editorCallback: () => this.runSectionToNote(),
    });

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView)) return;
        const address = this.getChapterAddress(editor, view);
        if (!address) return;

        menu.addItem((item) => {
          item
            .setTitle("获取章节地址")
            .setIcon("map-pin")
            .onClick(async () => {
              await this.copyChapterAddress(address);
            });
        });
      })
    );

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.settings.sectionMoverEnabled) return;
        if (!editor || typeof editor.getLine !== "function") return;
        const cursorLine = editor.getCursor().line;
        const lineText = editor.getLine(cursorLine);

        if (smHeadingLevel(lineText) === null) return;

        menu.addItem((item) =>
          item
            .setTitle("章节挪动至页顶")
            .setIcon("arrow-up-to-line")
            .onClick(() => this.runSectionMove(editor, "top"))
        );
        menu.addItem((item) =>
          item
            .setTitle("章节挪动至页底")
            .setIcon("arrow-down-to-line")
            .onClick(() => this.runSectionMove(editor, "bottom"))
        );
        menu.addItem((item) =>
          item
            .setTitle("章节变页面")
            .setIcon("scissors")
            .onClick(() => this.runSectionToNote())
        );
      })
    );

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.settings.shareEnabled) return;
        if (!editor || typeof editor.getLine !== "function") return;
        const lineText = editor.getLine(editor.getCursor().line);

        if (lineText.trim() === "") {
          menu.addItem((item) =>
            item
              .setTitle("复制本页大纲")
              .setIcon("list")
              .onClick(() => this.copyPageOutline(editor))
          );
          return;
        }

        if (smIsTableLine(lineText)) {
          menu.addItem((item) =>
            item
              .setTitle("复制表格为图片")
              .setIcon("image")
              .onClick(() => this.copyTableAsImage(editor))
          );
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("editor-change", () => {
        this.isDirty = true;
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.isDirty = true;
        this.queueRefresh();
      })
    );

    this.restartRefreshTimer();
    this.register(() => this.stopRefreshTimer());

    this.app.workspace.onLayoutReady(() => {
      this.queueRefresh();
      this.refreshFolderMetrics();
    });

    // ===== 文件目录自动换行 =====
    this.applyWrapStyle();
    this.wrapMutationObserver = new MutationObserver(() => {
      this.scheduleWrapRefresh();
      this.scheduleNavTailApply();
    });

    this.register(() => {
      this.wrapMutationObserver.disconnect();
      document.body.classList.remove(WRAP_EDIT_CLASS);
      document.getElementById(WRAP_STYLE_ID)?.remove();
    });

    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.observeWrapExplorers();
        this.scheduleWrapRefresh();
        this.scheduleNavTailApply();
      })
    );

    this.observeWrapExplorers();
    this.refreshWrap();
    this.updateWrapBodyClass();

    // ===== 派生状态 + 文件列表增强 =====
    this.folderCountMap = new Map();
    this.childCountMap = new Map();
    this.phenologyMap = new Map();
    this.register(() => {
      document.getElementById(FOLDER_METRICS_STYLE_ID)?.remove();
    });

    // ===== JD 编号检查 =====
    this.register(() => {
      document.getElementById(JD_CHECK_STYLE_ID)?.remove();
    });

    // ===== 文件夹物候 + 文件列表增强（DOM 尾部） =====
    this.register(() => {
      this.clearNavTail();
    });
    this.registerEvent(this.app.vault.on("create", () => this.scheduleNavTailRefresh()));
    this.registerEvent(this.app.vault.on("modify", () => this.scheduleNavTailRefresh()));
    this.registerEvent(this.app.vault.on("rename", () => this.scheduleNavTailRefresh()));
    this.registerEvent(this.app.vault.on("delete", () => this.scheduleNavTailRefresh()));
  }

  getChapterAddress(editor, view) {
    if (!view || !view.file || !editor) return null;

    const titles = getHeadingChainAt(editor.getValue(), editor.getCursor().line);
    if (!titles || titles.length === 0) return null;

    const folderName = view.file.parent && view.file.parent.name;
    const parts = folderName
      ? [folderName, view.file.basename, ...titles]
      : [view.file.basename, ...titles];

    return parts.join(".");
  }

  async copyChapterAddress(address) {
    try {
      await navigator.clipboard.writeText(address);
      new Notice(`已复制章节地址：${address}`);
    } catch (error) {
      console.error("[valar-style-enhancement] copy chapter address failed", error);
      new Notice("复制章节地址失败，请手动复制");
    }
  }

  normaliseSettings() {
    this.settings.statisticsEnabled = this.settings.statisticsEnabled !== false;
    this.settings.displayMode = this.settings.displayMode === "exact" ? "exact" : "thousands";
    this.settings.headingStats = this.settings.headingStats !== false;
    const seconds = Number(this.settings.refreshSeconds);
    this.settings.refreshSeconds = Number.isFinite(seconds)
      ? Math.min(3600, Math.max(1, Math.round(seconds)))
      : DEFAULT_SETTINGS.refreshSeconds;

    this.settings.fileExplorerWrap = this.settings.fileExplorerWrap !== false;
    this.settings.wrapOnEdit = this.settings.wrapOnEdit !== false;
    this.settings.folderWorkspacesEnabled = this.settings.folderWorkspacesEnabled !== false;
    this.settings.sectionMoverEnabled = this.settings.sectionMoverEnabled !== false;
    this.settings.sectionMoverBlankLines = smClampBlankLines(this.settings.sectionMoverBlankLines);
    this.settings.folderMetricsEnabled = this.settings.folderMetricsEnabled !== false;
    this.settings.childCountEnabled = this.settings.childCountEnabled !== false;
    const folderN = Number(this.settings.folderMetricsN);
    this.settings.folderMetricsN = Number.isFinite(folderN)
      ? Math.max(0, Math.round(folderN))
      : DEFAULT_SETTINGS.folderMetricsN;
    const folderM = Number(this.settings.folderMetricsM);
    this.settings.folderMetricsM = Number.isFinite(folderM)
      ? Math.max(0, Math.round(folderM))
      : DEFAULT_SETTINGS.folderMetricsM;
    if (this.settings.folderMetricsM <= this.settings.folderMetricsN) {
      this.settings.folderMetricsM = this.settings.folderMetricsN + 1;
    }
    this.settings.jdCheckEnabled = this.settings.jdCheckEnabled !== false;
    const jdDepth = Number(this.settings.jdCheckDepth);
    this.settings.jdCheckDepth = Number.isFinite(jdDepth)
      ? Math.min(10, Math.max(2, Math.round(jdDepth)))
      : DEFAULT_SETTINGS.jdCheckDepth;
    this.settings.jdCheckOnlyNumberedRegions =
      this.settings.jdCheckOnlyNumberedRegions !== false;
    this.settings.phenologyEnabled = this.settings.phenologyEnabled !== false;
    const phenologyGrowthN = Number(this.settings.phenologyGrowthN);
    this.settings.phenologyGrowthN =
      Number.isFinite(phenologyGrowthN) && phenologyGrowthN >= 1
        ? Math.floor(phenologyGrowthN)
        : DEFAULT_SETTINGS.phenologyGrowthN;
    const phenologyHeatN = Number(this.settings.phenologyHeatN);
    this.settings.phenologyHeatN =
      Number.isFinite(phenologyHeatN) && phenologyHeatN >= 1
        ? Math.floor(phenologyHeatN)
        : DEFAULT_SETTINGS.phenologyHeatN;
    this.settings.shareEnabled = this.settings.shareEnabled !== false;
    const minChars = Number(this.settings.wrapMinChars);
    this.settings.wrapMinChars = Number.isFinite(minChars)
      ? Math.max(0, Math.round(minChars))
      : DEFAULT_SETTINGS.wrapMinChars;
  }

  restartRefreshTimer() {
    this.stopRefreshTimer();
    this.refreshTimer = window.setInterval(() => {
      this.refresh();
      this.refreshFolderMetrics();
    }, this.settings.refreshSeconds * 1000);
  }

  queueRefresh() {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    window.setTimeout(() => {
      this.refreshQueued = false;
      this.refresh();
    }, 300);
  }

  stopRefreshTimer() {
    if (this.refreshTimer !== undefined) {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = undefined;
    }
  }

  async saveSettings() {
    this.normaliseSettings();
    await this.saveData(this.settings);
    this.restartRefreshTimer();
    this.isDirty = true;
    this.queueRefresh();
    this.refreshWrap();
    this.updateWrapBodyClass();
    this.refreshFolderMetrics();
  }

  async toggleDisplayMode() {
    this.settings.displayMode = this.settings.displayMode === "exact" ? "thousands" : "exact";
    await this.saveSettings();
  }

  refresh() {
    if (this.refreshInProgress) return;
    this.refreshInProgress = true;
    try {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);

      if (!view || !view.editor || !this.statusBarItem?.isConnected) {
        this.statusBarItem?.hide();
        return;
      }

      if (!this.settings.statisticsEnabled) {
        this.statusBarItem.hide();
        return;
      }

      this.statusBarItem.show();
      if (!this.isDirty) return;

      const text = view.editor.getValue();
      const { characterCount, wordCount } = countText(text);
      const { displayMode, headingStats } = this.settings;
      const displayParts = [
        `${formatCount(wordCount, displayMode)}词`,
        `${formatCount(characterCount, displayMode)}字符`,
      ];
      let headingCounts;
      if (headingStats) {
        headingCounts = countHeadings(text);
        displayParts.push(`标题 ${formatHeadingCount(headingCounts)}`);
      }
      const display = displayParts.join(" · ");
      this.statusBarItem.setText(display);
      this.isDirty = false;
    } catch (error) {
      console.error("[valar-style-enhancement] refresh failed", error);
      this.isDirty = true;
    } finally {
      this.refreshInProgress = false;
    }
  }

  applyWrapStyle() {
    document.getElementById(WRAP_STYLE_ID)?.remove();
    const style = document.head.createEl("style", {
      attr: { id: WRAP_STYLE_ID }
    });
    style.textContent = `
.nav-file-title.${WRAP_CLASS},
.nav-folder-title.${WRAP_CLASS} {
  --nav-item-white-space: pre-wrap;
}

body.${WRAP_EDIT_CLASS} .nav-file-title-content[contenteditable="true"],
body.${WRAP_EDIT_CLASS} .nav-folder-title-content[contenteditable="true"] {
  --nav-item-white-space: pre-wrap;
}
`;
  }

  getWrapExplorerEls() {
    return Array.from(
      document.querySelectorAll(
        '.workspace-leaf-content[data-type="file-explorer"]'
      )
    );
  }

  observeWrapExplorers() {
    for (const el of this.getWrapExplorerEls()) {
      if (el.dataset.valarWrapObserved) {
        continue;
      }
      el.dataset.valarWrapObserved = "true";
      this.wrapMutationObserver.observe(el, {
        childList: true,
        subtree: true
      });
    }
  }

  scheduleWrapRefresh() {
    if (this.wrapRefreshTimer) {
      clearTimeout(this.wrapRefreshTimer);
    }
    this.wrapRefreshTimer = window.setTimeout(() => {
      this.wrapRefreshTimer = null;
      this.refreshWrap();
    }, 250);
  }

  refreshWrap() {
    const enabled = this.settings.fileExplorerWrap;
    const minChars = this.settings.wrapMinChars;

    for (const explorer of this.getWrapExplorerEls()) {
      const titles = explorer.querySelectorAll(
        ".nav-file-title, .nav-folder-title"
      );

      for (const title of titles) {
        const content = title.querySelector(
          ".nav-file-title-content, .nav-folder-title-content"
        );
        const text = content ? content.textContent || "" : "";
        const shouldWrap = enabled && text.length > minChars;
        title.classList.toggle(WRAP_CLASS, shouldWrap);
      }
    }
  }

  updateWrapBodyClass() {
    document.body.classList.toggle(
      WRAP_EDIT_CLASS,
      this.settings.fileExplorerWrap && this.settings.wrapOnEdit
    );
  }

  // ===== 文件夹工作区（从 Folder Workspaces 合并而来） =====
  async runFolderWorkspaces() {
    if (!this.settings.folderWorkspacesEnabled) {
      new Notice("文件夹工作区未启用，请到设置里打开「C 文件夹工作区」。");
      return;
    }
    try {
      await this.organizeAndSave();
    } catch (error) {
      console.error("[valar-style-enhancement] 整理布局失败", error);
      new Notice("整理布局失败，详见控制台。");
    }
  }

  async organizeAndSave() {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) {
      new Notice("当前没有活动文件，无法确定项目。");
      return;
    }
    const project = this.projectOfPath(activeFile.path);
    if (!project) {
      new Notice("当前文件在根目录，不属于任何项目文件夹。");
      return;
    }

    const live = this.app.workspace.getLayout();
    const cleaned = this.cloneWorkspace(live);
    if (cleaned.main) cleaned.main = this.pruneWorkspace(cleaned.main, project);
    if (!cleaned.main) cleaned.main = this.emptyMainWorkspace();
    cleaned.active = this.fixActiveWorkspace(cleaned);
    cleaned.lastOpenFiles = this.collectOpenFilesWorkspace(cleaned);

    await this.app.workspace.changeLayout(cleaned);
    await this.saveWorkspace(project, cleaned);
    await this.markActiveWorkspace(project);
    new Notice(`已整理并保存「${project}」的布局。`);
  }

  projectOfPath(path) {
    const abstract = this.app.vault.getAbstractFileByPath(path);
    if (!(abstract instanceof TFile)) return null;
    let folder = abstract.parent;
    while (folder) {
      if (folder.isRoot()) return null;
      if (folder.parent && folder.parent.isRoot()) return folder.path;
      folder = folder.parent;
    }
    return null;
  }

  pruneWorkspace(node, project) {
    if (!node || typeof node !== "object") return null;
    if (node.type === "leaf") {
      return this.keepMainLeafWorkspace(node.state, project) ? node : null;
    }
    if (Array.isArray(node.children)) {
      node.children = node.children
        .map((child) => this.pruneWorkspace(child, project))
        .filter((child) => child !== null);
    }
    if (node.type === "tabs" && (!node.children || node.children.length === 0)) {
      return null;
    }
    if (node.type === "split") {
      if (!node.children || node.children.length === 0) return null;
      if (node.children.length === 1 && node.children[0].type === "split") {
        return node.children[0];
      }
    }
    return node;
  }

  keepMainLeafWorkspace(viewState, project) {
    if (!viewState) return true;
    const file = viewState.state && viewState.state.file;
    if (
      typeof file === "string" &&
      file.length > 0 &&
      FILE_VIEW_TYPES.has(viewState.type)
    ) {
      const projectOfFile = this.projectOfPath(file);
      return projectOfFile === null || projectOfFile === project;
    }
    return true;
  }

  forEachLeafWorkspace(root, callback) {
    if (!root || typeof root !== "object") return;
    if (root.type === "leaf") {
      callback(root);
      return;
    }
    if (Array.isArray(root.children)) {
      for (const child of root.children) {
        this.forEachLeafWorkspace(child, callback);
      }
    }
  }

  fixActiveWorkspace(layout) {
    const mainIds = [];
    const allIds = [];
    for (const region of ["main", "left", "right"]) {
      if (!layout[region]) continue;
      this.forEachLeafWorkspace(layout[region], (leaf) => {
        if (leaf.id) {
          allIds.push(leaf.id);
          if (region === "main") mainIds.push(leaf.id);
        }
      });
    }
    if (layout.active && allIds.includes(layout.active)) return layout.active;
    if (mainIds.length > 0) return mainIds[0];
    if (allIds.length > 0) return allIds[0];
    return "";
  }

  collectOpenFilesWorkspace(layout) {
    const files = [];
    for (const region of ["main", "left", "right"]) {
      if (!layout[region]) continue;
      this.forEachLeafWorkspace(layout[region], (leaf) => {
        const viewState = leaf.state;
        const file = viewState && viewState.state && viewState.state.file;
        if (
          typeof file === "string" &&
          file &&
          FILE_VIEW_TYPES.has(viewState.type)
        ) {
          files.push(file);
        }
      });
    }
    return files;
  }

  emptyMainWorkspace() {
    const prefix = `fw${Date.now().toString(36)}`;
    return {
      id: prefix,
      type: "split",
      direction: "vertical",
      children: [
        {
          id: `${prefix}a`,
          type: "tabs",
          children: [
            {
              id: `${prefix}b`,
              type: "leaf",
              state: { type: EMPTY_LEAF_TYPE, state: {} }
            }
          ]
        }
      ]
    };
  }

  coreWorkspaces() {
    const internal = this.app.internalPlugins;
    if (!internal || typeof internal.getPluginById !== "function") return null;
    const wrapper = internal.getPluginById("workspaces");
    if (!wrapper || !wrapper.enabled || !wrapper.instance) return null;
    return wrapper.instance;
  }

  workspacesPath() {
    return normalizePath(`${this.app.vault.configDir}/workspaces.json`);
  }

  async readWorkspaces() {
    const adapter = this.app.vault.adapter;
    const path = this.workspacesPath();
    try {
      if (!(await adapter.exists(path))) return { workspaces: {} };
      const raw = await adapter.read(path);
      const parsed = JSON.parse(raw);
      if (parsed && parsed.workspaces && typeof parsed.workspaces === "object") {
        return {
          workspaces: parsed.workspaces,
          active: typeof parsed.active === "string" ? parsed.active : undefined
        };
      }
      return { workspaces: {} };
    } catch (error) {
      console.warn("[valar-style-enhancement] 读取 workspaces.json 失败", error);
      return { workspaces: {} };
    }
  }

  async writeWorkspaces(data) {
    const adapter = this.app.vault.adapter;
    const finalPath = this.workspacesPath();
    const tmpPath = `${finalPath}.tmp`;
    const content = JSON.stringify(data, null, 2);
    try {
      await adapter.write(tmpPath, content);
      try {
        await adapter.rename(tmpPath, finalPath);
      } catch {
        if (await adapter.exists(finalPath)) await adapter.remove(finalPath);
        await adapter.rename(tmpPath, finalPath);
      }
    } catch (error) {
      console.warn("[valar-style-enhancement] 原子写入失败，回退直接写入", error);
      try {
        await adapter.write(finalPath, content);
      } catch (error2) {
        console.error("[valar-style-enhancement] 写入 workspaces.json 失败", error2);
      }
    }
  }

  async saveWorkspace(name, layout) {
    const entry = {
      main: this.cloneWorkspace(layout.main),
      left: this.cloneWorkspace(layout.left),
      right: this.cloneWorkspace(layout.right),
      "left-ribbon": layout["left-ribbon"]
        ? this.cloneWorkspace(layout["left-ribbon"])
        : undefined,
      active: layout.active,
      mtime: new Date().toISOString()
    };
    const core = this.coreWorkspaces();
    if (core && core.workspaces) {
      core.workspaces[name] = entry;
      await core.saveData();
      return;
    }
    const data = await this.readWorkspaces();
    data.workspaces[name] = entry;
    await this.writeWorkspaces(data);
  }

  async markActiveWorkspace(name) {
    const core = this.coreWorkspaces();
    if (core && "activeWorkspace" in core) {
      core.activeWorkspace = name;
      await core.saveData();
      return;
    }
    const data = await this.readWorkspaces();
    data.active = name;
    await this.writeWorkspaces(data);
  }

  cloneWorkspace(value) {
    return JSON.parse(JSON.stringify(value) ?? "null");
  }

  // ===== 章节挪动（从 Section Mover 合并而来） =====
  runSectionMove(editor, kind) {
    if (!this.settings.sectionMoverEnabled) {
      new Notice("章节挪动未启用，请到设置里打开「D 章节挪动」。");
      return;
    }
    try {
      const original = editor.getValue();
      const endsWithNewline = original.endsWith("\n");
      const lines = original.split("\n");
      const section = smFindSection(lines, editor.getCursor().line);
      if (!section) {
        new Notice("光标不在任何标题章节内，无法移动。");
        return;
      }
      const result =
        kind === "top"
          ? smMoveToTop(lines, section, this.settings.sectionMoverBlankLines)
          : smMoveToBottom(lines, section, this.settings.sectionMoverBlankLines);
      const already = kind === "bottom" ? "该章节已位于页底。" : "该章节已位于页顶。";
      const done = kind === "bottom" ? "已挪动到页底。" : "已挪动到页顶。";
      if (!result.changed) {
        new Notice(already);
        return;
      }
      this.sectionMoverSetLines(editor, result.lines, endsWithNewline, result.headingLine);
      new Notice(done);
    } catch (error) {
      console.error("[valar-style-enhancement] 章节移动失败", error);
      new Notice("移动失败，详见控制台。");
    }
  }

  runSectionToNote() {
    if (!this.settings.sectionMoverEnabled) {
      new Notice("章节挪动未启用，请到设置里打开「D 章节挪动」。");
      return;
    }
    const internal = this.app.internalPlugins;
    const noteComposer =
      internal && typeof internal.getPluginById === "function"
        ? internal.getPluginById("note-composer")
        : null;
    if (!noteComposer || !noteComposer.enabled) {
      new Notice("「章节变页面」依赖核心插件「笔记重组」，请先在设置里启用它。");
      return;
    }
    const ok = this.app.commands.executeCommandById("note-composer:extract-heading");
    if (!ok) {
      new Notice("提取失败：请确认光标位于某个标题章节内。");
    }
  }

  async copyPageOutline(editor) {
    try {
      const headings = smExtractOutline(editor.getValue());
      if (headings.length === 0) {
        new Notice("本页没有标题。");
        return;
      }
      const stack = [];
      const items = headings.map((heading) => {
        while (
          stack.length > 0 &&
          stack[stack.length - 1].level >= heading.level
        ) {
          stack.pop();
        }
        const depth = stack.length;
        stack.push({ level: heading.level });
        return { ...heading, depth };
      });
      const markdown = items
        .map((item) => `${"  ".repeat(item.depth)}- ${item.level}#${item.title}`)
        .join("\n");
      await navigator.clipboard.writeText(markdown);
      new Notice("已复制本页大纲。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制大纲失败", error);
      new Notice("复制大纲失败，请手动复制。");
    }
  }

  async copyTableAsImage(editor) {
    try {
      const lines = editor.getValue().replace(/\r\n?/g, "\n").split("\n");
      const cursorLine = editor.getCursor().line;
      const lineText = lines[cursorLine] || "";
      if (!smIsTableLine(lineText)) {
        new Notice("光标不在表格内。");
        return;
      }
      const { start, end } = smFindTableBlock(lines, cursorLine);
      const parsed = smParseMarkdownTable(lines.slice(start, end));
      if (!parsed) {
        new Notice("未识别到有效表格。");
        return;
      }
      const dark = document.body.classList.contains("theme-dark");
      const canvas = this.renderTableCanvas(parsed.header, parsed.body, dark);
      await this.copyCanvasToClipboard(canvas);
      new Notice("已复制表格图片。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制表格图片失败", error);
      new Notice("复制表格图片失败，请手动复制。");
    }
  }

  renderTableCanvas(header, body, dark) {
    const font = '13px "Segoe UI", "Microsoft YaHei", sans-serif';
    const paddingX = 8;
    const paddingY = 5;
    const lineHeight = 18;
    const minColWidth = 40;

    const colCount = Math.max(header.length, ...body.map((row) => row.length));
    const pad = (cells) => {
      const out = cells.slice();
      while (out.length < colCount) out.push("");
      return out;
    };
    const headerCells = pad(header);
    const bodyCells = body.map((row) => pad(row));

    const measure = document.createElement("canvas").getContext("2d");
    measure.font = font;

    const colWidths = [];
    for (let c = 0; c < colCount; c++) {
      let maxWidth = 0;
      const all = [headerCells[c], ...bodyCells.map((row) => row[c])];
      for (const cell of all) {
        maxWidth = Math.max(maxWidth, measure.measureText(cell).width);
      }
      colWidths.push(Math.max(maxWidth + paddingX * 2, minColWidth));
    }

    const rowHeight = lineHeight + paddingY * 2;
    const headerHeight = rowHeight;
    const bodyHeights = bodyCells.map(() => rowHeight);

    const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);
    const totalHeight =
      headerHeight + bodyHeights.reduce((sum, h) => sum + h, 0);

    const canvas = document.createElement("canvas");
    canvas.width = totalWidth;
    canvas.height = totalHeight;
    const ctx = canvas.getContext("2d");

    const backgroundColor = dark ? "#1e1e1e" : "#ffffff";
    const headerBackground = dark ? "#2d2d2d" : "#f0f0f0";
    const gridColor = dark ? "#444444" : "#d0d0d0";
    const textColor = dark ? "#dcdcdc" : "#1e1e1e";

    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, totalWidth, totalHeight);

    const drawRow = (cells, y, height, background) => {
      ctx.fillStyle = background;
      ctx.fillRect(0, y, totalWidth, height);
      ctx.fillStyle = textColor;
      ctx.font = font;
      let x = 0;
      for (let c = 0; c < colCount; c++) {
        ctx.fillText(cells[c], x + paddingX, y + paddingY + lineHeight - 3);
        x += colWidths[c];
      }
    };

    drawRow(headerCells, 0, headerHeight, headerBackground);
    let y = headerHeight;
    for (let r = 0; r < bodyCells.length; r++) {
      drawRow(bodyCells[r], y, bodyHeights[r], backgroundColor);
      y += bodyHeights[r];
    }

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    let x = 0;
    for (let c = 0; c < colCount; c++) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, totalHeight);
      ctx.stroke();
      x += colWidths[c];
    }
    ctx.beginPath();
    ctx.moveTo(totalWidth + 0.5, 0);
    ctx.lineTo(totalWidth + 0.5, totalHeight);
    ctx.stroke();

    const drawHorizontal = (ly) => {
      ctx.beginPath();
      ctx.moveTo(0, ly + 0.5);
      ctx.lineTo(totalWidth, ly + 0.5);
      ctx.stroke();
    };
    drawHorizontal(0);
    let hy = headerHeight;
    drawHorizontal(hy);
    for (let r = 0; r < bodyHeights.length; r++) {
      hy += bodyHeights[r];
      drawHorizontal(hy);
    }

    return canvas;
  }

  async copyCanvasToClipboard(canvas) {
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((value) => {
        if (value) resolve(value);
        else reject(new Error("canvas.toBlob 失败"));
      }, "image/png");
    });
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob })
    ]);
  }

  sectionMoverSetLines(editor, lines, endsWithNewline, cursorLine) {
    let out = lines.join("\n");
    if (endsWithNewline && !out.endsWith("\n")) out += "\n";
    editor.setValue(out);
    editor.setCursor({ line: Math.max(0, cursorLine), ch: 0 });
  }

  // ===== 派生状态 + 文件列表增强 =====
  computeFolderFileCounts() {
    const counts = new Map();
    for (const file of this.app.vault.getFiles()) {
      const folderPath = file.parent && file.parent.path;
      if (typeof folderPath === "string" && folderPath && folderPath !== "/") {
        counts.set(folderPath, (counts.get(folderPath) || 0) + 1);
      }
    }
    return counts;
  }

  getTopLevelFolderPaths() {
    const root = this.app.vault.getRoot();
    const paths = [];
    for (const child of root.children || []) {
      if (child instanceof TFolder) paths.push(child.path);
    }
    return paths;
  }

  computeFolderChildCounts() {
    const counts = new Map();
    for (const item of this.app.vault.getAllLoadedFiles()) {
      const parentPath = item.parent && item.parent.path;
      if (!parentPath || parentPath === "/") continue;
      counts.set(parentPath, (counts.get(parentPath) || 0) + 1);
    }
    return counts;
  }

  refreshFolderMetrics() {
    this.refreshDerivedStateStyle();
    this.refreshNavTailMetrics();
    this.refreshJdCheck();
  }

  refreshDerivedStateStyle() {
    if (!this.settings.folderMetricsEnabled) {
      this.upsertStyle(FOLDER_METRICS_STYLE_ID, "");
      return;
    }
    this.folderCountMap = this.computeFolderFileCounts();
    this.upsertStyle(
      FOLDER_METRICS_STYLE_ID,
      this.buildFolderMetricsStyle(this.folderCountMap)
    );
  }

  refreshNavTailMetrics() {
    this.childCountMap = this.settings.childCountEnabled
      ? this.computeFolderChildCounts()
      : new Map();
    this.phenologyMap = this.settings.phenologyEnabled
      ? this.computePhenology()
      : new Map();
    this.applyNavTail();
  }

  computePhenology() {
    const now = Date.now();
    const dayMs = 86400000;
    const growthN = this.settings.phenologyGrowthN;
    const heatN = this.settings.phenologyHeatN;
    const halfHeatN = Math.floor(heatN / 2);
    const aggMap = new Map();

    for (const file of this.app.vault.getFiles()) {
      const parentPath = file.parent && file.parent.path;
      if (!parentPath || parentPath === "/") continue;

      let agg = aggMap.get(parentPath);
      if (!agg) {
        agg = { bornOldest: null, bornNewest: null, rawHeat: 0, totalFiles: 0 };
        aggMap.set(parentPath, agg);
      }
      agg.totalFiles += 1;

      const stat = file.stat;
      const ctime = stat && stat.ctime;
      const mtime = stat && stat.mtime;

      if (Number.isFinite(ctime) && ctime > 0 && ctime <= now) {
        agg.bornOldest =
          agg.bornOldest === null ? ctime : Math.min(agg.bornOldest, ctime);
        agg.bornNewest =
          agg.bornNewest === null ? ctime : Math.max(agg.bornNewest, ctime);
      }

      if (Number.isFinite(mtime) && mtime > 0 && mtime <= now) {
        const d = (now - mtime) / dayMs;
        if (d < halfHeatN) agg.rawHeat += 3;
        else if (d < heatN) agg.rawHeat += 1;
      }
    }

    const result = new Map();
    for (const [parentPath, agg] of aggMap) {
      let growth = false;
      if (agg.bornNewest !== null) {
        growth = (now - agg.bornNewest) / dayMs < growthN;
      }

      let heat = 0;
      if (agg.totalFiles > 0) heat = agg.rawHeat / agg.totalFiles;

      let level;
      if (heat === 0) level = 0;
      else if (heat <= 0.75) level = 1;
      else if (heat <= 1.5) level = 2;
      else if (heat <= 2.25) level = 3;
      else level = 4;

      result.set(parentPath, { level, growth });
    }
    return result;
  }

  applyNavTail() {
    const childCountEnabled = this.settings.childCountEnabled;
    const phenologyEnabled = this.settings.phenologyEnabled;
    const childCounts = this.childCountMap || new Map();
    const phenology = this.phenologyMap || new Map();

    for (const explorer of this.getWrapExplorerEls()) {
      for (const title of explorer.querySelectorAll(
        ".nav-folder-title[data-path]"
      )) {
        const folderPath = title.getAttribute("data-path");
        let tail = title.querySelector(":scope > .valar-nav-tail");

        if (!childCountEnabled && !phenologyEnabled) {
          if (tail) tail.remove();
          continue;
        }

        if (!tail) {
          tail = document.createElement("span");
          tail.className = "valar-nav-tail";
          title.appendChild(tail);
        }

        let countEl = tail.querySelector(":scope > .valar-child-count");
        if (childCountEnabled) {
          if (!countEl) {
            countEl = document.createElement("span");
            countEl.className = "valar-child-count";
            tail.appendChild(countEl);
          }
          countEl.textContent = String(childCounts.get(folderPath) || 0);
        } else if (countEl) {
          countEl.remove();
        }

        let bar = tail.querySelector(":scope > .valar-phenology-bar");
        if (phenologyEnabled) {
          if (!bar) {
            bar = document.createElement("span");
            bar.className = "valar-phenology-bar";
            tail.appendChild(bar);
          }
          const info = phenology.get(folderPath);
          bar.setAttribute("data-level", String(info ? info.level : 0));
          if (info && info.growth) bar.setAttribute("data-growth", "true");
          else bar.removeAttribute("data-growth");
        } else if (bar) {
          bar.remove();
        }
      }
    }
  }

  scheduleNavTailRefresh() {
    if (this.navTailRefreshTimer) clearTimeout(this.navTailRefreshTimer);
    this.navTailRefreshTimer = window.setTimeout(() => {
      this.navTailRefreshTimer = null;
      this.refreshNavTailMetrics();
    }, 300);
  }

  scheduleNavTailApply() {
    if (this.navTailApplyTimer) clearTimeout(this.navTailApplyTimer);
    this.navTailApplyTimer = window.setTimeout(() => {
      this.navTailApplyTimer = null;
      this.applyNavTail();
    }, 200);
  }

  clearNavTail() {
    if (this.navTailRefreshTimer) clearTimeout(this.navTailRefreshTimer);
    if (this.navTailApplyTimer) clearTimeout(this.navTailApplyTimer);
    for (const explorer of this.getWrapExplorerEls()) {
      for (const tail of explorer.querySelectorAll(".valar-nav-tail")) {
        tail.remove();
      }
    }
  }

  upsertStyle(id, css) {
    let el = document.getElementById(id);
    if (!css) {
      if (el) el.textContent = "";
      return;
    }
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = css;
  }

  buildFolderMetricsStyle(counts) {
    const warnStart = this.settings.folderMetricsN + 1;
    const warnEnd = this.settings.folderMetricsM;
    const highStart = this.settings.folderMetricsM + 1;
    const rules = [];
    for (const folderPath of this.getTopLevelFolderPaths()) {
      const count = counts.get(folderPath) || 0;
      const selector = `.nav-folder-title[data-path="${CSS.escape(folderPath)}"]`;
      const declarations = [
        "border-radius: 6px;",
        "box-shadow: var(--valar-folder-emboss, none);"
      ];
      if (count >= highStart) {
        declarations.push("background-color: rgba(255, 120, 110, 0.15);");
      } else if (count >= warnStart && count <= warnEnd) {
        declarations.push("background-color: rgba(255, 210, 80, 0.10);");
      }
      rules.push(`${selector} { ${declarations.join(" ")} }`);
    }
    return rules.join("\n");
  }

  // ===== JD 编号检查 =====
  getJdCheckFolders() {
    const depth = this.settings.jdCheckDepth;
    const onlyNumberedRegions = this.settings.jdCheckOnlyNumberedRegions;
    const result = [];

    for (const item of this.app.vault.getAllLoadedFiles()) {
      if (!(item instanceof TFolder)) continue;
      if (!item.path || item.path === "/") continue;
      const parts = item.path.split("/");
      if (parts.some((segment) => segment.startsWith("."))) continue;
      if (parts.length !== depth) continue;
      if (onlyNumberedRegions && !/^\d{2}/.test(parts[0])) continue;
      result.push(item);
    }
    return result;
  }

  refreshJdCheck() {
    if (!this.settings.jdCheckEnabled) {
      this.upsertStyle(JD_CHECK_STYLE_ID, "");
      return;
    }

    const illegal = new Set();
    for (const folder of this.getJdCheckFolders()) {
      if (!JD_NAME_RE.test(folder.name)) illegal.add(folder.path);
    }
    this.upsertStyle(JD_CHECK_STYLE_ID, this.buildJdCheckStyle(illegal));
  }

  buildJdCheckStyle(paths) {
    const rules = [];
    for (const folderPath of paths) {
      const selector = `.nav-folder-title[data-path="${CSS.escape(folderPath)}"] .nav-folder-title-content`;
      rules.push(
        `${selector} { text-decoration-line: underline; text-decoration-style: dashed; text-decoration-color: #e67e22; text-decoration-thickness: 2px; text-underline-offset: 3px; }`
      );
    }
    return rules.join("\n");
  }
};

class ValarStyleEnhancementSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const plugin = this.plugin;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Valar的样式增强" });

    containerEl.createEl("h3", { text: "A 统计增强" });

    const statsEnabled = plugin.settings.statisticsEnabled;
    const statsSubDisabled = !statsEnabled;

    new Setting(containerEl)
      .setName("启用统计增强")
      .setDesc("总开关：关闭后状态栏不再显示字数、字符数和标题数量，下面的选项会变淡并停用。")
      .addToggle((toggle) =>
        toggle
          .setValue(statsEnabled)
          .onChange(async (value) => {
            plugin.settings.statisticsEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    const headingStatsSetting = new Setting(containerEl)
      .setName("标题数量统计")
      .setDesc("开启后在状态栏显示当前页面的1至5级标题数量；关闭后不扫描标题。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.headingStats)
          .setDisabled(statsSubDisabled)
          .onChange(async (value) => {
            plugin.settings.headingStats = value;
            await plugin.saveSettings();
          })
      );
    headingStatsSetting.settingEl.classList.toggle("valar-setting-faded", statsSubDisabled);

    const displayModeSetting = new Setting(containerEl)
      .setName("显示方式")
      .setDesc("选择右下角显示精确数字，还是以千字为单位显示。点击状态栏也可以切换。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("exact", "单独字数")
          .addOption("thousands", "千字")
          .setValue(plugin.settings.displayMode)
          .setDisabled(statsSubDisabled)
          .onChange(async (value) => {
            plugin.settings.displayMode = value;
            await plugin.saveSettings();
          })
      );
    displayModeSetting.settingEl.classList.toggle("valar-setting-faded", statsSubDisabled);

    let draftRefreshSeconds = plugin.settings.refreshSeconds;

    const refreshSetting = new Setting(containerEl)
      .setName("刷新时间（秒）")
      .setDesc("编辑时只标记内容变化；到达此时间后才重新统计。范围为 1–3600 秒。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.refreshSeconds))
          .setValue(String(plugin.settings.refreshSeconds))
          .setDisabled(statsSubDisabled)
          .onChange((value) => {
            draftRefreshSeconds = value;
          })
      )
      .addButton((button) =>
        button
          .setButtonText("应用")
          .setCta()
          .setDisabled(statsSubDisabled)
          .onClick(async () => {
            const seconds = Number(draftRefreshSeconds);
            if (!Number.isFinite(seconds)) return;
            plugin.settings.refreshSeconds = seconds;
            await plugin.saveSettings();
            this.display();
          })
      );
    refreshSetting.settingEl.classList.toggle("valar-setting-faded", statsSubDisabled);

    containerEl.createEl("h3", { text: "B 文件目录换行增强" });

    const wrapEnabled = plugin.settings.fileExplorerWrap;
    const wrapSubDisabled = !wrapEnabled;

    new Setting(containerEl)
      .setName("启用文件目录换行增强")
      .setDesc("总开关：开启后长文件名和文件夹名会换行显示完整内容；关闭则恢复单行省略号。")
      .addToggle((toggle) =>
        toggle
          .setValue(wrapEnabled)
          .onChange(async (value) => {
            plugin.settings.fileExplorerWrap = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    let draftWrapMinChars = plugin.settings.wrapMinChars;

    const wrapMinSetting = new Setting(containerEl)
      .setName("换行最小字符数")
      .setDesc("超过这个字符数才换行；小于等于该数值的保持单行。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.wrapMinChars))
          .setValue(String(plugin.settings.wrapMinChars))
          .setDisabled(wrapSubDisabled)
          .onChange((value) => {
            draftWrapMinChars = value;
          })
      )
      .addButton((button) =>
        button
          .setButtonText("应用")
          .setCta()
          .setDisabled(wrapSubDisabled)
          .onClick(async () => {
            const parsed = parseInt(draftWrapMinChars, 10);
            plugin.settings.wrapMinChars = Number.isFinite(parsed)
              ? Math.max(0, parsed)
              : DEFAULT_SETTINGS.wrapMinChars;
            await plugin.saveSettings();
            this.display();
          })
      );
    wrapMinSetting.settingEl.classList.toggle("valar-setting-faded", wrapSubDisabled);

    const wrapOnEditSetting = new Setting(containerEl)
      .setName("重命名时也换行")
      .setDesc("开启后，编辑文件名时也能多行显示完整内容。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.wrapOnEdit)
          .setDisabled(wrapSubDisabled)
          .onChange(async (value) => {
            plugin.settings.wrapOnEdit = value;
            await plugin.saveSettings();
          })
      );
    wrapOnEditSetting.settingEl.classList.toggle("valar-setting-faded", wrapSubDisabled);

    containerEl.createEl("h3", { text: "C 文件夹工作区" });

    new Setting(containerEl)
      .setName("启用文件夹工作区")
      .setDesc("总开关：开启后，「刷新并保存布局」命令会以当前聚焦页面为准，删除主页面里不属于当前项目文件夹的文件标签（保留根目录自由文件），再把清理后的布局覆盖保存为同名工作区。命令可在「设置 → 快捷键」里绑定。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.folderWorkspacesEnabled)
          .onChange(async (value) => {
            plugin.settings.folderWorkspacesEnabled = value;
            await plugin.saveSettings();
          })
      );

    containerEl.createEl("h3", { text: "D 章节挪动" });

    const sectionMoverEnabled = plugin.settings.sectionMoverEnabled;
    const sectionSubDisabled = !sectionMoverEnabled;

    new Setting(containerEl)
      .setName("启用章节挪动")
      .setDesc("总开关：开启后，「章节挪动至页顶 / 页底」和「章节变页面」命令可用，标题行右键也会出现这三项。")
      .addToggle((toggle) =>
        toggle
          .setValue(sectionMoverEnabled)
          .onChange(async (value) => {
            plugin.settings.sectionMoverEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    const blankLinesSetting = new Setting(containerEl)
      .setName("移动后保留的空行数")
      .setDesc("章节挪到页顶或页底后，上方和下方各保留至少这么多空行；没有内容也会补，已有足够空行则不再额外添加。范围 0~10，默认 3。")
      .addSlider((slider) =>
        slider
          .setLimits(0, 10, 1)
          .setValue(plugin.settings.sectionMoverBlankLines)
          .setDynamicTooltip()
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.sectionMoverBlankLines = smClampBlankLines(value);
            await plugin.saveSettings();
          })
      );
    blankLinesSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    containerEl.createEl("h3", { text: "E派生状态+文件列表增强" });

    const folderMetricsEnabled = plugin.settings.folderMetricsEnabled;
    const folderSubDisabled = !folderMetricsEnabled;

    new Setting(containerEl)
      .setName("启用派生状态")
      .setDesc("总开关：给文件夹加轻微凹凸样式，并按单层文件数量上提示色（派生状态）。数量统计与字数统计共用慢刷新节奏。")
      .addToggle((toggle) =>
        toggle
          .setValue(folderMetricsEnabled)
          .onChange(async (value) => {
            plugin.settings.folderMetricsEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    let draftFolderN = plugin.settings.folderMetricsN;
    let folderNTimer = null;
    const folderNSetting = new Setting(containerEl)
      .setName("橙色提示起始 N")
      .setDesc("单层文件数达到 N+1 时开始出现淡黄色，输入后自动应用。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.folderMetricsN))
          .setValue(String(plugin.settings.folderMetricsN))
          .setDisabled(folderSubDisabled)
          .onChange((value) => {
            draftFolderN = value;
            if (folderNTimer) clearTimeout(folderNTimer);
            folderNTimer = window.setTimeout(async () => {
              folderNTimer = null;
              const parsed = parseInt(draftFolderN, 10);
              plugin.settings.folderMetricsN = Number.isFinite(parsed)
                ? Math.max(0, parsed)
                : DEFAULT_SETTINGS.folderMetricsN;
              await plugin.saveSettings();
            }, 600);
          })
      );
    folderNSetting.settingEl.classList.toggle("valar-setting-faded", folderSubDisabled);

    let draftFolderM = plugin.settings.folderMetricsM;
    let folderMTimer = null;
    const folderMSetting = new Setting(containerEl)
      .setName("红色提示阈值 M")
      .setDesc("单层文件数达到 M+1 时变为淡红色；N+1 到 M 之间为淡黄色，输入后自动应用。M 会自动保持大于 N。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.folderMetricsM))
          .setValue(String(plugin.settings.folderMetricsM))
          .setDisabled(folderSubDisabled)
          .onChange((value) => {
            draftFolderM = value;
            if (folderMTimer) clearTimeout(folderMTimer);
            folderMTimer = window.setTimeout(async () => {
              folderMTimer = null;
              const parsed = parseInt(draftFolderM, 10);
              plugin.settings.folderMetricsM = Number.isFinite(parsed)
                ? Math.max(0, parsed)
                : DEFAULT_SETTINGS.folderMetricsM;
              await plugin.saveSettings();
            }, 600);
          })
      );
    folderMSetting.settingEl.classList.toggle("valar-setting-faded", folderSubDisabled);

    new Setting(containerEl)
      .setName("显示下一层对象数量")
      .setDesc("文件列表增强：开启后在文件列表里，每个文件夹名右侧显示其直接子项数量（文件 + 文件夹，只算一层，不递归统计）。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.childCountEnabled)
          .onChange(async (value) => {
            plugin.settings.childCountEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    containerEl.createEl("h3", { text: "F 局部分享" });

    new Setting(containerEl)
      .setName("启用局部分享")
      .setDesc("总开关：开启后，编辑区空白处右键可「复制本页大纲」，表格区域右键可「复制表格为图片」。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.shareEnabled)
          .onChange(async (value) => {
            plugin.settings.shareEnabled = value;
            await plugin.saveSettings();
          })
      );

    containerEl.createEl("h3", { text: "G JD编号检查" });

    const jdEnabled = plugin.settings.jdCheckEnabled;
    const jdSubDisabled = !jdEnabled;

    new Setting(containerEl)
      .setName("启用 JD 编号检查")
      .setDesc("总开关：在文件列表里对 JD ID 层级文件夹做纯渲染性检查。编号不合规时，该名称下会出现橙色虚线下划线；不修改名称、内容或目录，并随主功能刷新节奏自动检查。")
      .addToggle((toggle) =>
        toggle
          .setValue(jdEnabled)
          .onChange(async (value) => {
            plugin.settings.jdCheckEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    let draftJdDepth = plugin.settings.jdCheckDepth;

    const jdDepthSetting = new Setting(containerEl)
      .setName("JD 层级深度")
      .setDesc("JD ID 层级文件夹所在的目录深度（从 OJ 根目录算起，1=区域层，2=区域直接子文件夹）。范围 2～10，默认 2。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.jdCheckDepth))
          .setValue(String(plugin.settings.jdCheckDepth))
          .setDisabled(jdSubDisabled)
          .onChange((value) => {
            draftJdDepth = value;
          })
      )
      .addButton((button) =>
        button
          .setButtonText("应用")
          .setCta()
          .setDisabled(jdSubDisabled)
          .onClick(async () => {
            const parsed = parseInt(draftJdDepth, 10);
            plugin.settings.jdCheckDepth = Number.isFinite(parsed)
              ? Math.min(10, Math.max(2, parsed))
              : DEFAULT_SETTINGS.jdCheckDepth;
            await plugin.saveSettings();
            this.display();
          })
      );
    jdDepthSetting.settingEl.classList.toggle("valar-setting-faded", jdSubDisabled);

    const jdRegionOnlySetting = new Setting(containerEl)
      .setName("仅检查数字区")
      .setDesc("开启后只检查名称以两位数字开头的顶层文件夹（区域层）下的子文件夹；关闭则检查指定深度的所有文件夹（隐藏目录始终排除）。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.jdCheckOnlyNumberedRegions)
          .setDisabled(jdSubDisabled)
          .onChange(async (value) => {
            plugin.settings.jdCheckOnlyNumberedRegions = value;
            await plugin.saveSettings();
          })
      );
    jdRegionOnlySetting.settingEl.classList.toggle("valar-setting-faded", jdSubDisabled);

    containerEl.createEl("h3", { text: "H 文件夹物候" });

    const phenologyEnabled = plugin.settings.phenologyEnabled;
    const phenologySubDisabled = !phenologyEnabled;

    new Setting(containerEl)
      .setName("启用文件夹物候")
      .setDesc("总开关：在文件列表每个文件夹尾部显示一个固定竖条。灰底为基底，绿色填充比例表示近期编辑热度；Growth 为真时在竖条正中央叠加一条较粗的分割线。只统计单层直接文件，不修改文件内容或元数据。")
      .addToggle((toggle) =>
        toggle
          .setValue(phenologyEnabled)
          .onChange(async (value) => {
            plugin.settings.phenologyEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    let draftGrowthN = plugin.settings.phenologyGrowthN;

    const growthNSetting = new Setting(containerEl)
      .setName("Growth 窗口 N（天）")
      .setDesc("正整数，默认 30。只统计文件夹的单层直接文件：只要有任一文件创建时间距当前不足 N 天，Growth 即为真。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.phenologyGrowthN))
          .setValue(String(plugin.settings.phenologyGrowthN))
          .setDisabled(phenologySubDisabled)
          .onChange((value) => {
            draftGrowthN = value;
          })
      )
      .addButton((button) =>
        button
          .setButtonText("应用")
          .setCta()
          .setDisabled(phenologySubDisabled)
          .onClick(async () => {
            const parsed = parseInt(draftGrowthN, 10);
            plugin.settings.phenologyGrowthN =
              Number.isFinite(parsed) && parsed >= 1
                ? Math.floor(parsed)
                : DEFAULT_SETTINGS.phenologyGrowthN;
            await plugin.saveSettings();
            this.display();
          })
      );
    growthNSetting.settingEl.classList.toggle("valar-setting-faded", phenologySubDisabled);

    let draftHeatN = plugin.settings.phenologyHeatN;

    const heatNSetting = new Setting(containerEl)
      .setName("Heat 窗口 N（天）")
      .setDesc("正整数，默认 30。只统计文件夹的单层直接文件，按最后修改距今天数 d 计分：d<N/2 记 3，N/2≤d<N 记 1，d≥N 记 0；N/2 向下取整。")
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_SETTINGS.phenologyHeatN))
          .setValue(String(plugin.settings.phenologyHeatN))
          .setDisabled(phenologySubDisabled)
          .onChange((value) => {
            draftHeatN = value;
          })
      )
      .addButton((button) =>
        button
          .setButtonText("应用")
          .setCta()
          .setDisabled(phenologySubDisabled)
          .onClick(async () => {
            const parsed = parseInt(draftHeatN, 10);
            plugin.settings.phenologyHeatN =
              Number.isFinite(parsed) && parsed >= 1
                ? Math.floor(parsed)
                : DEFAULT_SETTINGS.phenologyHeatN;
            await plugin.saveSettings();
            this.display();
          })
      );
    heatNSetting.settingEl.classList.toggle("valar-setting-faded", phenologySubDisabled);
  }
}
