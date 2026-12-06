# Clock

一个专注的桌面时钟：倒计时、秒表、闹钟、当前时间。基于 Tauri 2 + React 19 + TypeScript，支持 Windows 桌面集成（托盘、开机自启、PowerPoint/WPS 放映联动）与无边框迷你模式。

## 功能

- 四种模式：倒计时、秒表、闹钟、当前时间；空格 / R / E 快速操作。
- 内联编辑时间、秒表计次、4 档字号、4 种时间精度、8 种数字颜色。
- 主题：跟随系统 / 浅色 / 深色 / OLED / 高对比度。
- 迷你模式（沉浸模式）：置顶、自动调整窗口大小、鼠标或触摸拖动、独立右键菜单；背景透明度设为 0% 时窗口鼠标穿透，不再阻挡下方内容的选择与点击。
- 自定义文字：双击空白处放置，拖动、就地编辑，可选系统字体、字号与颜色。
- 健康提醒：喝水 / 站立间隔。
- PowerPoint / WPS 放映联动：开始放映自动开始倒计时，结束按设置继续、暂停或重置。
- 倒计时视频导出：MP4（H.264/AAC），可选分辨率、帧率与结束停留。
- 设置持久化在 `localStorage`（`clock-*` 键）。

## 环境要求

- Node.js >= 22.12（测试使用 `--experimental-strip-types`）
- Rust stable 与 Tauri 2 构建依赖（Windows 需要 WebView2 与 MSVC 工具链）

## 开发

```bash
npm install
npm run dev        # 仅前端，http://localhost:1432
npm run tauri dev  # 完整桌面应用
```

## 构建

```bash
npm run build       # 类型检查 + 前端产物到 dist/
npm run tauri build # 打包安装程序
```

安装包输出在 `src-tauri/target/release/bundle/`。

## 测试

```bash
npm test
```

共 24 项测试，覆盖菜单交互、迷你模式尺寸与拖动、透明度穿透、PowerPoint 联动、字体命令等。

## 目录结构

```
index.html               Vite 入口
src/App.tsx              主界面与迷你模式逻辑
src/App.css              主题与布局
src/videoExport.ts       倒计时视频导出
src-tauri/               Rust 端（窗口、托盘、PPT 监测、字体枚举）
tests/                   node:test 回归测试
```

## 备注

- 迷你模式只有**时钟文字所在区域**接收鼠标（可拖动、右键菜单、双击编辑），卡片四周的留白会鼠标穿透，不会挡住下方窗口。文字区域由原生命中测试实时按光标位置判断。
- 迷你模式透明度为 0% 时，整个窗口忽略鼠标事件以便操作下方内容。若要恢复，请使用托盘菜单「Mini 透明度」重新选择一个大于 0 的透明度（或选择「显示主界面」）。
- `@tauri-apps/*` 的 npm 包必须与 Cargo 中对应 crate 的次版本一致，否则 `tauri dev/build` 会报 version mismatch。本项目用 `~` 将 API 固定在 2.11、dialog 2.7、autostart/fs 2.5、notification 2.3 系列；升级时请同时升级 Cargo 依赖与 npm 包。
- 在部分受限环境中，esbuild 清理系统临时文件可能报 `Access is denied`。把 `TEMP` / `TMP` 指向项目内目录即可：

  ```powershell
  New-Item -ItemType Directory -Force .tmp | Out-Null
  $env:TEMP = "$PWD\.tmp"; $env:TMP = $env:TEMP
  npm run build
  ```

- 若 `npm run tauri dev` 显示正在运行、但界面始终没有出现（进程和托盘都在），先检查程序文件是否带有 Low 完整性级别标签。带该标签的 exe 会以低完整性级别启动，无法写入 `%LOCALAPPDATA%\com.clock.desktop`，WebView2 随之以 `0x800700AA`（资源在使用中）或 `0x8000FFFF`（灾难性故障）创建失败，Tauri 便只剩托盘没有窗口。在项目根目录执行下面命令把目录与产物恢复为 Medium 完整性级别，再重新启动即可：

  ```powershell
  icacls . /setintegritylevel "(OI)(CI)M"
  icacls src-tauri\target /setintegritylevel "(OI)(CI)M" /T /C
  npm run tauri dev
  ```

  查看文件标签：`icacls src-tauri\target\debug\clock.exe`，若输出包含 `Mandatory Label\Low Mandatory Level` 即需要上面的修复。
