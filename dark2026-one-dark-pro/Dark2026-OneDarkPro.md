Dark 2026 的界面、One Dark Pro 的代码配色和 Synthwave 光晕一起打包在本主题插件中。

插件展开 Dark 2026 的颜色继承，完整使用 One Dark Pro 的 TextMate 与语义规则、默认代码文字和括号颜色。主题 JSON 不继承 Dark 2026 的语法规则，避免更具体的规则混入原主题配色。源主题配色的初始快照来自 VS Code 1.123.0 和 One Dark Pro 3.20.6。

`theme-overrides.json` 保存跨语言定制，`languages/*.json` 保存各语言的配色扩展，构建时依次合并到上游配色之后。语言特有的语法适合独立维护规则文件，随同一主题发布。

自定义标题栏左上角的 VS Code 图标随 Synthwave 替换为 `media/vscode-neon.png`，使用用户提供的 [Icons8 图标](https://icons8.com/icons/set/visual-studio-code)，保留原有紫蓝配色并增加低强度光晕。启用时将 PNG 内嵌为 CSS 数据地址，不依赖扩展版本路径或 Loader 解析相对图片路径。样式仅覆盖 `.dark2026-synthwave .part.titlebar .window-appicon:not(.codicon)` 的背景与光晕，保留原生尺寸、菜单交互和全屏隐藏规则；其他主题及停用状态恢复原图。系统原生标题栏、任务栏和桌面快捷方式的图标由系统绘制，不在此效果范围内。

当前行号、工作台原生主按钮和调试底栏使用 Synthwave 渐变效果。单个原生主题色只能表达单色，渐变、光晕和动画由随扩展打包的 CSS 实现，需要启用 Custom CSS and JS Loader 并运行 **Dark 2026: 启用或更新 Synthwave 光晕**。渐变的三个色点通过主题贡献颜色暴露，可自由覆盖：

| 颜色项 | 配色 |
| --- | --- |
| `dark2026OneDarkPro.neonStart` | 紫 `#9566FF` |
| `dark2026OneDarkPro.neonMiddle` | 蓝 `#478FFF` |
| `dark2026OneDarkPro.neonEnd` | 青 `#03EDF9` |

当前行号将紫 → 蓝 → 青的渐变裁剪到数字字形内，并附带低强度蓝青光晕。渐变从上到下覆盖行高，避免单个右对齐数字只显示横向渐变末端的一种颜色。高亮由 Monaco 原生的当前行号类驱动，不增加脚本、轮询或持续动画。选择器限定在当前主题的活动行号，兼容 UI Effects 同时加载及两种加载顺序；切换主题或停用 Synthwave 后恢复原有行号样式。

布局分隔条使用 Monaco 原生的 `.monaco-sash.hover` 与 `.monaco-sash.active` 状态，在原有 `::before` 指示条上绘制渐变和光晕。两种状态共用 `opacity 300ms ease, transform 300ms ease`：竖条以上端为原点展开，横条以左端为原点展开；离开时反向收回并淡出，完整显示和消失均为 300 毫秒。渐变与光晕一起缩放、淡入淡出，快速移入移出时从当前程度平滑反向，悬停与拖动状态切换时保持展开。变换只作用于绘制用的伪元素，指示条粗细、拖动命中范围、光标及禁用行为沿用原生实现。禁用时立即隐藏；系统减少动态效果或 VS Code 的 `monaco-reduce-motion` 状态下立即切换。基础主题的 `sash.hoverBorder` 为紫色 `#9566FF`，启用 Synthwave 后呈现三色渐变。

原生徽标统一使用紫蓝青渐变底、深色文字和柔和光晕，覆盖 `.monaco-count-badge`、活动栏等位置的 `.badge-content`、操作菜单徽标、面板筛选徽标、配置文件文字标记、欢迎页新功能标记和扩展图标徽标。计数文字稍加粗，原生边距、圆角、最小尺寸、更新与隐藏逻辑继续生效，多位数字可自然扩展为胶囊；进度徽标的遮罩及动画继续工作。仅绘制徽标显示面，外层图标容器保留原有布局。这两处效果复用 `dark2026OneDarkPro.neonStart`、`neonMiddle`、`neonEnd`，切换主题或停用 Synthwave 时一起退出。Webview 和系统界面中的徽标由各自的页面或系统控制。

SCM 统计卡片 `.scm-lines-hover` 与原生图表卡片 `.history-item-hover` 共用 13px/19px 的字体与行高、12px 留白、8px 圆角、暗色渐变底、紫蓝青渐变边框与低强度光晕。卡片最小宽度为 340px，受视口宽度约束；长路径和文本可换行。图表原有的提交链接、分支标签、焦点轮廓及悬停指针继续使用原生结构，编辑器等其他悬停框不套用这组卡片样式。

统计卡片的数字缩小为与图表正文一致的 13px，并直接使用 `scmGraph.historyItemHoverAdditionsForeground` 和 `scmGraph.historyItemHoverDeletionsForeground`，因此两处的新增、删除色保持一致；比例条继续按实际行数计算。此主题将它们设为薄荷绿 `#72E3B2` 与珊瑚红 `#FF7B86`。图表分支线使用紫、蓝、青、淡紫、薄荷绿，本地、远端及基线引用分别使用紫、青、蓝；这些 `scmGraph.*` 值维护在 `theme-overrides.json`，可通过 `workbench.colorCustomizations` 覆盖。更新后需要分别重新启用 SCM 卡片与 Synthwave 光晕。

按钮的深色渐变底由三个色点混合暗色生成，保持浅色文字清晰可读。原生主按钮统一采用此效果，包括源码管理的提交与同步、右下角通知及通知中心、设置、欢迎页和工作台内的对话框按钮。次要按钮保留原有配色，以区分操作层级；图标工具栏保留原有样式。扩展 Webview、嵌入网页及系统文件对话框具有独立的页面或系统样式，需要由对应扩展或系统单独支持。

分体按钮的主操作、分隔线及下拉操作共用连续渐变。悬停或键盘聚焦时，渐变在 300 毫秒内移动并增强光晕；禁用状态变暗并停止增强光晕，保留原生点击、焦点轮廓和无障碍语义。

调试底栏使用相同的深色渐变，配有 2px 紫蓝青渐变顶边，底色以 6 秒周期缓慢往返。脚本通过监听原生状态栏的行内背景色变化启停效果，不轮询，也不依赖私有调试状态类；调试结束时恢复普通状态栏，`debug.enableStatusBarColor` 关闭时不启用渐变。系统启用减少动态效果时，两处均保留静态渐变并停止动画。

未启用 Loader 时，主按钮沿用基础主题的蓝色，调试状态栏使用深青底 `#17384D`、浅色文字 `#EAFBFF` 和蓝色顶边。基础色与渐变色点保存在 `theme-overrides.json` 和随包发布的主题 JSON 中，重新生成主题时会保留。切换到其他主题或停用 Synthwave 时会移除渐变效果。

需要个人微调时，在 `settings.json` 的现有 `workbench.colorCustomizations` 中合并以下按主题限定的设置。用户设置优先于主题，保存后渐变色即时更新，无需修改扩展文件或重新打包。可定制的颜色项见 [VS Code 主题颜色参考](https://code.visualstudio.com/api/references/theme-color)。

```json
"workbench.colorCustomizations": {
  "[Dark 2026 + One Dark Pro]": {
    "dark2026OneDarkPro.neonStart": "#9566FF",
    "dark2026OneDarkPro.neonMiddle": "#478FFF",
    "dark2026OneDarkPro.neonEnd": "#03EDF9"
  }
}
```

当前 `languages/cpp.json` 为 C++ 添加以下分组：

| 语法类别 | 示例 | 颜色 |
| --- | --- | --- |
| 命名空间 | `std`、`app` | 明亮雾蓝 `#9BBDE0` |
| 类、结构体 | `Widget`、`Record` | 柔玫瑰金 `#E4B49E` |
| 枚举类型名 | `enum class MyClass` 中的 `MyClass`、`State` | 电光冰青 `#70DCEE` |
| 枚举成员／枚举常量 | `State::Idle`、`LegacyIdle` | 碧湖青 `#3EB498` |
| 宏 | `#define LIMIT 8` 中的 `LIMIT` 及其引用 | 焦糖橘 `#DC8652` |
| Concept 名称 | `Addable`、`std::same_as` | 薄荷绿 `#7EC8B5` |
| 模板类型参数 | `typename T`、`queue_c Queue` 中的 `T`、`Queue` | 淡紫 `#B8A9FF` |
| 模板值参数 | `int Count`、`DrainDirection direction` 中的 `Count`、`direction` | 杏橙 `#FFC28C` |
| 约束和模板关键字 | `concept`、`requires`、`template`、`typename` | 紫 `#C678DD` |
| 声明关键字与修饰符 | `enum`、`class`、`struct`、`noexcept`、`override`、`final`、`explicit`、`virtual`、`mutable`、`friend`、`const`、`thread_local` | 紫 `#C678DD` |
| 文字逻辑运算符 | `not`、`and`、`or` | 紫 `#C678DD` |
| 编译期求值、初始化与断言 | `constexpr`、`consteval`、`constinit`、`static_assert` | 紫 `#C678DD` |
| 类型查询、对齐与命名转换 | `decltype`、`sizeof`、`alignof`、`alignas`、`typeid`、`static_cast`、`dynamic_cast`、`const_cast`、`reinterpret_cast` | 青 `#56B6C2` |
| 基础与推导类型 | `int`、`void`、`bool`、`auto` | 青 `#56B6C2` |
| 协程关键字 | `co_await`、`co_yield`、`co_return` | 紫 `#C678DD` |
| 模块关键字 | `module`、`import`、`export` | 蓝 `#61AFEF` |
| 属性名称 | `nodiscard`、`deprecated`、`likely` | 焦糖橘 `#DC8652` |

`noexcept` 在函数声明、`noexcept(...)` 表达式与复合要求中的颜色保持一致。`syntaxes/cpp-modern.tmLanguage.json` 补充内置语法缺少的 concept 声明名、复合要求中的 `noexcept` 和模块 `import` 分类，排除注释、字符串与预处理上下文。语法补充随扩展启用，其他主题按自己的规则显示这些 scope；上述自定义配色仅属于本主题的 C++ 规则。

枚举类型名和成员同时配置 C++ 专属 TextMate 与 `enum:cpp`／`enumMember:cpp` 语义规则。区分作用于声明后的类型名和枚举成员，`enum class`、普通 `class` 及模板参数中的 `class` 关键字都保留紫色。成员声明即使没有语言服务也有碧湖青色，与电光冰青枚举类型同属冷青色系、以更沉稳的明度与偏翠湖色相区分，并与 `#include` 文件名的字符串绿 `#98C379` 保持区隔；跨作用域的枚举类型与成员引用需要语言服务提供准确语义分类。

cpptools 1.35.6 的实际 legend 没有独立 `enum` 类型，会把这类名字交给通用 `type` 配色，从而覆盖语法层的枚举类型色；同时对类模板内声明的枚举（含无作用域 `enum`、有作用域 `enum class`、匿名 `enum` 及嵌套结构体中的枚举），声明处的 `vscode.executeDocumentHighlights` 只返回声明自身、遗漏引用，且所有枚举成员均不输出 `enumMember` 语义 token，导致 `StateFlag::eNone` 等使用位置回退为类型黄色与 TextMate 变量红色。`src/cpp-enums.js` 为显式枚举类型名与类模板内枚举成员添加对应前景装饰，先通过公开命令 `vscode.executeDocumentHighlights` 获取当前文件中属于同一符号的范围；当声明高亮只覆盖声明自身或类模板内仍存在未覆盖的同名标识符（如 `StateFlag::eNone`、`using enum` 引入的无限定成员）时，再通过 `vscode.executeDefinitionProvider` 确认其定义指向当前文件的对应枚举声明并用引用高亮批量收敛，确保 `DrainDirection`、`StateFlag` 及成员引用准确着色，同时不把其他命名空间的同名类或变量一起改色，也不改变关键字。

枚举类型补充层默认启用，可通过 `dark2026OneDarkPro.cppEnumTypeHighlighting` 关闭。语言服务提供原生 `enum` 分类时不添加任何类型或成员装饰，也不请求符号高亮或定义；不注册替代语义提供器，不额外请求整份语义 token。声明、前向声明、`using enum` 及类模板枚举成员声明立即上色，引用确认后合并更新；对可见区内的跨文件类型位候选（如 `Mode::Idle`、`Mode x`、`std::optional<Mode>`、`static_cast<Mode>(v)`、`using A = Mode`、`auto f() -> Mode` 等，排除关键字、`std` 及成员访问），通过 `vscode.executeDefinitionProvider` 定位目标头文件并解析确认其指向真实 `enum` 声明后，再用 `vscode.executeDocumentHighlights` 批量收敛当前文件内同符号全部引用，每次刷新最多探查 32 个跨文件符号、所有语言请求串行，目标头文件按版本缓存解析。每个文件最多处理 32 个本地枚举类型入口与 128 个类模板枚举成员入口，单个入口最多执行 16 次定义确认。当前文件或定义头文件编辑时实时跟踪范围位移，异步查询或暂时空结果不先清空旧色（并在未完全确认时按退避最多重试 3 次），相同范围不重复绘制；若头文件中的枚举被改为普通类或删除则立即撤销旧色，不扫描整个工作区建立全局名字表。

`constexpr` 曾与宏同色，是本主题显式复用了橙色 `#D19A66`，并不表示语言服务把它归为宏。现在移除额外覆盖，沿用 One Dark Pro 的紫色关键字规则，宏继续使用橙色；不改变其声明的变量或函数名称配色。

自定义色板将全局类／类型色由原 One Dark Pro 黄色 `#E5C07B` 调整为柔玫瑰金 `#E4B49E`，将全局常量／字面量／宏由原橙色 `#D19A66` 调整为焦糖橘 `#DC8652`（两者均经 `theme-overrides.json` 的 `tokenColorMap` 在构建时统一重映射），使通透的柔玫瑰金类名与沉稳的焦糖橘常量清晰分层，并保持原有的函数蓝、关键字紫、基础类型青和字符串绿。命名空间使用明亮雾蓝，与后续类型名的明度更接近，Concept 保留薄荷绿；枚举类型名采用电光冰青，与暖调柔玫瑰金类名形成鲜明冷暖对比；枚举成员采用同色系偏沉稳的碧湖青，既在视觉上与枚举类型自然关联，又在明度与青绿倾向上清晰区分。关键字不再另拆颜色。颜色选择结合真实项目中的模板、约束、枚举和函数实现比较。

模板签名中的类型参数与值参数也分别着色。例如 `template <queue_c Queue, DrainDirection direction = from_front>` 的 `Queue` 是受约束的类型参数，使用淡紫 `#B8A9FF`；`direction` 是枚举类型的值参数，使用杏橙 `#FFC28C`，分别区别于普通类名柔玫瑰金 `#E4B49E` 与变量珊瑚红 `#E06C75`。`queue_c` 和 `DrainDirection` 仍按 concept、枚举类型各自着色，`from_front` 为碧湖青。

内置语法与 Better C++ Syntax 会把这两类参数名都标为 `entity.name.type.template`，主题将该 scope 及原生 `typeParameter:cpp` 设为淡紫。`src/cpp-concepts.js` 复用同一批转到定义查询确认模板开头的命名符号：确认为 concept 时为类型参数补淡紫，确认为普通类型、枚举或直接别名时为值参数名补杏橙。`typename T`、`class T`、内置类型、`auto`、引用等明确参数按语法直接识别，复杂的函数指针等声明不强行改色。只覆盖模板签名中的参数名，其引用继续交给语言服务；这仍是装饰补色，首次确认需要等待索引。`dark2026OneDarkPro.cppTemplateParameterHighlighting` 可独立关闭；提供原生 `typeParameter` 分类时接管类型参数，值参数继续补色以区分通用 `parameter`。不注册替代语义提供器，也不额外请求完整语义 token 流。

Concept 名称的语义规则为 `concept:cpp`，已通过本机 clangd 的实际语义 token 验证声明和引用。扩展先通过公开命令 `vscode.provideDocumentSemanticTokensLegend` 检查当前语言服务是否提供 `concept` 类型；支持时完全交给原生语义高亮，不添加装饰、不请求定义。扩展不注册新的语义提供器，因为同一文档的完整语义提供器由 VS Code 选择而非自动叠加，替换 cpptools 会丢失其其他分类。

本机 C/C++ 1.35.6 的实际 token legend 没有独立 concept 类型，因此仍需补充着色：直接识别声明处的 `concept Name`，并对模板约束、各位置的 `Name<…>` 和受约束 `Name auto` 调用 cpptools 的“转到定义”。覆盖 `template <dispatch_source_c Inputs, typename Router>`、函数体内的 `if constexpr (deque_c<Queue>)`、布尔表达式、`requires queue_c<T>`、复合要求、concept 定义以及限定名和参数包。目标确实是 `concept` 声明时，用编辑器装饰显示薄荷绿，覆盖语言服务泛化的类型色；目标是普通类、函数模板或变量模板时保持原色。通过解析定义文件也能识别其他头文件中的 concept。此补充层复用了语言服务的符号识别，但不是原生语义 token。

补充着色不根据 `_c` 等后缀猜测，不把所有 `template<Name Value>` 或 `Name<…>` 都当成 concept。它只在本主题和 C++ 编辑器中运行，不依赖 Loader；可用 `dark2026OneDarkPro.cppConceptHighlighting` 关闭。跨文件识别需要语言服务能正常转到定义；项目尚未配置或索引未就绪时，不会强行给未确认的引用上色。

只查询可见编辑器中的模板约束、模板表达式和受约束 `auto` 候选，每次最多 64 个，所有更新合计最多 4 个查询同时运行。同一位置只产生一个候选，普通模板的非 concept 结果也会缓存。变更后防抖 250 毫秒，文本分析按文档版本缓存。已确认的装饰范围随编辑位移，不因重新确认而先清空；暂时没有定义结果时保留已确认颜色，确认非 concept、引用被改名或定义被删除时移除。每次复核完成后合并提交，相同范围不重复绘制，已确认的屏幕外范围也会保留以避免滚动回去重新上色。无关文件的诊断不会触发查询；定义文件修改后使查询缓存失效，并跟踪仍有效的定义位置。编辑期间过期的异步结果不会应用，也不扫描整个工作区。测试覆盖跨文件定义、同名类、原生语义接管、慢查询、临时索引缺失、范围移动、主题开关、可见范围与并发限制，在插件目录运行 `npm test`。

命名空间声明、别名与 using 指令在没有语言服务时也可区分；`app::Widget::method()` 等限定名中的命名空间与类需要 C++ 语言服务的语义高亮来准确识别，避免把类名也按命名空间改色。

从仓库根目录执行：

```powershell
python scripts/install.py --plugin dark2026-one-dark-pro
```

安装后按 `Ctrl+K Ctrl+T`，选择 `Dark 2026 + One Dark Pro`。再运行命令 **Dark 2026: 启用或更新 Synthwave 光晕**，按 Custom CSS and JS Loader 提示重新加载。

`media/synthwave84.css` 随主题扩展一起安装。它不会仅因存在于 `media/` 中就被 Loader 发现；启用命令读取它，在当前配置文件的扩展存储目录生成稳定的加载入口，以实际文件的 `file:` 地址登记到 `vscode_custom_css.imports`，由共用安全更新器应用并提示重新加载。VS Code 内部的 `vscode-userdata:` 存储地址不能直接交给 Loader；旧版本登记的此类导入会在下次启用时自动替换。更新主题后先重新加载 VS Code，再次执行启用或更新命令；无需修改扩展版本路径。其他插件和自定义导入会被保留，本仓库旧的根目录 `synthwave84.css` 导入会被替换。

更新器在跨进程互斥内生成页面，校验原生启动脚本及必需效果后原子替换，完整页面保留为最近可用备份。SCM 启动检查不再自动改写页面，避免同时启用光晕时两次更新交叠导致入口被写空。Loader 的会话备份格式与停用操作继续兼容。

特效脚本在 HTML 中先保存为不执行的脚本节点；共用启动器等待页面加载完成及原生编辑器容器出现，再跨过绘制帧激活，保留各导入的顺序和全局脚本语义。隐藏窗口使用 500 毫秒兜底，原生界面未出现时不抢先执行特效。脚本激活一次后停止启动观察器。代码光晕只读取内联的 token 与装饰配色表，不遍历大型外部工作台样式表。此调度降低特效在启动关键路径上的开销，但不修复 Webview 的浏览器缓存；Service Worker 注册失败的恢复方式见 [scripts/README.md](../scripts/README.md)。

代码光晕使用 `currentColor` 跟随实际文字颜色，不再按 `.mtk1`、`.mtk2` 等动态编号指定颜色。脚本读取当前 token 样式，将 One Dark Pro 的文字颜色归入角色组：

| 配色语义组 | 基础强度 |
| --- | --- |
| 注释 | 0.04 |
| 普通文字、标点 | 0.10；彩色括号固定使用更弱的光晕 |
| 变量、属性 | 0.18 |
| 字符串 | 0.24 |
| C++ 模板值参数（杏橙） | 0.28 |
| 数值、字面量 | 0.34 |
| 关键字 | 0.40 |
| C++ 模板类型参数（淡紫） | 0.40 |
| 函数 | 0.52 |
| C++ 命名空间（雾蓝色） | 0.52，与函数一致 |
| 类、类型与电光冰青枚举类型组 | 0.65 |
| 枚举成员与青色类型组 | 0.72 |
| C++ concept（薄荷绿） | 0.78 |

在基础强度上，默认按当前可见代码各组的出现频次乘以 0.65–1.35 的系数，频次越高系数越小。这样大量变量和符号不会淹没少数类名。分类来自主题配色，不是完整的语法解析；同色的语法类型会共用一个组。青色类型查询与碧湖青枚举成员共组，电光冰青枚举类型名与柔玫瑰金类名共用类型组，编译期与其他紫色关键字共组，橙色宏与数值字面量共组，蓝色模块关键字与蓝色函数共组。Concept 的薄荷绿有独立频次统计。统计的是 Monaco 已渲染的可见代码，不是整个文件或项目；变化后等待 250 毫秒再合并更新，最多扫描 5000 个 token，不逐帧分析文本。

用 `dark2026OneDarkPro.glowIntensity`（默认 1，范围 0–2）调整代码光晕总强度，用 `dark2026OneDarkPro.frequencyAware`（默认 true）开关频次调整。修改后运行启用或更新光晕命令；关闭频次调整后仍保留各组不同的基础强度。颜色始终来自 `currentColor`，没有恢复独立手工泛光色板。

语法渐变参考 Woodfish Theme 的渲染引擎实现（`media/syntax-gradient.js`），与 Synthwave 光晕共用同一加载入口，仅在选中本主题时激活，切换主题或停用时完整清除标记和行内样式变量：

- **OKLCH 语法渐变**（`dark2026OneDarkPro.syntaxGradient`，默认 `true`）：彩色语法 token 从自身颜色出发，沿 OKLCH 色环顺向旋转 `gradientHueShift`（默认 `32°`），向终点色相的 sRGB 最高彩度明度偏移（受 `gradientLightnessDelta` 默认 `0.12` 约束）并提升鲜艳度，同时自动校核在 `#121314` 背景上的 WCAG 对比度不低于原色（上限 4.5:1）；其中变量红 `#E06C75` 特调为珊瑚红→深绯红（`#e06c75 → #d93548`），避免顺向色环偏移导致偏橘；全局类／类型柔玫瑰金 `#E4B49E` 特调为柔玫瑰金→晚霞玫红（`#e4b49e → #e86c86`），避免顺向色环漂移回黄色；全局常量／字面量／宏焦糖橘 `#DC8652` 特调为焦糖橘→深珊瑚橘（`#dc8652 → #ea6746`），避免顺向色环漂移至金黄；C++ 枚举类型电光冰青 `#70DCEE` 特调为电光冰青→霓虹晴蓝（`#70dcee → #3ea8fa`），拉满渐变层次并与同色系碧湖青枚举成员（自然渐变 `#3eb498 → #19cdde`）自然衔接。默认中性前景（`#ABB2BF`）在 `gradientNeutralChroma > 0`（默认 `0.075`）时呈现柔和淡彩虹，设为 `0` 时保持纯色；标点与暗色注释仅作轻微偏移。斜体字形与连字通过 `padding-inline: 0.12em` + 负外边距防止 `background-clip: text` 边缘裁切。
- **字符串彩虹渐变**（`dark2026OneDarkPro.stringRainbow`，默认 `true`）：针对字符串语义组（`#98C379`）应用柔和明度（OKLCH `L = 0.68–0.74`、对比度 `6.1–8.5:1`）的 9 色 135° 彩虹渐变，并保持半透明淡化字符串的透明度、用柔和中性冷光替代原绿色光晕以避免与粉/蓝字符冲突。由于渲染层按 token 颜色而非 TextMate scope 分组，共享 `#98C379` 的 Markdown 行内代码和 diff 新增行也会沿用此效果；JSON 键名（`#E06C75`）与正则（`#56B6C2`）保持原分色。
- **连续拼接与兼容性**：Monaco 会按空格或每 50 字符拆分长 token（在长字符串和 Markdown 段落中尤为常见）；引擎按行测量相邻同色同类 span 并设置统一的 `background-size` / `background-position`，使其呈现一整条无断点的渐变，换行处自动断开。借助 `::highlight(dark2026-gradient-emoji)` 保留字符串内彩色 Emoji 的原生彩色字形；仅接受本扩展的纯前景色 C++ `ced-*` 装饰（concept、枚举类型、枚举成员、模板类型参数与模板值参数），自动跳过幽灵提示和带背景色的外部插件装饰。

可调参数包括 `dark2026OneDarkPro.syntaxGradient`、`dark2026OneDarkPro.stringRainbow`、`dark2026OneDarkPro.gradientAngle`（默认 `45`）、`dark2026OneDarkPro.gradientHueShift`（默认 `32`）、`dark2026OneDarkPro.gradientLightnessDelta`（默认 `0.12`）和 `dark2026OneDarkPro.gradientNeutralChroma`（默认 `0.075`）；修改后运行 **Dark 2026: 启用或更新 Synthwave 光晕** 生效。

标签页、活动栏和灯泡保留霓虹装饰。标签页底部的 4px 粉青渐变共用 `transition: opacity 300ms ease, clip-path 300ms ease`：选中时透明度从 0 到 1、右侧裁剪从 100% 到 0，从左向右展开并淡入；取消选中时两项属性同时返回原值，从右向左收回并淡出。两种状态只定义端点，不覆盖共同的过渡规则。左粉右青的配色固定，底部淡光以相同的 300 毫秒时长同步过渡。快速切换时浏览器从当前插值平滑反向，避免重新从端点播放。系统启用减少动态效果时立即切换；无须持续执行动画脚本。

同样的 4px、300 毫秒动画覆盖原生面板标签、侧栏横向导航、设置页标签及扩展详情页导航。面板使用紫蓝青，侧栏使用薄荷青蓝，设置页使用琥珀珊瑚紫，扩展页使用蓝紫粉；各区域保留统一的柔和底光。底部导航保留原生顶部指示位置。指示器装饰层不接收鼠标事件，标签尺寸、徽标和拖放提示保持原生行为；键盘焦点使用独立标记，系统或 VS Code 的减少动画设置下立即切换。此更新只调整导航选中指示，不改编辑区的光标、选区、当前行、语法和行号配色。

配色、条高和 `ease` 缓动曲线来自最早提交 `2e3e2b5`。本版将原先的 1 秒过渡缩短为 300 毫秒，同时用同一曲线驱动透明度与裁剪。顶部横条已移除，并保留拖放提示。`theme-overrides.json` 将选中、活动及未聚焦活动标签的顶部边线设为透明，基础主题无需 Loader 即可去除蓝线；启用 Synthwave 时也隐藏原生顶部容器。

光标渐变变色、光标拖尾和界面样式由 UI Effects 插件提供，需另外运行 **Customize Imports: 启用或更新界面特效**。若 `vscode_custom_css.imports` 中只有主题的 `synthwave84.js`，这些光标效果不会加载；该命令会登记 `effects.js`，保留主题、SCM 和其他导入，再由共用安全更新器应用并提示重载。

主题贡献一个专用颜色标记，加载脚本监听主题变化，仅在该标记生效时启用光晕和标签页渐变，因此切换到其他主题会自动关闭，切回时恢复。

运行 **Dark 2026: 停用 Synthwave 光晕** 并按提示重载，可移除加载入口；卸载前也应先运行这个命令。基础主题配色无需 Loader，只有额外 CSS 效果依赖它。

源码中的 `scripts/build_theme.py` 专门重新生成配色和上游许可证，不覆盖手工维护的 README 与 `package.json`。在本插件目录执行：

```powershell
python scripts/build_theme.py
python ../scripts/package_vsix.py .
```

第一个步骤需要本机已安装 Dark 2026 和 One Dark Pro，并自动合并 `theme-overrides.json` 与 `languages/*.json` 的界面颜色、TextMate 和语义定制；语言规则按文件名排序加载。第二个步骤使用仓库共用的 Python VSIX 打包器，将 `package.json.files` 白名单中的主题、语法补充、脚本、样式和图标连同文档、许可证及共用更新模块打包，生成 `dist/dark2026-one-dark-pro-1.2.30.vsix`。它不需要重新读取源主题，也不需要 pip 包、npm 依赖或 vsce。

自动检测使用 PATH 中的 `code` 和用户目录的 `.vscode/extensions`。自定义位置可在本插件目录指定：

```powershell
python scripts/build_theme.py --vscode-dir 'K:\Microsoft VS Code' --one-dark-pro-dir 'C:\Users\mmmmmcree\.vscode\extensions\zhuangtongfa.material-theme-3.20.6'
```

现有 `editor.tokenColorCustomizations`、`editor.semanticTokenColorCustomizations`、`workbench.colorCustomizations` 和语言扩展仍可覆盖主题。语义高亮需要 `editor.semanticHighlighting.enabled` 为 `configuredByTheme` 或 `true`。VS Code 或 One Dark Pro 更新后，重新生成、打包安装，再更新光晕入口即可同步。

命名配置文件安装示例及其他安装参数见 [scripts 使用说明](../scripts/README.md)。
