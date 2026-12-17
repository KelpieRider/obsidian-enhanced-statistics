const { MarkdownView, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, normalizePath, FuzzySuggestModal, Menu, setIcon } = require("obsidian");

const DEFAULT_SETTINGS = {
  statisticsEnabled: true,
  displayMode: "thousands",
  headingStats: true,
  refreshSeconds: 15,
  globalRefreshMinutes: 5,
  fileExplorerWrap: true,
  wrapMinChars: 20,
  wrapOnEdit: true,
  statusBarBacklinksEnabled: true,
  folderWorkspacesEnabled: true,
  sectionMoverEnabled: true,
  sectionMoverBlankLines: 3,
  outlineLenHintEnabled: true,
  noteComposerReplacement: "link",
  noteComposerConfirmMerge: true,
  noteComposerHideOfficial: true,
  folderMetricsEnabled: true,
  childCountEnabled: true,
  folderMetricsN: 10,
  folderMetricsM: 20,
  jdCheckEnabled: true,
  jdCheckOnlyNumberedRegions: true,
  phenologyEnabled: true,
  phenologyGrowthN: 30,
  phenologyHeatN: 30,
  shareEnabled: true,
  tabUnificationEnabled: true,
  tabAutoSortEnabled: true,
  tabUnificationMaxRows: 1,
  tabUnificationTabUnits: 6,
  tabUnificationMode: "A",
  buttonStyleEnabled: true,
  statusUnderlineEnabled: false,
  modeSwitcherEnabled: true,
  quoteFormatEnabled: true,
  listQuoteEnterEnabled: true,
};

const WRAP_STYLE_ID = "valar-nav-wrap-style";
const WRAP_CLASS = "valar-nav-wrap";
const WRAP_EDIT_CLASS = "valar-nav-wrap-on-edit";
const FOLDER_METRICS_STYLE_ID = "valar-folder-metrics-style";
const JD_CHECK_STYLE_ID = "valar-jd-check-style";
const TAB_UNIFICATION_STYLE_ID = "valar-tab-unification-style";
const BUTTON_STYLE_STYLE_ID = "valar-button-style";
const OUTLINE_ENHANCE_CLASS = "valar-outline-enhance";
const LIST_ENHANCE_CLASS = "valar-list-enhance";
const OUTLINE_SCREEN_LINES = 40;
const VIEW_MODE_ICONS = {
  read: "lucide-book-open",
  source: "lucide-code-2",
  "live-preview": "lucide-edit-3"
};

const NOTE_COMPOSER_COMMAND_IDS = [
  "note-composer:merge-file",
  "note-composer:split-file",
  "note-composer:extract-heading",
];

const NOTE_COMPOSER_MENU_TITLES = [
  "将当前笔记合并到其他笔记中",
  "将该笔记合并到……",
  "将所选内容移动到其他笔记中",
  "移动当前章节",
  "Merge current file with another file...",
  "Merge entire file with...",
  "Extract current selection...",
  "Extract this heading...",
];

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

// ===== 文本与章节工具（供标题区块+大纲页面增强使用） =====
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

/** 把标题原文近似转成大纲里显示的纯文本，用于匹配大纲右键项。 */
function smNormalizeHeadingText(text) {
  return String(text || "")
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~=]+/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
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

/** 判断文本是否全部处于引用状态：每个非空行都以 > 开头。 */
function smIsAllQuoted(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let hasContent = false;
  for (const raw of lines) {
    if (/^\s*$/.test(raw)) continue; // 跳过空行和只有空格的行
    const line = raw.trim();
    hasContent = true;
    if (!line.startsWith(">")) return false;
  }
  return hasContent;
}

/** 智能单层引用整理：剥掉已有 > 层级后统一加单层 >，行间用空 > 松散分隔。 */
function smSmartQuote(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  let j = lines.length;
  while (j > i && lines[j - 1].trim() === "") j--;

  const trailing = lines.slice(j);
  const content = [];
  for (let k = i; k < j; k++) {
    if (/^\s*$/.test(lines[k])) continue;
    const line = lines[k].trim();
    const stripped = line.replace(/^>+/, "").trim();
    if (stripped === "") continue;
    content.push(stripped);
  }
  if (content.length === 0) return text;

  const quoted = content.map((line) => `> ${line}`).join("\n>\n");
  return [quoted, ...trailing].join("\n");
}

/** 把已全部引用的多行内容合并成同一行引用。 */
function smMergeQuote(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const content = [];
  const trailingEmpty = [];
  for (const raw of lines) {
    if (/^\s*$/.test(raw)) continue;
    const start = raw.trimStart();
    if (!start.startsWith(">")) continue;
    const stripped = start.replace(/^>+/, "").replace(/^\s/, "").trimEnd();
    if (stripped === "") {
      trailingEmpty.push(start);
    } else {
      content.push(stripped);
      trailingEmpty.length = 0;
    }
  }
  const head = `> ${content.join("")}`;
  return [head, ...trailingEmpty].join("\n");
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

function smClampBlankLines(value) {
  const count = Math.round(Number(value));
  if (!Number.isFinite(count)) return 3;
  return Math.max(0, Math.min(6, count));
}

// ===== JD 编号检查 =====
const JD_FIRST_DIGIT = "(0[1-9]|[1-9][0-9])";
const JD_SECOND_DIGIT = "[0-9]{2}";
const JD_SECOND_SUFFIX = "[A-Z]?";

function jdFolderPrefix(folder) {
  if (!folder || typeof folder.name !== "string") return null;
  const match = /^\d{2}/.exec(folder.name);
  return match ? match[0] : null;
}

function jdCheckFileName(name, parentFolder) {
  const prefix = jdFolderPrefix(parentFolder) || JD_FIRST_DIGIT;
  const full = new RegExp(`^${prefix}@@${JD_SECOND_DIGIT}${JD_SECOND_SUFFIX}_.+$`);
  const short = new RegExp(`^${prefix}_.+$`);
  return full.test(name) || short.test(name);
}

class NotePickerModal extends FuzzySuggestModal {
  constructor(app, onChoose, excludePath) {
    super(app);
    this.onChooseNote = onChoose;
    this.excludePath = excludePath || null;
    this.setPlaceholder("选择目标笔记…");
  }

  getItems() {
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => file.path !== this.excludePath);
  }

  getItemText(file) {
    return file.path;
  }

  onChooseItem(file) {
    this.onChooseNote(file);
  }
}

/** 引用边框小组件：在引用标记处渲染一条自包含的竖线。 */
class QuoteBorderWidget {
  constructor() {
    this.span = null;
  }

  eq(other) {
    return other instanceof QuoteBorderWidget;
  }

  toDOM() {
    if (!this.span) {
      this.span = document.createElement("span");
      this.span.className = "valar-inline-quote-border";
    }
    return this.span;
  }

  ignoreEvent() {
    return false;
  }
}

