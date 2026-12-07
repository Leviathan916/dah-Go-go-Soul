# 故障排查

## 安装失败

1. 查看安装目录同级 `install.log`（失败也会写）；
2. `detect --json` 确认平台/ABI/后端；
3. 校验失败：检查 Manifest 的 `size/sha256` 是否来自真实文件；
4. 兼容性失败：引擎 `platform` 与当前 OS/arch/ABI 不符时不会降级；
5. 未验证 Manifest：确认风险后加 `--allow-unverified`。

## 引擎启动失败

- 确认 `engine-config.json` 的 executable/modelPath 存在且可执行；
- 手动运行：
  ```bash
  <executable> version
  printf 'version\nquit\n' | <executable> gtp -model <model> -config <gtp.cfg>
  ```
- 查看 `logs/` 与安装目录的 `verification-report.json`。

## GTP 超时

- 使用安装器生成的 `gtp.cfg`（基于官方模板，包含必填键）；
- 不要用 analysis.cfg 充当 GTP 配置；
- 首次启动模型加载可能需要数秒，CLI 默认 30s 超时。

## 磁盘/内存

- 安装需要约 2× 资源大小 + 64MB 余量；
- 手机 CPU 建议 `threads=2/2`、`maxVisits<=200`；
- 大模型（如 b10c512）在 CPU 上非常慢，只建议局部研究。

## 卸载

```bash
node --import tsx packages/deploy/src/cli.ts uninstall --install-dir <dir>
```

只删除注册表中登记的安装目录。
