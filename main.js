/**
 * Valar的样式增强（valar-style-enhancement）
 * 一个 Obsidian 插件，把十几个界面/编辑增强集中在一起。
 * 文件分工：main.js（逻辑 + 设置页）、styles.css（静态样式 + 部分功能样式）、data.json（设置持久化）。
 *
 * ─────────────────────────────────────────────
 * 功能目录 A~L（最后整理 2027-01-02）
 * 规则：每次改动任何一个子功能（增删、改行为、改设置项）后，必须同步更新本目录，
 *       并把上面日期改成改动当天，方便下次阅读检查时对照。
 * ─────────────────────────────────────────────
 *
 * 【公共机制】（不属于任何子功能）
 * - onload：预热全库文件状态；注册各功能的事件；卸载时清理定时器、MutationObserver 与动态样式。
 * - upsertStyle(id, css)：统一注入/更新动态 <style> 的入口，每个动态样式有固定 id（如 *_STYLE_ID）。
 * - saveSettings()：规范化设置并统一触发各功能刷新。改动设置后必须在这里补上对应功能的刷新调用。
 * - isDirty 标记：编辑时置脏，refresh() 只在脏时重算字数，大文件不卡顿。
 * - 两个定时器：字数快刷（refreshSeconds，秒级）＋全局慢刷（globalRefreshMinutes，物候热度 + JD 编号兜底）。
 *
 * 〔A〕统计增强（状态栏文字）
 *   功能：右下角状态栏显示当前笔记「x词 · x字符 · 标题 a/b/c」，点字数可在精确/千字间切换；
 *         「入链 n」点击打开反向链接面板（同时隐藏官方入链项）；超限时统计文字加红色下划线；
 *         标题栏加「阅读/实时预览」切换按钮。
 *   实现：countText / countHeadings / formatCount（纯函数）；refresh → updateStatusUnderline / updateLinksSegment；
 *         ensureModeSwitcherButton / toggleViewMode。
 *   样式：styles.css 中 .status-bar-item.valar-style-enhancement、.valar-status-warn、.plugin-backlink 隐藏。
 *   设置键：statisticsEnabled、displayMode、headingStats、refreshSeconds、
 *           statusBarBacklinksEnabled、statusUnderlineEnabled、modeSwitcherEnabled。
 *
 * 〔B〕文件目录换行增强
 *   功能：文件列表里超过 N 字符的长文件名/文件夹名换行显示完整，不再省略；重命名输入框也能多行显示。
 *   实现：applyWrapStyle（注入 WRAP_STYLE_ID）+ refreshWrap（逐项打 .valar-nav-wrap 类）
 *         + updateWrapBodyClass（重命名换行的 body 类）+ MutationObserver 监听列表变化。
 *   设置键：fileExplorerWrap、wrapMinChars、wrapOnEdit。
 *
 * 〔C〕正文样式增强（总开关 = eraseStubbornRenderStyleEnabled）
 *   功能（1）「擦除：顽固渲染样式」命令（命令面板 + 正文右键，仅在有选中文字时可用/显示）：
 *         把选中文本里的所有星号 * 与下划线 _ 删掉，其它字符一律不动。
 *         字符级擦除、不识别成对：不对称/单边标记（如 *半边、半边*、_半截）同样删除，
 *         不像官方「清除格式」那样按对称配对识别、容易漏掉单边残留。
 *         官方「清除格式」（editor:clear-formatting）不递归、常残留符号，还会误伤
 *         - 无序列表等有用样式；本命令只针对 * / _ 做彻底清理，正好覆盖官方残留。
 *         （2）代码块严格围栏（分段控制器 codeFenceMode）：strict（默认）只在起止围栏
 *         完整闭合时识别代码块，未闭合的起始围栏按普通文本处理、不吞掉后续内容、不做
 *         提前的语言识别/语法高亮，也不注册/占用任何代码语言标识符；loose 保持原生行为。
 *         阅读视图：registerMarkdownPostProcessor 扫描原文，把未闭合围栏吞掉的代码块
 *         整体替换为「围栏行按普通文本 + 后续内容正常渲染」；实时预览：strictFenceViewPlugin
 *         给未闭合区域行加 valar-fence-unclosed，CSS 用 !important 还原普通文本外观。
 *   实现：eraseStubbornRenderStyles（listSelections + getRange 逐选区清洗，
 *         anchor/head 规范化后把 changes 合并进一次 editor.transaction，Ctrl+Z 一步撤销）→
 *         命令 id "erase-stubborn-render-style" + editor-menu 菜单项（section erase-stubborn）；
 *         findUnclosedFence（CommonMark 线扫描）+ escapeHtmlText + strictCodeFencePostProcessor
 *         + refreshStrictFenceViews + syncStrictFenceRuntime（strictFenceRuntime 模块级开关）。
 *   样式：styles.css 中 .valar-segmented*（分段控制器）、.valar-fence-unclosed（实时预览还原）。
 *   设置键：eraseStubbornRenderStyleEnabled、codeFenceMode（"strict" | "loose"，默认 strict）。
 *
 * 〔D〕标题区块+大纲页面增强（总开关 = sectionMoverEnabled，替代官方「笔记重组」）
 *   功能：七个命令，入口覆盖命令面板、编辑区右键、文件列表右键、大纲页面右键：
 *         笔记合并到顶部/尾部（改写全库链接并删除源笔记）、
 *         所选内容移动到顶部/尾部/新建文件、当前章节移动到顶部/尾部；
 *         只有「新建文件」在原处留下链接，两种移动命令原处直接留空；
 *         「移动到顶部」的落点统一取目标文档「第一个级别不高于挪入块首标题的标题」之前，
 *         无符合条件的标题则仍在最顶；外部挪入与本笔记内移动都生效，
 *         既避免把开头的引用块/正文卷进挪动标题的章节，也不会吞掉更低级的标题；
 *         大纲页右键还有：给标题加/去 ❓ 临时标记、删除本标题（走编辑器事务，Ctrl+Z 可撤销）；
 *         复制标题=文本：整页大纲（整页标题提取为有深度的无序列表）、
 *         复制正文=文本：所在标题+下级（该标题章节的原文，含子标题与正文）、
 *         复制正文=图片：所在标题+下级（继承当前主题配色与字体，宽度默认 380 可调，
 *         超宽表格挤窄并折行、不裁边；高度受限，生成结果最大 10MB）；
 *         「复制文件地址=文本」同在大纲右键的复制组，但归 F（见 F 条目）；
 *         大纲中的折叠块条目另有专属右键菜单（复制正文=文本：折叠块、复制文件地址、
 *         展开：折叠块/折叠：折叠块），折叠块本身归 K（见 K 条目）；
 *         大纲页视觉：标题按 1~6 级着色、当前聚焦标题高亮 + 左侧白条、子树缩进线 accent 色；
 *         「大纲块长提示」在聚焦标题行加小方块圆点估算屏数：封顶 4 个，
 *         按「每行最多 2 个」折成两行骰子式排布（3 个 = 上 2 下 1），
 *         点间 2px 松弛间距、点 4px，
 *         整体贴到面板内容区右缘并避开滚动条（按条目与滚动容器实测坐标算负偏移，
 *         滚动时 rAF 重贴；CSS + 创建时内联样式双保险）。
 *   实现：sm* 文本工具（smFindSection / smComputeCodeMask 等）+ NotePickerModal；
 *         performMerge / performMoveSelection / performMoveHeading /
 *         performSelectionToNewFile / performHeadingToNewFile / moveHeadingWithinSameNote；
 *         mergeNoteLines / moveHeadingWithinSameNote：顶部落点 = frontmatter 之后、
 *         第一个级别 ≤ 挪入块首标题级别的标题之前（smFirstHeadingLevel 取块级别，代码块假标题不计数）；
 *         smSeparatorBlanks：插入块前后按「空行距离」留空，若相邻行是引用/列表/未闭合代码块，
 *         该侧强制至少 1 个空行（防住空行距离为 0 时内容被吸进引用块）；
 *         smFrontmatterEndLine：识别 frontmatter 时允许前面有前导空行；
 *         rewriteLinksTo / rewriteLinkText（合并时改写指向源笔记的链接）；
 *         refreshOutlineViews：移动/合并完成后 150ms 补一次大纲刷新（reload + 着色/圆点），
 *         之后交给 Obsidian 自然刷新，不做高频重复刷新；
 *         行数圆点（块长提示）只在切换大纲聚焦、移动/合并命令后重算，
 *         不随字数定时刷新重绘，避免大文件周期性卡顿；
 *         大纲页点条目跳转时再补一次兜底刷新（捕获阶段点击委托，只在大纲条目上触发，
 *         自然刷新保持原来的慢节奏）；
 *         onOutlineContextMenu + stampOutlineHeadingLevels（data-heading-level）+
 *         refreshOutlineLenHint / applyOutlineLenHint（.valar-outline-len）；
 *         runOutlineHeadingDelete / runDeleteHeading（大纲右键删除整节，setSelection+replaceSelection 实现可撤销）；
 *         copyPageOutlineForFile / copyHeadingContent / copyHeadingImage（大纲右键三种复制）；
 *         readImageTheme / renderMarkdownBlockImage：读取当前主题变量，按渲染结果绘制图片
 *         （标题分级、引用块、列表符号、行内粗体/斜体/代码/链接、代码块背景；
 *         宽度按设置、表格按比例挤窄 + 单元格折行；超高返回 null）；
 *         updateOutlineEnhanceClass 给 body 加 .valar-outline-enhance。
 *   样式：styles.css 中「D：大纲页面增强」区块；大纲一级标题用标题紫的增强色（暗色提亮 / 亮色加深）。
 *   设置键：sectionMoverEnabled、sectionMoverBlankLines、noteComposerConfirmMerge、
 *           noteComposerHideOfficial、outlineLenHintEnabled、outlineScreenLines。
 *
 * 〔E〕派生状态+文件列表增强
 *   功能：顶层文件夹行加轻微凹凸；单层文件数超过 N 行右侧变橙、超过 M 变红（提示色带）；
 *         每个顶层文件夹名右侧显示它的直接文件数量。
 *   实现：computeFolderFileCounts 只统计根目录第一层文件夹的直接文件（不含文件夹、不递归）+
 *         buildFolderMetricsStyle（动态 CSS，FOLDER_METRICS_STYLE_ID）；
 *         refreshNavTailMetrics + applyNavTail（.valar-child-count 尾部数字，仅顶层显示）。
 *   样式：styles.css 中 --valar-folder-emboss、.valar-nav-tail、.valar-child-count。
 *   设置键：folderMetricsEnabled、folderMetricsN、folderMetricsM、childCountEnabled。
 *
 * 〔F〕局部分享（依赖 D：D 关闭时本功能整体停用，设置面板里 F 的开关会变淡）
 *   功能：光标在表格内右键「复制表格为图片」；
 *         大纲右键复制组里「复制文件地址=文本」（自 C 迁入）：把该标题所在文件的地址
 *         （顶层文件夹名.笔记名，根目录文件只有笔记名）复制到剪贴板，方便在别处引用定位；
 *         大纲页面的其它复制命令归 D 的大纲右键菜单。
 *   实现：copyTableAsImage → renderTableCanvas（canvas 画表）→ copyCanvasToClipboard；
 *         copyFileAddress：拼文件地址（顶层文件夹名.笔记名）并写剪贴板；
 *         copyHeadingImage：正文转图片，继承当前主题、宽度可调、10MB 上限。
 *   设置键：shareEnabled、copyImageWidth（正文图片宽度，默认 380 手机宽度）。
 *
 * 〔G〕JD编号检查
 *   功能：检查根目录及根目录下一层文件名的 JD 编号（XX@@NN_名称 / XX_名称，且与顶层文件夹两位编号一致），
 *         不合规的文件名下出现橙色虚线下划线；纯提示，不改名不改内容。
 *   实现：jdCheckFileName / jdFolderPrefix（规则）；getJdCheckItems（检查范围）→ buildJdCheckStyle（动态 CSS，JD_CHECK_STYLE_ID）。
 *   设置键：jdCheckEnabled、jdCheckOnlyNumberedRegions。
 *
 * 〔H〕文件夹物候
 *   功能：根目录下每个文件夹尾部显示一条竖条：颜色 = 近期编辑热度（5 档绿）；
 *         Growth（窗口内有新创建文件）时竖条中央叠加深色分割线。
 *   实现：computePhenology（按 ctime/mtime 计分）→ applyNavTail（.valar-phenology-bar，data-level / data-growth）。
 *   样式：styles.css 中 .valar-phenology-bar 系列。
 *   设置键：phenologyEnabled、phenologyGrowthN、phenologyHeatN。
 *
 * 〔I〕标签页统一
 *   功能：接管文件列表/搜索/反链面板条目与 [[链接]] 的左键/中键点击（A/B 打开习惯）；
 *         标签页固定宽度、可多行排列；JD 编号通过的文件自动排前部且文字呈暖白；
 *         容量满时禁用新建标签按钮；
 *         标签页去重：要打开的文件已经有标签页时，直接聚焦原有标签页而不是新开。
 *   实现：handleTabUnificationClick → openTabByMode → focusExistingTab（去重只在打开动作
 *         入口检查一次，全库遍历打开中的标签页，无任何定时刷新）→ openFileNew / openFileReuse
 *         （容量 = 最大行数 × 每行可放个数）；
 *         buildTabUnificationStyle（动态 CSS，TAB_UNIFICATION_STYLE_ID）+ markRowLastTabs（行末标签伸展填满）；
 *         applyTabAutoSort / reorderTabGroup（JD 排序，需 G 同步开启）；updateTabBarState。
 *   样式：styles.css 中 .valar-tab-sorted 文字色。
 *   设置键：tabUnificationEnabled、tabAutoSortEnabled、tabUnificationMode、
 *           tabUnificationMaxRows、tabUnificationTabUnits。
 *
 * 〔J〕按钮样式调整（仅 Windows）
 *   目的：压缩右上角程序开关按钮（最小化/最大化/关闭）占用的空间，
 *   让标题栏里「大纲、笔记属性」那一栏容器能显示得更全面。
 *   功能：把右上角最小化/最大化/关闭按钮改成「细条 + 方形斜切」形态，去掉悬浮气泡。
 *   实现：buildButtonStyleCss（动态 CSS，BUTTON_STYLE_STYLE_ID）+ refreshButtonStyle；
 *         capture/restoreTitlebarButtonOriginals + 两个 MutationObserver（抑制 tooltip、监控标题栏重建）。
 *   设置键：buttonStyleEnabled。
 *
 * 〔K〕引用格式整理
 *   功能：命令与正文右键菜单「引用整理」：未全部引用时整理成单行 > 并补引用；
 *         已全部引用时合并成一行 >，保留结尾空引用行。
 *         命令与正文右键菜单「粘贴=文本：折叠块」：把剪贴板里的纯文本包成 clip 代码块
 *         插到光标处（剪贴板为空时提示），走编辑器事务、Ctrl+Z 可撤销；
 *         若剪贴板里有 ``` 围栏，外层围栏自动加长一级，防止内层闭合行提前收口泄漏正文。
 *         折叠块（自 F 迁入，独立开关 clipBlockEnabled，依赖 F 局部分享，F 关闭时停用变淡）：
 *         从外部复制来的文本用 clip 代码块包裹（```clip），
 *         实时预览里「头部 + 隐藏部」渲染：头部（标题 + 最多 3 行预览）是真实文档文本，
 *         可直接编辑；超过 4 行的内容折进「隐藏 n 行」折叠条；
 *         折叠块处于锁定状态：常规编辑只作用于暴露的头部，不会自动展开；
 *         只有大纲右键「展开：折叠块」（或阅读视图点击块）才解锁，
 *         展开后失去 clip 特性、按普通代码块全文显示，「折叠：折叠块」再锁回；
 *         阅读视图仍显示整体折叠块；源码模式可见全文。
 *         样式：白底 + 细灰缓冲边，标题行加粗、下方一条分隔线，预览行浅色；
 *         围栏行用零高占位吃掉（block: true 无行盒空隙）；大纲条目图标为折纸三角。
 *         纯静态渲染；编辑后增量重建：只重扫变化行附近的行区间，其余块直接复用（坐标平移），
 *         不再全文档扫描，大文档上粘贴折叠块不会卡顿。
 *         折叠块会作为独立顶级条目显示在大纲页面：块状样式、不缩进、不被标题框住也不下容标题，
 *         按位置插在「其后第一个标题」之前（嵌套标题则取其顶级祖先之前），点击条目跳到编辑器对应行。
 *         拖动重组只在大纲页面进行：拖动折叠块条目放到标题条目或另一折叠块条目上，
 *         整块源码移到目标行之前（可撤销），移动后只刷新大纲条目、不重绘行数圆点。
 *         大纲右键对折叠块条目显示专属菜单：「复制正文=文本：折叠块」（含围栏的完整源码）、
 *         「复制文件地址=文本」、多态命令「展开：折叠块 / 折叠：折叠块」；
 *         展开状态按 文件+标题 记忆（同名标题会同开同关），展开的块在实时预览/阅读视图里
 *         恢复成普通代码块全文显示。
 *   实现：formatQuote → smIsAllQuoted / smSmartQuote / smMergeQuote（纯函数）；
 *         pasteClipboardAsClipBlock（读剪贴板文本并包成 ```clip 块后 replaceRange 插入）。
 *         入口注册：addCommand（format-quote）＋ editor-menu 事件（quoteFormatEnabled 时显示右键项）。
 *         未选中时整篇替换会重置光标，formatQuote 里已做「保存并恢复原光标位置」处理。
 *         折叠块：isClipBlockEnabled（clipBlockEnabled && shareEnabled && D 总开关）；
 *         updateClipEnhanceClass 按它给 body 挂 .valar-clip-enhance；
 *         实时预览 StateField（跨行替换装饰必须由 StateField 提供；
 *         scanClipBlocks / buildClipBlockEntries / clipScanSpan / mergeClipScanSpans
 *         （扫描支持变长围栏，闭合要求不短于打开围栏）；
 *         正文中不可拖动；
 *         头部行的白底边框样式由独立 ViewPlugin 直接维护行 DOM 的 class
 *         （Obsidian 的 CodeMirror 对 line 装饰与代码块行的组合存在布局崩溃缺陷，故不用 line 装饰）；
 *         编辑时旧装饰整体 map 平移复用（widget 相等只比较标题与预览，坐标平移不重建 DOM），
 *         只重建变化区域并按位置排序，避免回车等编辑导致装饰集乱序抛错）；
 *         阅读视图 registerMarkdownPostProcessor 渲染时替换成同样的静态显示（styles.css 的折叠块区块）；
 *         大纲条目：getClipBlocksForFile（mtime 缓存 + scanClipBlocksFromText）→ syncClipOutlineItems
 *         （observer 防循环，插入/移除/排序，data-clip-line 与 data-expanded 戳记）→
 *         getOutlineTreeContainer 定位树根容器（新版 Obsidian 大纲树根是无 class 的 childrenEl，
 *         优先读视图实例 tree.rootEl.childrenEl，失败时退回 DOM 查找）；
 *         buildClipOutlineItemDom（点击 openEditorAtHeading 跳转；条目 draggable，
 *         tree 上的 dragover/drop 委托 → moveClipBlockInFile 按目标行重组，可撤销）；
 *         展开状态：expandedClips（Set）+ isClipExpandedByPath / toggleClipExpanded（切换后
 *         clipStyleVersion++ 触发各编辑器重建）；copyClipBlockText（复制含围栏的完整块）。
 *   设置键：quoteFormatEnabled、clipBlockEnabled（依赖 F 的 shareEnabled，F 关闭时设置变淡）。
 *
 * 〔L〕搜索增强
 *   功能：（1）设置页「搜索函数速查」：卡片分两列（激活/未激活），只显示「名字 + 函数名」，
 *         说明与示例收进悬浮提示；激活列带数字序号、可拖动排序，拖进未激活列即移除、
 *         拖回激活列即加入；序号只在拖动放开后刷新（重渲染），拖拽中不更新。
 *         （2）新搜索函数 heading:（列表里的「仅搜标题」块）：Obsidian 原生的 section:
 *         只搜两个标题之间的正文、不搜标题本身，这里补一个「只搜标题」的函数：
 *         在搜索框敲 heading:词 / heading:(词 词) / -heading:词，插件把它翻译成
 *         「行首 1~6 个 # 后断言关键词」的正则再交给搜索，输入框仍显示原始写法；
 *         多词要求出现在同一标题行。命令「搜索=标题」（正文右键有选中文字时也出现）
 *         保留作快捷入口：选中词 / 光标词（都没有则弹窗输入）直接打开这个搜索。
 *   实现：SEARCH_FN_ITEMS（条目数据：id/title/op/desc/example）；
 *         buildSearchFnDom（卡片：序号 + 名字 + 函数名 + 悬浮提示）/ renderSearchFnList
 *         （两列 + 拖拽）/ moveSearchFnInList（激活列内纯 DOM 重排）；
 *         saveSearchFnOrder（轻量保存：只写 data.json，不跑 saveSettings 的全局刷新）；
 *         HTML5 拖拽（draggable + dragover/drop，落点取各块中点最近的块，同大纲折叠块拖动方式）。
 *         搜索=标题：escapeRegExp + buildHeadingRegex / buildHeadingSearchQuery →
 *         splitSearchQueryTokens（顶层空白切词元，括号/引号内不切）→
 *         translateHeadingQuery（heading: 词元翻译成正则）→
 *         hookSearchHeadingInView / refreshSearchHeadingHooks（覆盖搜索输入组件的实例
 *         getValue 做翻译，view.getQuery 仍返回原始值，最近搜索也存原始写法；
 *         搜索叶子动态创建，layout-change 时补挂，卸载时恢复原始方法）→
 *         wordAtCursor（CodeMirror 取光标词）→ runHeadingSearch（优先核心搜索插件的
 *         openGlobalSearch，失败退回已打开的搜索叶子 setQuery）；
 *         HeadingSearchModal（无词可用时的输入弹窗）。
 *         （3）「搜索选项」：官方搜索建议弹层打开时，把打钩加入的搜索函数（按排序后的
 *         顺序；默认前六个打钩，默认排序跟随原版：path/file/tag/line/section/[property]）
 *         接管官方同名组：隐藏官方「搜索选项」组与其操作符行（搜索历史组保留），
 *         把打钩项按用户排序渲染到同一位置，组名与说明跟随官方中文（组标题
 *         「搜索选项」+ ⓘ 图标跳帮助页）；条目照抄官方结构（suggestion-item.mod-complex），
 *         外观交互与原版一致；
 *         点击一行把对应写法（SEARCH_FN_ITEMS 的 insert，$0 为光标位）插入输入框并
 *         触发搜索；设置页每个函数块左侧可打钩加入，未打钩的块变淡、不参与拖动排序。
 *         实现：getSelectedSearchFnItems（按 searchFnOrder 取打钩项）→
 *         searchSuggestBodyObserver（body MutationObserver 捕获官方弹层挂载）→
 *         attachSearchOptionsToContainer（注入 + 给容器挂内容观察器）→
 *         injectSearchOptions（渲染组与条目；输入框非空、未聚焦或没打钩时不注入）→
 *         findEmptyFocusedSearchInput（定位聚焦且为空的搜索输入框）→
 *         insertSearchFnTemplate（插入模板并 dispatch input）→
 *         saveSearchFnSelection（轻量保存 + refreshSearchOptionsPopovers 重建弹出内容）。
 *         官方弹层容器是复用的：输入后清空会重绘列表但不再触发 body 挂载事件，所以
 *         每个容器额外挂一个内容观察器，官方重绘且输入框仍为空时补注入
 *         （组已存在则跳过，防止自触发循环）；hideOfficialSearchOptions（隐藏官方
 *         同名组与操作符行，遇下一个组即停，历史组保留）。
 *   样式：styles.css 中「L：搜索增强」区块（.valar-search-fn-*、.valar-heading-search-* 系列）。
 *   设置键：searchFnOrder（函数 id 数组；空数组 = 默认顺序）、
 *           searchFnSelected（打钩 id 数组；未设置 = 默认前六个）。
 *
 * 【维护约定】
 * - 新增设置键三件套：DEFAULT_SETTINGS 加默认值 → normaliseSettings 加规范化 → 设置页 addSetting 加控件；
 *   同时在 saveSettings 里确认是否要补触发刷新，并回到本目录登记该子功能/设置键。
 * - 已知遗留：data.json 里存有 jdCheckDepth，代码中没有使用，后续勿再引用。
 * - 版本号在 manifest.json 的 version 字段维护。
 * - 设置页分区：子功能主开关放在标题行右侧（addSectionHeading 第三参数 toggleSpec），
 *   开关关闭时正文（说明 + 受控子设置）折叠，只剩标题名和开关；不受主开关控制的
 *   独立设置（A 模式切换、E 子项数、K 折叠块）不放进正文容器，保持常显。
 *   每个分区带左侧栏：展开态强调色、折叠态灰化并收紧标题，强化分区的归属感。
 */
