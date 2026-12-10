# Douyin Favourite Checker

一款开源的 **macOS 桌面端抖音点赞回看工具**。将你账号的历史点赞视频归档到本地，**按年份 / 月份秒级定位多年前点赞的视频**，无需在手机或网页里不停往下滑动翻找。

> 架构与接口机制参考自开源项目 [Hannah2227/douyin-favorite-MyLike](https://github.com/Hannah2227/douyin-favorite-MyLike)（Windows 平台）。本项目针对 macOS 使用体验、纯本地点赞时间轴和开源分发重新构建。

---

## 核心功能

- **内置浏览器扫码登录**：在隔离的内置浏览器会话中扫码登录抖音，遇到滑块验证时自动弹出窗口由人工完成，完成后自动继续。
- **增量同步 + 断点续采**：支持「更新最新点赞」和「继续采集历史」，随时暂停不丢进度，再次打开从断点继续往更早年份回溯。
- **双维度按年浏览**：
  - **按点赞年份（估算）**：基于抖音分页毫秒游标时间戳自动估算你点下赞的年份，即使当年点赞了一个老视频，也能在对应点赞年份找到。
  - **按作品发布年份（精确）**：按视频原始发布年月归档筛选。
- **流畅回看与播放**：虚拟滚动万级列表 + 本地封面缓存 + 点击播放自动刷新最新无水印 CDN 直链（支持图集、实况照片、倍速播放、键盘上下条切换，及一键在浏览器打开原作品）。
- **纯本地存储与数据自由**：支持一键导出 JSON / CSV，支持随时清理登录会话或彻底删除本地账号数据。

---

## 下载与安装（macOS）

前往本仓库的 [Releases 页面](../../releases) 下载对应芯片架构的安装包：

- **Apple Silicon（M1 / M2 / M3 / M4 等）**：下载 `douyin-favourite-checker-*-mac-arm64.dmg`
- **Intel Mac**：下载 `douyin-favourite-checker-*-mac-x64.dmg`

### 首次打开提示「应用已损坏，无法打开」怎么办？

由于当前版本尚未购买 Apple 付费开发者证书进行公证（Notarization），macOS Gatekeeper 默认会拦截从网络下载的未公证应用。请按任一方式放行：

**方式一：终端一键移除隔离属性（推荐）**

将应用拖入「应用程序（Applications）」文件夹后，打开「终端（Terminal）」执行：

```bash
xattr -cr "/Applications/Douyin Favourite Checker.app"
```

**方式二：系统设置放行**

1. 尝试双击打开应用并点击取消。
2. 打开「系统设置 → 隐私与安全性」，向下滚动找到已阻止的提示，点击「仍要打开」。

---

## 隐私与安全说明

- **100% 本地运行**：所有登录态 Cookie（保存在独立 Electron Session 分区中）、点赞元数据（SQLite）和缓存封面图片均保存在你的 Mac 本地目录：
  `~/Library/Application Support/douyin-favourite-checker/`
- **零外部数据上报**：除了连接抖音官方域名以及启动时可选请求 GitHub Releases 检查更新外，应用不向任何第三方服务器发送你的账号或点赞数据。
- **脱敏排错日志**：如遇问题需要在 GitHub 提 Issue，可使用应用内「设置 → 导出脱敏诊断日志」，系统会自动抹除 Cookie、Token、`sec_uid` 与本机用户名路径。

---

## 本地开发与构建

环境要求：macOS、Node.js `>= 22.12.0`

```bash
# 1. 安装依赖
npm install

# 2. 生成应用图标（icon.png / icon.icns）
npm run icons

# 3. 启动开发环境
npm run dev

# 4. 运行类型检查与单元测试
npm run typecheck
npm test

# 5. 构建并打包当前架构的 .dmg / .zip
npm run package:mac:arm64
# 或 Intel 架构：
npm run package:mac:x64
```

### 关于苹果自动签名（面向维护者）

`.github/workflows/release.yml` 已预留签名与公证环境变量（`CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`）。未配置 Secrets 时会自动回退到未签名打包；若后续配置好 Apple 开发者 Secrets，打 `v*` 标签即可自动完成签名与公证发布。

---

## 致谢与免责声明

- 致谢 [Hannah2227/douyin-favorite-MyLike](https://github.com/Hannah2227/douyin-favorite-MyLike) 提供的抖音 Web 端上下文请求与容错思路。
- 本项目仅用于个人合法备份、整理与回看自己账号的公开/已点赞内容，请合理控制同步频率，遵守相关平台使用条款。
- 开源协议：[MIT License](LICENSE)