module.exports = class ValarStyleEnhancementPlugin extends Plugin {
  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData() || {}) };
    this.normaliseSettings();
    // 启动时一次性预热全库索引与文件状态，避免后续渲染时按需加载造成卡顿
    const preloadFiles = this.app.vault.getFiles();
    for (const file of preloadFiles) {
      void file.stat;
    }
    this.app.vault.getAllLoadedFiles();
    this.isDirty = true;
    this.refreshInProgress = false;
    this.refreshQueued = false;
    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("valar-style-enhancement");
    this.statsSegmentEl = this.statusBarItem.createSpan({ cls: "valar-stats-segment" });
    this.linksSegmentEl = this.statusBarItem.createSpan({ cls: "valar-links-segment" });
    this.linksSegmentEl.setAttribute("aria-label", "打开反向链接");
    this.linksSegmentEl.setAttribute("title", "打开反向链接");
    this.registerDomEvent(this.statusBarItem, "click", () => {
      void this.toggleDisplayMode();
    });
    this.registerDomEvent(this.linksSegmentEl, "click", (event) => {
      event.stopPropagation();
      this.openBacklinksForActiveFile();
    });

    this.modeActionEls = [];
    this.register(() => {
      for (const el of this.modeActionEls) el.remove();
      this.modeActionEls = [];
    });
    this.registerEvent(
      this.app.workspace.on("layout-change", () =>
        this.refreshModeSwitcherButtons()
      )
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () =>
        this.refreshModeSwitcherButtons()
      )
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (view) this.updateModeSwitcherIcon(view);
      })
    );
    this.app.workspace.onLayoutReady(() => this.refreshModeSwitcherButtons());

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
      id: "merge-note-to-top",
      name: "笔记合并到顶部",
      callback: () => void this.runMergeTo("top"),
    });

    this.addCommand({
      id: "merge-note-to-tail",
      name: "笔记合并到尾部",
      callback: () => void this.runMergeTo("tail"),
    });

    this.addCommand({
      id: "move-selection-to-top",
      name: "所选内容移动到顶部",
      editorCallback: (editor, view) => this.runMoveSelectionTo("top", editor, view),
    });

    this.addCommand({
      id: "move-selection-to-tail",
      name: "所选内容移动到尾部",
      editorCallback: (editor, view) => this.runMoveSelectionTo("tail", editor, view),
    });

    this.addCommand({
      id: "selection-to-new-file",
      name: "所选内容新建文件",
      editorCallback: (editor, view) => this.runSelectionToNewFile(editor, view),
    });

    this.addCommand({
      id: "move-heading-to-top",
      name: "当前章节移动到顶部",
      editorCallback: (editor, view) => this.runMoveHeadingTo("top", editor, view),
    });

    this.addCommand({
      id: "move-heading-to-tail",
      name: "当前章节移动到尾部",
      editorCallback: (editor, view) => this.runMoveHeadingTo("tail", editor, view),
    });

    this.addCommand({
      id: "format-quote",
      name: "引用整理",
      editorCallback: (editor) => this.formatQuote(editor),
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
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!this.settings.sectionMoverEnabled) return;
        if (!editor || typeof editor.getLine !== "function") return;
        if (!view || !view.file) return;

        const selection = editor.getSelection();
        const hasSelection = !!selection && selection.trim() !== "";

        if (hasSelection) {
          menu.addItem((item) =>
            item
              .setSection("selection")
              .setTitle("所选内容移动到顶部")
              .setIcon("arrow-up-to-line")
              .onClick(() => this.runMoveSelectionTo("top", editor, view))
          );
          menu.addItem((item) =>
            item
              .setSection("selection")
              .setTitle("所选内容移动到尾部")
              .setIcon("arrow-down-to-line")
              .onClick(() => this.runMoveSelectionTo("tail", editor, view))
          );
        }

        if (hasSelection) {
          menu.addItem((item) =>
            item
              .setTitle("所选内容新建文件")
              .setIcon("file-plus")
              .onClick(() => this.runSelectionToNewFile(editor, view))
          );
        }
      })
    );

    this.registerDomEvent(document, "contextmenu", (event) =>
      this.onOutlineContextMenu(event)
    );

    this.outlineStampObserver = new MutationObserver(() =>
      this.scheduleOutlineStamp()
    );
    this.register(() => {
      this.outlineStampObserver.disconnect();
      if (this.outlineStampTimer) clearTimeout(this.outlineStampTimer);
      document.body.classList.remove(OUTLINE_ENHANCE_CLASS);
    });
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.observeOutlineViews();
        this.scheduleOutlineStamp();
      })
    );
    this.registerEvent(
      this.app.metadataCache.on("changed", () => this.scheduleOutlineStamp())
    );
    this.updateOutlineEnhanceClass();
    this.observeOutlineViews();
    this.scheduleOutlineStamp();

    this.registerEvent(
      this.app.workspace.on("editor-selection-change", () =>
        this.scheduleOutlineLenHint()
      )
    );
    this.registerEvent(
      this.app.workspace.on("editor-change", () =>
        this.scheduleOutlineLenHint()
      )
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () =>
        this.scheduleOutlineLenHint()
      )
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () =>
        this.scheduleOutlineLenHint()
      )
    );
    this.register(() => {
      if (this.outlineLenHintTimer) clearTimeout(this.outlineLenHintTimer);
      this.clearOutlineLenHint();
    });
    this.scheduleOutlineLenHint();

    this.register(() => {
      document.body.classList.remove(LIST_ENHANCE_CLASS);
    });
    this.updateListEnhanceClass();
    this.registerListQuoteExtensions();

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
      this.app.workspace.on("file-menu", (menu, file, source) => {
        if (!this.settings.sectionMoverEnabled) return;
        if (source === "link-context-menu") return;
        if (!(file instanceof TFile)) return;
        if (file.extension !== "md") return;
        menu.addItem((item) =>
          item
            .setSection("action")
            .setTitle("合并到顶部")
            .setIcon("arrow-up-to-line")
            .onClick(() => void this.runMergeFileTo("top", file))
        );
        menu.addItem((item) =>
          item
            .setSection("action")
            .setTitle("合并到尾部")
            .setIcon("arrow-down-to-line")
            .onClick(() => void this.runMergeFileTo("tail", file))
        );
      })
    );

    // 隐藏官方「笔记重组」的命令与右键菜单入口。
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu) => this.filterNoteComposerMenu(menu))
    );
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu) => this.filterNoteComposerMenu(menu))
    );
    this.hideOfficialNoteComposer();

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

    this.registerEvent(
      this.app.metadataCache.on("resolved", () => {
        this.refreshLinksSegment();
      })
    );

    this.restartRefreshTimer();
    this.register(() => this.stopRefreshTimer());
    this.restartGlobalRefreshTimer();
    this.register(() => this.stopGlobalRefreshTimer());

    this.app.workspace.onLayoutReady(() => {
      this.hideOfficialNoteComposer();
      this.queueRefresh();
      this.refreshFolderMetrics();
      this.refreshPhenology();
    });

    // ===== 文件目录自动换行 =====
    this.applyWrapStyle();
    this.wrapMutationObserver = new MutationObserver(() => {
      if (this.applyingNavTail) return;
      this.scheduleWrapRefresh();
      this.scheduleNavTailApply();
    });

    this.register(() => {
      this.wrapMutationObserver.disconnect();
      if (this.wrapRefreshTimer) clearTimeout(this.wrapRefreshTimer);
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
    this.folderMetricsNeedJd = false;
    this.register(() => {
      if (this.folderMetricsTimer) clearTimeout(this.folderMetricsTimer);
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
    this.registerEvent(
      this.app.vault.on("create", (file) =>
        this.scheduleFolderMetricsRefresh(file && file.path)
      )
    );
    this.registerEvent(
      this.app.vault.on("rename", (file) =>
        this.scheduleFolderMetricsRefresh(file && file.path)
      )
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) =>
        this.scheduleFolderMetricsRefresh(file && file.path)
      )
    );

    // ===== 标签页统一 =====
    this.cachedDoubleCharWidth = 0;
    this.lastTabStyle = null;
    this.tabLayoutNeedFull = false;
    this.register(() => {
      if (this.tabLayoutTimer) clearTimeout(this.tabLayoutTimer);
      document.getElementById(TAB_UNIFICATION_STYLE_ID)?.remove();
      this.clearTabBarState();
    });

    const tabClickHandler = (evt) => this.handleTabUnificationClick(evt);
    document.addEventListener("click", tabClickHandler, true);
    document.addEventListener("auxclick", tabClickHandler, true);
    this.register(() => {
      document.removeEventListener("click", tabClickHandler, true);
      document.removeEventListener("auxclick", tabClickHandler, true);
    });

    const tabResizeHandler = () => {
      this.invalidateTabMetrics();
      this.scheduleTabLayout("full");
    };
    window.addEventListener("resize", tabResizeHandler);
    this.register(() => window.removeEventListener("resize", tabResizeHandler));

    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.scheduleTabLayout("full"))
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.scheduleTabLayout("tabs"))
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () => this.scheduleTabLayout("tabs"))
    );
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        this.invalidateTabMetrics();
        this.scheduleTabLayout("full");
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", () => this.scheduleTabLayout("tabs"))
    );
    this.register(() => this.stopStartupTabSortScans());
    this.app.workspace.onLayoutReady(() => {
      this.refreshTabUnification();
      this.startupTabSortScans();
    });

    // ===== 按钮样式调整 =====
    this.register(() => {
      if (this.buttonStyleRefreshTimer) clearTimeout(this.buttonStyleRefreshTimer);
      document.getElementById(BUTTON_STYLE_STYLE_ID)?.remove();
      this.teardownTitlebarTooltipSuppressor();
      this.teardownTitlebarContainerObserver();
      this.restoreTitlebarButtonOriginals();
    });
    if (this.settings.buttonStyleEnabled) this.refreshButtonStyle();
    this.app.workspace.onLayoutReady(() => this.refreshButtonStyle());
    this.setupTitlebarContainerObserver();
    const buttonStyleResizeHandler = () => this.scheduleButtonStyleRefresh();
    window.addEventListener("resize", buttonStyleResizeHandler);
    this.register(() => window.removeEventListener("resize", buttonStyleResizeHandler));
  }

  // ===== 标签页统一 =====
  getTargetLeaf() {
    return this.app.workspace.getMostRecentLeaf();
  }

  getLeavesInTabGroup(leaf) {
    if (!leaf || !leaf.parent) return leaf ? [leaf] : [];
    const out = [];
    for (const child of leaf.parent.children || []) {
      if (child && child.view) out.push(child);
    }
    return out;
  }

  findLeafWithFile(leaf, file) {
    for (const item of this.getLeavesInTabGroup(leaf)) {
      const view = item.view;
      if (view && view.file && view.file.path === file.path) return item;
    }
    return null;
  }

  measureTabBarAvailableWidth(leaf) {
    const target = leaf || this.getTargetLeaf();
    if (!target || !target.tabHeaderEl) return 0;
    const container = target.tabHeaderEl.closest(".workspace-tab-header-container");
    if (!container) return 0;
    let used = 0;
    for (const control of container.querySelectorAll(
      ".workspace-tab-header-new-tab, .workspace-tab-header-tab-list"
    )) {
      used += control.getBoundingClientRect().width;
    }
    const style = window.getComputedStyle(container);
    used += parseFloat(style.paddingLeft || "0") + parseFloat(style.paddingRight || "0");
    const inner = container.querySelector(".workspace-tab-header-container-inner");
    if (inner) {
      const innerStyle = window.getComputedStyle(inner);
      used += parseFloat(innerStyle.paddingLeft || "0") + parseFloat(innerStyle.paddingRight || "0");
    }
    return Math.max(0, container.clientWidth - used);
  }

  measureDoubleCharWidth() {
    if (this.cachedDoubleCharWidth > 0) return this.cachedDoubleCharWidth;
    const sample = document.querySelector(".mod-root .workspace-tab-header-inner-title");
    const el = document.createElement("span");
    el.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;";
    if (sample) {
      const style = window.getComputedStyle(sample);
      el.style.fontFamily = style.fontFamily;
      el.style.fontSize = style.fontSize;
      el.style.fontWeight = style.fontWeight;
      el.style.letterSpacing = style.letterSpacing;
    }
    el.textContent = "汉汉";
    document.body.appendChild(el);
    const width = el.getBoundingClientRect().width;
    el.remove();
    this.cachedDoubleCharWidth = width > 0 ? width : 32;
    return this.cachedDoubleCharWidth;
  }

  computeMaxTabs(leaf) {
    const width = this.settings.tabUnificationTabUnits * this.measureDoubleCharWidth();
    const rows = this.settings.tabUnificationMaxRows;
    const available = this.measureTabBarAvailableWidth(leaf);
    if (available <= 0 || width <= 0) return 1;
    return Math.max(1, Math.floor(available / width) * rows);
  }

  isAtCapacity(leaf) {
    const count = this.getLeavesInTabGroup(leaf).length;
    return count >= this.computeMaxTabs(leaf);
  }

  getReusableLeaf(leaf) {
    if (!leaf) return null;
    const state = leaf.getViewState();
    if (state && state.pinned) return null;
    const view = leaf.view;
    const type = view && view.getViewType ? view.getViewType() : "empty";
    if (type !== "markdown" && type !== "empty") return null;
    return leaf;
  }

  handleTabUnificationClick(evt) {
    if (!this.settings.tabUnificationEnabled) return;
    if (evt.button !== 0 && evt.button !== 1) return;
    const target = evt.target instanceof Element ? evt.target : null;
    if (!target) return;

    const anchor = target.closest("a");
    if (anchor) {
      const resolved = this.resolveAnchorTarget(anchor);
      if (resolved) {
        evt.preventDefault();
        evt.stopPropagation();
        void this.openResolvedByMode(evt.button, resolved);
        return;
      }
    }

    if (!target.closest("button, .clickable-icon, .nav-file-tag, input")) {
      const pathEl = target.closest("[data-path]");
      if (pathEl) {
        const path = pathEl.getAttribute("data-path");
        const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
        if (file instanceof TFile) {
          evt.preventDefault();
          evt.stopPropagation();
          void this.openTabByMode(evt.button, file);
          return;
        }
      }
    }

    const searchResult = target.closest(".search-result");
    if (searchResult) {
      const file = this.resolveSearchResultFile(searchResult);
      if (file) {
        evt.preventDefault();
        evt.stopPropagation();
        void this.openTabByMode(evt.button, file);
      }
    }
  }

  openTabByMode(button, file) {
    const mode = this.settings.tabUnificationMode;
    const isNew = button === 0 ? mode === "B" : mode === "A";
    return isNew ? this.openFileNew(file) : this.openFileReuse(file);
  }

  resolveAnchorTarget(anchor) {
    let raw = anchor.getAttribute("data-href") || anchor.getAttribute("href") || "";
    if (!raw) return null;

    // app:// 链接：提取库内路径
    if (raw.startsWith("app://")) {
      const marker = "app://obsidian.md/";
      if (!raw.startsWith(marker)) return null;
      raw = raw.slice(marker.length);
    }

    // 外部 URL 不处理
    if (/^(https?:|mailto:|ftp:|javascript:|data:)/i.test(raw)) return null;

    const sourcePath = this.app.workspace.getActiveFile()?.path || "";
    const hashIndex = raw.indexOf("#");
    const pathPart = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
    const subpath = hashIndex >= 0 ? raw.slice(hashIndex + 1) : "";

    let cleaned = pathPart;
    try {
      cleaned = decodeURIComponent(pathPart);
    } catch (error) {
      cleaned = pathPart;
    }
    cleaned = cleaned.trim();
    if (!cleaned) return null;

    const file = this.resolveLinkTarget(cleaned, sourcePath);
    if (!(file instanceof TFile)) return null;
    return { file, subpath, path: cleaned, sourcePath };
  }

  async openResolvedByMode(button, resolved) {
    const { file, subpath, path, sourcePath } = resolved;
    await this.openTabByMode(button, file);
    if (subpath && this.app.workspace.getActiveFile()?.path === file.path) {
      const linktext = `${path}#${subpath}`;
      await this.app.workspace.openLinkText(linktext, sourcePath, false);
    }
  }

  resolveLinkTarget(rawPath, sourcePath) {
    let cleaned = rawPath || "";
    try {
      cleaned = decodeURIComponent(cleaned);
    } catch (error) {
      cleaned = rawPath;
    }
    cleaned = cleaned.trim();
    if (!cleaned) return null;

    let file = this.app.vault.getAbstractFileByPath(cleaned);
    if (file instanceof TFile) return file;

    file = this.app.metadataCache.getFirstLinkpathDest(cleaned, sourcePath || "");
    if (file instanceof TFile) return file;

    file = this.app.metadataCache.getFirstLinkpathDest(
      cleaned.replace(/\.md$/i, ""),
      sourcePath || ""
    );
    return file instanceof TFile ? file : null;
  }

  resolveSearchResultFile(searchResult) {
    const title = searchResult.querySelector(
      ".tree-item-self.search-result-file-title .tree-item-inner"
    );
    if (!title) return null;
    const text = title.innerText.trim();
    if (!text) return null;
    const linkpath = text.replace(/\.md$/i, "");
    const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, "");
    return file instanceof TFile ? file : null;
  }

  async openFileNew(file) {
    const activeLeaf = this.getTargetLeaf();
    if (!activeLeaf) {
      await this.app.workspace.getLeaf(true).openFile(file);
      this.scheduleTabLayout();
      return;
    }
    const existing = this.findLeafWithFile(activeLeaf, file);
    if (existing) {
      await this.app.workspace.setActiveLeaf(existing, { focus: true });
      return;
    }
    if (this.isAtCapacity(activeLeaf)) return;
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    this.scheduleTabLayout();
  }

  async openFileReuse(file) {
    const activeLeaf = this.getTargetLeaf();
    if (!activeLeaf) {
      await this.app.workspace.getLeaf(true).openFile(file);
      this.scheduleTabLayout();
      return;
    }
    const existing = this.findLeafWithFile(activeLeaf, file);
    if (existing) {
      await this.app.workspace.setActiveLeaf(existing, { focus: true });
      return;
    }
    const reusable = this.getReusableLeaf(activeLeaf);
    if (reusable) {
      await reusable.openFile(file);
      this.scheduleTabLayout();
      return;
    }
    if (this.isAtCapacity(activeLeaf)) return;
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    this.scheduleTabLayout();
  }

  invalidateTabMetrics() {
    this.cachedDoubleCharWidth = 0;
    this.lastTabStyle = null;
  }

  scheduleTabLayout(reason = "full") {
    this.tabLayoutNeedFull = this.tabLayoutNeedFull || reason === "full";
    if (this.tabLayoutTimer) clearTimeout(this.tabLayoutTimer);
    this.tabLayoutTimer = window.setTimeout(() => {
      this.tabLayoutTimer = null;
      const needFull = this.tabLayoutNeedFull;
      this.tabLayoutNeedFull = false;
      this.refreshTabUnification(needFull);
    }, 120);
  }

  refreshTabUnification(full = true) {
    if (!this.settings.tabUnificationEnabled) {
      this.upsertStyle(TAB_UNIFICATION_STYLE_ID, "");
      this.lastTabStyle = null;
      this.cachedDoubleCharWidth = 0;
      this.clearTabBarState();
      return;
    }
    if (full) {
      const style = this.buildTabUnificationStyle();
      if (style !== this.lastTabStyle) {
        this.upsertStyle(TAB_UNIFICATION_STYLE_ID, style);
        this.lastTabStyle = style;
      }
    }
    window.requestAnimationFrame(() => {
      if (full) {
        this.updateTabBarState();
        this.markRowLastTabs();
      }
      this.applyTabAutoSort();
    });
  }

  buildTabUnificationStyle() {
    const width = Math.round(
      this.settings.tabUnificationTabUnits * this.measureDoubleCharWidth()
    );
    return [
      `:root { --valar-tab-width: ${width}px; }`,
      ".mod-root .workspace-tab-header-container { height: auto; min-height: var(--header-height); }",
      ".mod-root .workspace-tab-header-container-inner { flex: 1 1 auto; flex-wrap: wrap; overflow: visible; }",
      ".mod-root .workspace-tab-header-spacer { flex-grow: 0; }",
      ".mod-root .workspace-tab-header { flex: 0 0 var(--valar-tab-width) !important; height: calc(var(--header-height) - 7px); }",
      ".mod-root .workspace-tab-header.valar-row-last { flex-grow: 1 !important; }",
      ".mod-root .workspace-tab-header-new-tab, .mod-root .workspace-tab-header-tab-list { align-self: flex-start; height: calc(var(--header-height) - 7px); }",
      ".valar-tab-new-disabled { opacity: 0.4; pointer-events: none; }",
    ].join("\n");
  }

  markRowLastTabs() {
    const tabWidth = Math.round(
      this.settings.tabUnificationTabUnits * this.measureDoubleCharWidth()
    );
    for (const inner of document.querySelectorAll(
      ".mod-root .workspace-tab-header-container-inner"
    )) {
      const tabs = Array.from(inner.children).filter((el) =>
        el.classList.contains("workspace-tab-header")
      );
      if (tabs.length === 0) continue;

      const rows = [];
      for (const tab of tabs) {
        const top = Math.round(tab.offsetTop);
        const row = rows[rows.length - 1];
        if (!row || row.top !== top) rows.push({ top, tabs: [tab] });
        else row.tabs.push(tab);
      }

      const style = window.getComputedStyle(inner);
      const available =
        inner.clientWidth -
        parseFloat(style.paddingLeft || "0") -
        parseFloat(style.paddingRight || "0");
      const perRow =
        tabWidth > 0 && available > 0
          ? Math.max(1, Math.floor(available / tabWidth))
          : 1;

      for (const row of rows) {
        const absorb = row.tabs.length >= perRow;
        row.tabs.forEach((tab, index) => {
          tab.classList.toggle(
            "valar-row-last",
            absorb && index === row.tabs.length - 1
          );
        });
      }
    }
  }

  tabAutoSortActive() {
    return (
      this.settings.tabUnificationEnabled &&
      this.settings.tabAutoSortEnabled &&
      this.settings.jdCheckEnabled
    );
  }

  tabSortPass(file) {
    if (!(file instanceof TFile)) return false;
    const parts = file.path.split("/");
    if (parts.length > 2) return false;
    return jdCheckFileName(file.name, file.parent);
  }

  tabFileForLeaf(child) {
    const view = child && child.view;
    if (view && view.file) return view.file;
    try {
      const state = child && child.getViewState ? child.getViewState() : null;
      const filePath = state && state.state && state.state.file;
      if (typeof filePath === "string") {
        const file = this.app.vault.getAbstractFileByPath(filePath);
        if (file instanceof TFile) return file;
      }
    } catch (error) {
      /* 忽略未就绪标签页的状态读取失败 */
    }
    return null;
  }

  startupTabSortScans() {
    this.stopStartupTabSortScans();
    const delays = [400, 1200, 3000, 7000];
    this.startupTabSortTimers = delays.map((delay) =>
      window.setTimeout(() => {
        if (this.tabAutoSortActive()) this.applyTabAutoSort();
      }, delay)
    );
  }

  stopStartupTabSortScans() {
    if (this.startupTabSortTimers) {
      for (const timer of this.startupTabSortTimers) window.clearTimeout(timer);
      this.startupTabSortTimers = [];
    }
  }

  applyTabAutoSort() {
    const active = this.tabAutoSortActive();
    const seen = new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!leaf.parent || seen.has(leaf.parent)) continue;
      seen.add(leaf.parent);
      const group = leaf.parent;
      const children = group.children || [];
      if (children.length === 0) continue;

      if (!active) {
        this.markSortedTabs(group, null);
        continue;
      }

      const passing = [];
      const others = [];
      for (const child of children) {
        const file = this.tabFileForLeaf(child);
        if (this.tabSortPass(file)) passing.push(child);
        else others.push(child);
      }
      if (passing.length > 0) {
        passing.sort((a, b) =>
          String(this.tabFileForLeaf(a).name).localeCompare(
            String(this.tabFileForLeaf(b).name),
            "zh",
            { numeric: true, sensitivity: "base" }
          )
        );
        if (this.reorderTabGroup(group, [...passing, ...others])) {
          this.scheduleTabLayout("full");
        }
      }
      this.markSortedTabs(group, new Set(passing));
    }
  }

  markSortedTabs(group, passingSet) {
    for (const child of group.children || []) {
      const tabEl = child && child.tabHeaderEl;
      if (!tabEl) continue;
      tabEl.classList.toggle(
        "valar-tab-sorted",
        !!passingSet && passingSet.has(child)
      );
    }
  }

  reorderTabGroup(group, desired) {
    const children = group.children;
    const currentChild = children[group.currentTab] || null;
    let changed = false;
    for (let i = 0; i < desired.length; i++) {
      const target = desired[i];
      const from = children.indexOf(target);
      if (from === -1 || from === i) continue;
      children.splice(from, 1);
      children.splice(i, 0, target);
      changed = true;
    }
    if (!changed) return false;
    if (currentChild) {
      group.currentTab = Math.max(0, children.indexOf(currentChild));
    }
    if (typeof group.updateTabDisplay === "function") {
      try {
        group.updateTabDisplay();
      } catch (error) {
        console.error("[valar-style-enhancement] 标签页自动排序失败", error);
      }
    }
    try {
      this.app.workspace.requestSaveLayout();
    } catch (error) {
      /* 忽略布局保存失败 */
    }
    return true;
  }

  updateTabBarState() {
    const seen = new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!leaf.parent || seen.has(leaf.parent)) continue;
      seen.add(leaf.parent);
      const count = (leaf.parent.children || []).filter((child) => child && child.view).length;
      const maxTabs = this.computeMaxTabs(leaf);
      const container = leaf.tabHeaderEl
        ? leaf.tabHeaderEl.closest(".workspace-tab-header-container")
        : null;
      if (!container) continue;
      const full = count >= maxTabs;
      container.classList.toggle("valar-tab-bar-full", full);
      const newTab = container.querySelector(".workspace-tab-header-new-tab");
      if (newTab) {
        newTab.classList.toggle("valar-tab-new-disabled", full);
        newTab.setAttribute("aria-disabled", full ? "true" : "false");
      }
    }
  }

  clearTabBarState() {
    for (const container of document.querySelectorAll(".workspace-tab-header-container")) {
      container.classList.remove("valar-tab-bar-full");
      const newTab = container.querySelector(".workspace-tab-header-new-tab");
      if (newTab) {
        newTab.classList.remove("valar-tab-new-disabled");
        newTab.removeAttribute("aria-disabled");
      }
    }
    for (const tab of document.querySelectorAll(".workspace-tab-header.valar-row-last")) {
      tab.classList.remove("valar-row-last");
    }
    for (const tab of document.querySelectorAll(".workspace-tab-header.valar-tab-sorted")) {
      tab.classList.remove("valar-tab-sorted");
    }
  }

  // ===== 按钮样式调整 =====
  captureTitlebarButtonOriginals() {
    const buttons = document.querySelectorAll(
      ".titlebar-button.mod-minimize, .titlebar-button.mod-maximize, .titlebar-button.mod-close"
    );
    if (!this.titlebarButtonOriginals) this.titlebarButtonOriginals = new Map();
    for (const el of buttons) {
      if (this.titlebarButtonOriginals.has(el)) continue;
      this.titlebarButtonOriginals.set(el, {
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
      });
    }
    return this.titlebarButtonOriginals.size > 0;
  }

  refreshButtonStyle() {
    if (this.settings.buttonStyleEnabled) {
      this.captureTitlebarButtonOriginals();
      this.updateTitlebarContainers();
      this.upsertStyle(BUTTON_STYLE_STYLE_ID, this.buildButtonStyleCss());
      this.applyButtonStyle();
    } else {
      this.upsertStyle(BUTTON_STYLE_STYLE_ID, "");
      this.restoreTitlebarButtonOriginals();
    }
  }

  applyButtonStyle() {
    const buttons = document.querySelectorAll(
      ".titlebar-button.mod-minimize, .titlebar-button.mod-maximize, .titlebar-button.mod-close"
    );
    for (const el of buttons) {
      el.removeAttribute("aria-label");
      el.removeAttribute("title");
    }
    this.setupTitlebarTooltipSuppressor();
  }

  restoreTitlebarButtonOriginals() {
    this.teardownTitlebarTooltipSuppressor();
    if (!this.titlebarButtonOriginals) return;
    for (const [el, info] of this.titlebarButtonOriginals) {
      if (info.ariaLabel != null) el.setAttribute("aria-label", info.ariaLabel);
      else el.removeAttribute("aria-label");
      if (info.title != null) el.setAttribute("title", info.title);
      else el.removeAttribute("title");
    }
  }

  setupTitlebarTooltipSuppressor() {
    if (this.titlebarTooltipObserver) return;
    this.titlebarTooltipObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const target = mutation.target;
        if (!(target instanceof Element)) continue;
        if (!target.classList.contains("titlebar-button")) continue;
        if (target.hasAttribute("aria-label")) target.removeAttribute("aria-label");
        if (target.hasAttribute("title")) target.removeAttribute("title");
      }
    });
    this.titlebarTooltipObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["aria-label", "title"],
      subtree: true,
    });
  }

  teardownTitlebarTooltipSuppressor() {
    if (this.titlebarTooltipObserver) {
      this.titlebarTooltipObserver.disconnect();
      this.titlebarTooltipObserver = null;
    }
  }

  setupTitlebarContainerObserver() {
    if (this.titlebarContainerObserver) return;
    this.titlebarContainerObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (
            node.matches(".titlebar-button-container.mod-right, .titlebar-button") ||
            node.querySelector(".titlebar-button-container.mod-right, .titlebar-button")
          ) {
            this.scheduleButtonStyleRefresh();
            return;
          }
        }
      }
    });
    this.titlebarContainerObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  teardownTitlebarContainerObserver() {
    if (this.titlebarContainerObserver) {
      this.titlebarContainerObserver.disconnect();
      this.titlebarContainerObserver = null;
    }
  }

  scheduleButtonStyleRefresh() {
    if (!this.settings.buttonStyleEnabled) return;
    if (this.buttonStyleRefreshTimer) clearTimeout(this.buttonStyleRefreshTimer);
    this.buttonStyleRefreshTimer = window.setTimeout(() => {
      this.buttonStyleRefreshTimer = null;
      this.refreshButtonStyle();
    }, 120);
  }

  updateTitlebarContainers() {
    const containers = document.querySelectorAll(".titlebar-button-container.mod-right");
    for (const container of containers) {
      const height = container.clientHeight;
      if (height > 0) container.style.setProperty("--valar-btn-size", `${height}px`);
    }
  }

  measureMainFrameRightSpace() {
    const container =
      document.querySelector(".titlebar .titlebar-button-container.mod-right") ||
      document.querySelector(".titlebar-button-container.mod-right");
    if (container && container.clientHeight > 0) {
      return Math.round(container.clientHeight * 1.6);
    }
    return 48;
  }

  buildButtonStyleCss() {
    const frameRightSpace = this.measureMainFrameRightSpace();
    return [
      `body.mod-windows { --frame-right-space: ${frameRightSpace}px; }`,
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button { padding: 0; height: 100%; justify-content: center; align-items: center; }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-minimize { width: calc(var(--valar-btn-size, 30px) * 0.6); }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-maximize { width: var(--valar-btn-size, 30px); height: var(--valar-btn-size, 30px); clip-path: polygon(0 0, 100% 0, 0 100%); justify-content: flex-start; align-items: flex-start; padding: 2px 0 0 2px; }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-close { width: var(--valar-btn-size, 30px); height: var(--valar-btn-size, 30px); clip-path: polygon(100% 0, 100% 100%, 0 100%); justify-content: flex-end; align-items: flex-end; padding: 0 2px 2px 0; margin-left: calc(var(--valar-btn-size, 30px) * -1); }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button { box-shadow: inset 0 1px 0 rgba(255,255,255,0.20), inset 0 -1px 0 rgba(0,0,0,0.30); }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-minimize:hover, body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-maximize:hover { background-color: rgba(255,255,255,0.12); }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-close:hover { background-color: var(--background-modifier-error); }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-close:hover .svg-icon { fill: #fff; stroke: #fff; }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-minimize svg { display: none; }",
      "body.mod-windows .titlebar-button-container.mod-right .titlebar-button.mod-minimize::after { content: '⤓'; font-size: 12px; line-height: 1; }",
    ].join("\n");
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
    const globalMinutes = Number(this.settings.globalRefreshMinutes);
    this.settings.globalRefreshMinutes = Number.isFinite(globalMinutes)
      ? Math.min(30, Math.max(5, Math.round(globalMinutes)))
      : DEFAULT_SETTINGS.globalRefreshMinutes;

    this.settings.fileExplorerWrap = this.settings.fileExplorerWrap !== false;
    this.settings.wrapOnEdit = this.settings.wrapOnEdit !== false;
    this.settings.statusBarBacklinksEnabled =
      this.settings.statusBarBacklinksEnabled !== false;
    this.settings.folderWorkspacesEnabled = this.settings.folderWorkspacesEnabled !== false;
    this.settings.sectionMoverEnabled = this.settings.sectionMoverEnabled !== false;
    this.settings.sectionMoverBlankLines = smClampBlankLines(this.settings.sectionMoverBlankLines);
    this.settings.outlineLenHintEnabled =
      this.settings.outlineLenHintEnabled !== false;
    this.settings.noteComposerReplacement =
      ["link", "embed", "none"].includes(this.settings.noteComposerReplacement)
        ? this.settings.noteComposerReplacement
        : "link";
    this.settings.noteComposerConfirmMerge =
      this.settings.noteComposerConfirmMerge !== false;
    this.settings.noteComposerHideOfficial =
      this.settings.noteComposerHideOfficial !== false;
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
    this.settings.tabUnificationEnabled =
      this.settings.tabUnificationEnabled !== false;
    this.settings.tabAutoSortEnabled =
      this.settings.tabAutoSortEnabled !== false;
    const maxRows = Number(this.settings.tabUnificationMaxRows);
    this.settings.tabUnificationMaxRows = [1, 2, 3].includes(maxRows)
      ? maxRows
      : 1;
    const tabUnits = Number(this.settings.tabUnificationTabUnits);
    this.settings.tabUnificationTabUnits = Number.isFinite(tabUnits)
      ? Math.min(20, Math.max(4, Math.round(tabUnits)))
      : DEFAULT_SETTINGS.tabUnificationTabUnits;
    this.settings.tabUnificationMode =
      this.settings.tabUnificationMode === "B" ? "B" : "A";
    this.settings.buttonStyleEnabled = this.settings.buttonStyleEnabled !== false;
    this.settings.statusUnderlineEnabled =
      this.settings.statusUnderlineEnabled === true;
    this.settings.modeSwitcherEnabled =
      this.settings.modeSwitcherEnabled !== false;
    this.settings.quoteFormatEnabled =
      this.settings.quoteFormatEnabled !== false;
    this.settings.listQuoteEnterEnabled =
      this.settings.listQuoteEnterEnabled !== false;
    const minChars = Number(this.settings.wrapMinChars);
    this.settings.wrapMinChars = Number.isFinite(minChars)
      ? Math.max(0, Math.round(minChars))
      : DEFAULT_SETTINGS.wrapMinChars;
  }

  restartRefreshTimer() {
    this.stopRefreshTimer();
    this.refreshTimer = window.setInterval(() => {
      this.refresh();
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

  runGlobalRefresh() {
    if (this.settings.jdCheckEnabled) this.refreshJdCheck();
    if (this.settings.phenologyEnabled) this.refreshPhenology();
  }

  restartGlobalRefreshTimer() {
    this.stopGlobalRefreshTimer();
    const minutes =
      this.settings.globalRefreshMinutes || DEFAULT_SETTINGS.globalRefreshMinutes;
    this.globalRefreshTimer = window.setInterval(() => {
      this.runGlobalRefresh();
    }, minutes * 60 * 1000);
  }

  stopGlobalRefreshTimer() {
    if (this.globalRefreshTimer !== undefined) {
      window.clearInterval(this.globalRefreshTimer);
      this.globalRefreshTimer = undefined;
    }
  }

  async saveSettings() {
    this.normaliseSettings();
    await this.saveData(this.settings);
    this.restartRefreshTimer();
    this.restartGlobalRefreshTimer();
    this.isDirty = true;
    this.queueRefresh();
    this.refreshWrap();
    this.updateWrapBodyClass();
    this.refreshFolderMetrics();
    this.refreshPhenology();
    this.refreshTabUnification();
    this.refreshButtonStyle();
    this.updateOutlineEnhanceClass();
    this.scheduleOutlineStamp();
    this.refreshModeSwitcherButtons();
    this.scheduleOutlineLenHint();
    this.updateListEnhanceClass();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const cm = leaf.view && leaf.view.editor && leaf.view.editor.cm;
      if (cm && typeof cm.dispatch === "function") cm.dispatch({});
    }
  }

  async toggleDisplayMode() {
    this.settings.displayMode = this.settings.displayMode === "exact" ? "thousands" : "exact";
    await this.saveSettings();
  }

  openBacklinksForActiveFile() {
    if (!this.app.workspace.getActiveFile()) return;
    try {
      this.app.workspace.ensureSideLeaf("backlink", "right", { active: true, reveal: true });
    } catch (error) {
      try {
        this.app.commands.executeCommandById("backlink:open");
      } catch (error2) {
        new Notice("反向链接面板不可用");
      }
    }
  }

  updateLinksSegment(file) {
    if (!this.linksSegmentEl) return;
    if (!this.settings.statusBarBacklinksEnabled || !file) {
      this.linksSegmentEl.hide();
      return;
    }
    const backlinks = this.app.metadataCache.getBacklinksForFile(file);
    const count =
      backlinks && typeof backlinks.count === "function" ? backlinks.count() : 0;
    this.linksSegmentEl.setText(`入链 ${count}`);
    this.linksSegmentEl.show();
  }

  refreshLinksSegment() {
    if (!this.statusBarItem || !this.statusBarItem.isConnected) return;
    this.updateLinksSegment(this.app.workspace.getActiveFile());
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
      this.statsSegmentEl.setText(display);
      this.updateLinksSegment(this.app.workspace.getActiveFile());
      this.updateStatusUnderline(wordCount, characterCount, headingCounts);
      this.isDirty = false;
    } catch (error) {
      console.error("[valar-style-enhancement] refresh failed", error);
      this.isDirty = true;
    } finally {
      this.refreshInProgress = false;
    }
  }

  updateStatusUnderline(wordCount, characterCount, headingCounts) {
    const totalHeadings = headingCounts
      ? headingCounts.reduce((sum, count) => sum + count, 0)
      : 0;
    const warn =
      this.settings.statusUnderlineEnabled &&
      (wordCount > 80000 ||
        characterCount > 120000 ||
        totalHeadings > 70);
    this.statusBarItem.toggleClass("valar-status-warn", warn);
  }

  getViewMode(view) {
    if (!(view instanceof MarkdownView)) return null;
    if (view.getMode() === "preview") return "read";
    const state = view.getState();
    return state && state.source ? "source" : "live-preview";
  }

  ensureModeSwitcherButton(view) {
    if (!this.settings.modeSwitcherEnabled) return;
    if (!(view instanceof MarkdownView)) return;
    if (view.valarModeAction) return;
    const el = view.addAction(
      VIEW_MODE_ICONS["live-preview"],
      "切换阅读 / 实时预览",
      () => void this.toggleViewMode(view)
    );
    view.valarModeAction = el;
    this.modeActionEls.push(el);
    this.updateModeSwitcherIcon(view);
  }

  updateModeSwitcherIcon(view) {
    if (!view || !view.valarModeAction) return;
    const mode = this.getViewMode(view);
    setIcon(
      view.valarModeAction,
      VIEW_MODE_ICONS[mode] || VIEW_MODE_ICONS["live-preview"]
    );
  }

  async toggleViewMode(view) {
    if (!(view instanceof MarkdownView)) return;
    const mode = this.getViewMode(view);
    const next = mode === "read" ? "live-preview" : "read";
    const state = view.getState();
    if (next === "read") {
      state.mode = "preview";
    } else {
      state.mode = "source";
      state.source = false;
    }
    await view.leaf.setViewState({ type: view.getViewType(), state });
    this.updateModeSwitcherIcon(view);
  }

  refreshModeSwitcherButtons() {
    if (!this.settings.modeSwitcherEnabled) {
      for (const el of this.modeActionEls) el.remove();
      this.modeActionEls = [];
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        delete leaf.view.valarModeAction;
      }
      return;
    }
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof MarkdownView) {
        this.ensureModeSwitcherButton(view);
        this.updateModeSwitcherIcon(view);
      }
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

  // ===== 标题区块+大纲页面增强（替代官方「笔记重组」，与官方互斥、不依赖官方） =====
  isNoteComposerEnabled() {
    return this.settings.sectionMoverEnabled !== false;
  }

  hideOfficialNoteComposer() {
    if (!this.isNoteComposerEnabled() || !this.settings.noteComposerHideOfficial) return;
    for (const id of NOTE_COMPOSER_COMMAND_IDS) {
      try {
        if (this.app.commands.findCommand(id)) this.app.commands.removeCommand(id);
      } catch (error) {
        console.warn("[valar-style-enhancement] 隐藏官方笔记重组命令失败", id, error);
      }
    }
  }

  filterNoteComposerMenu(menu) {
    if (!this.isNoteComposerEnabled() || !this.settings.noteComposerHideOfficial) return;
    if (!menu || !Array.isArray(menu.items)) return;
    const kept = [];
    for (const item of menu.items) {
      const title = item && item.titleEl ? item.titleEl.textContent || "" : "";
      if (NOTE_COMPOSER_MENU_TITLES.includes(title)) continue;
      kept.push(item);
    }
    menu.items.length = 0;
    menu.items.push(...kept);
  }

  runMergeTo(direction) {
    if (!this.isNoteComposerEnabled()) {
      new Notice("标题区块+大纲页面增强未启用，请到设置里打开「D 标题区块+大纲页面增强」。");
      return;
    }
    const source = this.app.workspace.getActiveFile();
    if (!(source instanceof TFile)) {
      new Notice("请先打开一篇要合并的笔记。");
      return;
    }
    new NotePickerModal(
      this.app,
      (target) => this.performMerge(source, target, direction),
      source.path
    ).open();
  }

  runMergeFileTo(direction, sourceFile) {
    if (!this.isNoteComposerEnabled()) return;
    new NotePickerModal(
      this.app,
      (target) => this.performMerge(sourceFile, target, direction),
      sourceFile.path
    ).open();
  }

  runMoveSelectionTo(direction, editor, view) {
    if (!this.isNoteComposerEnabled()) {
      new Notice("标题区块+大纲页面增强未启用，请到设置里打开「D 标题区块+大纲页面增强」。");
      return;
    }
    if (!editor || typeof editor.getSelection !== "function") return;
    const selection = editor.getSelection();
    if (!selection || selection.trim() === "") {
      new Notice("请先选中要移动的文本。");
      return;
    }
    const sourceFile = view instanceof MarkdownView ? view.file : null;
    new NotePickerModal(
      this.app,
      (target) => this.performMoveSelection(editor, sourceFile, target, direction),
      sourceFile ? sourceFile.path : null
    ).open();
  }

  runSelectionToNewFile(editor, view) {
    if (!this.isNoteComposerEnabled()) {
      new Notice("标题区块+大纲页面增强未启用，请到设置里打开「D 标题区块+大纲页面增强」。");
      return;
    }
    if (!editor || typeof editor.getSelection !== "function") return;
    const sourceFile = view instanceof MarkdownView ? view.file : null;
    if (!sourceFile) {
      new Notice("当前没有打开的笔记，无法确定新建位置。");
      return;
    }
    const selection = editor.getSelection();
    if (selection && selection.trim() !== "") {
      void this.performSelectionToNewFile(editor, sourceFile, selection);
      return;
    }
    const section = smFindSection(editor.getValue().split("\n"), editor.getCursor().line);
    if (section) {
      void this.performHeadingToNewFile(editor, sourceFile);
      return;
    }
    new Notice("请先选中要新建文件的内容，或把光标放在标题上。");
  }

  async performSelectionToNewFile(editor, sourceFile, selection) {
    try {
      const baseName = this.deriveSelectionFileName(selection);
      const filePath = this.pickAvailableFilePath(sourceFile.parent, baseName);
      const lines = selection.replace(/\r\n?/g, "\n").split("\n");
      const blanks = smBlankLines(this.settings.sectionMoverBlankLines);
      const content = [...blanks, ...smNormalizeBlock(lines), ...blanks].join("\n");
      const newFile = await this.app.vault.create(
        filePath,
        content ? `${content}\n` : ""
      );
      const link = this.app.fileManager.generateMarkdownLink(newFile, sourceFile.path);
      editor.replaceSelection(link);
      new Notice(`已新建「${newFile.basename}」并留下链接。`);
    } catch (error) {
      console.error("[valar-style-enhancement] 所选内容新建文件失败", error);
      new Notice("新建文件失败，详见控制台。");
    }
  }

  async performHeadingToNewFile(editor, sourceFile) {
    try {
      const original = editor.getValue();
      const lines = original.split("\n");
      const section = smFindSection(lines, editor.getCursor().line);
      if (!section) {
        new Notice("光标不在任何标题章节内。");
        return;
      }
      const block = smNormalizeBlock(lines.slice(section.start, section.end));
      const baseName = this.deriveSelectionFileName(block.join("\n"));
      const filePath = this.pickAvailableFilePath(sourceFile.parent, baseName);
      const blanks = smBlankLines(this.settings.sectionMoverBlankLines);
      const content = [...blanks, ...block, ...blanks].join("\n");
      const newFile = await this.app.vault.create(
        filePath,
        content ? `${content}\n` : ""
      );
      const link = this.app.fileManager.generateMarkdownLink(newFile, sourceFile.path);
      const before = smTrimTrailingBlanks(lines.slice(0, section.start));
      const after = smTrimLeadingBlanks(lines.slice(section.end));
      const newLines = [...before, ...blanks, link, ...blanks, ...after];
      const linkLine = before.length + blanks.length;
      let text = newLines.join("\n");
      if (original.endsWith("\n") && !text.endsWith("\n")) text += "\n";
      editor.setValue(text);
      editor.setSelection(
        { line: linkLine, ch: 0 },
        { line: linkLine, ch: link.length }
      );
      new Notice(`已新建「${newFile.basename}」并留下链接。`);
    } catch (error) {
      console.error("[valar-style-enhancement] 标题新建文件失败", error);
      new Notice("新建文件失败，详见控制台。");
    }
  }

  deriveSelectionFileName(selection) {
    const lines = selection.replace(/\r\n?/g, "\n").split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;
      const raw =
        smHeadingLevel(line) !== null
          ? smHeadingText(line).replace(/[\s#]+/g, "")
          : line;
      const name = this.cleanFileName(raw);
      if (name) return name;
    }
    return "未命名";
  }

  cleanFileName(name) {
    const cleaned = String(name || "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
      .trim()
      .replace(/^\.+/, "")
      .replace(/\.+$/, "")
      .trim();
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
      return `_${cleaned}`;
    }
    return cleaned;
  }

  pickAvailableFilePath(folder, baseName) {
    const folderPath = folder && folder.path && folder.path !== "/" ? `${folder.path}/` : "";
    let name = baseName;
    let index = 2;
    while (this.app.vault.getAbstractFileByPath(`${folderPath}${name}.md`)) {
      name = `${baseName} ${index}`;
      index += 1;
    }
    return `${folderPath}${name}.md`;
  }

  runMoveHeadingTo(direction, editor, view) {
    if (!this.isNoteComposerEnabled()) {
      new Notice("标题区块+大纲页面增强未启用，请到设置里打开「D 标题区块+大纲页面增强」。");
      return;
    }
    if (!editor || typeof editor.getValue !== "function") return;
    const section = smFindSection(editor.getValue().split("\n"), editor.getCursor().line);
    if (!section) {
      new Notice("光标不在任何标题章节内。");
      return;
    }
    const sourceFile = view instanceof MarkdownView ? view.file : null;
    new NotePickerModal(
      this.app,
      (target) => this.performMoveHeading(editor, sourceFile, target, direction),
      null
    ).open();
  }

  onOutlineContextMenu(event) {
    if (!this.isNoteComposerEnabled()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const outlineEl = target.closest(
      '.workspace-leaf-content[data-type="outline"]'
    );
    if (!outlineEl) return;
    const itemEl = target.closest(".tree-item");
    if (!itemEl || !outlineEl.contains(itemEl)) return;
    const inner = itemEl.firstElementChild
      ? itemEl.firstElementChild.querySelector(".tree-item-inner")
      : null;
    const headingText = inner ? inner.textContent.trim() : "";
    if (!headingText) return;

    const found = this.matchOutlineHeading(outlineEl, itemEl, headingText);
    if (!found) return;

    event.preventDefault();
    event.stopPropagation();
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("当前章节移动到顶部")
        .setIcon("arrow-up-to-line")
        .onClick(() => void this.runOutlineHeadingTo("top", found.file, found.heading))
    );
    menu.addItem((item) =>
      item
        .setTitle("当前章节移动到尾部")
        .setIcon("arrow-down-to-line")
        .onClick(() => void this.runOutlineHeadingTo("tail", found.file, found.heading))
    );
    menu.addItem((item) =>
      item
        .setTitle("标题新建文件")
        .setIcon("file-plus")
        .onClick(() => void this.runOutlineHeadingNewFile(found.file, found.heading))
    );

    const leaf = this.getOutlineLeafForEl(outlineEl);
    const markers = this.getOutlineMarkers(leaf);
    if (markers) {
      const markerKey = this.outlineMarkerKey(
        found.file.path,
        found.heading.position && found.heading.position.start
          ? found.heading.position.start.line
          : -1,
        found.heading.level,
        smNormalizeHeadingText(headingText)
      );
      menu.addSeparator();
      if (markers.has(markerKey)) {
        menu.addItem((item) =>
          item
            .setTitle("去除标记 ❓")
            .setIcon("lucide-circle-help")
            .onClick(() => {
              markers.delete(markerKey);
              this.applyOutlineMarkers();
            })
        );
      } else {
        menu.addItem((item) =>
          item
            .setTitle("标记 ❓")
            .setIcon("lucide-circle-help")
            .onClick(() => {
              markers.add(markerKey);
              this.applyOutlineMarkers();
            })
        );
      }
    }
    menu.showAtPosition({ x: event.clientX, y: event.clientY });
  }

  matchOutlineHeading(outlineEl, itemEl, headingText) {
    const info = this.getOutlineInfoForEl(outlineEl);
    if (!info) return null;
    const heading = this.matchHeadingByOutlineItem(
      outlineEl,
      itemEl,
      headingText,
      info.headings
    );
    return heading ? { file: info.file, heading } : null;
  }

  getOutlineInfoForEl(outlineEl) {
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const view = leaf.view;
      if (!view || !view.containerEl) continue;
      if (view.containerEl !== outlineEl && !view.containerEl.contains(outlineEl)) {
        continue;
      }
      const state = leaf.getViewState() && leaf.getViewState().state;
      const file =
        typeof state?.file === "string"
          ? this.app.vault.getAbstractFileByPath(state.file)
          : null;
      if (!(file instanceof TFile)) return null;
      const cache = this.app.metadataCache.getFileCache(file);
      return { file, headings: (cache && cache.headings) || [] };
    }
    return null;
  }

  getOutlineLeafForEl(outlineEl) {
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const view = leaf.view;
      if (view && view.containerEl && view.containerEl.contains(outlineEl)) {
        return leaf;
      }
    }
    return null;
  }

  getOutlineMarkers(leaf) {
    if (!leaf || !leaf.view) return null;
    if (!leaf.view.valarMarkers) leaf.view.valarMarkers = new Set();
    return leaf.view.valarMarkers;
  }

  outlineMarkerKey(filePath, line, level, text) {
    return `${filePath}::${line}:${level}:${text}`;
  }

  applyOutlineMarkers() {
    if (!this.isNoteComposerEnabled()) return;
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const view = leaf.view;
      if (!view || !view.containerEl) continue;
      const markers = this.getOutlineMarkers(leaf);
      const info = this.getOutlineInfoForEl(view.containerEl);
      if (!info) continue;

      const filePrefix = `${info.file.path}::`;
      const currentKeys = new Set(
        info.headings.map((heading) =>
          this.outlineMarkerKey(
            info.file.path,
            heading.position && heading.position.start
              ? heading.position.start.line
              : -1,
            heading.level,
            smNormalizeHeadingText(heading.heading)
          )
        )
      );
      for (const key of Array.from(markers)) {
        if (key.startsWith(filePrefix) && !currentKeys.has(key)) {
          markers.delete(key);
        }
      }

      const items = Array.from(view.containerEl.querySelectorAll(".tree-item"));
      for (const itemEl of items) {
        const inner = itemEl.firstElementChild
          ? itemEl.firstElementChild.querySelector(".tree-item-inner")
          : null;
        const text = inner ? inner.textContent.trim() : "";
        if (!text) continue;
        const heading = this.matchHeadingByOutlineItem(
          view.containerEl,
          itemEl,
          text,
          info.headings
        );
        const key = heading
          ? this.outlineMarkerKey(
              info.file.path,
              heading.position && heading.position.start
                ? heading.position.start.line
                : -1,
              heading.level,
              smNormalizeHeadingText(heading.heading)
            )
          : null;
        const marked = key ? markers.has(key) : false;
        const existing = itemEl.querySelector(".valar-outline-marker");
        if (marked && !existing) {
          const span = document.createElement("span");
          span.className = "valar-outline-marker";
          span.textContent = "❓";
          inner.insertAdjacentElement("beforebegin", span);
        } else if (!marked && existing) {
          existing.remove();
        }
      }
    }
  }

  matchHeadingByOutlineItem(outlineEl, itemEl, headingText, headings) {
    if (headings.length === 0) return null;

    let domDepth = 0;
    let node = itemEl.parentElement;
    while (node && node !== outlineEl) {
      if (node.classList && node.classList.contains("tree-item")) domDepth += 1;
      node = node.parentElement;
    }

    const depths = [];
    const stack = [];
    for (const heading of headings) {
      while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) {
        stack.pop();
      }
      depths.push(stack.length);
      stack.push({ level: heading.level });
    }

    const want = smNormalizeHeadingText(headingText);
    let fallback = null;
    for (let i = 0; i < headings.length; i++) {
      const heading = headings[i];
      if (smNormalizeHeadingText(heading.heading) !== want) continue;
      if (!fallback) fallback = heading;
      if (depths[i] === domDepth) return heading;
    }
    return fallback;
  }

  stampOutlineHeadingLevels() {
    if (!this.isNoteComposerEnabled()) return;
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const view = leaf.view;
      if (!view || !view.containerEl) continue;
      const info = this.getOutlineInfoForEl(view.containerEl);
      if (!info || info.headings.length === 0) continue;
      const items = Array.from(view.containerEl.querySelectorAll(".tree-item"));
      for (const itemEl of items) {
        const inner = itemEl.firstElementChild
          ? itemEl.firstElementChild.querySelector(".tree-item-inner")
          : null;
        const text = inner ? inner.textContent.trim() : "";
        if (!text) continue;
        const heading = this.matchHeadingByOutlineItem(
          view.containerEl,
          itemEl,
          text,
          info.headings
        );
        if (heading) {
          itemEl.setAttribute("data-heading-level", String(heading.level));
        } else {
          itemEl.removeAttribute("data-heading-level");
        }
      }
    }
    this.applyOutlineMarkers();
  }

  scheduleOutlineStamp() {
    if (this.outlineStampTimer) clearTimeout(this.outlineStampTimer);
    this.outlineStampTimer = window.setTimeout(() => {
      this.outlineStampTimer = null;
      this.stampOutlineHeadingLevels();
    }, 300);
  }

  observeOutlineViews() {
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const el = leaf.view && leaf.view.containerEl;
      if (!el || el.dataset.valarOutlineObserved) continue;
      el.dataset.valarOutlineObserved = "true";
      this.outlineStampObserver.observe(el, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
  }

  updateOutlineEnhanceClass() {
    document.body.classList.toggle(
      OUTLINE_ENHANCE_CLASS,
      this.isNoteComposerEnabled()
    );
  }

  updateListEnhanceClass() {
    document.body.classList.toggle(
      LIST_ENHANCE_CLASS,
      this.settings.listQuoteEnterEnabled
    );
  }

  registerListQuoteExtensions() {
    let ViewPlugin;
    let Decoration;
    let RangeSetBuilder;
    try {
      ViewPlugin = require("@codemirror/view").ViewPlugin;
      Decoration = require("@codemirror/view").Decoration;
      RangeSetBuilder = require("@codemirror/state").RangeSetBuilder;
    } catch (error) {
      console.warn(
        "[valar-style-enhancement] 无法加载 CodeMirror 模块，列表内引用渲染不可用",
        error
      );
      return;
    }

    const quoteWidget = new QuoteBorderWidget();
    const listQuoteRe = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)>\s/;

    const buildDecorations = (view) => {
      const builder = new RangeSetBuilder();
      if (!this.settings.listQuoteEnterEnabled) return builder.finish();
      const doc = view.state.doc;
      for (const range of view.visibleRanges) {
        const fromLine = doc.lineAt(range.from).number;
        const toLine = doc.lineAt(range.to).number;
        for (let lineNumber = fromLine; lineNumber <= toLine; lineNumber++) {
          const line = doc.line(lineNumber);
          const match = listQuoteRe.exec(line.text);
          if (!match) continue;
          const gtPos =
            line.from + match[1].length + match[2].length + match[3].length;
          builder.add(
            gtPos,
            gtPos,
            Decoration.widget({ widget: quoteWidget, side: -1 })
          );
          builder.add(
            gtPos,
            gtPos + 1,
            Decoration.mark({ class: "cm-formatting-quote" })
          );
          if (gtPos + 1 < line.to) {
            builder.add(
              gtPos + 1,
              line.to,
              Decoration.mark({ class: "cm-quote" })
            );
          }
        }
      }
      return builder.finish();
    };

    const listViewPlugin = ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.decorations = buildDecorations(view);
        }
        update(update) {
          this.decorations = buildDecorations(update.view);
        }
      },
      { decorations: (value) => value.decorations }
    );

    this.registerEditorExtension(listViewPlugin);
  }

  screenDots(screens) {
    const count = screens >= 6 ? 4 : screens >= 4 ? 3 : screens >= 2 ? 2 : 1;
    return "▪".repeat(count);
  }

  refreshOutlineLenHint() {
    if (!this.isNoteComposerEnabled() || !this.settings.outlineLenHintEnabled) {
      this.clearOutlineLenHint();
      return;
    }
    let view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        if (leaf.view instanceof MarkdownView) {
          view = leaf.view;
          break;
        }
      }
    }
    if (!view || !view.editor) {
      this.clearOutlineLenHint();
      return;
    }

    let dots = "";
    try {
      const cursorLine = view.editor.getCursor().line;
      const fileCache = view.file
        ? this.app.metadataCache.getFileCache(view.file)
        : null;
      const headings = (fileCache && fileCache.headings) || [];
      let current = null;
      for (const heading of headings) {
        if (heading.position.start.line <= cursorLine) current = heading;
        else break;
      }
      if (!current) {
        this.clearOutlineLenHint();
        return;
      }
      let endLine = view.editor.lineCount();
      for (const heading of headings) {
        if (
          heading.position.start.line > current.position.start.line &&
          heading.level <= current.level
        ) {
          endLine = heading.position.start.line;
          break;
        }
      }
      const sectionLines = Math.max(
        1,
        endLine - current.position.start.line
      );
      const screens = Math.max(
        1,
        Math.round(sectionLines / OUTLINE_SCREEN_LINES)
      );
      dots = this.screenDots(screens);
    } catch (error) {
      console.warn("[valar-style-enhancement] 计算大纲块长失败", error);
      this.clearOutlineLenHint();
      return;
    }

    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const el = leaf.view && leaf.view.containerEl;
      if (!el) continue;
      const active = el.querySelector(".tree-item-self.is-active");
      const olds = el.querySelectorAll(".valar-outline-len");
      for (const node of olds) {
        if (!active || node.parentElement !== active) node.remove();
      }
      if (!active || !dots) continue;
      let span = active.querySelector(".valar-outline-len");
      if (!span) {
        span = document.createElement("span");
        span.className = "valar-outline-len";
        active.appendChild(span);
      }
      if (span.textContent !== dots) span.textContent = dots;
    }
  }

  clearOutlineLenHint() {
    for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
      const el = leaf.view && leaf.view.containerEl;
      if (!el) continue;
      const olds = el.querySelectorAll(".valar-outline-len");
      olds.forEach((node) => node.remove());
    }
  }

  scheduleOutlineLenHint() {
    if (this.outlineLenHintTimer) clearTimeout(this.outlineLenHintTimer);
    this.outlineLenHintTimer = window.setTimeout(() => {
      this.outlineLenHintTimer = null;
      this.refreshOutlineLenHint();
    }, 250);
  }

  async openEditorAtHeading(file, line) {
    try {
      let leaf = this.app.workspace
        .getLeavesOfType("markdown")
        .find(
          (candidate) =>
            candidate.view instanceof MarkdownView &&
            candidate.view.file &&
            candidate.view.file.path === file.path
        );
      if (!leaf) {
        leaf = this.app.workspace.getLeaf("tab");
        await leaf.openFile(file);
      }
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.editor) {
        new Notice("无法打开该标题所在笔记的编辑器。");
        return { editor: null, view: null };
      }
      view.editor.setCursor({ line: Math.max(0, line), ch: 0 });
      return { editor: view.editor, view };
    } catch (error) {
      console.error("[valar-style-enhancement] 打开标题所在笔记失败", error);
      new Notice("打开笔记失败，请手动操作。");
      return { editor: null, view: null };
    }
  }

  async runOutlineHeadingTo(direction, file, heading) {
    if (!this.isNoteComposerEnabled()) return;
    const line =
      heading.position && heading.position.start ? heading.position.start.line : 0;
    const { editor, view } = await this.openEditorAtHeading(file, line);
    if (!editor) return;
    this.runMoveHeadingTo(direction, editor, view);
  }

  async runOutlineHeadingNewFile(file, heading) {
    if (!this.isNoteComposerEnabled()) return;
    const line =
      heading.position && heading.position.start ? heading.position.start.line : 0;
    const { editor, view } = await this.openEditorAtHeading(file, line);
    if (!editor) return;
    this.runSelectionToNewFile(editor, view);
  }

  async performMerge(source, target, direction) {
    try {
      if (source.path === target.path) {
        new Notice("不能把笔记合并到它自己。");
        return;
      }
      if (this.settings.noteComposerConfirmMerge && !this.confirmMerge(source, target)) {
        return;
      }
      const sourceText = await this.app.vault.read(source);
      const targetText = await this.app.vault.read(target);
      await this.rewriteLinksTo(source, target, {
        skip: [source.path, target.path],
      });
      const merged = this.mergeNoteLines(
        this.rewriteLinksInText(targetText, source.basename, target.basename),
        this.rewriteLinksInText(sourceText, source.basename, target.basename),
        direction
      );
      await this.app.vault.modify(target, merged);
      await this.app.vault.delete(source);
      new Notice(
        `已把「${source.basename}」合并到「${target.basename}」${direction === "top" ? "顶部" : "尾部"}。`
      );
    } catch (error) {
      console.error("[valar-style-enhancement] 合并笔记失败", error);
      new Notice("合并失败，详见控制台。");
    }
  }

  confirmMerge(source, target) {
    const message = `确定要把「${source.basename}」合并到「${target.basename}」吗？合并后「${source.basename}」会被删除。`;
    if (typeof window.confirm === "function") return window.confirm(message);
    return true;
  }

  mergeNoteLines(targetText, blockText, direction) {
    const targetLines = targetText.split("\n");
    const blockLines = smNormalizeBlock(blockText.split("\n"));
    const blankCount = this.settings.sectionMoverBlankLines;
    const blanks = smBlankLines(blankCount);
    let lines;
    if (direction === "top") {
      const fmEnd = smFrontmatterEndLine(targetLines);
      const frontmatter = targetLines.slice(0, fmEnd);
      const body = smTrimLeadingBlanks(targetLines.slice(fmEnd));
      lines = [...frontmatter, ...blanks, ...blockLines, ...blanks, ...body];
    } else {
      const body = smTrimTrailingBlanks(targetLines);
      lines = [...body, ...blanks, ...blockLines, ...blanks];
    }
    let text = lines.join("\n");
    if (!text.endsWith("\n")) text += "\n";
    return text;
  }

  async performMoveSelection(editor, sourceFile, target, direction) {
    try {
      const selection = editor.getSelection();
      if (!selection || selection.trim() === "") {
        new Notice("请先选中要移动的文本。");
        return;
      }
      const targetText = await this.app.vault.read(target);
      const merged = this.mergeNoteLines(targetText, selection, direction);
      await this.app.vault.modify(target, merged);
      editor.replaceSelection(this.buildReplacement(sourceFile, target));
      new Notice(
        `已把所选内容移动到「${target.basename}」${direction === "top" ? "顶部" : "尾部"}。`
      );
    } catch (error) {
      console.error("[valar-style-enhancement] 移动所选内容失败", error);
      new Notice("移动所选内容失败，详见控制台。");
    }
  }

  async performMoveHeading(editor, sourceFile, target, direction) {
    try {
      const original = editor.getValue();
      const lines = original.split("\n");
      const section = smFindSection(lines, editor.getCursor().line);
      if (!section) {
        new Notice("光标不在任何标题章节内。");
        return;
      }
      const block = smNormalizeBlock(lines.slice(section.start, section.end));
      if (sourceFile && target.path === sourceFile.path) {
        this.moveHeadingWithinSameNote(editor, original, section, block, direction);
        return;
      }
      const range = this.getSectionEditorRange(lines, section);
      const targetText = await this.app.vault.read(target);
      const merged = this.mergeNoteLines(targetText, block.join("\n"), direction);
      await this.app.vault.modify(target, merged);
      const replacement = this.buildReplacement(sourceFile, target);
      editor.setSelection(range.from, range.to);
      editor.replaceSelection(replacement);
      new Notice(
        `已把「${section.title}」移动到「${target.basename}」${direction === "top" ? "顶部" : "尾部"}。`
      );
    } catch (error) {
      console.error("[valar-style-enhancement] 移动章节失败", error);
      new Notice("移动章节失败，详见控制台。");
    }
  }

  moveHeadingWithinSameNote(editor, original, section, block, direction) {
    const lines = original.split("\n");
    const blanks = smBlankLines(this.settings.sectionMoverBlankLines);
    const before = smTrimTrailingBlanks(lines.slice(0, section.start));
    const after = smTrimLeadingBlanks(lines.slice(section.end));
    const rest = [...before, ...after];
    let newLines;
    let blockStart;
    if (direction === "top") {
      const fmEnd = smFrontmatterEndLine(rest);
      const frontmatter = rest.slice(0, fmEnd);
      const body = smTrimLeadingBlanks(rest.slice(fmEnd));
      newLines = [...frontmatter, ...blanks, ...block, ...blanks, ...body];
      blockStart = frontmatter.length + blanks.length;
    } else {
      const body = smTrimTrailingBlanks(rest);
      newLines = [...body, ...blanks, ...block, ...blanks];
      blockStart = body.length + blanks.length;
    }
    let text = newLines.join("\n");
    if (original.endsWith("\n") && !text.endsWith("\n")) text += "\n";
    editor.setValue(text);
    const cursorLine = Math.min(Math.max(blockStart, 0), newLines.length - 1);
    editor.setCursor({ line: cursorLine, ch: 0 });
    new Notice(
      `已把「${section.title}」移动到本笔记${direction === "top" ? "顶部" : "尾部"}。`
    );
  }

  buildReplacement(sourceFile, target) {
    const mode = this.settings.noteComposerReplacement;
    if (mode === "none") return "";
    if (!sourceFile || !(target instanceof TFile)) return "";
    const link = this.app.fileManager.generateMarkdownLink(target, sourceFile.path);
    return mode === "embed" ? `!${link}` : link;
  }

  getSectionEditorRange(lines, section) {
    let endLine = section.end - 1;
    while (endLine > section.start && lines[endLine].trim() === "") endLine -= 1;
    return {
      from: { line: section.start, ch: 0 },
      to: { line: endLine, ch: (lines[endLine] || "").length },
    };
  }

  async rewriteLinksTo(source, target, options = {}) {
    const skip = new Set(options.skip || []);
    const backlinks = this.app.metadataCache.getBacklinksForFile(source);
    if (!backlinks) return;
    for (const path of Object.keys(backlinks)) {
      if (skip.has(path)) continue;
      const refs = backlinks[path] || [];
      if (refs.length === 0) continue;
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      let content = await this.app.vault.read(file);
      const sorted = refs.slice().sort(
        (a, b) =>
          (b.position && b.position.start ? b.position.start.offset : 0) -
          (a.position && a.position.start ? a.position.start.offset : 0)
      );
      for (const ref of sorted) {
        if (typeof ref.original !== "string") continue;
        const rewritten = this.rewriteLinkText(ref.original, source.basename, target.basename);
        if (rewritten === ref.original) continue;
        const offset = ref.position && ref.position.start ? ref.position.start.offset : null;
        if (
          typeof offset === "number" &&
          offset >= 0 &&
          offset + ref.original.length <= content.length
        ) {
          content =
            content.slice(0, offset) + rewritten + content.slice(offset + ref.original.length);
        }
      }
      await this.app.vault.modify(file, content);
    }
  }

  rewriteLinkText(original, sourceName, targetName) {
    const match = /^(!?)\[\[([^\]]+)\]\]$/.exec(original);
    if (!match) return original;
    const inner = match[2];
    if (!inner.startsWith(sourceName)) return original;
    const rest = inner.slice(sourceName.length);
    if (rest !== "" && rest[0] !== "|" && rest[0] !== "#") return original;
    return `${match[1]}[[${targetName}${rest}]]`;
  }

  rewriteLinksInText(text, sourceName, targetName) {
    return text.replace(/!?\[\[[^\]]+\]\]/g, (link) =>
      this.rewriteLinkText(link, sourceName, targetName)
    );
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

  formatQuote(editor) {
    if (!this.settings.quoteFormatEnabled) {
      new Notice("引用格式整理未启用，请到设置里打开「K 引用格式整理」。");
      return;
    }
    try {
      const selection = editor.getSelection();
      const text = selection || editor.getValue();
      const allQuoted = smIsAllQuoted(text);
      const result = allQuoted ? smMergeQuote(text) : smSmartQuote(text);
      if (selection) {
        editor.replaceSelection(result);
      } else {
        const endsWithNewline = text.endsWith("\n");
        let out = result;
        if (endsWithNewline && !out.endsWith("\n")) out += "\n";
        editor.setValue(out);
      }
    } catch (error) {
      console.error("[valar-style-enhancement] 引用格式整理失败", error);
      new Notice("引用格式整理失败，请手动处理。");
    }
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
    this.applyNavTail();
  }

  refreshPhenology() {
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
      if (!parentPath || parentPath === "/" || parentPath.includes("/")) continue;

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
        // Growth = “诞生”：基于文件创建时间(ctime)。
        // 同一磁盘内移动文件是重命名，不改变创建时间，因此移动不算 growth。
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
    this.applyingNavTail = true;
    try {
      const childCountEnabled = this.settings.childCountEnabled;
      const phenologyEnabled = this.settings.phenologyEnabled;
      const childCounts = this.childCountMap || new Map();
      const phenology = this.phenologyMap || new Map();

      for (const explorer of this.getWrapExplorerEls()) {
        for (const title of explorer.querySelectorAll(
          ".nav-folder-title[data-path]"
        )) {
          const folderPath = title.getAttribute("data-path");
          const isTopLevel = !folderPath.includes("/");
          const phenologyShown = phenologyEnabled && isTopLevel;
          let tail = title.querySelector(":scope > .valar-nav-tail");

          if (!childCountEnabled && !phenologyShown) {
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
          if (phenologyShown) {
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
    } finally {
      this.applyingNavTail = false;
    }
  }

  scheduleFolderMetricsRefresh(changedPath) {
    this.folderMetricsNeedJd =
      this.folderMetricsNeedJd ||
      !changedPath ||
      changedPath.split("/").length <= 2;
    if (this.folderMetricsTimer) clearTimeout(this.folderMetricsTimer);
    this.folderMetricsTimer = window.setTimeout(() => {
      this.folderMetricsTimer = null;
      const needJd = this.folderMetricsNeedJd;
      this.folderMetricsNeedJd = false;
      this.refreshDerivedStateStyle();
      this.refreshNavTailMetrics();
      if (needJd) this.refreshJdCheck();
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
    if (el.textContent !== css) el.textContent = css;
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
        declarations.push(
          "background-image: linear-gradient(to right, transparent 80%, rgba(255, 120, 110, 0.15) 80%);"
        );
      } else if (count >= warnStart && count <= warnEnd) {
        declarations.push(
          "background-image: linear-gradient(to right, transparent 80%, rgba(255, 180, 40, 0.15) 80%);"
        );
      }
      rules.push(`${selector} { ${declarations.join(" ")} }`);
    }
    return rules.join("\n");
  }

  // ===== JD 编号检查 =====
  getJdCheckItems() {
    const onlyNumberedRegions = this.settings.jdCheckOnlyNumberedRegions;
    const result = [];

    for (const item of this.app.vault.getAllLoadedFiles()) {
      if (!(item instanceof TFile)) continue;
      if (!item.path || item.path === "/") continue;
      const parts = item.path.split("/");
      if (parts.some((segment) => segment.startsWith("."))) continue;

      if (parts.length === 1) {
        // 根目录下的文件。
        result.push(item);
        continue;
      }

      if (parts.length === 2) {
        // 根目录下一层的文件。
        if (onlyNumberedRegions && !/^\d{2}/.test(parts[0])) continue;
        result.push(item);
      }

      // 更深层：类别层，不检查。
    }
    return result;
  }

  refreshJdCheck() {
    if (!this.settings.jdCheckEnabled) {
      this.upsertStyle(JD_CHECK_STYLE_ID, "");
      return;
    }

    const illegal = new Set();
    for (const item of this.getJdCheckItems()) {
      if (!jdCheckFileName(item.name, item.parent)) {
        illegal.add(item.path);
      }
    }
    this.upsertStyle(JD_CHECK_STYLE_ID, this.buildJdCheckStyle(illegal));
  }

  buildJdCheckStyle(illegal) {
    const rules = [];
    for (const path of illegal) {
      const selector = `.nav-file-title[data-path="${CSS.escape(path)}"] .nav-file-title-content`;
      rules.push(
        `${selector} { text-decoration-line: underline; text-decoration-style: dashed; text-decoration-color: rgba(230, 126, 34, 0.55); text-decoration-thickness: 2px; text-underline-offset: 3px; }`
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

  addSectionHeading(text, tags) {
    const row = this.containerEl.createEl("div", { cls: "valar-section-heading" });
    row.createEl("h3", { text });
    for (const tag of tags || []) {
      row.createEl("span", { cls: "valar-section-tag", text: tag });
    }
  }

  display() {
    const { containerEl } = this;
    const plugin = this.plugin;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Valar的样式增强" });

    this.addSectionHeading("后台刷新器", ["全局兜底"]);

    new Setting(containerEl)
      .setName("全局刷新间隔")
      .setDesc("一个供各功能共用的慢刷新器：到点重算文件夹物候热度，并全量复查 JD 编号，作为事件刷新的兜底（比如外部改动没被文件事件捕获时）。范围 5~30 分钟，默认 5 分钟。")
      .addSlider((slider) =>
        slider
          .setLimits(5, 30, 1)
          .setValue(plugin.settings.globalRefreshMinutes)
          .setDynamicTooltip()
          .onChange(async (value) => {
            plugin.settings.globalRefreshMinutes = Math.min(
              30,
              Math.max(5, Math.round(value))
            );
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔A〕统计增强", ["状态栏文字"]);

    const statsEnabled = plugin.settings.statisticsEnabled;
    const statsSubDisabled = !statsEnabled;

    new Setting(containerEl)
      .setName("启用统计增强")
      .setDesc("总开关。开启后在右下角状态栏显示当前笔记的字数、字符数和 1~5 级标题数；点击字数部分可在「精确字数 / 千字」间切换，点击「入链」部分打开反向链接面板。关闭后不再显示这些统计，下面的选项会变淡停用。")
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
      .setDesc("在状态栏额外显示当前笔记的 1~5 级标题数量（形如 2/3/1）。关闭后不扫描标题。")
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

    const backlinksSegmentSetting = new Setting(containerEl)
      .setName("状态栏入链按钮")
      .setDesc("在状态栏统计文字后显示「入链 n」（n 为指向当前笔记的反向链接数），点击打开反向链接面板；不影响字数显示。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.statusBarBacklinksEnabled)
          .setDisabled(statsSubDisabled)
          .onChange(async (value) => {
            plugin.settings.statusBarBacklinksEnabled = value;
            await plugin.saveSettings();
          })
      );
    backlinksSegmentSetting.settingEl.classList.toggle("valar-setting-faded", statsSubDisabled);

    const displayModeSetting = new Setting(containerEl)
      .setName("显示方式")
      .setDesc("选择状态栏数字格式：精确字数，或「千字」估算（如 1.2千）。也可直接点击状态栏切换。")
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
      .setDesc("统计刷新间隔（1~3600 秒）。编辑时只做标记、不立即重算，到间隔后才更新，大文件更流畅。改完点「应用」。")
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

    const underlineSetting = new Setting(containerEl)
      .setName("超限红色下划线")
      .setDesc("开启后，满足任一条件时给状态栏统计文字加红色下划线：词数超过 8 万、字符数超过 12 万，或标题总数超过 70。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.statusUnderlineEnabled)
          .setDisabled(statsSubDisabled)
          .onChange(async (value) => {
            plugin.settings.statusUnderlineEnabled = value;
            await plugin.saveSettings();
          })
      );
    underlineSetting.settingEl.classList.toggle("valar-setting-faded", statsSubDisabled);

    new Setting(containerEl)
      .setName("标题栏模式切换按钮")
      .setDesc("在编辑区标题栏（大纲、笔记属性按钮同一行）显示模式切换按钮，点击在「阅读 / 实时预览」间切换，替代状态栏里的核心模式按钮。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.modeSwitcherEnabled)
          .onChange(async (value) => {
            plugin.settings.modeSwitcherEnabled = value;
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔B〕文件目录换行增强", ["名称换行"]);

    const wrapEnabled = plugin.settings.fileExplorerWrap;
    const wrapSubDisabled = !wrapEnabled;

    new Setting(containerEl)
      .setName("启用文件目录换行增强")
      .setDesc("总开关。开启后，文件列表里的长文件名/文件夹名会换行显示完整内容，不再被省略号截断；关闭则恢复单行省略。")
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
      .setDesc("文件名超过这个字符数才允许换行，不超过则保持单行。数值越大越少换行。改完点「应用」。")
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
      .setDesc("开启后，重命名文件/文件夹时输入框也能多行显示，方便看清完整长名称。")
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

    this.addSectionHeading("〔C〕文件夹工作区", ["无渲染"]);

    new Setting(containerEl)
      .setName("启用文件夹工作区")
      .setDesc("总开关。开启后，用命令面板执行「刷新并保存布局」：以当前打开的笔记为准，删除主区里不属于当前项目文件夹的标签页（保留根目录自由文件），再把清理后的布局保存为同名工作区。建议在「设置 → 快捷键」里绑定。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.folderWorkspacesEnabled)
          .onChange(async (value) => {
            plugin.settings.folderWorkspacesEnabled = value;
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔D〕标题区块+大纲页面增强", ["无渲染"]);

    const sectionMoverEnabled = plugin.settings.sectionMoverEnabled;
    const sectionSubDisabled = !sectionMoverEnabled;

    new Setting(containerEl)
      .setName("启用标题区块+大纲页面增强")
      .setDesc("总开关。开启后接管官方「笔记重组」，提供七个命令：笔记合并到顶部/尾部、所选内容移动到顶部/尾部、所选内容新建文件、当前章节移动到顶部/尾部。用法：文件列表右键 .md 文件可合并；编辑区选中文字右键可移动或新建文件；大纲页面右键标题可移动当前章节，或直接新建文件（自动截取该标题及其下属内容，文件名取标题并去掉 # 和空格）。新建文件存到当前笔记同级目录并留下链接，原处按「空行距离」留空，新文件首尾也各插入对应数量的空行；「当前章节移动到顶部/尾部」允许选择本笔记自身。关闭后不再拦截官方入口（官方命令需重启 Obsidian 后恢复）。")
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
      .setName("空行距离")
      .setDesc("移动内容到目标笔记顶部/尾部时，移动内容与前后内容各保留几个空行；新建文件时首尾也各插入该数量的空行（例如 3 表示上下各空 3 行）。范围 0~6，默认 3。")
      .addSlider((slider) =>
        slider
          .setLimits(0, 6, 1)
          .setValue(plugin.settings.sectionMoverBlankLines)
          .setDynamicTooltip()
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.sectionMoverBlankLines = smClampBlankLines(value);
            await plugin.saveSettings();
          })
      );
    blankLinesSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    const replacementSetting = new Setting(containerEl)
      .setName("替代原文的方式")
      .setDesc("移动后，原位置留什么：链接到目标笔记 / 嵌入目标笔记 / 什么都不留。移动后该链接会被选中，按方向键取消选中，按回车可直接删掉它。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("link", "链接到目标笔记")
          .addOption("embed", "嵌入目标笔记")
          .addOption("none", "无")
          .setValue(plugin.settings.noteComposerReplacement)
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.noteComposerReplacement = value;
            await plugin.saveSettings();
          })
      );
    replacementSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    const confirmMergeSetting = new Setting(containerEl)
      .setName("合并前确认")
      .setDesc("合并会把源笔记删除并并进目标笔记。开启后每次合并前弹确认；关闭则直接执行（误合并可用「文件恢复」找回）。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.noteComposerConfirmMerge)
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.noteComposerConfirmMerge = value;
            await plugin.saveSettings();
          })
      );
    confirmMergeSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    const hideOfficialSetting = new Setting(containerEl)
      .setName("隐藏官方「笔记重组」")
      .setDesc("开启后自动隐藏官方「笔记重组」的命令和右键菜单，避免与本插件重复。两者互斥、互不依赖；如需恢复官方入口，关闭本开关后重启 Obsidian。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.noteComposerHideOfficial)
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.noteComposerHideOfficial = value;
            await plugin.saveSettings();
          })
      );
    hideOfficialSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    new Setting(containerEl)
      .setName("大纲块长提示")
      .setDesc("在大纲页面里，给当前聚焦标题块末尾加白色小点，表示该章节大约占几屏：1 屏内 ▪；2~3 屏 ▪▪；4~5 屏 ▪▪▪；6 屏以上 ▪▪▪▪。屏数 = 本标题下行数 ÷ 40（静态估算，不做动态测量）。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.outlineLenHintEnabled)
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.outlineLenHintEnabled = value;
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔E〕派生状态+文件列表增强", ["整块颜色", "底部标签"]);

    const folderMetricsEnabled = plugin.settings.folderMetricsEnabled;
    const folderSubDisabled = !folderMetricsEnabled;

    new Setting(containerEl)
      .setName("启用派生状态")
      .setDesc("总开关。开启后给文件夹加轻微凹凸，并按该文件夹「单层文件数量」上提示色。数量统计随文件新建/改名/删除事件即时刷新。")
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
      .setDesc("文件夹里单层文件数超过 N 时，提示色变为橙黄色。输入后自动应用。")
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
      .setDesc("单层文件数超过 M 时变为淡红色；N+1 到 M 之间保持橙黄色。M 会自动保持大于 N。输入后自动应用。")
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
      .setDesc("在每个文件夹名右侧显示它「下一层」的直接子项数量（文件 + 文件夹，只算一层，不递归）。关闭则不再显示数字。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.childCountEnabled)
          .onChange(async (value) => {
            plugin.settings.childCountEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    this.addSectionHeading("〔F〕局部分享", ["无渲染"]);

    new Setting(containerEl)
      .setName("启用局部分享")
      .setDesc("总开关。开启后：编辑区空白处右键 →「复制本页大纲」；光标在表格里右键 →「复制表格为图片」。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.shareEnabled)
          .onChange(async (value) => {
            plugin.settings.shareEnabled = value;
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔G〕JD编号检查", ["整块虚线"]);

    const jdEnabled = plugin.settings.jdCheckEnabled;
    const jdSubDisabled = !jdEnabled;

    new Setting(containerEl)
      .setName("启用 JD 编号检查")
      .setDesc("总开关。只检查根目录及根目录下一层的文件名：必须以两位编号开头，且与所在顶层文件夹的两位编号一致（根目录文件只需两位编号开头）。合法格式：`XX@@NN_名称`（NN 为 00~99，后可跟一位大写字母，如 `41A`）或 `XX_名称`。不合规时文件名下出现橙色虚线下划线；纯提示，不改名、不改内容。文件新建/改名/删除会即时复查，全局刷新器每 5~30 分钟再做一次全量兜底。")
      .addToggle((toggle) =>
        toggle
          .setValue(jdEnabled)
          .onChange(async (value) => {
            plugin.settings.jdCheckEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    const jdRegionOnlySetting = new Setting(containerEl)
      .setName("仅检查数字区")
      .setDesc("开启后，根目录下一层只检查「以两位数字开头」的顶层文件夹里的文件；关闭则检查所有顶层文件夹里的文件。隐藏目录始终跳过；根目录下的文件始终检查。")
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

    this.addSectionHeading("〔H〕文件夹物候", ["底部竖条"]);

    const phenologyEnabled = plugin.settings.phenologyEnabled;
    const phenologySubDisabled = !phenologyEnabled;

    new Setting(containerEl)
      .setName("启用文件夹物候")
      .setDesc("总开关。只对根目录下的文件夹生效：文件夹尾部显示一条竖条，整条颜色表示「近期编辑热度」（越绿越热）；Growth 为真时竖条中央叠加一条深色分割线。只统计单层直接文件，不改文件。热度由全局刷新器每 5~30 分钟重算一次（默认 5 分钟），竖条本身随文件列表事件即时更新。")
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
      .setDesc("正整数，默认 30。文件夹里只要有任一直接文件的创建时间（ctime）距今不足 N 天，Growth 即为真（竖条出现分割线）。注意：同盘移动文件不改变创建时间，所以移动不算 growth。改完点「应用」。")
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
      .setDesc("正整数，默认 30。按每个直接文件「最后修改距今 d 天」计分：d<N/2 记 3，N/2≤d<N 记 1，d≥N 记 0（N/2 向下取整）；再除以文件数归一化，映射成 5 档绿色。改完点「应用」。")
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

    this.addSectionHeading("〔I〕标签页统一", ["标签页", "自动排序"]);

    const tabUnificationEnabled = plugin.settings.tabUnificationEnabled;
    const tabSubDisabled = !tabUnificationEnabled;

    new Setting(containerEl)
      .setName("启用标签页统一")
      .setDesc("总开关。开启后接管文件列表、搜索页、反链/出链等面板的文件条目，以及笔记内 [[链接]] 和 markdown 内部链接的左键/中键点击（按下方 A/B 状态决定习惯），并把标签页统一为固定宽度、可多行排列，支持按 JD 编号自动排序（见下方开关）。")
      .addToggle((toggle) =>
        toggle
          .setValue(tabUnificationEnabled)
          .onChange(async (value) => {
            plugin.settings.tabUnificationEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    const autoSortDisabled = tabSubDisabled || !plugin.settings.jdCheckEnabled;
    const autoSortSetting = new Setting(containerEl)
      .setName("JD 标签页自动排序")
      .setDesc("依赖「G JD编号检查」。开启后，标签页名通过 JD 检查的（XX@@NN_名称 / XX_名称，编号与所在顶层文件夹一致）按名称自动排到前部，未通过的按原顺序排在后部；通过检查的标签页文字呈略暖的白色，与普通白色略有区别。新打开的标签页会自动参与排序，插件启动时还会对已有标签页做一次补排序扫描。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.tabAutoSortEnabled)
          .setDisabled(autoSortDisabled)
          .onChange(async (value) => {
            plugin.settings.tabAutoSortEnabled = value;
            await plugin.saveSettings();
          })
      );
    autoSortSetting.settingEl.classList.toggle("valar-setting-faded", autoSortDisabled);

    const modeSetting = new Setting(containerEl)
      .setName("打开习惯（A/B）")
      .setDesc("A：左键 = 进入已有/复用当前标签页，中键 = 新建标签页；B 反过来：左键 = 新建，中键 = 复用。点击右侧按钮在 A/B 间切换。Obsidian 默认是方案 A。")
      .addButton((button) =>
        button
          .setButtonText(`当前 ${plugin.settings.tabUnificationMode} · 点击切换`)
          .setDisabled(tabSubDisabled)
          .onClick(async () => {
            plugin.settings.tabUnificationMode =
              plugin.settings.tabUnificationMode === "A" ? "B" : "A";
            await plugin.saveSettings();
            this.display();
          })
      );
    modeSetting.settingEl.classList.toggle("valar-setting-faded", tabSubDisabled);

    const maxRowsSetting = new Setting(containerEl)
      .setName("最大行数")
      .setDesc("标签页栏最多排几行（1~3，默认 1）。容量自动按「单行能放几个 × 行数」计算，不单独设数量上限。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("1", "1 行")
          .addOption("2", "2 行")
          .addOption("3", "3 行")
          .setValue(String(plugin.settings.tabUnificationMaxRows))
          .setDisabled(tabSubDisabled)
          .onChange(async (value) => {
            plugin.settings.tabUnificationMaxRows = Number(value);
            await plugin.saveSettings();
          })
      );
    maxRowsSetting.settingEl.classList.toggle("valar-setting-faded", tabSubDisabled);

    const tabWidthSetting = new Setting(containerEl)
      .setName("标签宽度（双字符宽）")
      .setDesc("每个标签的固定宽度 = 该数值 ×「两个全角字符」的宽度。范围 4~20，默认 6；会随你的字体大小自动缩放。容量 = 可用宽度 ÷ 标签宽度（向下取整）再乘最大行数。")
      .addSlider((slider) =>
        slider
          .setLimits(4, 20, 1)
          .setValue(plugin.settings.tabUnificationTabUnits)
          .setDynamicTooltip()
          .setDisabled(tabSubDisabled)
          .onChange(async (value) => {
            plugin.settings.tabUnificationTabUnits = Math.min(20, Math.max(4, Math.round(value)));
            await plugin.saveSettings();
          })
      );
    tabWidthSetting.settingEl.classList.toggle("valar-setting-faded", tabSubDisabled);

    this.addSectionHeading("〔J〕按钮样式调整", ["窗口按钮", "右上角空间"]);

    new Setting(containerEl)
      .setName("启用按钮样式调整")
      .setDesc("总开关。把右上角窗口按钮改成「细条（最小化）+ 方形斜切（左上放大 / 右下关闭）」形态，并强化浮雕；去掉按钮的悬浮气泡；最小化换成带横线的向下箭头。仅 Windows 生效。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.buttonStyleEnabled)
          .onChange(async (value) => {
            plugin.settings.buttonStyleEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    this.addSectionHeading("〔K〕引用格式整理", ["引用符号"]);

    new Setting(containerEl)
      .setName("启用引用格式整理")
      .setDesc("命令「引用整理」会自动判断：未全部引用时，整理成单行并补上 >；已全部引用时，合并成一行 >，但保留结尾的空引用行。空行忽略，未选中时处理整篇文档。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.quoteFormatEnabled)
          .onChange(async (value) => {
            plugin.settings.quoteFormatEnabled = value;
            await plugin.saveSettings();
          })
      );

    this.addSectionHeading("〔L〕列表与引用增强", ["黏连引用"]);

    new Setting(containerEl)
      .setName("列表与引用交替编辑增强")
      .setDesc("总开关。把「- > 内容」「1. > 内容」这类黏连写法识别为带单行引用样式的列表项：编辑视图里补出引用左边框，> 淡化为格式符、内容按引用色渲染（文档本身不改写）。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.listQuoteEnterEnabled)
          .onChange(async (value) => {
            plugin.settings.listQuoteEnterEnabled = value;
            await plugin.saveSettings();
          })
      );
  }
}