const { MarkdownView, MarkdownRenderer, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder, FuzzySuggestModal, Menu, Modal, setIcon, setTooltip, ToggleComponent, editorInfoField, editorLivePreviewField } = require("obsidian");
const { Decoration, EditorView, ViewPlugin, WidgetType } = require("@codemirror/view");
const { RangeSet, RangeSetBuilder, StateField } = require("@codemirror/state");

const DEFAULT_SETTINGS = {
  statisticsEnabled: true,
  displayMode: "thousands",
  headingStats: true,
  refreshSeconds: 15,
  globalRefreshMinutes: 5,
  fileExplorerWrap: true,
  wrapMinChars: 20,
  wrapOnEdit: true,
  eraseStubbornRenderStyleEnabled: true,
  codeFenceMode: "strict",
  statusBarBacklinksEnabled: true,
  sectionMoverEnabled: true,
  sectionMoverBlankLines: 3,
  outlineLenHintEnabled: true,
  outlineScreenLines: 30,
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
  clipBlockEnabled: true,
  copyImageWidth: 380,
  searchFnOrder: [],
  searchFnSelected: null,
};

const WRAP_STYLE_ID = "valar-nav-wrap-style";
const WRAP_CLASS = "valar-nav-wrap";
const WRAP_EDIT_CLASS = "valar-nav-wrap-on-edit";
const FOLDER_METRICS_STYLE_ID = "valar-folder-metrics-style";
const JD_CHECK_STYLE_ID = "valar-jd-check-style";
const TAB_UNIFICATION_STYLE_ID = "valar-tab-unification-style";
const BUTTON_STYLE_STYLE_ID = "valar-button-style";
const OUTLINE_ENHANCE_CLASS = "valar-outline-enhance";
const CLIP_ENHANCE_CLASS = "valar-clip-enhance";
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

/** 取块内第一个标题的级别；块内没有标题时返回 7，表示不跳过目标里的任何标题。 */
function smFirstHeadingLevel(lines) {
  for (const line of lines) {
    const level = smHeadingLevel(line);
    if (level !== null) return level;
  }
  return 7;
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

/** 一行是否像 Markdown 表格行（包含竖线）。 */
function smIsTableLine(line) {
  return typeof line === "string" && line.includes("|");
}

/** 把一行按表格单元格拆分（去掉首尾竖线后按 | 切分并去空白）。 */
function smSplitTableCells(raw) {
  let line = raw.trim();
  if (line.startsWith("|")) line = line.slice(1);
  if (line.endsWith("|")) line = line.slice(0, -1);
  return line.split("|").map((cell) => cell.trim());
}

/** 一行是否是表格分隔行（如 | --- | :--: |）。 */
function smIsTableSeparatorLine(line) {
  if (typeof line !== "string" || !line.includes("|")) return false;
  const cells = smSplitTableCells(line);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^\s*:?-{1,}:?\s*$/.test(cell))
  );
}

/** 一行是否是表格数据/表头行：含竖线，且必须以竖线开头或结尾（避免误吞正文里的竖线）。 */
function smIsTableRowLine(line) {
  if (typeof line !== "string" || !line.includes("|")) return false;
  const t = line.trim();
  return t.startsWith("|") || t.endsWith("|");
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
    const cells = smSplitTableCells(raw);
    if (cells.length === 0) continue;
    if (cells.every((cell) => /^:?-{1,}:?$/.test(cell))) continue;
    rows.push(cells);
  }
  if (rows.length === 0) return null;
  return { header: rows[0], body: rows.slice(1) };
}

/**
 * 统计章节的渲染行数：表格按渲染出的行数计（表头 + 数据行，不含分隔行），
 * 其余内容按源码行计；代码围栏内的行始终按源码行计。
 */
function smCountSectionLines(lines, start, end, mask) {
  let count = 0;
  let i = start;
  while (i < end) {
    if (mask && mask[i]) {
      count += 1;
      i += 1;
      continue;
    }
    if (smIsTableLine(lines[i])) {
      const blockStart = i;
      while (i < end && !(mask && mask[i]) && smIsTableLine(lines[i])) i += 1;
      const parsed = smParseMarkdownTable(lines.slice(blockStart, i));
      count += parsed ? 1 + parsed.body.length : i - blockStart;
    } else {
      count += 1;
      i += 1;
    }
  }
  return Math.max(1, count);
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

/** 一行是否属于「会向下吸收紧邻非空行」的块：引用行或列表项（含任务列表）。 */
function smAbsorbsNextLine(line) {
  const text = (line || "").trim();
  if (!text) return false;
  return (
    /^>/.test(text) ||
    /^([-*+]|\d{1,9}[.)])(\s|$)/.test(text)
  );
}

/**
 * 计算插入块前后的分隔空行：至少按设置的空行距离；
 * 若前一行是引用/列表/未闭合代码块（会吞掉块的下一行），或块尾行是引用/列表（会吞掉后面的内容），
 * 则该侧强制至少 1 个空行。
 */
function smSeparatorBlanks(blankCount, prevLine, prevInCode, blockLastLine) {
  const riskyPrev = prevInCode || smAbsorbsNextLine(prevLine);
  const riskyBlock = smAbsorbsNextLine(blockLastLine);
  return {
    before: smBlankLines(Math.max(blankCount, riskyPrev ? 1 : 0)),
    after: smBlankLines(Math.max(blankCount, riskyBlock ? 1 : 0))
  };
}

function smFrontmatterEndLine(lines) {
  // 允许 frontmatter 前有前导空行：先跳到第一个非空行再判断 ---。
  let start = 0;
  while (start < lines.length && lines[start].trim() === "") start += 1;
  if (start >= lines.length || lines[start].trim() !== "---") return 0;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") return i + 1;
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

// ===== 引用格式整理：clip 折叠块（代码块包裹，实时预览里替换为只读标题块） =====

/** 构建折叠块的 DOM：标题 + 最多 3 行内容预览；onToggle 给阅读视图用（点击展开/折叠）。 */
function buildClipBlockDom(title, previewLines, onToggle) {
  const el = document.createElement("span");
  el.className = "valar-clip-widget";

  const head = document.createElement("span");
  head.className = "valar-clip-head";

  const titleEl = document.createElement("span");
  titleEl.className = "valar-clip-title";
  titleEl.textContent = title || "clip";

  head.append(titleEl);
  el.append(head);

  const preview = document.createElement("span");
  preview.className = "valar-clip-preview";
  for (const line of previewLines || []) {
    const lineEl = document.createElement("span");
    lineEl.className = "valar-clip-preview-line";
    lineEl.textContent = line;
    preview.append(lineEl);
  }
  el.append(preview);

  if (typeof onToggle === "function") {
    el.style.cursor = "pointer";
    el.setAttribute("title", "点击展开或折叠全文");
    el.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onToggle();
    });
  }

  return el;
}

/** 隐藏部的折叠条：显示被折起的行数，点击可临时展开查看/编辑。 */
class ClipHiddenWidget extends WidgetType {
  constructor(hiddenLines) {
    super();
    this.hiddenLines = hiddenLines;
  }

  toDOM() {
    const el = document.createElement("span");
    el.className = "valar-clip-hidden-widget";
    const icon = document.createElement("span");
    icon.className = "valar-clip-hidden-icon";
    icon.innerHTML =
      '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">' +
      '<path d="M2.5 3.5 L13.5 3.5 L8 10.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M8 3.5 L8 10.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>' +
      "</svg>";
    const label = document.createElement("span");
    label.className = "valar-clip-hidden-label";
    label.textContent = `隐藏 ${this.hiddenLines} 行`;
    el.append(icon, label);
    return el;
  }

  eq(other) {
    return other instanceof ClipHiddenWidget &&
      other.hiddenLines === this.hiddenLines;
  }
}

/**
 * 为一批折叠块生成装饰条目（按 from 升序，由调用方排序兜底）：
 * - 打开/闭合围栏行：mark 装饰把围栏文本透明化；
 * - 内容行：前 4 行（标题 + 3 行预览）显示为可编辑的文档文本；
 *   折叠块处于锁定状态，常规编辑只作用于暴露的部分，不会自动展开；
 * - 超过 4 行的部分：始终替换成「隐藏 n 行」折叠条；
 * - expanded（大纲右键展开）的块不生成任何装饰，完全按原文显示。
 */
function buildClipBlockEntries(plugin, doc, blocks, filePath) {
  const entries = [];
  const HEAD_LINES = 4;
  for (const block of blocks) {
    if (plugin.isClipExpandedByPath(filePath || "", block.title)) continue;
    const openLine = doc.lineAt(block.openFrom);
    const closeLine = doc.lineAt(block.closeTo);
    const openNum = openLine.number;
    const closeNum = closeLine.number;

    // 打开围栏行：诊断模式 B——用 mark 装饰隐藏文本（无 widget）。
    entries.push({
      from: openLine.from,
      to: openLine.to,
      value: Decoration.mark({ class: "valar-clip-fence-text" })
    });

    const contentFirst = openNum + 1;
    const contentLast = closeNum - 1;
    const visibleLast = Math.min(contentLast, openNum + HEAD_LINES);
    for (let lineNum = contentFirst; lineNum <= visibleLast; lineNum += 1) {
      const line = doc.line(lineNum);
      if (lineNum === contentFirst) {
        // 标题行下划线
        entries.push({
          from: line.from,
          to: line.to,
          value: Decoration.mark({ class: "valar-clip-underline" })
        });
      }
    }

    const contentCount = Math.max(0, contentLast - contentFirst + 1);
    if (contentCount > HEAD_LINES) {
      // 隐藏部：第 5 个内容行起到闭合围栏行（含行尾换行），替换成折叠条
      const hiddenFromLine = doc.line(openNum + 1 + HEAD_LINES);
      const hiddenCount = closeNum - hiddenFromLine.number;
      entries.push({
        from: hiddenFromLine.from,
        to: Math.min(closeLine.from + closeLine.length + 1, doc.length),
        value: Decoration.replace({
          block: true,
          widget: new ClipHiddenWidget(hiddenCount)
        })
      });
    } else {
      // 内容不超过 4 行：闭合围栏行文本隐藏
      entries.push({
        from: closeLine.from,
        to: closeLine.to,
        value: Decoration.mark({ class: "valar-clip-fence-text" })
      });
    }
  }
  return entries;
}

/**
 * 在 [fromLine, toLine] 行区间内扫描 ```clip 代码块。
 * 块内第一个非空行是标题，其后最多 3 个非空行做内容预览；区间内找不到闭合围栏就跳过该行。
 */
function scanClipBlocks(doc, fromLine, toLine) {
  const blocks = [];
  const start = Math.max(1, fromLine);
  const end = Math.min(toLine, doc.lines);
  let i = start;
  while (i <= end) {
    const openLine = doc.line(i);
    const openMatch = /^\s*(`{3,})\s*clip\b.*$/.exec(openLine.text);
    if (!openMatch) {
      i += 1;
      continue;
    }
    const fenceLength = openMatch[1].length;

    let close = null;
    let j = i + 1;
    while (j <= end) {
      const closeMatch = /^\s*(`{3,})\s*$/.exec(doc.line(j).text);
      if (closeMatch && closeMatch[1].length >= fenceLength) {
        close = doc.line(j);
        break;
      }
      j += 1;
    }
    if (!close) {
      i += 1;
      continue;
    }

    const bodyLines = [];
    for (let k = i + 1; k < j; k += 1) {
      bodyLines.push(doc.line(k).text);
    }
    const nonEmpty = bodyLines
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== "");
    blocks.push({
      openFrom: openLine.from,
      closeTo: close.to,
      title: nonEmpty[0] || "clip",
      previewLines: nonEmpty.slice(1, 4)
    });
    i = j + 1;
  }
  return blocks;
}

/** 用纯文本（按行拆分）扫描 ```clip 块，返回 0 起行号的块列表，供大纲页面使用。 */
function scanClipBlocksFromText(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const openMatch = /^\s*(`{3,})\s*clip\b.*$/.exec(lines[i]);
    if (!openMatch) {
      i += 1;
      continue;
    }
    const fenceLength = openMatch[1].length;
    let close = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      const closeMatch = /^\s*(`{3,})\s*$/.exec(lines[j]);
      if (closeMatch && closeMatch[1].length >= fenceLength) {
        close = j;
        break;
      }
    }
    if (close < 0) {
      i += 1;
      continue;
    }
    const bodyLines = lines.slice(i + 1, close);
    const nonEmpty = bodyLines
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== "");
    blocks.push({
      openLine: i,
      closeLine: close,
      title: nonEmpty[0] || "clip",
      previewLines: nonEmpty.slice(1, 4)
    });
    i = close + 1;
  }
  return blocks;
}

/**
 * 大纲页面里的折叠块条目：独立顶级、块状样式，点击跳到编辑器对应行；
 * 可拖动（拖动重组只在这里进行，正文中的折叠块不可拖）。
 */
function buildClipOutlineItemDom(plugin, block, file) {
  const item = document.createElement("div");
  item.className = "tree-item valar-clip-outline-item";
  item.setAttribute("data-clip-line", String(block.openLine));
  item.setAttribute("data-clip-close-line", String(block.closeLine));
  item.setAttribute("data-clip-title", block.title || "clip");

  const self = document.createElement("div");
  self.className = "tree-item-self is-clickable";
  const icon = document.createElement("span");
  icon.className = "valar-clip-outline-icon";
  icon.innerHTML =
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
    '<path d="M2.5 3.5 L13.5 3.5 L8 10.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
    '<path d="M8 3.5 L8 10.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>' +
    "</svg>";
  const inner = document.createElement("div");
  inner.className = "tree-item-inner";
  inner.textContent = block.title || "clip";
  self.append(icon, inner);
  item.append(self);

  item.draggable = true;
  self.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    // 跳到标题行（打开围栏的下一行），并滚动到视口中心偏上
    plugin.openEditorAtHeading(
      file,
      Math.max(0, block.openLine + 1),
      0.3
    );
  });
  item.addEventListener("dragstart", (event) => {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData("text/plain", block.title || "clip");
    event.dataTransfer.effectAllowed = "move";
    plugin.dragClipOutline = {
      file,
      openLine: block.openLine,
      closeLine: block.closeLine
    };
  });
  item.addEventListener("dragend", () => {
    plugin.dragClipOutline = null;
    const outlineEl = item.closest(
      '.workspace-leaf-content[data-type="outline"]'
    );
    if (outlineEl) {
      outlineEl
        .querySelectorAll(".valar-clip-drop-target")
        .forEach((node) => node.classList.remove("valar-clip-drop-target"));
    }
  });
  return item;
}

/** 文档位置区间转成「整行 + 向外扩一行」的扫描行区间。 */
function clipScanSpan(doc, from, to) {
  const clamp = (pos) => Math.max(0, Math.min(pos, doc.length));
  const startPos = clamp(from);
  const endPos = clamp(Math.max(from, to));
  const startLine = doc.lineAt(startPos).number;
  const endLine = doc.lineAt(endPos).number;
  return {
    fromLine: Math.max(1, startLine - 1),
    toLine: Math.min(doc.lines, endLine + 1)
  };
}

/** 合并重叠或相邻的行区间，避免同一区域被扫两遍。 */
function mergeClipScanSpans(spans) {
  if (!spans || spans.length === 0) return [];
  const sorted = spans
    .slice()
    .sort((a, b) => a.fromLine - b.fromLine || a.toLine - b.toLine);
  const merged = [];
  let current = { ...sorted[0] };
  for (let index = 1; index < sorted.length; index += 1) {
    const next = sorted[index];
    if (next.fromLine <= current.toLine + 1) {
      current.toLine = Math.max(current.toLine, next.toLine);
    } else {
      merged.push(current);
      current = { ...next };
    }
  }
  merged.push(current);
  return merged;
}

// ===== 搜索增强（L）：搜索函数速查条目 + 设置页拖动排序 =====

/**
 * Obsidian 搜索框内置「搜索函数」的说明条目。
 * id 用于排序持久化；op 是操作符速记；desc 是规则说明；example 是用法示例。
 * 数组顺序即默认展示顺序；用户在设置页拖动块后，顺序写回 settings.searchFnOrder。
 */
/** 注入组的组名、图标提示与帮助链接，跟随官方中文界面。 */
const SEARCH_OPTION_GROUP_LABEL = "搜索选项";
const SEARCH_OPTION_GROUP_TOOLTIP = "了解更多";
const SEARCH_OPTION_HELP_URL = "https://help.obsidian.md/Plugins/Search";

