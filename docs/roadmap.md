# 路线图与当前状态

> 详细章程见 [charter.md](charter.md)，治理规则见 [governance.md](governance.md)。

## M0 架构冻结（基本完成）

- [x] 四层模块划分与目录结构
- [x] 契约 v1（`@gosoul/contracts`）
- [x] 单所有者 `GoGameService`
- [x] 独立服务进程 `@gosoul/service-server`
- [x] 宿主（`plugin-host`）与 UI（`plugin-ui`）拆分
- [x] 生命周期清理修复（`ctx.effect` + 幂等 dispose）
- [x] CI / README / CONTRIBUTING
- [x] git 仓库初始化
- [x] LICENSE 定稿（MIT）

## M0.5 KataGo Runtime Installer（本轮新增）

- [x] 平台检测、Manifest、下载/校验、状态机、配置生成、自检、注册
- [x] Android（proot Linux 容器）ARM64 CPU 端到端实测
- [x] 失败清理、重复安装复用、离线缓存
- [ ] 公网已验证 Manifest、原生 Android、Windows/macOS、GPU 后端

## M1 引擎接入（已完成）

- 真实 KataGo 1.18.2：启动、分析、取消、重启、优雅退出
- 协议视角统一为黑方；畸形响应只失败单条查询
- 冒烟脚本：`scripts/smoke-katago.ts`、`scripts/smoke-rpc-live.ts`

## M2 围棋核心（大部分完成）

- SGF 分支树、压缩点、让子、注释/标记往返
- 规则精确映射：chinese / japanese / tromp-taylor（其余显式报错）
- 评估缓存、analysisRevision、旧结果防护
- 待补：更多规则集（需先建立精确映射）

## M3 工作台（宿主就绪，UI 重做中）

- 宿主 API：`docs/ui-api.md`，mock 服务 `npm run mock:service`
- UI：Claude 在 `plugin-ui` 实现；不得触碰宿主契约
- 验收：导入→分析→复盘；研究落子；打谱防剧透；移动端可用

## M4 棋谱生态（进行中）

- [x] 棋谱库持久化与基础列表（打开链路的竞态由 Claude 接手）
- [x] SGF 导入/导出 UI（文件选择 + 浏览器下载，5MB 上限）
- [ ] 外部链接识别（需 SSRF 防护）
- [ ] 野狐适配器
- 外部数据缺失时必须明确提示，不得补造规则或贴目
- SSRF/登录态/接口变化防护

## M5 AI 教练（基础可用）

- 现有 4 个工具：局面、分析、复盘、分支
- 待补：教练解释、棋风分析、训练建议；证据不足必须标注不确定性

## M6 开源发布（起步）

- CI、README、CONTRIBUTING 已有
- 待补：LICENSE、安装部署指南、配置模板、性能报告、FAQ、演示、贡献者指南
