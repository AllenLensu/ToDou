# ToDou Web / PWA 存储、同步与验证说明

ToDou Web / PWA 基于 Vue 3、TypeScript、Vite 与 SQLite WASM，代码按 `src/app/`、`src/features/`、`src/shared/` 组织。安装、运行与自托管配置见 [README.md](README.md#本地运行与部署)。

## 本地存储与同步

- **本机数据库**：优先使用 OPFS 中的 SQLite 文件（当前 schema 9，自动从旧 `kvvfs` 及旧版本迁移并在升级前保留本地副本），不支持 OPFS 时回退 `kvvfs`。任务字段与关联更新在同一事务提交，解除关联保留 tombstone。附件功能已取消，旧分类与链接字段仅保留旧数据只读、导出与同步兼容。
- **每设备独立授权**：WebDAV 账号/应用密码与 OneDrive OAuth 令牌仅保存在本机浏览器来源存储，绝不写入 SQLite、导出备份或网盘同步文件。
- **字段级合并与冲突**：同步在 `src/features/sync/` 中按字段合并，同一字段取较晚时刻；同一时刻的不同值全部保留并按稳定顺序展示，交由用户手动选择解决。
- **提醒与离线就绪**：推迟、上次提醒与免打扰状态持久化在本地数据库，多条同时到期提醒按队列依次处理。Service Worker 逐项校验当前构建的预缓存清单，更新下载失败时保留原可用离线版本。
- **独立备份与跨设备恢复**：本地导出使用 `.todou.json`（兼容导入 schema 6 至 9）。恢复单条任务会建立一份新任务。整体导入前可预览替换范围，确认替换时自动保留恢复前副本并暂停同步。跨设备整体恢复由来源设备发布快照，其余设备逐台预览并确认后再替换。详见 [备份与多端同步](README.md#备份与多端同步)。

## 验证与证据边界

| 命令 | 覆盖范围 |
| --- | --- |
| `npm run typecheck` | TypeScript 与 Vue SFC 类型检查（`vue-tsc -b`） |
| `npm run test:audit` | 仓库自带的属性回归、凭据隔离、UI/对比度策略与不变量穷举（`scripts/check-invariants.mjs`） |
| `npm test` | 本地完整单元测试（`tests/`）并自动串联 `test:audit` |
| `npm run test:verify` | 独立备份、待传明细、永久删除、共享恢复、日期完整性、模板与标签回归 |
| `npm run test:windows-sync` | 与相邻 `ToDouWindows` 仓库的真实 SQLite 双向互通验证 |

自动化检查不替代真实设备与真实网盘的现场验收；历次历史验收记录保留在 Git 提交历史与 [docs/releases/](docs/releases/README.md) 中，不再在本文件逐日堆叠流水账。