const SEARCH_FN_ITEMS = [
  {
    id: "path",
    title: "路径限定 path:",
    op: "path:文件夹",
    desc: "只在指定路径（文件夹）里搜索，path: 后面写路径片段。只检索这个路径下的笔记。",
    example: "path:10工作流 齿轮",
    insert: "path:$0",
    suggest: { name: "path:", info: "匹配文件路径" },
  },
  {
    id: "file",
    title: "文件名 file:",
    op: "file:文件名",
    desc: "只搜文件名、不搜正文，file: 后面写文件名片段。",
    example: "file:物品",
    insert: "file:$0",
    suggest: { name: "file:", info: "匹配文件名" },
  },
  {
    id: "tag",
    title: "标签 tag:",
    op: "tag:#标签",
    desc: "按标签搜索。tag:#设定 会连同 #设定/人物 等子标签一起命中；写成 tag:#设定/人物 则只精确命中这一层子标签。",
    example: "tag:#设定/人物",
    insert: "tag:#$0",
    suggest: { name: "tag:", info: "搜索标签" },
  },
  {
    id: "line",
    title: "行内匹配 line:",
    op: "line:(词 词)",
    desc: "line: 后面用括号写几个词，要求这些词出现在同一行里才命中，比全文散落命中更严格。",
    example: "line:(时间格 切片)",
    insert: "line:($0)",
    suggest: { name: "line:()", info: "以行为单位搜索关键词" },
  },
  {
    id: "section",
    title: "章节匹配 section:",
    op: "section:(标题 词)",
    desc: "section: 后面用括号写章节标题和词：在标题原样含第一个词的章节内找后面的词。注意：它只搜两个标题之间的正文，不搜标题本身；要只搜标题请用本插件的 heading:（见下面的函数块）。",
    example: "section:(背景 蒸汽)",
    insert: "section:($0)",
    suggest: { name: "section:()", info: "以章节为单位搜索关键词" },
  },
  {
    id: "property",
    title: "属性搜索 [property]",
    op: "[属性名:值]",
    desc: "按笔记属性搜索。写成 [属性名:值] 只匹配该属性的值；只写 [属性名] 匹配属性名本身。点击后光标落在括号中间，继续输入会自动出现属性名提示。",
    example: "[状态: 已完成]",
    insert: "[$0]",
    suggest: { name: "[property]", info: "匹配笔记属性" },
  },
  {
    id: "heading",
    title: "仅搜标题 heading:（插件）",
    op: "heading:词",
    desc: "插件提供：只搜标题行、不搜正文。写法 heading:词 或 heading:(词 词)，多个词要求出现在同一标题行；输入后插件自动把它转成标题行正则去搜。前面加减号可以排除：-heading:词。",
    example: "heading:(齿轮 蒸汽)",
    insert: "heading:$0",
    suggest: { name: "heading:", info: "匹配标题行中的关键词" },
  },
  {
    id: "keyword",
    title: "关键词（内容）",
    op: "词 词",
    desc: "直接输入词就是搜索正文内容。多个词用空格隔开，表示这些词都要出现（与关系），中文、数字、英文都可以直接搜。",
    example: "齿轮 蒸汽",
    insert: "",
    suggest: { name: "word", info: "匹配正文关键词" },
  },
  {
    id: "phrase",
    title: "精确短语",
    op: "\"词 词\"",
    desc: "用英文双引号把几个词包起来，只匹配完全连在一起的原样短语，而不是散落在全文各处的单个词。",
    example: "\"时空碎片\"",
    insert: "\"$0\"",
    suggest: { name: "\"phrase\"", info: "匹配完全相同的短语" },
  },
  {
    id: "exclude",
    title: "排除词",
    op: "-词",
    desc: "在词前面直接加一个减号（中间不留空格），表示排除：包含这个词的笔记不显示。可以连用多个排除条件。",
    example: "齿轮 -蒸汽",
    insert: "-$0",
    suggest: { name: "-word", info: "排除包含该词的文件" },
  },
  {
    id: "or",
    title: "或逻辑（OR）",
    op: "词 OR 词",
    desc: "用大写 OR 连接两个条件，任意一个出现都命中。配合括号可以组合：先算括号里的，再算外面的。",
    example: "(齿轮 OR 蒸汽) -铜",
    insert: " OR $0",
    suggest: { name: "word OR word", info: "匹配任意一个词" },
  },
  {
    id: "block",
    title: "块匹配 block:",
    op: "block:(片段)",
    desc: "block: 后面用括号写块内容片段，只在块引用的块里匹配。",
    example: "block:(折叠块)",
    insert: "block:($0)",
    suggest: { name: "block:()", info: "匹配同一块中的关键词" },
  },
  {
    id: "content",
    title: "显式内容 content:",
    op: "content:词",
    desc: "content: 后面写词，跟直接输入词完全一样，只是明确表示搜正文内容。",
    example: "content:齿轮",
    insert: "content:$0",
    suggest: { name: "content:", info: "匹配正文内容" },
  },
  {
    id: "match-case",
    title: "大小写 match-case: / ignore-case:",
    op: "match-case:",
    desc: "大小写开关要放在整个查询的最前面，对后面所有内容生效。match-case: 要求英文大小写完全一致；ignore-case: 反过来强制忽略大小写。",
    example: "match-case:Atlas",
    insert: "match-case:$0",
    suggest: { name: "match-case:", info: "区分大小写" },
  },
  {
    id: "regex",
    title: "正则表达式",
    op: "/正则/",
    desc: "用一对正斜杠把正则表达式包起来，按正则匹配正文。正则本身按 JavaScript 正则语法书写。",
    example: "/\\d{2}@@\\d{2}/",
    insert: "/$0/",
    suggest: { name: "/…/", info: "匹配正则表达式" },
  },
];

/** 在列表 DOM 里把 draggedId 对应的块移到 targetId 块之前（before=true）或之后。 */
function moveSearchFnInList(listEl, draggedId, targetId, before) {
  const children = Array.from(listEl.children);
  const dragged = children.find((node) => node.dataset.fnId === draggedId);
  const target = children.find((node) => node.dataset.fnId === targetId);
  if (!dragged || !target || dragged === target) return false;
  listEl.insertBefore(dragged, before ? target : target.nextSibling);
  return true;
}

/** 正则转义：把用户输入里的正则特殊字符变成字面量。 */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 把标题关键词组拼成「只搜标题行」的正则（行首 1~6 个 # 后逐个断言词都在本行）。 */
function buildHeadingRegex(words) {
  const lookaheads = words
    .map((word) => `(?=.*${escapeRegExp(word)})`)
    .join("");
  return `/^#{1,6} ${lookaheads}.*/`;
}

/**
 * 把标题关键词组拼成「只搜标题行」的搜索正则。
 * 例：「齿轮 蒸汽」→ 行首 1~6 个 # 后，逐个断言「齿轮」「蒸汽」都在本行。
 * 多个词用空白拆开，要求同一标题行里全部出现。
 */
function buildHeadingSearchQuery(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  return words.length === 0 ? "" : buildHeadingRegex(words);
}

/**
 * 把搜索词按顶层空白切成词元：括号内的空白、双引号内的空白不切开。
 * 例：path:10工作流 heading:(齿轮 蒸汽) → ["path:10工作流", "heading:(齿轮 蒸汽)"]。
 */
function splitSearchQueryTokens(query) {
  const tokens = [];
  let current = "";
  let depth = 0;
  let inQuote = false;
  let escaped = false;
  for (const char of String(query)) {
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === "\\" && inQuote) {
      current += char;
      escaped = true;
      continue;
    }
    if (char === '"') {
      inQuote = !inQuote;
      current += char;
      continue;
    }
    if (inQuote) {
      current += char;
      continue;
    }
    if (char === "(") {
      depth += 1;
      current += char;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      current += char;
      continue;
    }
    if (/\s/.test(char) && depth === 0) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (current) tokens.push(current);
  return tokens;
}

/**
 * 把查询里的 heading: 词元翻译成标题行正则，其余词元原样保留。
 * 支持 heading:词、heading:(词 词)、heading:"短语" 和排除形式 -heading:词。
 */
function translateHeadingQuery(query) {
  const text = String(query || "");
  if (text.indexOf("heading:") === -1) return text;
  const tokens = splitSearchQueryTokens(text);
  const output = [];
  for (const token of tokens) {
    let negate = false;
    let body = token;
    if (body.startsWith("-heading:")) {
      negate = true;
      body = body.slice(1);
    }
    if (!body.startsWith("heading:")) {
      output.push(token);
      continue;
    }
    let inner = body.slice("heading:".length).trim();
    if (inner.startsWith("(") && inner.endsWith(")")) {
      inner = inner.slice(1, -1).trim();
    }
    if (inner.startsWith('"') && inner.endsWith('"')) {
      inner = inner.slice(1, -1);
    }
    const words = inner.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const regex = buildHeadingRegex(words);
    output.push(negate ? `-${regex}` : regex);
  }
  return output.join(" ");
}

/** 「搜索=标题」没有词可用时的输入弹窗。 */
class HeadingSearchModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "搜索标题" });
    contentEl.createEl("p", {
      text: "输入标题里的关键词，多个词用空格隔开，要求它们出现在同一标题行。",
      cls: "valar-heading-search-hint"
    });
    const input = contentEl.createEl("input", {
      type: "text",
      cls: "valar-heading-search-input",
      attr: { placeholder: "例如：齿轮 蒸汽" }
    });
    const row = contentEl.createDiv({
      cls: "valar-heading-search-buttons"
    });
    const ok = row.createEl("button", { text: "搜索" });
    ok.addEventListener("click", () => this.submit(input.value));
    const cancel = row.createEl("button", { text: "取消" });
    cancel.addEventListener("click", () => this.close());
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.submit(input.value);
    });
    window.setTimeout(() => input.focus(), 60);
  }

  submit(value) {
    const text = String(value || "").trim();
    if (!text) return;
    this.close();
    void this.plugin.runHeadingSearch(text);
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** 生成一个搜索函数卡片：只显示「名字 + 函数名」，说明与示例进悬浮提示；激活列可带序号。 */
function buildSearchFnDom(definition, options) {
  const item = document.createElement("div");
  item.className = "valar-search-fn-item";
  const draggable = options && options.draggable;
  if (draggable) item.setAttribute("draggable", "true");
  else item.classList.add("valar-search-fn-unchecked");
  item.dataset.fnId = definition.id;
  item.dataset.active = options && options.checked ? "1" : "0";

  if (options && options.index != null) {
    const index = document.createElement("span");
    index.className = "valar-search-fn-index";
    index.textContent = String(options.index);
    item.appendChild(index);
  }

  const grip = document.createElement("span");
  grip.className = "valar-search-fn-grip";
  if (draggable) setIcon(grip, "grip-vertical");

  const main = document.createElement("div");
  main.className = "valar-search-fn-main";

  const head = document.createElement("div");
  head.className = "valar-search-fn-head";
  const check = document.createElement("input");
  check.type = "checkbox";
  check.className = "valar-search-fn-check";
  check.checked = options ? options.checked : false;
  check.setAttribute("aria-label", `加入搜索选项：${definition.title}`);
  check.addEventListener("click", (event) => event.stopPropagation());
  check.addEventListener("change", () => {
    if (options && typeof options.onToggle === "function") {
      options.onToggle(definition.id, check.checked);
    }
  });
  const rawTitle = definition.title;
  const spaceIdx = rawTitle.indexOf(" ");
  const nameText = spaceIdx === -1 ? rawTitle : rawTitle.slice(0, spaceIdx);
  const name = document.createElement("span");
  name.className = "valar-search-fn-name";
  name.textContent = nameText;
  const op = document.createElement("code");
  op.className = "valar-search-fn-op";
  op.textContent = definition.op;
  head.append(check, name, op);

  main.append(head);
  item.append(grip, main);
  setTooltip(item, `${definition.desc}\n\n例：${definition.example}`);

  if (draggable) {
    item.addEventListener("dragstart", (event) => {
      if (!event.dataTransfer) return;
      event.dataTransfer.setData("text/plain", definition.id);
      event.dataTransfer.effectAllowed = "move";
      item.classList.add("valar-search-fn-dragging");
    });
    item.addEventListener("dragend", () => {
      item.classList.remove("valar-search-fn-dragging");
    });
  }
  return item;
}

/**
 * 把搜索函数卡片渲染成两列：激活列（按 searchFnOrder 排序、带序号、可拖动排序）
 * 与未激活列（变淡）。卡片只显示「名字 + 函数名」，说明与示例进悬浮提示。
 * 拖动：激活列内拖动=排序；激活拖进未激活=移除；未激活拖进激活=加入（排到末尾）。
 * 序号只在拖动放开后刷新（重渲染），拖拽过程中不更新。
 */
function renderSearchFnList(plugin, listEl, options) {
  listEl.empty();
  const known = new Map(
    SEARCH_FN_ITEMS.map((definition) => [definition.id, definition])
  );
  const selected = new Set(plugin.settings.searchFnSelected || []);
  const stored = Array.isArray(plugin.settings.searchFnOrder)
    ? plugin.settings.searchFnOrder.filter(
        (id) => known.has(id) && selected.has(id)
      )
    : [];
  const order = stored.length ? stored.slice() : [];
  const checkedIds = SEARCH_FN_ITEMS.filter(
    (definition) => selected.has(definition.id) && !order.includes(definition.id)
  ).map((definition) => definition.id);
  order.push(...checkedIds);
  const unchecked = SEARCH_FN_ITEMS.filter(
    (definition) => !selected.has(definition.id)
  );
  const onToggle =
    options && typeof options.onToggle === "function"
      ? options.onToggle
      : null;

  const wrapper = listEl.createDiv({ cls: "valar-search-fn-cols" });

  const activeCol = wrapper.createDiv({ cls: "valar-search-fn-col" });
  activeCol.dataset.col = "active";
  activeCol.createDiv({ cls: "valar-search-fn-col-title", text: "激活" });
  const activeList = activeCol.createDiv({ cls: "valar-search-fn-col-list" });

  const inactiveCol = wrapper.createDiv({ cls: "valar-search-fn-col" });
  inactiveCol.dataset.col = "inactive";
  inactiveCol.createDiv({ cls: "valar-search-fn-col-title", text: "未激活" });
  const inactiveList = inactiveCol.createDiv({ cls: "valar-search-fn-col-list" });

  order.forEach((id, index) => {
    const definition = known.get(id);
    if (!definition) return;
    activeList.appendChild(
      buildSearchFnDom(definition, {
        checked: true,
        draggable: true,
        index: index + 1,
        onToggle
      })
    );
  });
  for (const definition of unchecked) {
    inactiveList.appendChild(
      buildSearchFnDom(definition, {
        checked: false,
        draggable: true,
        index: null,
        onToggle
      })
    );
  }

  let dragged = null;

  const clearMarks = () => {
    wrapper
      .querySelectorAll(
        ".valar-search-fn-over-top, .valar-search-fn-over-bot, .valar-search-fn-dragging"
      )
      .forEach((node) =>
        node.classList.remove(
          "valar-search-fn-over-top",
          "valar-search-fn-over-bot",
          "valar-search-fn-dragging"
        )
      );
    wrapper
      .querySelectorAll(".valar-search-fn-col-drop")
      .forEach((node) => node.classList.remove("valar-search-fn-col-drop"));
  };

  const clearSlotMarks = () => {
    wrapper
      .querySelectorAll(".valar-search-fn-over-top, .valar-search-fn-over-bot")
      .forEach((node) =>
        node.classList.remove(
          "valar-search-fn-over-top",
          "valar-search-fn-over-bot"
        )
      );
    wrapper
      .querySelectorAll(".valar-search-fn-col-drop")
      .forEach((node) => node.classList.remove("valar-search-fn-col-drop"));
  };

  const findActiveSpot = (event) => {
    const selector = ".valar-search-fn-item";
    const direct =
      event.target instanceof Element
        ? event.target.closest(selector)
        : null;
    if (direct && direct.closest("[data-col]") === activeCol) {
      const rect = direct.getBoundingClientRect();
      return {
        item: direct,
        before: event.clientY < rect.top + rect.height / 2
      };
    }
    const items = Array.from(activeList.querySelectorAll(selector));
    let best = null;
    let bestDistance = Infinity;
    for (const candidate of items) {
      const rect = candidate.getBoundingClientRect();
      const distance = Math.abs(event.clientY - (rect.top + rect.height / 2));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }
    if (!best) return null;
    const rect = best.getBoundingClientRect();
    return { item: best, before: event.clientY < rect.top + rect.height / 2 };
  };

  wrapper.addEventListener("dragstart", (event) => {
    const item =
      event.target instanceof Element
        ? event.target.closest(".valar-search-fn-item")
        : null;
    if (!item || !item.dataset.fnId) return;
    dragged = { id: item.dataset.fnId, active: item.dataset.active === "1" };
    if (event.dataTransfer) {
      event.dataTransfer.setData("text/plain", dragged.id);
      event.dataTransfer.effectAllowed = "move";
    }
    item.classList.add("valar-search-fn-dragging");
  });

  wrapper.addEventListener("dragend", () => {
    dragged = null;
    clearMarks();
  });

  wrapper.addEventListener("dragover", (event) => {
    if (!dragged) return;
    const col =
      event.target instanceof Element
        ? event.target.closest(".valar-search-fn-col")
        : null;
    if (!col) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (col.dataset.col === "active" && dragged.active) {
      clearSlotMarks();
      const spot = findActiveSpot(event);
      if (spot) {
        spot.item.classList.add(
          spot.before ? "valar-search-fn-over-top" : "valar-search-fn-over-bot"
        );
      }
    } else if (col.dataset.col === "active") {
      clearSlotMarks();
      activeCol.classList.add("valar-search-fn-col-drop");
    } else {
      clearSlotMarks();
      inactiveCol.classList.add("valar-search-fn-col-drop");
    }
  });

  wrapper.addEventListener("drop", async (event) => {
    const moving = dragged;
    dragged = null;
    if (!moving) return;
    event.preventDefault();
    clearMarks();
    const col =
      event.target instanceof Element
        ? event.target.closest(".valar-search-fn-col")
        : null;
    if (!col) return;
    if (col.dataset.col === "inactive" && moving.active) {
      if (onToggle) onToggle(moving.id, false);
      return;
    }
    if (col.dataset.col === "active" && !moving.active) {
      if (onToggle) onToggle(moving.id, true);
      return;
    }
    if (col.dataset.col === "active") {
      const spot = findActiveSpot(event);
      if (!spot || !spot.item.dataset.fnId) return;
      const moved = moveSearchFnInList(
        activeList,
        moving.id,
        spot.item.dataset.fnId,
        spot.before
      );
      if (!moved) return;
      plugin.settings.searchFnOrder = Array.from(
        activeList.querySelectorAll(".valar-search-fn-item")
      )
        .map((node) => node.dataset.fnId)
        .filter(Boolean);
      renderSearchFnList(plugin, listEl, options); // 序号在放开后立即刷新，不等写盘
      await plugin.saveSearchFnOrder(plugin.settings.searchFnOrder);
    }
  });
}

// ===== 正文样式增强（C）：严格代码围栏 =====

/** 严格围栏的运行时开关（模块级，编辑器 ViewPlugin 读取；随设置同步）。 */
const strictFenceRuntime = { enabled: false };

/**
 * 线扫描围栏：返回第一个「未闭合」的起始围栏 {char, length, line(0 基)}，全部闭合返回 null。
 * 规则对齐 CommonMark：起始行最多 3 个前导空格；``` 围栏的信息串不得含反引号；
 * 闭合行要求同字符、长度不小于起始围栏、其后只允许空白。
 */
function findUnclosedFence(text) {
  const lines = String(text || "").split("\n");
  let open = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (open) {
      const close = raw.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        close &&
        close[1].charAt(0) === open.char &&
        close[1].length >= open.length
      ) {
        open = null;
      }
      continue;
    }
    const start = raw.match(/^ {0,3}(`{3,}|~{3,})/);
    if (!start) continue;
    const char = start[1].charAt(0);
    const info = raw.slice(start[0].length);
    if (char === "`" && info.indexOf("`") !== -1) continue;
    open = { char, length: start[1].length, line: i };
  }
  return open;
}

/** HTML 转义：用于把围栏起始行按普通文本重新渲染（保持可见字符原样）。 */
function escapeHtmlText(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * 实时预览：把未闭合围栏覆盖的行打上 valar-fence-unclosed，
 * 样式表用 !important 把代码块外观（等宽字体、代码底色、语法高亮色）还原成普通文本。
 * 只加样式类、不改解析树，保证可编辑；严格围栏开关关闭时不产出任何装饰。
 */
const strictFenceViewPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.lastEnabled = strictFenceRuntime.enabled;
      this.decorations = this.compute(view);
    }

    update(update) {
      if (
        update.docChanged ||
        strictFenceRuntime.enabled !== this.lastEnabled
      ) {
        this.lastEnabled = strictFenceRuntime.enabled;
        this.decorations = this.compute(update.view);
      }
    }

    compute(view) {
      if (!strictFenceRuntime.enabled) return Decoration.none;
      const text = view.state.doc.toString();
      // 无围栏字符时直接跳过整篇扫描（大文档每次按键都会走这里）
      if (text.indexOf("`") === -1 && text.indexOf("~") === -1) {
        return Decoration.none;
      }
      const fence = findUnclosedFence(text);
      if (!fence) return Decoration.none;
      const builder = new RangeSetBuilder();
      for (let i = 1; i <= view.state.doc.lines; i++) {
        if (i - 1 >= fence.line) {
          const line = view.state.doc.line(i);
          builder.add(
            line.from,
            line.from,
            Decoration.line({ class: "valar-fence-unclosed" })
          );
        }
      }
      return builder.finish();
    }
  }
);

