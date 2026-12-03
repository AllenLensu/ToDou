<div align="center">
  <img src="assets/readme/logo.svg" width="56" height="56" alt="ToDou 点阵标志" />
  <h1>ToDou · Web / PWA</h1>
  <p><strong>From To-Do to Ta-Da.</strong></p>
  <p>在浏览器里记待办，断网也能编辑。任务存在本机 SQLite，需要在其他设备接着用时，可连接自己的 OneDrive 或 WebDAV。</p>
  <p>
    <img src="assets/readme/badge-release.svg" height="22" alt="版本 1.7.7.1" />
    <img src="assets/readme/badge-build.svg" height="22" alt="构建 1796310180" />
  </p>
</div>

## 上手与安装

打开已部署的 ToDou 站点，在「快速新建」输入第一件事，按 <kbd>Enter</kbd> 保存，无需注册。要把它装到桌面或手机主屏幕，先联网打开一次，等「设置 → 离线启动」显示「已可离线打开」，再从浏览器菜单安装。

点图可查看原尺寸 GIF。系统开启「减少动态效果」时，正文显示静态图。

<a href="assets/readme/offline-ready.gif" title="单独查看动图">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/offline-ready.png">
    <img src="assets/readme/offline-ready.gif" width="640" alt="展开设置里的「离线启动」，看缓存状态从检查、下载变为「可离线」。">
  </picture>
</a>

自己搭建站点可直接使用发行包 `ToDou-v1.7.7.1-web.zip`。[跳到部署说明](#本地运行与部署)

## 产品演示

<video src="https://download.poindre.uk/ToDou.mp4" poster="assets/promo/overview/cover.jpg" controls width="100%"></video>

短片《周六去拍日出》跟着一份周末清单，从记下想法到逐项核对出发前的准备。[播放 MP4（3 分 50 秒）](assets/promo/ToDou.mp4) · [阅读分镜时间表](assets/promo/overview/DESIGN.md#分镜)

## 日常使用

### 用一句话设提醒

在「快速新建」输入「周五下午六点买意面」，点「使用识别结果」。标题会留下「买意面」，周五 18:00 填入提醒栏，核对后点「添加」。要一次记下好几件事，可以点「批量录入」，每行写一项。

<a href="assets/readme/quick-add.gif" title="单独查看动图">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/quick-add.png">
    <img src="assets/readme/quick-add.gif" width="640" alt="输入「周五下午六点买意面」，确认识别结果后，标题为「买意面」，提醒定在周五 18:00。">
  </picture>
</a>

### 在清单里搜索

按 <kbd>/</kbd> 或点视图旁的放大镜，输入「云量」就能看到是哪条任务匹配。也可以按状态、优先级或标签筛选，把常用组合起名保存。

<a href="assets/readme/task-search.gif" title="单独查看动图">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/task-search.png">
    <img src="assets/readme/task-search.gif" width="640" alt="打开「搜索与筛选」，输入「云量」，清单留下「看一眼周末的云量」并标出命中文字。">
  </picture>
</a>

### 在详情里更新进度

打开任务详情，在「状态」里选「进行中」，再把「优先级」设为「高」。两个选项各自保存。

<a href="assets/readme/task-editor.gif" title="单独查看动图">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/task-editor.png">
    <img src="assets/readme/task-editor.gif" width="640" alt="在任务详情中把状态从「待办」改为「进行中」，再把优先级从「无优先级」调为「高」。">
  </picture>
</a>

在「今天」或「即将」查看到期的任务和检查项，也可以复制当前日程。需要单独跟进的事可建成子任务，同一件事里的步骤可列为检查项。重复任务可以只改这一次，也可以连同后续期次一起改。常做的流程可存为模板。

「设置」里有四档显示大小和五档字体大小，可分别调整，只保存在当前设备。

网页版的到点提醒需要保持标签页或已安装的 PWA 窗口运行，并允许浏览器发送通知。需要关掉主窗口后继续提醒，可以使用 Windows 版。手机锁屏提醒可用 Android 版。

### 键盘快捷键

| 按键 | 操作 |
| --- | --- |
| <kbd>N</kbd> / <kbd>/</kbd> | 快速新建 / 搜索任务 |
| <kbd>↑</kbd>、<kbd>↓</kbd>，再按 <kbd>Enter</kbd> | 在列表中选中并打开任务 |
| <kbd>X</kbd> | 切换选中任务的完成状态 |
| <kbd>Ctrl</kbd> 或 <kbd>Cmd</kbd> + <kbd>S</kbd> | 保存当前草稿 |
| <kbd>Esc</kbd> | 关闭当前弹层或返回列表焦点 |

使用语音输入或屏幕阅读器时，可在「设置 → 单键快捷键」关闭 <kbd>N</kbd>、<kbd>/</kbd> 和 <kbd>X</kbd>。

## 备份与多端同步

任务保存在当前浏览器、当前站点的 SQLite 数据库。更换浏览器或清理站点数据前，先到「设置 → 数据与备份」导出 `.todou.json`。导入时可以预览任务和检查项数量，确认替换前会自动保存本机副本。1.7.7.1 沿用 SQLite schema 8，也支持导入 schema 6 和 7 的备份。网页会在清单保存后更新一份本机恢复副本，离开页面时也会尝试写入。到「独立备份 → 查看与恢复备份」点「查看本机备份」，即可找到这份副本。

要和其他设备共用清单，在各端的「设置 → 网盘同步」分别连接同一个 OneDrive 或 WebDAV 目录。离线改动先存在本机，联网后按字段合并。一台改标题、另一台改备注，两处修改都会保留。WebDAV 服务需要允许网页地址的跨域请求（CORS）。

日常备份还可以自动保存在本机或独立 WebDAV 目录。若要让其他设备也恢复到一份备份，在恢复来源设备上选择「跨设备整体恢复」，其余设备逐台确认后才替换本机清单。[存储与同步说明](WEB-PWA.md#本地存储与同步)

## 本地运行与部署

本地开发需要 Node.js 24.12 或更新的 24.x 版本。在仓库根目录安装依赖后即可启动开发服务。

```sh
npm ci
npm run dev
```

要试用可离线启动的正式构建，执行 `npm run build` 和 `npm run host`，然后访问 `http://127.0.0.1:5050`。

自托管时，先用同名 `.sha256` 文件核对 ZIP，把内容解压到 HTTPS 站点根目录。升级请使用原站点地址。SQLite WASM 需要正确的 MIME 类型与跨源隔离响应头，Nginx 可使用以下配置。

```nginx
root /var/www/todou;
index index.html;

add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Embedder-Policy "require-corp" always;
error_page 404 /404.html;

location / {
    try_files $uri $uri/ =404;
}
location ~ \.wasm$ {
    types { application/wasm wasm; }
    try_files $uri =404;
}
```

使用自己的 Microsoft Entra 应用注册时，将站点根地址登记为 SPA 回调地址，构建前设置 `VITE_ONEDRIVE_CLIENT_ID`。

| 维护命令 | 用途 |
| --- | --- |
| `npm run test:audit` | 运行仓库随附的回归检查 |
| `npm test` | 在含完整本地 `tests/` 的检出目录运行全量测试 |
| `npm run test:windows-sync` | 与相邻的 Windows 仓库验证 SQLite 互通，其他目录可用 `TODOU_WINDOWS_ROOT` 指定 |
| `npm run package:release` | 将当前干净提交的生产构建打成 ZIP，生成校验文件和构建清单 |

[代码结构与 PWA 验收记录](WEB-PWA.md) · [历史版本](docs/releases/README.md)