module.exports = class ValarStyleEnhancementPlugin extends Plugin {
  async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData() || {}) };
    this.normaliseSettings();
    this.lastCodeFenceMode = this.settings.codeFenceMode;
    this.lastEraseEnabled = this.settings.eraseStubbornRenderStyleEnabled;
    this.debugLog = [];
    const writeDebugLog = async () => {
      try {
        if (this.debugLog.length === 0) return;
        const lines = this.debugLog.splice(0, this.debugLog.length);
        const stamp = new Date().toISOString();
        await this.app.vault.adapter.append(
          ".obsidian/plugins/valar-style-enhancement/error.log",
          lines.map((line) => `${stamp} ${line}\n`).join("")
        );
      } catch (error) {
        /* 日志写入失败不影响插件 */
      }
    };
    const captureError = (label, error) => {
      this.debugLog.push(
        `[${label}] ${error && error.stack ? error.stack : String(error)}`
      );
      void writeDebugLog();
    };
    this.captureError = captureError;
    try {
      window.addEventListener("error", (event) => {
        captureError("window.onerror", event.error || event.message);
      });
      window.addEventListener("unhandledrejection", (event) => {
        captureError("unhandledrejection", event.reason);
      });
    } catch (error) {
      /* 忽略 */
    }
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

    this.addCommand({
      id: "paste-clipboard-as-clip",
      name: "粘贴=文本：折叠块",
      editorCallback: (editor) => this.pasteClipboardAsClipBlock(editor),
    });

    this.addCommand({
      id: "search-heading",
      name: "搜索=标题",
      callback: () => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        const editor = view && view.editor;
        if (editor && typeof editor.getSelection === "function") {
          const selection = editor.getSelection();
          if (selection && selection.trim()) {
            void this.runHeadingSearch(selection);
            return;
          }
          const word = this.wordAtCursor(editor);
          if (word) {
            void this.runHeadingSearch(word);
            return;
          }
        }
        new HeadingSearchModal(this.app, this).open();
      },
    });

    this.addCommand({
      id: "erase-stubborn-render-style",
      name: "擦除：顽固渲染样式",
      editorCheckCallback: (checking, editor, view) => {
        if (!this.settings.eraseStubbornRenderStyleEnabled) return false;
        if (!(view instanceof MarkdownView) || !editor.somethingSelected()) {
          return false;
        }
        if (checking) return true;
        this.eraseStubbornRenderStyles(editor);
        return true;
      },
    });

    // 搜索增强（L）：正文右键「搜索=标题」，仅在有选中文字时显示。
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!editor || typeof editor.getSelection !== "function") return;
        const selection = editor.getSelection();
        if (!selection || !selection.trim()) return;
        menu.addItem((item) =>
          item
            .setTitle("搜索=标题：选中词")
            .setIcon("search")
            .setSection("search-heading")
            .onClick(() => void this.runHeadingSearch(selection))
        );
      })
    );

    // 正文样式增强（C）：正文右键「擦除：顽固渲染样式」，仅在有选中文字时显示。
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.settings.eraseStubbornRenderStyleEnabled) return;
        if (
          !editor ||
          typeof editor.somethingSelected !== "function"
        ) {
          return;
        }
        if (!editor.somethingSelected()) return;
        menu.addItem((item) =>
          item
            .setTitle("擦除：顽固渲染样式")
            .setIcon("eraser")
            .setSection("erase-stubborn")
            .onClick(() => this.eraseStubbornRenderStyles(editor))
        );
      })
    );

    // 正文样式增强（C）：严格代码围栏。
    // 实时预览：把未闭合围栏区域的可视样式还原为普通文本（装饰类 + CSS）；
    // 阅读视图：渲染后用原文扫描找到未闭合围栏，把被吞掉的代码块重新渲染成普通文本。
    this.registerEditorExtension(strictFenceViewPlugin);
    this.registerMarkdownPostProcessor((element, context) =>
      this.strictCodeFencePostProcessor(element, context)
    );
    this.syncStrictFenceRuntime();

    // 搜索增强（L）：heading: 函数挂载到搜索视图。
    // 搜索叶子是动态创建/销毁的，layout-change 时补挂；卸载时恢复原始方法。
    this.searchHeadingHooks = new Map();
    this.register(() => {
      for (const [view, saved] of this.searchHeadingHooks) {
        try {
          if (saved.component) {
            saved.component.getValue = saved.originalGetValue;
          }
          if (saved.originalGetQuery) view.getQuery = saved.originalGetQuery;
          if (saved.originalSaveSearch) {
            view.saveSearch = saved.originalSaveSearch;
          }
          if (saved.originalRequestSaveSearch !== undefined) {
            view.requestSaveSearch = saved.originalRequestSaveSearch;
          }
        } catch (error) {
          /* 视图已销毁时忽略 */
        }
        delete view.__valarSearchHeadingHooked;
      }
      this.searchHeadingHooks.clear();
      if (this.searchSuggestBodyObserver) {
        this.searchSuggestBodyObserver.disconnect();
        this.searchSuggestBodyObserver = null;
      }
      if (this.searchSuggestObservers) {
        for (const observer of this.searchSuggestObservers.values()) {
          observer.disconnect();
        }
        this.searchSuggestObservers.clear();
      }
      document
        .querySelectorAll(
          ".valar-search-option-group, .valar-search-option-row"
        )
        .forEach((node) => node.remove());
      document
        .querySelectorAll(
          ".suggestion-container.mod-search-suggestion .suggestion > .suggestion-item"
        )
        .forEach((node) => {
          if (node.style.display === "none") node.style.display = "";
        });
    });
    // 搜索选项注入：官方搜索建议弹层挂到 body 时，把打钩函数注入其列表顶部。
    // 弹层容器是复用的（关=摘除、开=重新 append），body 观察只补「打开」事件；
    // 「输入后清空重绘」由 attachSearchOptionsToContainer 的内容观察器补注入。
    this.searchSuggestObservers = new Map();
    this.searchSuggestBodyObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (
            node instanceof Element &&
            node.classList.contains("suggestion-container") &&
            node.classList.contains("mod-search-suggestion")
          ) {
            this.attachSearchOptionsToContainer(node);
          }
        }
      }
    });
    this.searchSuggestBodyObserver.observe(document.body, { childList: true });
    this.app.workspace.onLayoutReady(() =>
      this.refreshSearchHeadingHooks()
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () =>
        this.refreshSearchHeadingHooks()
      )
    );

    // 引用格式整理：正文右键快捷入口（与命令面板的「引用整理」一致）。
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, view) => {
        if (!(view instanceof MarkdownView)) return;
        if (this.settings.quoteFormatEnabled) {
          menu.addItem((item) =>
            item
              .setTitle("引用整理")
              .setIcon("quote")
              .onClick(() => this.formatQuote(editor))
          );
        }
        if (this.isClipBlockEnabled()) {
          menu.addItem((item) =>
            item
              .setTitle("粘贴=文本：折叠块")
              .setIcon("clipboard-paste")
              .onClick(() => this.pasteClipboardAsClipBlock(editor))
          );
        }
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

    // 大纲页点条目跳转后，补一次块长提示刷新（兜底）。
    // 用捕获阶段委托，即使条目内部阻止冒泡也能收到；只在点到大纲条目时执行，
    // 平时不挂高频监听，自然刷新仍保持原来的慢节奏。
    const outlineJumpHandler = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const outlineEl = target.closest(
        '.workspace-leaf-content[data-type="outline"]'
      );
      if (!outlineEl) return;
      const itemSelf = target.closest(".tree-item-self");
      if (!itemSelf || !outlineEl.contains(itemSelf)) return;
      this.scheduleOutlineLenHint();
    };
    document.addEventListener("click", outlineJumpHandler, true);
    this.register(() =>
      document.removeEventListener("click", outlineJumpHandler, true)
    );

    this.outlineStampObserver = new MutationObserver(() => {
      if (this.applyingOutlineLenHint || this.applyingClipOutline) return;
      this.scheduleOutlineStamp();
      this.applyOutlineLenHint();
    });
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
    this.updateClipEnhanceClass();
    // clip 折叠块状态必须在这里就绪：后面的 outline 同步和编辑器扩展
    // 会在注册后立刻使用它们，初始化晚了会抛 undefined 访问。
    this.clipStyleVersion = 0;
    this.dragClipOutline = null;
    this.expandedClips = new Set();
    this.clipBlockCache = new Map();
    this.applyingClipOutline = false;
    this.register(() => document.body.classList.remove(CLIP_ENHANCE_CLASS));
    this.register(() => {
      if (this.outlineRefreshTimer) clearTimeout(this.outlineRefreshTimer);
    });
    this.observeOutlineViews();
    this.scheduleOutlineStamp();
    void this.syncClipOutlineItems();

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () =>
        this.applyOutlineLenHint()
      )
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () =>
        this.applyOutlineLenHint()
      )
    );
    this.register(() => {
      if (this.outlineLenHintTimer) clearTimeout(this.outlineLenHintTimer);
      this.clearOutlineLenHint();
    });
    this.scheduleOutlineLenHint();

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        if (!this.settings.shareEnabled || !this.isNoteComposerEnabled()) return;
        if (!editor || typeof editor.getLine !== "function") return;
        const lineText = editor.getLine(editor.getCursor().line);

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

    // ===== 引用格式整理：clip 折叠块（实时预览替换） =====
    const clipPluginInstance = this;
    // 跨行替换装饰（把整个 ```clip 块换成折叠组件）会替换换行符，
    // CodeMirror 规定这类装饰必须由 StateField 提供，不能由 ViewPlugin 提供。
    // 所以这里用 StateField 注册，并用 WeakMap 缓存每份文档的块列表做增量重建。
    const clipStateCache = new WeakMap();

    const incrementClipBlocks = (blocks, changeSet, doc) => {
      const dirtyOld = [];
      const dirtyNew = [];
      changeSet.iterChangedRanges((fromA, toA, fromB, toB) => {
        dirtyOld.push({ from: fromA, to: toA });
        dirtyNew.push({ from: fromB, to: toB });
      });
      const kept = [];
      const rescan = [];
      for (const block of blocks) {
        const mapped = {
          ...block,
          openFrom: changeSet.mapPos(block.openFrom, 1),
          closeTo: changeSet.mapPos(block.closeTo, -1)
        };
        const hit = dirtyOld.some(
          (range) => block.closeTo > range.from && block.openFrom < range.to
        );
        (hit ? rescan : kept).push(mapped);
      }
      const spans = [];
      for (const range of dirtyNew) {
        spans.push(clipScanSpan(doc, range.from, range.to));
      }
      for (const block of rescan) {
        spans.push(clipScanSpan(doc, block.openFrom, block.closeTo));
      }
      const mergedSpans = mergeClipScanSpans(spans);
      const scanned = [];
      for (const span of mergedSpans) {
        scanned.push(...scanClipBlocks(doc, span.fromLine, span.toLine));
      }
      // kept 与 scanned 各自按 openFrom 升序，归并去重，避免整表排序。
      const keptStarts = new Set();
      for (const block of kept) keptStarts.add(block.openFrom);
      const merged = [];
      let keptIndex = 0;
      let scannedIndex = 0;
      while (keptIndex < kept.length || scannedIndex < scanned.length) {
        const takeKept =
          scannedIndex >= scanned.length ||
          (keptIndex < kept.length &&
            kept[keptIndex].openFrom <= scanned[scannedIndex].openFrom);
        if (takeKept) {
          merged.push(kept[keptIndex]);
          keptIndex += 1;
        } else {
          const block = scanned[scannedIndex];
          scannedIndex += 1;
          if (!keptStarts.has(block.openFrom)) merged.push(block);
        }
      }
      return {
        blocks: merged,
        scanned,
        rescanCount: rescan.length,
        dirtyOld
      };
    };

    const clipFileOfState = (state) => {
      const info = state.field(editorInfoField, null);
      return info && info.file ? info.file.path : "";
    };

    const finishClipDeco = (doc, blocks, filePath) => {
      const entries = buildClipBlockEntries(
        clipPluginInstance,
        doc,
        blocks,
        filePath
      );
      const builder = new RangeSetBuilder();
      for (const entry of entries) {
        builder.add(entry.from, entry.to, entry.value);
      }
      return builder.finish();
    };

    const clipDecorationsField = StateField.define({
      create(state) {
        try {
          if (
            !clipPluginInstance.isClipBlockEnabled() ||
            !state.field(editorLivePreviewField, false)
          ) {
            clipStateCache.set(state, {
              version: clipPluginInstance.clipStyleVersion || 0,
              blocks: []
            });
            return RangeSet.empty;
          }
          const blocks = scanClipBlocks(state.doc, 1, state.doc.lines);
          clipStateCache.set(state, {
            version: clipPluginInstance.clipStyleVersion || 0,
            blocks
          });
          return finishClipDeco(state.doc, blocks, clipFileOfState(state));
        } catch (error) {
          clipPluginInstance.captureError("clip-state-create", error);
          clipStateCache.set(state, {
            version: clipPluginInstance.clipStyleVersion || 0,
            blocks: []
          });
          return RangeSet.empty;
        }
      },
      update(decoSet, tr) {
        try {
          const enabled = clipPluginInstance.isClipBlockEnabled();
          const live = tr.state.field(editorLivePreviewField, false);
          if (!enabled || !live) {
            clipStateCache.set(tr.state, {
              version: clipPluginInstance.clipStyleVersion || 0,
              blocks: []
            });
            return RangeSet.empty;
          }
          const version = clipPluginInstance.clipStyleVersion || 0;
          const prev = clipStateCache.get(tr.startState) || null;
          const filePath = clipFileOfState(tr.state);

          if (!tr.docChanged && prev && prev.version === version) {
            return decoSet;
          }
          if (!prev || prev.version !== version) {
            const blocks = scanClipBlocks(tr.state.doc, 1, tr.state.doc.lines);
            clipStateCache.set(tr.state, {
              version,
              blocks
            });
            return finishClipDeco(tr.state.doc, blocks, filePath);
          }
          const result = incrementClipBlocks(
            prev.blocks,
            tr.changes,
            tr.state.doc
          );
          clipStateCache.set(tr.state, {
            version,
            blocks: result.blocks
          });
          // 快速路径：编辑点没碰到任何折叠块（最常见），旧装饰整体平移即可。
          if (result.scanned.length === 0 && result.rescanCount === 0) {
            return decoSet.map(tr.changes);
          }
          // 装饰增量：未受影响的旧装饰随变化平移后原样保留（widget 相同，DOM 复用）；
          // 只有变化区域内的装饰被丢弃、由重扫结果重建。
          const mapped = decoSet.map(tr.changes);
          const entries = [];
          const keptStarts = new Set();
          const iter = mapped.iter();
          while (iter.value) {
            const { from, to, value } = iter;
            const hit = result.dirtyOld.some(
              (range) => to > range.from && from < range.to
            );
            if (!hit) {
              entries.push({ from, to, value });
              keptStarts.add(from);
            }
            iter.next();
          }
          const scannedBlocks = result.scanned.filter(
            (block) => !keptStarts.has(block.openFrom)
          );
          const scannedEntries = buildClipBlockEntries(
            clipPluginInstance,
            tr.state.doc,
            scannedBlocks,
            filePath
          );
          // 两者都已按 from 升序，归并即可，避免整表排序。
          const builder = new RangeSetBuilder();
          let keptIndex = 0;
          let scannedIndex = 0;
          while (
            keptIndex < entries.length ||
            scannedIndex < scannedEntries.length
          ) {
            let entry;
            if (
              scannedIndex >= scannedEntries.length ||
              (keptIndex < entries.length &&
                entries[keptIndex].from <= scannedEntries[scannedIndex].from)
            ) {
              entry = entries[keptIndex];
              keptIndex += 1;
            } else {
              entry = scannedEntries[scannedIndex];
              scannedIndex += 1;
            }
            builder.add(entry.from, entry.to, entry.value);
          }
          return builder.finish();
        } catch (error) {
          clipPluginInstance.captureError("clip-state-update", error);
          clipStateCache.set(tr.state, {
            version: clipPluginInstance.clipStyleVersion || 0,
            blocks: []
          });
          return RangeSet.empty;
        }
      },
      provide(field) {
        return EditorView.decorations.from(field);
      }
    });

    this.registerEditorExtension(clipDecorationsField);

    // 头部行的边框/白底样式：Obsidian 的 CodeMirror 对 line 装饰与代码块行组合有
    // 布局崩溃缺陷，所以行样式改由这个 ViewPlugin 直接维护 DOM class（只加样式，
    // 不提供任何装饰，不影响折叠装饰的 StateField 规则）。
    this.registerEditorExtension(
      ViewPlugin.fromClass(
        class {
          constructor(view) {
            this.applyClasses(view);
          }

          update(update) {
            if (
              update.docChanged ||
              update.viewportChanged
            ) {
              this.applyClasses(update.view);
            }
          }

          applyClasses(view) {
            const cached = clipStateCache.get(view.state);
            const blocks = cached ? cached.blocks : [];
            const info = view.state.field(editorInfoField, null);
            const filePath = info && info.file ? info.file.path : "";
            const doc = view.state.doc;
            const content = view.contentDOM;
            if (blocks.length === 0 || !content) return;

            const blockByPos = (pos) => {
              let low = 0;
              let high = blocks.length - 1;
              while (low <= high) {
                const mid = (low + high) >> 1;
                const block = blocks[mid];
                if (pos < block.openFrom) high = mid - 1;
                else if (pos > block.closeTo) low = mid + 1;
                else return block;
              }
              return null;
            };

            for (const child of content.children) {
              if (
                !child.classList ||
                !child.classList.contains("cm-line")
              ) {
                continue;
              }
              let pos = -1;
              try {
                pos = view.posAtDOM(child, 0);
              } catch (error) {
                continue;
              }
              pos = Math.min(Math.max(pos, 0), doc.length);
              const block = blockByPos(pos);
              const lineNum = doc.lineAt(pos).number;
              let wanted = [];
              if (
                block &&
                !clipPluginInstance.isClipExpandedByPath(
                  filePath,
                  block.title
                )
              ) {
                const openNum = doc.lineAt(block.openFrom).number;
                const closeNum = doc.lineAt(block.closeTo).number;
                const contentFirst = openNum + 1;
                const contentLast = closeNum - 1;
                const visibleLast = Math.min(contentLast, openNum + 4);
                if (lineNum >= contentFirst && lineNum <= visibleLast) {
                  wanted = ["valar-clip-l"];
                  if (lineNum === contentFirst) {
                    wanted.push("valar-clip-l-top", "valar-clip-l-title");
                  }
                  if (lineNum === visibleLast) {
                    wanted.push("valar-clip-l-bot");
                  }
                }
              }
              const current = Array.from(child.classList).filter((name) =>
                name.startsWith("valar-clip-l")
              );
              const same =
                current.length === wanted.length &&
                wanted.every((name) => child.classList.contains(name));
              if (same) continue;
              for (const name of current) child.classList.remove(name);
              for (const name of wanted) child.classList.add(name);
            }
          }
        }
      )
    );
    // 阅读视图：把 ```clip 代码块替换成标题 + 3 行预览的静态块（渲染时处理一次，无高频刷新）。
    this.registerMarkdownPostProcessor((element, context) => {
      if (!clipPluginInstance.isClipBlockEnabled()) return;
      const sourcePath =
        context && typeof context.sourcePath === "string"
          ? context.sourcePath
          : "";
      const pres = element.matches("pre")
        ? [element]
        : Array.from(element.querySelectorAll("pre"));
      for (const pre of pres) {
        const code = pre.querySelector("code.language-clip");
        if (!code) continue;
        const nonEmpty = (code.textContent || "")
          .split("\n")
          .map((line) => line.trimEnd())
          .filter((line) => line.trim() !== "");
        const title = nonEmpty[0] || "clip";
        const previewLines = nonEmpty.slice(1, 4);
        if (clipPluginInstance.isClipExpandedByPath(sourcePath, title)) continue;
        pre.replaceWith(
          buildClipBlockDom(title, previewLines, () => {
            const file =
              sourcePath
                ? clipPluginInstance.app.vault.getAbstractFileByPath(
                    sourcePath
                  )
                : null;
            clipPluginInstance.toggleClipExpanded(file, title);
            // 让阅读视图按新状态重新渲染
            clipPluginInstance.app.workspace.iterateAllLeaves((leaf) => {
              const view = leaf.view;
              if (
                view &&
                view.getViewType() === "markdown" &&
                view.previewMode &&
                typeof view.previewMode.rerender === "function"
              ) {
                view.previewMode.rerender(true);
              }
            });
          })
        );
      }
    });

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
    // 目的：压缩右上角程序开关按钮（最小化/最大化/关闭）占用的空间，
    // 让标题栏里「大纲、笔记属性」那一栏容器能显示得更全面。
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

  /**
   * 标签页去重：全库范围内已有该文件的标签页时，直接聚焦原有标签页。
   * 检查点放在打开动作的入口（用户点击一次只跑一次），不做任何定时刷新。
   */
  async focusExistingTab(file) {
    if (!(file instanceof TFile)) return false;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view && view.file && view.file.path === file.path) {
        await this.app.workspace.setActiveLeaf(leaf, { focus: true });
        return true;
      }
    }
    return false;
  }

  async openTabByMode(button, file) {
    if (await this.focusExistingTab(file)) return;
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
    this.settings.eraseStubbornRenderStyleEnabled =
      this.settings.eraseStubbornRenderStyleEnabled !== false;
    this.settings.codeFenceMode =
      this.settings.codeFenceMode === "loose" ? "loose" : "strict";
    this.settings.statusBarBacklinksEnabled =
      this.settings.statusBarBacklinksEnabled !== false;
    this.settings.sectionMoverEnabled = this.settings.sectionMoverEnabled !== false;
    this.settings.sectionMoverBlankLines = smClampBlankLines(this.settings.sectionMoverBlankLines);
    this.settings.outlineLenHintEnabled =
      this.settings.outlineLenHintEnabled !== false;
    const outlineScreenLines = Number(this.settings.outlineScreenLines);
    this.settings.outlineScreenLines = Number.isFinite(outlineScreenLines)
      ? Math.min(200, Math.max(10, Math.round(outlineScreenLines)))
      : DEFAULT_SETTINGS.outlineScreenLines;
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
    this.settings.clipBlockEnabled =
      this.settings.clipBlockEnabled !== false;
    this.settings.searchFnOrder = Array.isArray(this.settings.searchFnOrder)
      ? this.settings.searchFnOrder.filter(
          (id) =>
            typeof id === "string" &&
            SEARCH_FN_ITEMS.some((item) => item.id === id)
        )
      : [];
    const newDefaultSelected = SEARCH_FN_ITEMS.slice(0, 6).map(
      (item) => item.id
    );
    if (!Array.isArray(this.settings.searchFnSelected)) {
      // 默认打钩前六个函数（排序对齐原版：path/file/tag/line/section/[property]）。
      this.settings.searchFnSelected = newDefaultSelected.slice();
    } else {
      this.settings.searchFnSelected = this.settings.searchFnSelected.filter(
        (id) =>
          typeof id === "string" &&
          SEARCH_FN_ITEMS.some((item) => item.id === id)
      );
      // 旧版默认五件套的存量数据迁移到新版默认（未拖动过排序才算“未改过”）。
      const legacyDefault = ["keyword", "phrase", "exclude", "or", "path"];
      const orderEmpty =
        !Array.isArray(this.settings.searchFnOrder) ||
        this.settings.searchFnOrder.length === 0;
      if (
        orderEmpty &&
        this.settings.searchFnSelected.length === legacyDefault.length &&
        legacyDefault.every((id) => this.settings.searchFnSelected.includes(id))
      ) {
        this.settings.searchFnSelected = newDefaultSelected.slice();
      }
    }
    const copyImageWidth = Number(this.settings.copyImageWidth);
    this.settings.copyImageWidth = Number.isFinite(copyImageWidth)
      ? Math.min(1200, Math.max(200, Math.round(copyImageWidth)))
      : DEFAULT_SETTINGS.copyImageWidth;
    const minChars = Number(this.settings.wrapMinChars);
    this.settings.wrapMinChars = Number.isFinite(minChars)
      ? Math.max(0, Math.round(minChars))
      : DEFAULT_SETTINGS.wrapMinChars;
  }

  restartRefreshTimer() {
    this.stopRefreshTimer();
    this.refreshTimer = window.setInterval(() => {
      this.refresh();
      this.scheduleOutlineLenHint();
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
    this.syncStrictFenceRuntime();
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
    this.updateClipEnhanceClass();
    this.clipStyleVersion = (this.clipStyleVersion || 0) + 1;
    this.scheduleOutlineStamp();
    this.refreshModeSwitcherButtons();
    this.scheduleOutlineLenHint();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const cm = leaf.view && leaf.view.editor && leaf.view.editor.cm;
      if (cm && typeof cm.dispatch === "function") cm.dispatch({});
    }
    if (
      this.lastCodeFenceMode !== this.settings.codeFenceMode ||
      this.lastEraseEnabled !== this.settings.eraseStubbornRenderStyleEnabled
    ) {
      this.refreshStrictFenceViews();
    }
    this.lastCodeFenceMode = this.settings.codeFenceMode;
    this.lastEraseEnabled = this.settings.eraseStubbornRenderStyleEnabled;
  }

  /**
   * 惰性保存搜索函数顺序：只把 searchFnOrder 写进 data.json，
   * 不跑 saveSettings 的那一串全局刷新（大纲、物候、标签页等），
   * 新顺序在重新加载插件后由各消费方读取，不占运行性能。
   */
  async saveSearchFnOrder(order) {
    this.settings.searchFnOrder = Array.isArray(order) ? order.slice() : [];
    await this.saveData(this.settings);
    this.refreshSearchOptionsPopovers();
  }

  /** 打钩的搜索函数，按 searchFnOrder 排序；未进排序数组的按默认顺序排在末尾。 */
  getSelectedSearchFnItems() {
    const known = new Map(
      SEARCH_FN_ITEMS.map((definition) => [definition.id, definition])
    );
    const selected = new Set(this.settings.searchFnSelected || []);
    const order = (this.settings.searchFnOrder || []).filter(
      (id) => known.has(id) && selected.has(id)
    );
    const tail = SEARCH_FN_ITEMS.filter(
      (definition) => selected.has(definition.id) && !order.includes(definition.id)
    ).map((definition) => definition.id);
    return order.concat(tail).map((id) => known.get(id)).filter(Boolean);
  }

  /** 轻量保存打钩列表，并刷新已打开的搜索选项弹层。 */
  async saveSearchFnSelection(ids) {
    this.settings.searchFnSelected = Array.isArray(ids) ? ids.slice() : [];
    await this.saveData(this.settings);
    this.refreshSearchOptionsPopovers();
  }

  refreshSearchOptionsPopovers() {
    for (const container of document.querySelectorAll(
      ".suggestion-container.mod-search-suggestion"
    )) {
      if (!container.isConnected) continue;
      container
        .querySelectorAll(
          ".valar-search-option-group, .valar-search-option-row"
        )
        .forEach((node) => node.remove());
      this.injectSearchOptions(container);
    }
  }

  /** 把带 $0 光标位的写法模板插进搜索输入框并触发搜索。 */
  insertSearchFnTemplate(input, template) {
    if (!input || !template) return;
    const pos =
      input.selectionStart == null
        ? input.value.length
        : Math.min(input.selectionStart, input.value.length);
    const marker = template.indexOf("$0");
    const body =
      marker >= 0
        ? template.slice(0, marker) + template.slice(marker + 2)
        : template;
    const caret = pos + (marker >= 0 ? marker : body.length);
    input.value = body;
    input.setSelectionRange(caret, caret);
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /**
   * 给官方搜索建议容器挂上内容观察器并注入一次。
   * 官方弹层容器是复用的，body 观察器只在「打开」时触发一次；
   * 输入后清空会重绘列表但不再触发挂载事件，因此观察容器内容，
   * 官方重绘把注入条目清掉后自动补注入（组还在就跳过，防止自触发循环）。
   */
  attachSearchOptionsToContainer(container) {
    if (!container || !container.isConnected) return;
    this.injectSearchOptions(container);
    if (this.searchSuggestObservers.has(container)) return;
    const observer = new MutationObserver(() => {
      if (!container.isConnected) return;
      if (!container.querySelector(".valar-search-option-group")) {
        this.injectSearchOptions(container);
      }
    });
    observer.observe(container, { childList: true, subtree: true });
    this.searchSuggestObservers.set(container, observer);
  }

  /** 聚焦且值为空的搜索输入框；没有则返回 null（不注入）。 */
  findEmptyFocusedSearchInput() {
    for (const leaf of this.app.workspace.getLeavesOfType("search")) {
      const component = leaf.view && leaf.view.searchComponent;
      if (
        component &&
        component.inputEl &&
        document.activeElement === component.inputEl &&
        component.inputEl.value === ""
      ) {
        return component.inputEl;
      }
    }
    return null;
  }

  /**
   * 搜索选项：把打钩的搜索函数按顺序渲染成组，接管官方同名组的位置
   * （隐藏官方「搜索选项」组与其操作符行，搜索历史组保留），
   * 组名与说明跟随官方中文；条目结构照抄官方（suggestion-item.mod-complex），
   * 点击条目把写法插入搜索输入框并触发搜索。一个函数都没打钩时不注入（不留空组）。
   */
  injectSearchOptions(container) {
    if (!container || !container.isConnected) return;
    if (container.querySelector(".valar-search-option-group")) return;
    const items = this.getSelectedSearchFnItems();
    if (items.length === 0) return;
    const inputEl = this.findEmptyFocusedSearchInput();
    if (!inputEl) return;
    const suggestionEl = container.querySelector(":scope > .suggestion");
    if (!suggestionEl) return;

    this.hideOfficialSearchOptions(suggestionEl);

    const fragment = document.createDocumentFragment();
    const group = document.createElement("div");
    group.className =
      "suggestion-item mod-complex mod-group valar-search-option-group";
    const groupTitle = group
      .createDiv("suggestion-content")
      .createDiv("suggestion-title");
    groupTitle.addClass("list-item-part", "mod-extended");
    groupTitle.createSpan({ text: SEARCH_OPTION_GROUP_LABEL });
    const groupIcon = group
      .createDiv("suggestion-aux")
      .createDiv("list-item-part search-suggest-icon clickable-icon");
    setIcon(groupIcon, "lucide-info");
    groupIcon.setAttribute("aria-label", SEARCH_OPTION_GROUP_TOOLTIP);
    groupIcon.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      window.open(SEARCH_OPTION_HELP_URL, "_blank");
    });
    group.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    group.addEventListener("mousemove", (event) => event.stopPropagation());
    fragment.appendChild(group);

    for (const definition of items) {
      const item = document.createElement("div");
      item.className =
        "suggestion-item mod-complex search-suggest-item valar-search-option-row";
      const title = item
        .createDiv("suggestion-content")
        .createDiv("suggestion-title");
      const suggest = definition.suggest || {
        name: definition.op,
        info: ""
      };
      title.createSpan({ text: suggest.name });
      title.createSpan({
        cls: "search-suggest-info-text",
        text: suggest.info
      });
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.insertSearchFnTemplate(inputEl, definition.insert || "");
      });
      item.addEventListener("mousemove", (event) => event.stopPropagation());
      fragment.appendChild(item);
    }
    suggestionEl.prepend(fragment);
  }

  /**
   * 接管官方同名组：隐藏官方「搜索选项」组与其后的操作符行，
   * 遇到下一个组（搜索历史）即停止，历史条目仍正常显示。
   */
  hideOfficialSearchOptions(suggestionEl) {
    const children = Array.from(suggestionEl.children);
    let hiding = false;
    for (const child of children) {
      if (
        child.classList.contains("valar-search-option-group") ||
        child.classList.contains("valar-search-option-row")
      ) {
        continue;
      }
      if (!hiding && child.classList.contains("mod-group")) {
        hiding = true;
        child.style.display = "none";
        continue;
      }
      if (hiding) {
        if (child.classList.contains("mod-group")) break;
        if (child.classList.contains("search-suggest-item")) {
          child.style.display = "none";
        }
      }
    }
  }

  /**
   * 正文样式增强（C）：「擦除：顽固渲染样式」。
   * 把每个选中区域里的所有 * 与 _ 删掉，其它字符一律不动；
   * 字符级擦除、不识别成对：不对称/单边标记（如 *半边、半边*、_半截）同样删除。
   * 官方「清除格式」按对称配对识别，单边/不对称标记容易漏掉，还会误伤 - 无序列表等
   * 有用样式；本函数不配对、无差别删除 * 与 _，正好覆盖官方漏掉的残留。
   * 多个选区合并进一次 editor.transaction，Ctrl+Z 一步撤销。
   */
  eraseStubbornRenderStyles(editor) {
    if (!this.settings.eraseStubbornRenderStyleEnabled) return;
    if (!editor) return;
    const selections =
      typeof editor.listSelections === "function"
        ? editor.listSelections()
        : null;
    const changes = [];
    if (selections && selections.length > 0) {
      for (const sel of selections) {
        let from = sel.anchor;
        let to = sel.head;
        if (
          from.line > to.line ||
          (from.line === to.line && from.ch > to.ch)
        ) {
          const swap = from;
          from = to;
          to = swap;
        }
        const text = editor.getRange(from, to);
        const cleaned = text.replace(/[*_]/g, "");
        if (cleaned !== text) {
          changes.push({ from, to, text: cleaned });
        }
      }
    } else if (typeof editor.getSelection === "function") {
      const text = editor.getSelection();
      const cleaned = text.replace(/[*_]/g, "");
      if (cleaned !== text) {
        editor.replaceSelection(cleaned);
        return;
      }
    }
    if (changes.length === 0) return;
    if (typeof editor.transaction === "function") {
      editor.transaction({ changes });
    } else {
      for (const change of changes) {
        editor.replaceRange(change.text, change.from, change.to);
      }
    }
  }

  /** 同步严格围栏运行时开关：C 总开关开启且模式为 strict 时才生效。 */
  syncStrictFenceRuntime() {
    strictFenceRuntime.enabled =
      this.settings.eraseStubbornRenderStyleEnabled === true &&
      this.settings.codeFenceMode === "strict";
  }

  /**
   * 阅读视图的严格围栏修复：扫描原文，找到第一个未闭合的围栏，
   * 把被它吞掉的代码块整体替换为「围栏行按普通文本 + 后续内容正常渲染」的结果。
   * 已闭合的代码块完全不动，也不注册/占用任何代码语言标识符。
   */
  async strictCodeFencePostProcessor(element, context) {
    if (!strictFenceRuntime.enabled) return;
    const sourcePath =
      context && typeof context.sourcePath === "string"
        ? context.sourcePath
        : "";
    if (!sourcePath.endsWith(".md")) return;
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile)) return;
    let text;
    try {
      text = await this.app.vault.cachedRead(file);
    } catch (error) {
      return;
    }
    const fence = findUnclosedFence(text);
    if (!fence) return;
    const lines = text.split("\n");
    let sectionEnd = lines.length;
    for (let i = fence.line + 1; i < lines.length; i++) {
      if (/^#{1,6}[ \t]/.test(lines[i])) {
        sectionEnd = i;
        break;
      }
    }
    const expected = lines.slice(fence.line + 1, sectionEnd).join("\n");
    const normalize = (value) =>
      String(value || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    const pres = element.matches("pre")
      ? [element]
      : Array.from(element.querySelectorAll("pre"));
    for (const pre of pres) {
      const code = pre.querySelector("code");
      if (!code) continue;
      if (normalize(code.textContent) !== normalize(expected)) continue;
      const neutral = `<span>${escapeHtmlText(lines[fence.line])}</span>`;
      const fixedText =
        neutral + "\n" + lines.slice(fence.line + 1, sectionEnd).join("\n");
      const holder = createDiv();
      try {
        await MarkdownRenderer.render(
          this.app,
          fixedText,
          holder,
          sourcePath,
          this
        );
        pre.replaceWith(holder);
      } catch (error) {
        /* 渲染失败时保留原生结果 */
      }
      break;
    }
  }

  /** 围栏模式变化后刷新已打开的编辑器与阅读视图。 */
  refreshStrictFenceViews() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (
        view &&
        view.previewMode &&
        typeof view.previewMode.rerender === "function"
      ) {
        try {
          view.previewMode.rerender(true);
        } catch (error) {
          /* 忽略 */
        }
      }
      const cm = view && view.editor && view.editor.cm;
      if (cm && typeof cm.dispatch === "function") cm.dispatch({});
    }
  }

  /** 取编辑器中光标所在的词（中文连续文本也算一个词）；取不到返回空串。 */
  wordAtCursor(editor) {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const cm = view && view.editor && view.editor.cm;
    if (!cm || !cm.state || typeof cm.state.wordAt !== "function") return "";
    const cursor = editor.getCursor();
    const line = cm.state.doc.line(cursor.line + 1);
    const pos = Math.min(line.from + cursor.ch, line.to);
    const range = cm.state.wordAt(pos);
    if (!range) return "";
    return cm.state.sliceDoc(range.from, range.to).trim();
  }

  /**
   * 搜索=标题：把关键词转成「只搜标题行」的正则并打开全局搜索。
   * 优先走核心搜索插件的 openGlobalSearch；失败时退回已打开的搜索叶子；
   * 关键词为空时弹输入框。
   */
  async runHeadingSearch(text) {
    const query = buildHeadingSearchQuery(text);
    if (!query) {
      new HeadingSearchModal(this.app, this).open();
      return;
    }
    try {
      const searchPlugin = this.app.internalPlugins.getPluginById(
        "global-search"
      );
      if (
        searchPlugin &&
        searchPlugin.instance &&
        typeof searchPlugin.instance.openGlobalSearch === "function"
      ) {
        searchPlugin.instance.openGlobalSearch(query);
        window.setTimeout(() => this.refreshSearchHeadingHooks(), 0);
        return;
      }
    } catch (error) {
      /* 核心搜索不可用时退回已有搜索叶子 */
    }
    const leaf = this.app.workspace.getLeavesOfType("search")[0];
    if (leaf && leaf.view && typeof leaf.view.setQuery === "function") {
      await this.app.workspace.setActiveLeaf(leaf, { focus: true });
      leaf.view.setQuery(query);
      return;
    }
    new Notice("无法打开全局搜索，请手动输入：" + query);
  }

  /**
   * 搜索增强（L）：heading: 函数挂载。
   * 覆盖搜索输入组件的实例 getValue，把查询里的 heading: 词元翻译成标题行正则，
   * 输入框里仍显示用户敲的原始写法；view.getQuery 返回原始值，
   * 保证布局保存 / 最近搜索里存的是原始写法而不是翻译后的正则。
   */
  hookSearchHeadingInView(view) {
    if (!view || view.__valarSearchHeadingHooked) return;
    const component = view.searchComponent;
    if (
      !component ||
      !component.inputEl ||
      typeof component.getValue !== "function"
    ) {
      return;
    }
    const originalGetValue = component.getValue;
    const originalGetQuery =
      typeof view.getQuery === "function" ? view.getQuery : null;
    const originalSaveSearch =
      typeof view.saveSearch === "function" ? view.saveSearch : null;
    const originalRequestSaveSearch = view.requestSaveSearch;

    component.getValue = function () {
      return translateHeadingQuery(originalGetValue.call(component));
    };
    if (originalGetQuery) {
      view.getQuery = function () {
        return component.inputEl.value;
      };
    }
    if (originalSaveSearch) {
      view.saveSearch = function () {
        const raw = (component.inputEl && component.inputEl.value) || "";
        if (!raw) return;
        let list = view.app.loadLocalStorage("recent-searches");
        if (!Array.isArray(list)) list = [];
        const index = list.indexOf(raw);
        if (index >= 0) list.splice(index, 1);
        list.unshift(raw);
        if (list.length > 20) list.length = 20;
        view.app.saveLocalStorage("recent-searches", list);
      };
      let recentTimer = null;
      view.requestSaveSearch = function () {
        if (recentTimer) clearTimeout(recentTimer);
        recentTimer = window.setTimeout(() => {
          recentTimer = null;
          view.saveSearch();
        }, 5000);
      };
    }
    view.__valarSearchHeadingHooked = true;
    this.searchHeadingHooks.set(view, {
      component,
      originalGetValue,
      originalGetQuery,
      originalSaveSearch,
      originalRequestSaveSearch
    });
  }

  refreshSearchHeadingHooks() {
    for (const leaf of this.app.workspace.getLeavesOfType("search")) {
      const view = leaf.view;
      if (!view) continue;
      this.hookSearchHeadingInView(view);
      // 视图刚创建时 searchComponent 可能还没挂上，做有限次短延迟重试。
      if (!view.__valarSearchHeadingHooked) {
        const tries = view.__valarSearchHookTries || 0;
        if (tries < 10) {
          view.__valarSearchHookTries = tries + 1;
          window.setTimeout(() => this.refreshSearchHeadingHooks(), 300);
        }
      }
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

    if (itemEl.classList.contains("valar-clip-outline-item")) {
      const info = this.getOutlineInfoForEl(outlineEl);
      if (!info) return;
      const openLine = Number(itemEl.getAttribute("data-clip-line") || "0");
      const closeLine = Number(
        itemEl.getAttribute("data-clip-close-line") || "-1"
      );
      const title = itemEl.getAttribute("data-clip-title") || "clip";
      event.preventDefault();
      event.stopPropagation();
      const menu = new Menu();
      menu.addItem((item) =>
        item
          .setTitle("复制正文=文本：折叠块")
          .setIcon("copy")
          .onClick(() =>
            void this.copyClipBlockText(info.file, openLine, closeLine)
          )
      );
      menu.addItem((item) =>
        item
          .setTitle("复制文件地址=文本")
          .setIcon("map-pin")
          .onClick(() => void this.copyFileAddress(info.file))
      );
      menu.addSeparator();
      const expanded = this.isClipExpanded(info.file, title);
      menu.addItem((item) =>
        item
          .setTitle(expanded ? "折叠：折叠块" : "展开：折叠块")
          .setIcon(expanded ? "minimize-2" : "maximize-2")
          .onClick(() => this.toggleClipExpanded(info.file, title))
      );
      menu.showAtPosition({ x: event.clientX, y: event.clientY });
      return;
    }

    const found = this.matchOutlineHeading(outlineEl, itemEl, headingText);
    if (!found) return;

    event.preventDefault();
    event.stopPropagation();
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("复制标题=文本：整页大纲")
        .setIcon("list-tree")
        .onClick(() => void this.copyPageOutlineForFile(found.file))
    );
    menu.addItem((item) =>
      item
        .setTitle("复制正文=文本：所在标题+下级")
        .setIcon("copy")
        .onClick(() =>
          void this.copyHeadingContent(
            found.file,
            found.heading.position && found.heading.position.start
              ? found.heading.position.start.line
              : 0
          )
        )
    );
    menu.addItem((item) =>
      item
        .setTitle("复制正文=图片：所在标题+下级")
        .setIcon("image")
        .onClick(() =>
          void this.copyHeadingImage(
            found.file,
            found.heading.position && found.heading.position.start
              ? found.heading.position.start.line
              : 0
          )
        )
    );
    menu.addItem((item) =>
      item
        .setTitle("复制文件地址=文本")
        .setIcon("map-pin")
        .onClick(() => void this.copyFileAddress(found.file))
    );
    menu.addSeparator();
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
    menu.addItem((item) =>
      item
        .setTitle("删除本标题")
        .setIcon("trash")
        .onClick(() => void this.runOutlineHeadingDelete(found.file, found.heading))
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
            .setTitle("去除临时标记 ❓")
            .setIcon("lucide-circle-help")
            .onClick(() => {
              markers.delete(markerKey);
              this.applyOutlineMarkers();
            })
        );
      } else {
        menu.addItem((item) =>
          item
            .setTitle("增加临时标记 ❓")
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

      const items = Array.from(
        view.containerEl.querySelectorAll(
          ".tree-item:not(.valar-clip-outline-item)"
        )
      );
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
      void this.syncClipOutlineItems();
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
      if (!el.dataset.valarOutlineScrollBound) {
        el.dataset.valarOutlineScrollBound = "true";
        let pendingScroll = false;
        // 滚动会让条目在面板里移动，圆点要跟着重贴面板右缘；
        // 捕获阶段监听 + rAF 节流，只重排位置、不重算块长。
        el.addEventListener(
          "scroll",
          () => {
            if (pendingScroll) return;
            pendingScroll = true;
            window.requestAnimationFrame(() => {
              pendingScroll = false;
              this.applyOutlineLenHint();
            });
          },
          true
        );
      }
    }
  }

  updateOutlineEnhanceClass() {
    document.body.classList.toggle(
      OUTLINE_ENHANCE_CLASS,
      this.isNoteComposerEnabled()
    );
  }

  updateClipEnhanceClass() {
    document.body.classList.toggle(
      CLIP_ENHANCE_CLASS,
      this.isClipBlockEnabled()
    );
  }

  /** 折叠块依赖 F（局部分享）；F 又依赖 D。上游任一关闭时折叠块整体停用。 */
  isClipBlockEnabled() {
    return (
      this.settings.clipBlockEnabled !== false &&
      this.settings.shareEnabled !== false &&
      this.isNoteComposerEnabled()
    );
  }

  isClipExpandedByPath(filePath, title) {
    if (!this.expandedClips) return false;
    return this.expandedClips.has(`${filePath}::${title}`);
  }

  isClipExpanded(file, title) {
    if (!file) return false;
    return this.isClipExpandedByPath(file.path, title);
  }

  toggleClipExpanded(file, title) {
    if (!file) return;
    const key = `${file.path}::${title}`;
    if (this.expandedClips.has(key)) {
      this.expandedClips.delete(key);
    } else {
      this.expandedClips.add(key);
    }
    this.clipStyleVersion = (this.clipStyleVersion || 0) + 1;
    // StateField 只在编辑器事务时重算：派发空事务让所有打开的编辑器
    // 重新生成折叠装饰（展开的块恢复成普通代码块）。
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const cm = leaf.view && leaf.view.editor && leaf.view.editor.cm;
      if (cm && typeof cm.dispatch === "function") {
        cm.dispatch({});
      }
    }
    void this.syncClipOutlineItems();
  }

  /**
   * 大纲树顶级条目的容器。新版本 Obsidian 大纲 DOM 没有 .tree class：
   * 树根的 childrenEl 是一个挂在视图 contentEl 下的匿名 div。
   * 优先读视图实例的 tree.rootEl.childrenEl，取不到时退回 DOM 查找。
   */
  getOutlineTreeContainer(el, view) {
    let rootEl = null;
    if (view && view.tree) {
      rootEl = view.tree.rootEl || view.tree.root || null;
      if (!rootEl && view.tree.infinityScroll) {
        rootEl = view.tree.infinityScroll.rootEl || null;
      }
    }
    if (
      rootEl &&
      rootEl.childrenEl &&
      rootEl.childrenEl.isConnected
    ) {
      return rootEl.childrenEl;
    }
    const firstTopItem = el.querySelector(".tree-item");
    if (
      firstTopItem &&
      firstTopItem.parentElement &&
      !firstTopItem.parentElement.closest(".tree-item")
    ) {
      return firstTopItem.parentElement;
    }
    return null;
  }

  /** 读文件并扫描其中的 ```clip 块；按 mtime 缓存，避免大纲同步频繁读文件。 */
  async getClipBlocksForFile(file) {
    if (!(file instanceof TFile)) return [];
    let mtime = 0;
    try {
      mtime = (file.stat && file.stat.mtime) || 0;
    } catch (error) {
      /* 拿不到 mtime 就按 0 处理，缓存失效走重读 */
    }
    const cached = this.clipBlockCache.get(file.path);
    if (cached && cached.mtime === mtime) return cached.blocks;
    try {
      const text = await this.app.vault.cachedRead(file);
      const blocks = scanClipBlocksFromText(text);
      this.clipBlockCache.set(file.path, { mtime, blocks });
      return blocks;
    } catch (error) {
      console.warn("[valar-style-enhancement] 读取折叠块失败", error);
      return [];
    }
  }

  /**
   * 把每个 ```clip 块作为独立顶级条目插入大纲页面：
   * 块按行号定位：位于「其后第一个标题」的顶级条目之前；若它夹在前一个标题和其子标题之间，
   * 则放到前一个标题的整个子树之后，保持顶级不被框住，
   * 不缩进、不包含子项；点击条目在编辑器里跳到对应行。
   */
  async syncClipOutlineItems() {
    if (this.applyingClipOutline) return;
    if (!this.isClipBlockEnabled()) {
      for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
        const el = leaf.view && leaf.view.containerEl;
        if (!el) continue;
        el.querySelectorAll(".valar-clip-outline-item").forEach((node) =>
          node.remove()
        );
      }
      return;
    }
    this.applyingClipOutline = true;
    try {
      for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
        const view = leaf.view;
        const el = view && view.containerEl;
        if (!el) continue;
        const info = this.getOutlineInfoForEl(el);
        if (!info) continue;
        const treeRoot = this.getOutlineTreeContainer(el, view);
        if (!treeRoot) continue;

        if (!treeRoot.dataset.valarClipDropBound) {
          treeRoot.dataset.valarClipDropBound = "true";
          treeRoot.addEventListener("dragover", (event) => {
            if (!this.dragClipOutline) return;
            const targetItem =
              event.target instanceof Element
                ? event.target.closest(".tree-item")
                : null;
            if (!targetItem) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            treeRoot
              .querySelectorAll(".valar-clip-drop-target")
              .forEach((node) =>
                node.classList.remove("valar-clip-drop-target")
              );
            targetItem.classList.add("valar-clip-drop-target");
          });
          treeRoot.addEventListener("dragleave", (event) => {
            const targetItem =
              event.target instanceof Element
                ? event.target.closest(".tree-item")
                : null;
            if (targetItem) {
              targetItem.classList.remove("valar-clip-drop-target");
            }
          });
          treeRoot.addEventListener("drop", (event) => {
            const drag = this.dragClipOutline;
            this.dragClipOutline = null;
            if (!drag) return;
            event.preventDefault();
            const targetItem =
              event.target instanceof Element
                ? event.target.closest(".tree-item")
                : null;
            if (!targetItem) return;
            treeRoot
              .querySelectorAll(".valar-clip-drop-target")
              .forEach((node) =>
                node.classList.remove("valar-clip-drop-target")
              );
            let targetLine = null;
            if (targetItem.classList.contains("valar-clip-outline-item")) {
              const line = Number(targetItem.getAttribute("data-clip-line"));
              if (Number.isFinite(line)) targetLine = line;
            } else {
              const inner = targetItem.firstElementChild
                ? targetItem.firstElementChild.querySelector(".tree-item-inner")
                : null;
              const text = inner ? inner.textContent.trim() : "";
              const info = this.getOutlineInfoForEl(el);
              const heading = info
                ? this.matchHeadingByOutlineItem(
                    el,
                    targetItem,
                    text,
                    info.headings
                  )
                : null;
              if (heading && heading.position && heading.position.start) {
                targetLine = heading.position.start.line;
              }
            }
            if (targetLine == null) return;
            if (
              targetItem.classList.contains("valar-clip-outline-item") &&
              drag.openLine === targetLine
            ) {
              return;
            }
            void this.moveClipBlockInFile(
              drag.file,
              drag.openLine,
              drag.closeLine,
              targetLine
            );
          });
        }

        const headings = info.headings || [];
        const itemIndex = new Map();
        for (const itemEl of el.querySelectorAll(
          ".tree-item:not(.valar-clip-outline-item)"
        )) {
          const inner = itemEl.firstElementChild
            ? itemEl.firstElementChild.querySelector(".tree-item-inner")
            : null;
          const text = inner ? inner.textContent.trim() : "";
          if (!text) continue;
          const heading = this.matchHeadingByOutlineItem(
            el,
            itemEl,
            text,
            headings
          );
          if (heading) itemIndex.set(heading, itemEl);
        }

        const blocks = await this.getClipBlocksForFile(info.file);
        const signature = (block) =>
          `${block.openLine}::${block.closeLine}::${block.title || "clip"}`;
        const existing = Array.from(
          el.querySelectorAll(".valar-clip-outline-item")
        ).map(
          (node) =>
            `${node.getAttribute("data-clip-line")}::${node.getAttribute(
              "data-clip-close-line"
            )}::${node.getAttribute("data-clip-title")}::${node.getAttribute(
              "data-expanded"
            )}`
        );
        const target = blocks.map(
          (block) =>
            `${signature(block)}::${this.isClipExpanded(
              info.file,
              block.title
            )}`
        );
        const unchanged =
          existing.length === target.length &&
          existing.every((value, index) => value === target[index]);
        if (unchanged) continue;

        el.querySelectorAll(".valar-clip-outline-item").forEach((node) =>
          node.remove()
        );

        for (const block of blocks) {
          const nextHeading = headings.find(
            (heading) =>
              heading.position &&
              heading.position.start &&
              heading.position.start.line > block.openLine
          );
          let prevHeading = null;
          for (const heading of headings) {
            const line =
              heading.position &&
              heading.position.start &&
              heading.position.start.line;
            if (typeof line === "number" && line < block.openLine) {
              prevHeading = heading;
            }
          }
          const anchorItem = nextHeading
            ? itemIndex.get(nextHeading) || null
            : null;
          const prevItem = prevHeading
            ? itemIndex.get(prevHeading) || null
            : null;
          const item = buildClipOutlineItemDom(this, block, info.file);
          item.setAttribute(
            "data-expanded",
            this.isClipExpanded(info.file, block.title) ? "true" : "false"
          );

          const topOf = (startItem) => {
            let top = startItem;
            while (
              top &&
              top.parentElement &&
              top.parentElement !== treeRoot
            ) {
              const parentItem = top.parentElement.closest(".tree-item");
              if (!parentItem) break;
              top = parentItem;
            }
            return top && top.parentElement === treeRoot ? top : null;
          };

          if (!nextHeading) {
            treeRoot.appendChild(item);
          } else if (
            prevItem &&
            prevHeading.level < nextHeading.level
          ) {
            // 块夹在前一个标题与其子标题之间：放到前一个标题的整个子树之后，保持顶级不被框住。
            const prevTop = topOf(prevItem);
            if (prevTop) {
              prevTop.insertAdjacentElement("afterend", item);
            } else {
              treeRoot.appendChild(item);
            }
          } else {
            const nextTop = topOf(anchorItem);
            if (nextTop) {
              treeRoot.insertBefore(item, nextTop);
            } else {
              treeRoot.appendChild(item);
            }
          }
        }
      }
    } catch (error) {
      console.warn("[valar-style-enhancement] 同步大纲折叠块失败", error);
    } finally {
      this.applyingClipOutline = false;
    }
  }

  /** 复制大纲里某个折叠块的完整源码（含 ```clip 围栏），粘贴到别处仍是折叠块。 */
  async copyClipBlockText(file, openLine, closeLine) {
    if (!(file instanceof TFile)) return;
    try {
      const lines = (await this.app.vault.cachedRead(file))
        .replace(/\r\n?/g, "\n")
        .split("\n");
      const start = Math.max(0, Math.min(openLine, lines.length - 1));
      let end = closeLine >= 0 && closeLine < lines.length ? closeLine : start;
      const openMatch = /^\s*(`{3,})\s*clip\b.*$/.exec(lines[start]);
      if (!openMatch) {
        new Notice("该折叠块已不存在，请刷新大纲后重试。");
        return;
      }
      const fenceLength = openMatch[1].length;
      const isClose = (line) => {
        const match = /^\s*(`{3,})\s*$/.exec(line);
        return !!match && match[1].length >= fenceLength;
      };
      if (end <= start || !isClose(lines[end])) {
        end = start + 1;
        while (end < lines.length && !isClose(lines[end])) {
          end += 1;
        }
      }
      const text = lines.slice(start, Math.min(end + 1, lines.length)).join("\n");
      await navigator.clipboard.writeText(text);
      new Notice("已复制折叠块正文。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制折叠块失败", error);
      new Notice("复制折叠块失败，请手动复制。");
    }
  }

  /**
   * 大纲页面拖动折叠块重组：把整块源码挪到目标行之前（可撤销）。
   * 完成后只刷新大纲里的折叠块条目，不重绘行数圆点（避免大文件卡顿）。
   */
  async moveClipBlockInFile(file, fromLine, closeLine, targetLine) {
    if (!(file instanceof TFile)) return;
    const { editor } = await this.openEditorAtHeading(
      file,
      Math.max(0, fromLine)
    );
    if (!editor) return;
    try {
      const lines = editor.getValue().replace(/\r\n?/g, "\n").split("\n");
      const start = Math.max(0, Math.min(fromLine, lines.length - 1));
      const openMatch = /^\s*(`{3,})\s*clip\b.*$/.exec(lines[start]);
      if (!openMatch) {
        new Notice("折叠块位置已变化，请先刷新大纲再拖动。");
        return;
      }
      const fenceLength = openMatch[1].length;
      const isClose = (line) => {
        const match = /^\s*(`{3,})\s*$/.exec(line);
        return !!match && match[1].length >= fenceLength;
      };
      let end =
        closeLine >= 0 && closeLine < lines.length ? closeLine : start;
      if (!isClose(lines[end])) {
        end = start + 1;
        while (end < lines.length && !isClose(lines[end])) {
          end += 1;
        }
      }
      if (end >= lines.length) {
        new Notice("找不到折叠块的结束围栏，未移动。");
        return;
      }

      const blockLines = lines.slice(start, end + 1);
      const merged = lines.slice(0, start).concat(lines.slice(end + 1));
      let insertAt = Math.max(0, Math.min(targetLine, merged.length));
      if (targetLine > start) {
        insertAt = Math.max(0, insertAt - blockLines.length);
      }
      merged.splice(insertAt, 0, ...blockLines);
      editor.setValue(merged.join("\n"));
      editor.setCursor({
        line: Math.min(insertAt, Math.max(0, merged.length - 1)),
        ch: 0
      });
      new Notice("已移动折叠块。");
      this.clipBlockCache.delete(file.path);
      void this.syncClipOutlineItems();
    } catch (error) {
      console.error("[valar-style-enhancement] 大纲拖动折叠块失败", error);
      new Notice("移动折叠块失败，请手动处理。");
    }
  }

  /**
   * 移动/合并后额外插一次大纲刷新：150ms 后重读大纲树并同步着色与块长圆点。
   * 只刷这一次，之后的更新交给 Obsidian 自然刷新（元数据缓存事件、DOM 观察器），
   * 不做高频重复刷新。
   */
  refreshOutlineViews() {
    if (this.outlineRefreshTimer) clearTimeout(this.outlineRefreshTimer);
    this.outlineRefreshTimer = window.setTimeout(() => {
      this.outlineRefreshTimer = null;
      for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
        const view = leaf.view;
        if (view && typeof view.reload === "function") {
          try {
            view.reload();
          } catch (error) {
            /* 核心 API 变化时静默降级 */
          }
        }
      }
      this.scheduleOutlineStamp();
      this.refreshOutlineLenHint();
      void this.syncClipOutlineItems();
    }, 150);
  }

  /** 屏数转圆点数：封顶 4 个，正好排成最多两行（每行 2 个，骰子式）。 */
  screenDotCount(screens) {
    return screens >= 6 ? 4 : screens >= 4 ? 3 : screens >= 2 ? 2 : 1;
  }

  refreshOutlineLenHint(editorText) {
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

    try {
      const cursorLine = view.editor.getCursor().line;
      const lines = (editorText || view.editor.getValue()).split("\n");
      const mask = smComputeCodeMask(lines);
      const section = smFindSection(lines, cursorLine, mask);
      if (!section) {
        this.outlineLenDots = null;
        this.clearOutlineLenHint();
        return;
      }
      const sectionLines = smCountSectionLines(
        lines,
        section.start,
        section.end,
        mask
      );
      const screens = Math.max(
        1,
        Math.round(
          sectionLines /
            (this.settings.outlineScreenLines ||
              DEFAULT_SETTINGS.outlineScreenLines)
        )
      );
      this.outlineLenDots = this.screenDotCount(screens);
    } catch (error) {
      console.warn("[valar-style-enhancement] 计算大纲块长失败", error);
      this.outlineLenDots = null;
      this.clearOutlineLenHint();
      return;
    }

    this.applyOutlineLenHint();
  }

  applyOutlineLenHint() {
    const count =
      this.isNoteComposerEnabled() && this.settings.outlineLenHintEnabled
        ? this.outlineLenDots || 0
        : 0;
    this.applyingOutlineLenHint = true;
    try {
      for (const leaf of this.app.workspace.getLeavesOfType("outline")) {
        const el = leaf.view && leaf.view.containerEl;
        if (!el) continue;
        const active = el.querySelector(".tree-item-self.is-active");
        const olds = el.querySelectorAll(".valar-outline-len");
        for (const node of olds) {
          if (!active || !count || node.parentElement !== active) node.remove();
        }
        if (!active || !count) continue;
        let span = active.querySelector(".valar-outline-len");
        if (!span) {
          span = document.createElement("span");
          span.className = "valar-outline-len";
          // 内联兜底：即使 styles.css 没刷新，也保持两行骰子式排布。
          span.style.display = "flex";
          span.style.flexWrap = "wrap";
          span.style.justifyContent = "flex-end";
          span.style.alignContent = "flex-start";
          span.style.width = "10px";
          span.style.gap = "2px";
          span.style.lineHeight = "1";
          // 兜底：确保定位参考是条目行盒本身。
          active.style.position = "relative";
          active.appendChild(span);
        }
        // 圆点贴面板内容区右缘（避开滚动条）：从条目向上找滚动容器，
        // 用 clientWidth 算内容区右缘；条目缩进越深行盒越窄，用负偏移补齐。
        let contentRight = null;
        let probe = active.parentElement;
        while (probe && probe !== el.parentElement) {
          const overflowStyle = window.getComputedStyle(probe).overflowY;
          if (
            (overflowStyle === "auto" || overflowStyle === "scroll") &&
            probe.scrollHeight > probe.clientHeight
          ) {
            const rect = probe.getBoundingClientRect();
            contentRight = rect.left + probe.clientWidth;
            break;
          }
          probe = probe.parentElement;
        }
        const containerRect = el.getBoundingClientRect();
        const itemRect = active.getBoundingClientRect();
        const panelRight =
          contentRight == null
            ? containerRect.right
            : Math.min(containerRect.right, contentRight);
        if (containerRect.width > 0 && itemRect.width > 0) {
          const overhang = Math.max(0, panelRight - itemRect.right - 2);
          span.style.right = `-${overhang}px`;
        }
        if (span.dataset.dots !== String(count)) {
          span.dataset.dots = String(count);
          while (span.firstChild) span.removeChild(span.firstChild);
          for (let index = 0; index < count; index += 1) {
            const dot = document.createElement("span");
            dot.className = "valar-outline-dot";
            span.appendChild(dot);
          }
        }
      }
    } finally {
      this.applyingOutlineLenHint = false;
    }
  }

  clearOutlineLenHint() {
    this.outlineLenDots = null;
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

  /**
   * 打开文件并把光标放到指定行。scrollBias 传 0~1 时，目标行滚动到视口该比例高度处
   * （0.3 = 中心偏上）；不传则维持 CodeMirror 默认滚动。
   */
  async openEditorAtHeading(file, line, scrollBias = null) {
    try {
      const matching = this.app.workspace
        .getLeavesOfType("markdown")
        .filter(
          (candidate) =>
            candidate.view instanceof MarkdownView &&
            candidate.view.file &&
            candidate.view.file.path === file.path
        );
      // 优先选正在显示（有布局尺寸）的那个标签页，避免聚焦到隐藏的分栏
      let leaf =
        matching.find(
          (candidate) => candidate.view.containerEl.clientWidth > 0
        ) || matching[0];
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
      if (typeof scrollBias === "number") {
        const cm = view.editor.cm;
        if (cm && cm.scrollDOM) {
          // 稍等让编辑器完成测量后再滚动（用定时器，窗口无焦点时 rAF 会暂停）
          await new Promise((resolve) =>
            setTimeout(resolve, 60)
          );
          const doc = cm.state.doc;
          const pos = doc.line(Math.min(Math.max(line, 0) + 1, doc.lines)).from;
          const blockTop = cm.lineBlockAt(pos).top;
          const bias = Math.min(1, Math.max(0, scrollBias));
          cm.scrollDOM.scrollTop = Math.max(
            0,
            blockTop - cm.scrollDOM.clientHeight * bias
          );
          // 第一跳基于块估算坐标，可能有偏差；等布局稳定后按实测坐标校正一次
          await new Promise((resolve) => setTimeout(resolve, 60));
          const rect = cm.coordsAtPos(pos);
          if (rect && cm.scrollDOM.clientHeight > 0) {
            const scrollerTop = cm.scrollDOM.getBoundingClientRect().top;
            const current = rect.top - scrollerTop;
            const wanted = cm.scrollDOM.clientHeight * bias;
            cm.scrollDOM.scrollTop = Math.max(
              0,
              cm.scrollDOM.scrollTop + (current - wanted)
            );
          }
        }
      }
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

  async runOutlineHeadingDelete(file, heading) {
    if (!this.isNoteComposerEnabled()) return;
    const line =
      heading.position && heading.position.start ? heading.position.start.line : 0;
    const { editor } = await this.openEditorAtHeading(file, line);
    if (!editor) return;
    this.runDeleteHeading(editor);
  }

  runDeleteHeading(editor) {
    if (!editor || typeof editor.getValue !== "function") return;
    const lines = editor.getValue().split("\n");
    const section = smFindSection(lines, editor.getCursor().line);
    if (!section) {
      new Notice("光标不在任何标题章节内。");
      return;
    }
    const range = this.getSectionEditorRange(lines, section);
    // 用编辑器事务删除（先选中整节再替换为空），Ctrl+Z 可恢复。
    editor.setSelection(range.from, range.to);
    editor.replaceSelection("");
    this.refreshOutlineViews();
    new Notice(`已删除「${section.title}」。`);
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
      this.refreshOutlineViews();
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
    const mask = smComputeCodeMask(targetLines);
    let lines;
    if (direction === "top") {
      const fmEnd = smFrontmatterEndLine(targetLines);
      // 顶部插入点 = frontmatter 之后、第一个「级别不高于挪入块首标题」的标题行之前。
      // 例：目标开头是 >A / 正文 / >B / 三级标题 / >C / 二级标题，挪入二级标题时，
      // 落点取二级标题之前（位置 C）而不是三级标题之前（位置 B），避免吞掉更低级的标题。
      const blockLevel = smFirstHeadingLevel(blockLines);
      let insertIndex = fmEnd;
      for (let i = fmEnd; i < targetLines.length; i += 1) {
        if (mask[i]) continue;
        const level = smHeadingLevel(targetLines[i]);
        if (level !== null && level <= blockLevel) {
          insertIndex = i;
          break;
        }
      }
      const head = smTrimTrailingBlanks(targetLines.slice(0, insertIndex));
      const body = smTrimLeadingBlanks(targetLines.slice(insertIndex));
      const prevInCode = insertIndex > 0 && mask[insertIndex - 1];
      const sep = smSeparatorBlanks(
        blankCount,
        head.length > 0 ? head[head.length - 1] : "",
        prevInCode,
        blockLines.length > 0 ? blockLines[blockLines.length - 1] : ""
      );
      lines = [...head, ...sep.before, ...blockLines, ...sep.after, ...body];
    } else {
      const body = smTrimTrailingBlanks(targetLines);
      const prevInCode = targetLines.length > 0 && mask[targetLines.length - 1];
      const sep = smSeparatorBlanks(
        blankCount,
        body.length > 0 ? body[body.length - 1] : "",
        prevInCode,
        blockLines.length > 0 ? blockLines[blockLines.length - 1] : ""
      );
      lines = [...body, ...sep.before, ...blockLines, ...sep.after];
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
      // 移动命令不留下链接，原处直接留空。
      editor.replaceSelection("");
      this.refreshOutlineViews();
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
      editor.setSelection(range.from, range.to);
      // 移动命令不留下链接，原处直接留空。
      editor.replaceSelection("");
      this.refreshOutlineViews();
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
    const blankCount = this.settings.sectionMoverBlankLines;
    const before = smTrimTrailingBlanks(lines.slice(0, section.start));
    const after = smTrimLeadingBlanks(lines.slice(section.end));
    const rest = [...before, ...after];
    const mask = smComputeCodeMask(rest);
    let newLines;
    let blockStart;
    if (direction === "top") {
      const fmEnd = smFrontmatterEndLine(rest);
      // 与外部挪入一致：落点 = frontmatter 之后、第一个级别不高于本标题的标题之前，
      // 避免把更低级的标题卷进本标题的章节。
      const blockLevel = section && section.level ? section.level : 7;
      let insertIndex = fmEnd;
      for (let i = fmEnd; i < rest.length; i += 1) {
        if (mask[i]) continue;
        const level = smHeadingLevel(rest[i]);
        if (level !== null && level <= blockLevel) {
          insertIndex = i;
          break;
        }
      }
      const head = smTrimTrailingBlanks(rest.slice(0, insertIndex));
      const body = smTrimLeadingBlanks(rest.slice(insertIndex));
      const prevInCode = insertIndex > 0 && mask[insertIndex - 1];
      const sep = smSeparatorBlanks(
        blankCount,
        head.length > 0 ? head[head.length - 1] : "",
        prevInCode,
        block.length > 0 ? block[block.length - 1] : ""
      );
      newLines = [...head, ...sep.before, ...block, ...sep.after, ...body];
      blockStart = head.length + sep.before.length;
    } else {
      const body = smTrimTrailingBlanks(rest);
      const prevInCode = rest.length > 0 && mask[rest.length - 1];
      const sep = smSeparatorBlanks(
        blankCount,
        body.length > 0 ? body[body.length - 1] : "",
        prevInCode,
        block.length > 0 ? block[block.length - 1] : ""
      );
      newLines = [...body, ...sep.before, ...block, ...sep.after];
      blockStart = body.length + sep.before.length;
    }
    let text = newLines.join("\n");
    if (original.endsWith("\n") && !text.endsWith("\n")) text += "\n";
    editor.setValue(text);
    const cursorLine = Math.min(Math.max(blockStart, 0), newLines.length - 1);
    editor.setCursor({ line: cursorLine, ch: 0 });
    this.refreshOutlineViews();
    new Notice(
      `已把「${section.title}」移动到本笔记${direction === "top" ? "顶部" : "尾部"}。`
    );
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

  /** 复制本页大纲：把整页标题提取成有深度的无序列表（跳过代码块里的假标题）。 */
  async copyPageOutlineForFile(file) {
    try {
      const text = await this.app.vault.read(file);
      const lines = text.replace(/\r\n?/g, "\n").split("\n");
      const mask = smComputeCodeMask(lines);
      const stack = [];
      const items = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (mask[i]) continue;
        const level = smHeadingLevel(lines[i]);
        if (level === null) continue;
        const title = smHeadingText(lines[i]);
        while (stack.length > 0 && stack[stack.length - 1].level >= level) {
          stack.pop();
        }
        const depth = stack.length;
        stack.push({ level });
        items.push(`${"  ".repeat(depth)}- ${level}#${title}`);
      }
      if (items.length === 0) {
        new Notice("本页没有标题。");
        return;
      }
      await navigator.clipboard.writeText(items.join("\n"));
      new Notice("已复制本页大纲。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制本页大纲失败", error);
      new Notice("复制本页大纲失败，请手动复制。");
    }
  }

  /** 复制正文：所在标题 + 下级——把该标题章节的原文（含子标题与正文）复制到剪贴板。 */
  async copyHeadingContent(file, headingLine) {
    try {
      const text = await this.app.vault.read(file);
      const lines = text.replace(/\r\n?/g, "\n").split("\n");
      const mask = smComputeCodeMask(lines);
      const section = smFindSection(lines, headingLine, mask);
      if (!section) {
        new Notice("找不到该标题章节。");
        return;
      }
      const block = smNormalizeBlock(lines.slice(section.start, section.end));
      if (block.length === 0) {
        new Notice("该标题下没有内容。");
        return;
      }
      await navigator.clipboard.writeText(block.join("\n"));
      new Notice("已复制该标题的正文。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制标题正文失败", error);
      new Notice("复制标题正文失败，请手动复制。");
    }
  }

  /** 复制正文=图片：所在标题+下级——把该标题章节渲染成手机查看宽度的图片并复制。 */
  async copyHeadingImage(file, headingLine) {
    try {
      const text = await this.app.vault.read(file);
      const lines = text.replace(/\r\n?/g, "\n").split("\n");
      const mask = smComputeCodeMask(lines);
      const section = smFindSection(lines, headingLine, mask);
      if (!section) {
        new Notice("找不到该标题章节。");
        return;
      }
      const block = smNormalizeBlock(lines.slice(section.start, section.end));
      if (block.length === 0) {
        new Notice("该标题下没有内容。");
        return;
      }
      const theme = this.readImageTheme();
      const width = this.settings.copyImageWidth || DEFAULT_SETTINGS.copyImageWidth;
      // 高度预防上限，避免超长内容生成超大画布
      const canvas = this.renderMarkdownBlockImage(block, theme, width, 24000);
      if (!canvas) {
        new Notice("内容过长，图片高度超出限制，已取消复制。");
        return;
      }
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error("canvas.toBlob 失败"))),
          "image/png"
        );
      });
      if (blob.size > 10 * 1024 * 1024) {
        new Notice("内容过长，生成的图片超过 10MB，已取消复制。");
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      new Notice("已复制该标题正文的图片。");
    } catch (error) {
      console.error("[valar-style-enhancement] 复制正文图片失败", error);
      new Notice("复制正文图片失败，请手动复制。");
    }
  }

  /** 读取当前启用的 Obsidian 主题变量，图片渲染时继承主题配色与字体。 */
  readImageTheme() {
    const dark = document.body.classList.contains("theme-dark");
    const cs = getComputedStyle(document.body);
    const get = (name, fallback) => {
      const value = cs.getPropertyValue(name);
      if (!value) return fallback;
      const trimmed = value.trim();
      if (!trimmed || trimmed.startsWith("var(")) return fallback;
      return trimmed;
    };
    return {
      background: get("--background-primary", dark ? "#1e1e1e" : "#ffffff"),
      text: get("--text-normal", dark ? "#dcdcdc" : "#1e1e1e"),
      muted: get("--text-muted", dark ? "#9a9a9a" : "#666666"),
      accent: get("--interactive-accent", dark ? "#a882ff" : "#6d4fd1"),
      quoteBg: get(
        "--blockquote-background-color",
        dark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)"
      ),
      quoteBorder: get("--blockquote-border-color", dark ? "#a882ff" : "#6d4fd1"),
      codeBg: get("--background-secondary", dark ? "#2d2d2d" : "#f0f0f0"),
      headerBg: get("--background-secondary", dark ? "#2d2d2d" : "#f0f0f0"),
      grid: get("--background-modifier-border", dark ? "#444444" : "#d0d0d0"),
      fontFamily: get(
        "--font-text",
        '"Segoe UI", "Microsoft YaHei", sans-serif'
      ),
      monoFamily: get("--font-monospace", 'Consolas, "Courier New", monospace'),
      baseSize: parseFloat(cs.fontSize) || 12,
      headingH1: get("--heading-h1-color", null),
      headingColors: [1, 2, 3, 4, 5, 6].map((level) =>
        get(`--h${level}-color`, null)
      )
    };
  }

  /**
   * 把一组 markdown 行按「渲染结果」画成图片：标题去 # 分级放大、引用画成带左竖线的块、
   * 列表显示项目符号、行内粗体/斜体/代码/链接生效、代码块带背景。
   * 颜色与字体继承当前主题；宽度默认手机查看宽度（可调）；表格超宽整体挤窄、不裁边。
   * maxHeight 超限时返回 null。
   */
  renderMarkdownBlockImage(lines, theme, width, maxHeight) {
    const targetWidth = width;
    const pad = 10;
    const contentWidth = targetWidth - pad * 2;
    const baseSize = theme.baseSize;
    const cellPadX = 6;
    const cellPadY = 4;
    const accent = theme.accent;
    const quoteBg = theme.quoteBg;
    const quoteBorder = theme.quoteBorder;
    const codeBg = theme.codeBg;
    const bodyFont = (size, style) => {
      const weight = style.includes("bold") ? "bold " : "";
      const slant = style.includes("italic") ? "italic " : "";
      return `${slant}${weight}${size}px ${theme.fontFamily}`;
    };
    const monoFont = (size) => `${size}px ${theme.monoFamily}`;
    const fontOf = (seg, size) =>
      seg.style === "code" ? monoFont(size) : bodyFont(size, seg.style);
    const headingSize = (level) =>
      Math.round(
        baseSize * (level === 1 ? 1.5 : level === 2 ? 1.33 : level === 3 ? 1.17 : 1.08)
      );
    const headingColor = (level) =>
      (level === 1 ? theme.headingH1 : null) ||
      theme.headingColors[level - 1] ||
      theme.text;
    const lineHeightOf = (size) => Math.round(size * 1.45);
    const baselineOf = (size) => Math.round(size * 0.82);
    const measure = document.createElement("canvas").getContext("2d");

    // 行内解析：粗体、斜体、行内代码、删除线、链接
    const parseInline = (text) => {
      const segs = [];
      const re =
        /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(~~[^~]+~~)|(\[[^\]]+\]\([^)]*\))/g;
      let last = 0;
      for (const m of text.matchAll(re)) {
        if (m.index > last) segs.push({ text: text.slice(last, m.index), style: "" });
        const raw = m[0];
        if (raw.startsWith("`")) segs.push({ text: raw.slice(1, -1), style: "code" });
        else if (raw.startsWith("**")) segs.push({ text: raw.slice(2, -2), style: "bold" });
        else if (raw.startsWith("~~")) segs.push({ text: raw.slice(2, -2), style: "strike" });
        else if (raw.startsWith("[")) {
          const mm = /^\[([^\]]+)\]\([^)]*\)$/.exec(raw);
          segs.push({ text: mm ? mm[1] : raw, style: "link" });
        } else segs.push({ text: raw.slice(1, -1), style: "italic" });
        last = m.index + raw.length;
      }
      if (last < text.length) segs.push({ text: text.slice(last), style: "" });
      return segs;
    };

    // 行内片段折行，保留每段的样式
    const wrapSegs = (segs, maxWidth, size) => {
      const lines = [];
      let cur = [];
      let curWidth = 0;
      for (const seg of segs) {
        if (!seg.text) continue;
        measure.font = fontOf(seg, size);
        let start = 0;
        while (start < seg.text.length) {
          let n = 0;
          let pieceWidth = 0;
          while (start + n < seg.text.length) {
            const nextWidth = measure.measureText(
              seg.text.slice(start, start + n + 1)
            ).width;
            if (n > 0 && curWidth + nextWidth > maxWidth) break;
            pieceWidth = nextWidth;
            n += 1;
            if (n === 1 && curWidth + pieceWidth > maxWidth) break;
          }
          if (n === 1 && cur.length && curWidth + pieceWidth > maxWidth) {
            // 当前行连第一个字符都放不下：换行重试同一个字符
            lines.push(cur);
            cur = [];
            curWidth = 0;
            continue;
          }
          if (n === 0) {
            // 行首单字符比整行还宽：硬放一个，避免死循环
            n = 1;
            pieceWidth = measure.measureText(seg.text.slice(start, 1)).width;
          }
          cur.push({ text: seg.text.slice(start, start + n), style: seg.style });
          curWidth += pieceWidth;
          start += n;
        }
      }
      if (cur.length || lines.length === 0) lines.push(cur);
      return lines;
    };

    const classify = (line) => {
      const t = line.trimStart();
      const indent = line.length - t.length;
      if (!t) return { type: "blank" };
      const hm = /^(#{1,6})\s+(.*)$/.exec(t);
      if (hm) return { type: "heading", level: hm[1].length, text: hm[2].trim(), indent };
      const task = /^\[([ xX])\]\s+(.*)$/.exec(t);
      if (task) {
        return { type: "list", marker: task[1] === " " ? "☐" : "☑", text: task[2], indent };
      }
      const ul = /^([-*+])\s+(.*)$/.exec(t);
      if (ul) return { type: "list", marker: "•", text: ul[2], indent };
      const ol = /^(\d+)[.)]\s+(.*)$/.exec(t);
      if (ol) return { type: "list", marker: `${ol[1]}.`, text: ol[2], indent };
      if (/^([-*_])\1{2,}\s*$/.test(t)) return { type: "hr" };
      return { type: "text", text: t, indent };
    };

    // 分块：表格 / 代码块 / 引用块 / 普通文本
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
      const isTableHead =
        smIsTableRowLine(lines[i]) &&
        i + 1 < lines.length &&
        smIsTableSeparatorLine(lines[i + 1]);
      if (isTableHead || smIsTableSeparatorLine(lines[i])) {
        // 以分隔行为锚点收表格：向上收列数一致的表头行，向下收列数一致的数据行。
        const sepIndex = isTableHead ? i + 1 : i;
        const colCount = smSplitTableCells(lines[sepIndex]).length;
        let start = sepIndex;
        while (start > 0 && smIsTableRowLine(lines[start - 1])) {
          if (smSplitTableCells(lines[start - 1]).length !== colCount) break;
          start -= 1;
        }
        let end = sepIndex + 1;
        while (end < lines.length && smIsTableRowLine(lines[end])) {
          if (smSplitTableCells(lines[end]).length !== colCount) break;
          end += 1;
        }
        const parsed = smParseMarkdownTable(lines.slice(start, end));
        if (parsed) blocks.push({ type: "table", parsed });
        i = end;
        continue;
      }
      if (/^\s*(`{3,}|~{3,})/.test(lines[i])) {
        i += 1;
        const body = [];
        while (i < lines.length && !/^\s*(`{3,}|~{3,})/.test(lines[i])) {
          body.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        blocks.push({ type: "code", body });
        continue;
      }
      if (/^\s*>/.test(lines[i])) {
        const start = i;
        while (i < lines.length && /^\s*>/.test(lines[i])) i += 1;
        blocks.push({ type: "quote", lines: lines.slice(start, i) });
        continue;
      }
      const start = i;
      while (
        i < lines.length &&
        !smIsTableSeparatorLine(lines[i]) &&
        !(
          smIsTableRowLine(lines[i]) &&
          i + 1 < lines.length &&
          smIsTableSeparatorLine(lines[i + 1])
        ) &&
        !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
        !/^\s*>/.test(lines[i])
      ) {
        i += 1;
      }
      if (i === start) i += 1;
      blocks.push({ type: "text", lines: lines.slice(start, i) });
    }

    // 布局：先算每块的行与高，再绘制
    const layout = [];
    let totalHeight = pad;
    const pushLine = (item) => {
      layout.push(item);
      totalHeight += item.h;
    };
    for (const block of blocks) {
      if (block.type === "table") {
        const { header, body } = block.parsed;
        const rowsRaw = [header, ...body];
        const colCount = Math.max(1, ...rowsRaw.map((row) => row.length));
        const padded = rowsRaw.map((row) => {
          const out = row.slice();
          while (out.length < colCount) out.push("");
          return out;
        });
        // 表头整体加粗（保持行内代码等宽样式）
        const headerSegs = (cell) =>
          parseInline(cell).map((seg) => ({
            text: seg.text,
            style:
              seg.style !== "code"
                ? seg.style ? `bold ${seg.style}` : "bold"
                : seg.style
          }));
        let colWidths = [];
        for (let c = 0; c < colCount; c += 1) {
          let maxW = 0;
          for (let r = 0; r < padded.length; r += 1) {
            const segs = r === 0 ? headerSegs(padded[r][c] || "") : parseInline(padded[r][c] || "");
            let w = 0;
            for (const seg of segs) {
              measure.font = fontOf(seg, baseSize);
              w += measure.measureText(seg.text).width;
            }
            maxW = Math.max(maxW, w);
          }
          colWidths.push(maxW + cellPadX * 2);
        }
        let totalW = colWidths.reduce((a, b) => a + b, 0);
        if (totalW > contentWidth) {
          // 整体按比例挤窄到恰好放进内容宽度，不设下限，保证表格永不超出画布
          colWidths = colWidths.map((w) => (w / totalW) * contentWidth);
        }
        const tableRows = [];
        let h = 0;
        for (let r = 0; r < padded.length; r += 1) {
          let maxLines = 1;
          const cells = padded[r].map((cell, c) => {
            const wrapped = wrapSegs(
              r === 0 ? headerSegs(cell) : parseInline(cell),
              Math.max(12, colWidths[c] - cellPadX * 2),
              baseSize
            );
            maxLines = Math.max(maxLines, wrapped.length);
            return wrapped;
          });
          const rowH = maxLines * lineHeightOf(baseSize) + cellPadY * 2;
          tableRows.push({ cells, rowH, isHeader: r === 0 });
          h += rowH;
        }
        h += 2;
        pushLine({ type: "table", colWidths, tableRows, h });
      } else if (block.type === "quote") {
        const rows = [];
        let h = 6;
        for (const line of block.lines) {
          const text = line.trimStart().replace(/^>\s?/, "");
          const segRows = wrapSegs(parseInline(text), contentWidth - 20, baseSize);
          rows.push({ segRows });
          h += segRows.length * lineHeightOf(baseSize);
        }
        h += 6;
        pushLine({ type: "quote", rows, h });
      } else if (block.type === "code") {
        const rows = block.body.map((line) => line.replace(/\s+$/, ""));
        const h = 6 + rows.length * lineHeightOf(baseSize) + 6;
        pushLine({ type: "code", rows, h });
      } else {
        for (const line of block.lines) {
          const info = classify(line);
          if (info.type === "blank") {
            pushLine({ type: "line", kind: "blank", h: lineHeightOf(baseSize) });
            continue;
          }
          if (info.type === "hr") {
            pushLine({ type: "line", kind: "hr", h: 12 });
            continue;
          }
          const size =
            info.type === "heading" ? headingSize(info.level) : baseSize;
          const indent = info.indent || 0;
          let markerWidth = 0;
          if (info.type === "list") {
            measure.font = bodyFont(baseSize, "");
            markerWidth = Math.ceil(measure.measureText(info.marker).width) + 6;
          }
          const maxWidth = contentWidth - indent - markerWidth;
          const segRows = wrapSegs(parseInline(info.text), Math.max(12, maxWidth), size);
          pushLine({
            type: "line",
            kind: info.type,
            marker: info.marker,
            indent,
            markerWidth,
            size,
            color: info.type === "heading" ? headingColor(info.level) : null,
            segRows,
            h: segRows.length * lineHeightOf(size)
          });
        }
      }
    }
    totalHeight += pad;
    if (maxHeight && totalHeight > maxHeight) return null;

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = Math.max(1, Math.ceil(totalHeight));
    const ctx = canvas.getContext("2d");
    const bg = theme.background;
    const textColor = theme.text;
    const mutedColor = theme.muted;
    const gridColor = theme.grid;
    const headerBg = theme.headerBg;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const drawSegs = (segs, startX, baseY, size, defaultColor) => {
      let x = startX;
      let y = baseY;
      for (const seg of segs) {
        ctx.font = fontOf(seg, size);
        const w = ctx.measureText(seg.text).width;
        if (seg.style === "code") {
          ctx.fillStyle = codeBg;
          ctx.fillRect(x - 1, y - lineHeightOf(size) + 2, w + 2, lineHeightOf(size));
        }
        ctx.fillStyle = seg.style === "link" ? accent : defaultColor || textColor;
        ctx.fillText(seg.text, x, y);
        if (seg.style === "strike") {
          ctx.strokeStyle = textColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y - 3);
          ctx.lineTo(x + w, y - 3);
          ctx.stroke();
        }
        x += w;
      }
    };

    let y = pad;
    for (const item of layout) {
      if (item.type === "line") {
        if (item.kind === "blank") {
          y += item.h;
          continue;
        }
        if (item.kind === "hr") {
          ctx.strokeStyle = gridColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pad, y + 6);
          ctx.lineTo(targetWidth - pad, y + 6);
          ctx.stroke();
          y += item.h;
          continue;
        }
        const x0 = pad + item.indent;
        if (item.kind === "list") {
          ctx.font = bodyFont(baseSize, "");
          ctx.fillStyle = mutedColor;
          ctx.fillText(item.marker, x0, y + baselineOf(item.size));
        }
        const textX = item.kind === "list" ? x0 + item.markerWidth : x0;
        for (const segs of item.segRows) {
          drawSegs(segs, textX, y + baselineOf(item.size), item.size, item.color);
          y += lineHeightOf(item.size);
        }
      } else if (item.type === "quote") {
        ctx.fillStyle = quoteBg;
        ctx.fillRect(pad, y, contentWidth, item.h);
        ctx.fillStyle = quoteBorder;
        ctx.fillRect(pad, y, 3, item.h);
        let qy = y + 6 + baselineOf(baseSize);
        for (const row of item.rows) {
          for (const segs of row.segRows) {
            drawSegs(segs, pad + 12, qy, baseSize);
            qy += lineHeightOf(baseSize);
          }
        }
        y += item.h;
      } else if (item.type === "code") {
        ctx.fillStyle = codeBg;
        ctx.fillRect(pad, y, contentWidth, item.h);
        ctx.fillStyle = textColor;
        ctx.font = monoFont(baseSize);
        let cy = y + 6 + baselineOf(baseSize);
        for (const text of item.rows) {
          ctx.fillText(text, pad + 6, cy);
          cy += lineHeightOf(baseSize);
        }
        y += item.h;
      } else {
        for (const row of item.tableRows) {
          const width = item.colWidths.reduce((a, b) => a + b, 0);
          ctx.fillStyle = row.isHeader ? headerBg : bg;
          ctx.fillRect(pad, y, width, row.rowH);
          let x = pad;
          for (let c = 0; c < row.cells.length; c += 1) {
            ctx.strokeStyle = gridColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, item.colWidths[c], row.rowH);
            let ty = y + cellPadY + baselineOf(baseSize);
            for (const segs of row.cells[c]) {
              drawSegs(segs, x + cellPadX, ty, baseSize);
              ty += lineHeightOf(baseSize);
            }
            x += item.colWidths[c];
          }
          y += row.rowH;
        }
        y += 2;
      }
    }
    return canvas;
  }

  async copyFileAddress(file) {
    if (!(file instanceof TFile)) return;
    const folderName = file.parent && !file.parent.isRoot()
      ? file.parent.name
      : null;
    const address = folderName ? `${folderName}.${file.basename}` : file.basename;
    try {
      await navigator.clipboard.writeText(address);
      new Notice(`已复制文件地址：${address}`);
    } catch (error) {
      console.error("[valar-style-enhancement] 复制文件地址失败", error);
      new Notice("复制文件地址失败，请手动复制");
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
      const cursor = editor.getCursor();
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
        // 整篇替换会把光标丢到文档末尾；这里按新文本长度收拢后放回原来的行列位置。
        const lines = out.split("\n");
        const line = Math.min(Math.max(cursor.line, 0), lines.length - 1);
        const ch = Math.min(Math.max(cursor.ch, 0), lines[line].length);
        editor.setCursor({ line, ch });
      }
    } catch (error) {
      console.error("[valar-style-enhancement] 引用格式整理失败", error);
      new Notice("引用格式整理失败，请手动处理。");
    }
  }

  async pasteClipboardAsClipBlock(editor) {
    if (!this.isClipBlockEnabled()) {
      new Notice(
        "折叠块未启用，请到设置里打开「K 引用格式整理」中的「启用折叠块」（依赖 F 局部分享）。"
      );
      return;
    }
    try {
      const raw = await navigator.clipboard.readText();
      const text = (raw || "").replace(/\r\n?/g, "\n");
      if (!text.trim()) {
        new Notice("剪贴板里没有纯文本。");
        return;
      }
      // 包成 clip 代码块：渲染层会把首个非空行当标题、其后最多 3 行当预览。
      // 若剪贴板里本身有 ``` 围栏（比如贴的是别的代码块），外层围栏要更长，
      // 否则内层的闭合行会提前收口，其余内容泄漏成正文。
      let maxFence = 0;
      for (const line of text.split("\n")) {
        const match = /^\s*(`{3,})/.exec(line);
        if (match && match[1].length > maxFence) {
          maxFence = match[1].length;
        }
      }
      const fence = "`".repeat(Math.max(3, maxFence + 1));
      const block =
        `${fence}clip\n` + text + (text.endsWith("\n") ? "" : "\n") + `${fence}\n`;
      editor.replaceRange(block, editor.getCursor());
    } catch (error) {
      console.error("[valar-style-enhancement] 粘贴=文本：折叠块失败", error);
      new Notice("读取剪贴板失败，请先复制文本后再试。");
    }
  }

  // ===== 派生状态 + 文件列表增强 =====
  computeFolderFileCounts() {
    const counts = new Map();
    for (const file of this.app.vault.getFiles()) {
      const folderPath = file.parent && file.parent.path;
      // 只统计根目录下第一层文件夹内的直接文件：路径不含 "/" 才算顶层文件夹。
      if (typeof folderPath !== "string" || !folderPath || folderPath === "/") continue;
      if (folderPath.includes("/")) continue;
      counts.set(folderPath, (counts.get(folderPath) || 0) + 1);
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
      ? this.computeFolderFileCounts()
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
          const childCountShown = childCountEnabled && isTopLevel;
          let tail = title.querySelector(":scope > .valar-nav-tail");

          if (!childCountShown && !phenologyShown) {
            if (tail) tail.remove();
            continue;
          }

          if (!tail) {
            tail = document.createElement("span");
            tail.className = "valar-nav-tail";
            title.appendChild(tail);
          }

          let countEl = tail.querySelector(":scope > .valar-child-count");
          if (childCountShown) {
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

  /**
   * 设置页分区标题。传 toggleSpec 时在标题行右侧放主开关，并返回可折叠的正文容器：
   * 主开关关闭时正文（说明文字 + 受控子设置）整体隐藏，只剩标题名和开关。
   * 每个分区带左侧栏：展开态用强调色、折叠态灰化，强化分区的归属感。
   */
  addSectionHeading(text, tags, toggleSpec) {
    const section = this.containerEl.createEl("div", { cls: "valar-section" });
    const row = section.createDiv({ cls: "valar-section-heading" });
    const titleWrap = row.createDiv({ cls: "valar-section-heading-title" });
    titleWrap.createEl("h3", { text });
    for (const tag of tags || []) {
      titleWrap.createEl("span", { cls: "valar-section-tag", text: tag });
    }
    const body = section.createDiv({ cls: "valar-section-body" });
    if (!toggleSpec) return body;
    const holder = row.createDiv({ cls: "valar-section-toggle" });
    new ToggleComponent(holder)
      .setValue(toggleSpec.value)
      .onChange(async (value) => {
        await toggleSpec.onChange(value);
      });
    if (toggleSpec.desc) {
      body.createDiv({ cls: "valar-section-desc", text: toggleSpec.desc });
    }
    if (!toggleSpec.value) {
      section.addClass("valar-section-collapsed");
    }
    return body;
  }

  display() {
    const { containerEl } = this;
    const plugin = this.plugin;
    containerEl.empty();
    containerEl.addClass("valar-settings-page");
    containerEl.createEl("h2", { text: "Valar的样式增强" });

    const refreshBody = this.addSectionHeading("后台刷新器", ["全局兜底"]);

    new Setting(refreshBody)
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

    const statsBody = this.addSectionHeading("〔A〕统计增强", ["状态栏文字"], {
      value: plugin.settings.statisticsEnabled,
      desc: "总开关。状态栏显示当前笔记的字数、字符数和 1~5 级标题数。\n点字数可在精确/千字间切换，点「入链」打开反向链接面板。",
      onChange: async (value) => {
        plugin.settings.statisticsEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const statsSubDisabled = !plugin.settings.statisticsEnabled;

    const headingStatsSetting = new Setting(statsBody)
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

    const backlinksSegmentSetting = new Setting(statsBody)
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

    const displayModeSetting = new Setting(statsBody)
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

    const refreshSetting = new Setting(statsBody)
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

    const underlineSetting = new Setting(statsBody)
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

    new Setting(statsBody.parentElement)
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

    const wrapBody = this.addSectionHeading("〔B〕文件目录换行增强", ["名称换行"], {
      value: plugin.settings.fileExplorerWrap,
      desc: "总开关。文件列表里超长文件名/文件夹名换行显示完整，不再用省略号截断。",
      onChange: async (value) => {
        plugin.settings.fileExplorerWrap = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const wrapSubDisabled = !plugin.settings.fileExplorerWrap;

    let draftWrapMinChars = plugin.settings.wrapMinChars;

    const wrapMinSetting = new Setting(wrapBody)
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

    const wrapOnEditSetting = new Setting(wrapBody)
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

    const eraseBody = this.addSectionHeading("〔C〕正文样式增强", ["顽固擦除", "严格围栏"], {
      value: plugin.settings.eraseStubbornRenderStyleEnabled,
      desc: "总开关，含两块：\n1) 擦除：顽固渲染样式——删掉选中文本里的所有 * 与 _，其余不动；\n2) 代码块严格围栏——未闭合围栏按普通文本处理（下方可调模式）。",
      onChange: async (value) => {
        plugin.settings.eraseStubbornRenderStyleEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const fenceModeSetting = new Setting(eraseBody)
      .setName("代码块围栏模式")
      .setDesc("严格围栏（默认）：只有起止围栏完整闭合才识别为代码块，未闭合的起始围栏按普通文本处理，不吞掉后续内容，也不做提前的语言识别/语法高亮；宽松围栏：保持 Obsidian 原生行为，起始围栏即可触发识别。阅读视图与实时预览都会跟随。");
    const fenceSegment = fenceModeSetting.controlEl.createDiv({
      cls: "valar-segmented"
    });
    for (const option of [
      ["strict", "严格围栏"],
      ["loose", "宽松围栏"],
    ]) {
      const button = fenceSegment.createEl("button", {
        text: option[1],
        cls: "valar-segmented-btn"
      });
      button.toggleClass("is-active", plugin.settings.codeFenceMode === option[0]);
      button.addEventListener("click", async () => {
        plugin.settings.codeFenceMode = option[0];
        await plugin.saveSettings();
        this.display();
      });
    }

    const sectionBody = this.addSectionHeading(
      "〔D〕标题区块+大纲页面增强",
      ["大纲渲染", "命令"],
      {
        value: plugin.settings.sectionMoverEnabled,
        desc: "总开关。接管官方「笔记重组」，提供七个命令：合并到顶部/尾部、移动所选内容、所选内容新建文件、章节移动到顶部/尾部。\n入口在文件列表 / 正文 / 大纲右键，细节见下方选项。",
        onChange: async (value) => {
          plugin.settings.sectionMoverEnabled = value;
          await plugin.saveSettings();
          this.display();
        },
      }
    );

    const sectionSubDisabled = !plugin.settings.sectionMoverEnabled;

    const blankLinesSetting = new Setting(sectionBody)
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

    const confirmMergeSetting = new Setting(sectionBody)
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

    const hideOfficialSetting = new Setting(sectionBody)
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

    const outlineLenHintSetting = new Setting(sectionBody)
      .setName("大纲块长提示")
      .setDesc("在大纲页面里，给当前聚焦标题块末尾加白色小点，表示该章节大约占几屏：1 屏内 ▪；2~3 屏 ▪▪；4~5 屏 ▪▪▪；6 屏以上 ▪▪▪▪。屏数 = 本标题下渲染行数 ÷ 每屏行数（静态估算，不做动态测量）：表格按渲染出的行计（表头 + 数据行，不含分隔行），其余按源码行计。跟随字数统计的刷新节奏更新，写文时不实时响应；切换章节时圆点立即跟随。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.outlineLenHintEnabled)
          .setDisabled(sectionSubDisabled)
          .onChange(async (value) => {
            plugin.settings.outlineLenHintEnabled = value;
            await plugin.saveSettings();
          })
      );
    outlineLenHintSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    const outlineScreenLinesSetting = new Setting(sectionBody)
      .setName("每屏行数")
      .setDesc("静态估算用：当前章节的行数除以这个值得到屏数。范围 10~200，默认 30。")
      .addSlider((slider) =>
        slider
          .setLimits(10, 200, 5)
          .setValue(plugin.settings.outlineScreenLines)
          .setDynamicTooltip()
          .setDisabled(sectionSubDisabled || !plugin.settings.outlineLenHintEnabled)
          .onChange(async (value) => {
            plugin.settings.outlineScreenLines = Math.min(
              200,
              Math.max(10, Math.round(value))
            );
            await plugin.saveSettings();
          })
      );
    outlineScreenLinesSetting.settingEl.classList.toggle(
      "valar-setting-faded",
      sectionSubDisabled || !plugin.settings.outlineLenHintEnabled
    );

    const folderBody = this.addSectionHeading(
      "〔E〕派生状态+文件列表增强",
      ["整块颜色", "底部标签"],
      {
        value: plugin.settings.folderMetricsEnabled,
        desc: "总开关。文件夹按单层文件数量上提示色（超 N 转橙、超 M 转红），并加轻微凹凸。",
        onChange: async (value) => {
          plugin.settings.folderMetricsEnabled = value;
          await plugin.saveSettings();
          this.display();
        },
      }
    );

    const folderSubDisabled = !plugin.settings.folderMetricsEnabled;

    let draftFolderN = plugin.settings.folderMetricsN;
    let folderNTimer = null;
    const folderNSetting = new Setting(folderBody)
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
    const folderMSetting = new Setting(folderBody)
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

    new Setting(folderBody.parentElement)
      .setName("显示直接文件数量")
      .setDesc("在每个根目录下第一层文件夹名右侧显示它的直接文件数量（只算文件，不含文件夹，只算一层，不递归）。关闭则不再显示数字。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.childCountEnabled)
          .onChange(async (value) => {
            plugin.settings.childCountEnabled = value;
            await plugin.saveSettings();
            this.display();
          })
      );

    const shareBody = this.addSectionHeading("〔F〕局部分享", ["复制"], {
      value: plugin.settings.shareEnabled,
      desc: "总开关。表格右键「复制表格为图片」；K 折叠块依赖本开关。\n本功能依赖 D。",
      onChange: async (value) => {
        plugin.settings.shareEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const imageWidthSetting = new Setting(shareBody)
      .setName("正文图片宽度")
      .setDesc("「复制正文=图片」生成的图片宽度（像素），默认 380 为手机查看宽度。图片高度受限，生成结果最大 10MB，超过会取消复制。")
      .addSlider((slider) =>
        slider
          .setLimits(200, 1200, 10)
          .setValue(plugin.settings.copyImageWidth)
          .setDynamicTooltip()
          .onChange(async (value) => {
            plugin.settings.copyImageWidth = value;
            await plugin.saveSettings();
          })
      );
    imageWidthSetting.settingEl.classList.toggle("valar-setting-faded", sectionSubDisabled);

    const jdBody = this.addSectionHeading("〔G〕JD编号检查", ["整块虚线"], {
      value: plugin.settings.jdCheckEnabled,
      desc: "总开关。检查根目录及下一层的文件名编号（XX@@NN_名称 / XX_名称），不合规加橙色虚线下划线。\n纯提示，不改名、不改内容。",
      onChange: async (value) => {
        plugin.settings.jdCheckEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const jdSubDisabled = !plugin.settings.jdCheckEnabled;

    const jdRegionOnlySetting = new Setting(jdBody)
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

    const phenologyBody = this.addSectionHeading("〔H〕文件夹物候", ["底部竖条"], {
      value: plugin.settings.phenologyEnabled,
      desc: "总开关。根目录文件夹尾部显示热度竖条（越绿越热），Growth 为真时中央加分割线。",
      onChange: async (value) => {
        plugin.settings.phenologyEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const phenologySubDisabled = !plugin.settings.phenologyEnabled;

    let draftGrowthN = plugin.settings.phenologyGrowthN;

    const growthNSetting = new Setting(phenologyBody)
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

    const heatNSetting = new Setting(phenologyBody)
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

    const tabBody = this.addSectionHeading("〔I〕标签页统一", ["标签页", "自动排序"], {
      value: plugin.settings.tabUnificationEnabled,
      desc: "总开关。标签页统一为固定宽度、可多行；接管文件列表/搜索/反链条目的打开习惯（A/B 可调），支持按 JD 编号自动排序。",
      onChange: async (value) => {
        plugin.settings.tabUnificationEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const tabSubDisabled = !plugin.settings.tabUnificationEnabled;

    const autoSortDisabled = tabSubDisabled || !plugin.settings.jdCheckEnabled;
    const autoSortSetting = new Setting(tabBody)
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

    const modeSetting = new Setting(tabBody)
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

    const maxRowsSetting = new Setting(tabBody)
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

    const tabWidthSetting = new Setting(tabBody)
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

    this.addSectionHeading("〔J〕按钮样式调整", ["窗口按钮", "右上角空间"], {
      value: plugin.settings.buttonStyleEnabled,
      desc: "总开关。右上角窗口按钮改为「细条 + 方形斜切」形态。仅 Windows 生效。",
      onChange: async (value) => {
        plugin.settings.buttonStyleEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const quoteBody = this.addSectionHeading("〔K〕引用格式整理", ["引用符号", "折叠块"], {
      value: plugin.settings.quoteFormatEnabled,
      desc: "总开关。「引用整理」命令与右键：未引用时补 > 成单行；已引用时合并成一行。",
      onChange: async (value) => {
        plugin.settings.quoteFormatEnabled = value;
        await plugin.saveSettings();
        this.display();
      },
    });

    const clipSubDisabled = sectionSubDisabled || !plugin.settings.shareEnabled;
    const clipBlockSetting = new Setting(quoteBody.parentElement)
      .setName("启用折叠块")
      .setDesc("依赖「F 局部分享」，F 关闭时本开关变淡停用。开启后，clip 代码块（```clip）在阅读/实时预览里强制折叠成约四行高的块：块内第一个非空行作为标题，其后最多 3 个非空行作为内容预览；正文中不可拖动，源码模式可见全文。折叠块还会作为独立顶级条目显示在大纲页面里（块状样式，点击可跳到编辑器对应位置），在大纲里拖动条目可重组块的位置（可撤销），大纲右键可「展开：折叠块 / 折叠：折叠块」切换，也支持复制正文与文件地址。")
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.clipBlockEnabled)
          .setDisabled(clipSubDisabled)
          .onChange(async (value) => {
            plugin.settings.clipBlockEnabled = value;
            await plugin.saveSettings();
          })
      );
    clipBlockSetting.settingEl.classList.toggle(
      "valar-setting-faded",
      clipSubDisabled
    );

    const searchBody = this.addSectionHeading("〔L〕搜索增强", ["搜索函数", "排序", "搜索选项"]);

    new Setting(searchBody)
      .setName("搜索函数速查")
      .setDesc("卡片分两列：激活列加入「搜索选项」并按此排序、带数字序号；未激活列不加入。拖动卡片：列内拖动改顺序；拖进未激活列即移除；拖进激活列即加入。序号在松开鼠标后才刷新。悬停卡片可看功能说明与示例。默认勾选原版六个（path/file/tag/line/section/[property]）。");

    const searchFnList = searchBody.createDiv({
      cls: "valar-search-fn-list"
    });
    const onSearchFnToggle = (id, checked) => {
      const selected = new Set(plugin.settings.searchFnSelected || []);
      if (checked) selected.add(id);
      else selected.delete(id);
      plugin.settings.searchFnSelected = Array.from(selected);
      // 只重渲染卡片列表，不重建整个设置页（避免滚动位置跳动与全页闪烁）
      renderSearchFnList(plugin, searchFnList, { onToggle: onSearchFnToggle });
      void plugin.saveSearchFnSelection(plugin.settings.searchFnSelected);
    };
    renderSearchFnList(plugin, searchFnList, { onToggle: onSearchFnToggle });

    new Setting(searchBody)
      .setName("搜索=标题（插件命令）")
      .setDesc("只搜标题有两条路：在搜索框直接敲 heading:词 或 heading:(词 词)（多个词要求同一标题行，-heading:词 可排除），插件自动翻译；或者用本命令把选中词 / 光标词直接转成标题行搜索打开全局搜索。命令面板和正文右键（选中文字时）都可以用。")
      .addButton((button) =>
        button
          .setButtonText("试用")
          .onClick(() => new HeadingSearchModal(plugin.app, plugin).open())
      );

  }
}
