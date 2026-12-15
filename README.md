# dsh-balance-corner

DeepSeek Harness（DSH）的右下角余额/单价小胶囊。在中文界面的插件页显示为「余额角标」，英文界面为「Balance corner」。

## 功能

- **平时只显示余额**：`● 余额 ¥12.34`
- **单击展开详情**：赠送余额、当前模型、输入 / 缓存命中输入 / 输出单价（每百万 tokens）、当前是高峰还是空闲、另一时段价格
- **高峰提醒**：北京时间周一至周五 9:00–12:00、14:00–18:00（法定节假日除外）进入高峰时，弹出「⚠ 高峰时段 · 单价翻倍」提示，上午/下午各提醒一次；可点「知道了」关闭本时段提醒
- **空闲时段**可在详情里点「预览高峰提示」查看提示卡效果
- **可拖动**：按住胶囊移到任意位置，位置会被记住；详情里有「复位位置」
- **实时切价**：北京时间 9:00 / 12:00 / 14:00 / 18:00 自动切换高峰/空闲价格；切换模型后单价自动跟随

## 价格来源

内置 DeepSeek 官方价目表（2026-12-05），单位：人民币 / 每百万 tokens。

| 模型 | 时段 | 输入（缓存未命中） | 输入（缓存命中） | 输出 |
| --- | --- | --- | --- | --- |
| `deepseek-flash`（DeepSeek-V4.1-Flash） | 空闲 | ¥1 | ¥0.02 | ¥4 |
| `deepseek-flash`（DeepSeek-V4.1-Flash） | 高峰 | ¥2 | ¥0.04 | ¥8 |
| `deepseek-v4-pro`（DeepSeek-V4-Pro） | 空闲 | ¥4.5 | ¥0.15 | ¥13.5 |
| `deepseek-v4-pro`（DeepSeek-V4-Pro） | 高峰 | ¥9 | ¥0.30 | ¥27 |

官方调价时，修改 `lib/client.js` 顶部的 `PRICE_TABLE` 和 `PRICE_UPDATED` 即可。

- 价格页：https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
- 高峰时段规则：北京时间周一至周五 9:00–12:00、14:00–18:00，法定节假日除外；其余时段半价。
- 内置 2026–2027 年中国法定节假日表，之后年份需要补充。

## 安装

在 DSH 的「插件 / Plugins」页点「添加插件 / Add plugin」，然后任选一种：

1. **不需要 Git 的方式**：在 GitHub 仓库页点 `Code` → `Download ZIP`，解压后选择包含 `package.json` 的文件夹作为本地目录安装
2. 电脑上装有 Git 时，可以直接粘贴本仓库地址：`https://github.com/Ailankes/dsh-balance-corner`
3. 或把本目录复制到其他电脑，选择本地目录安装

插件只依赖 DSH 自带的客户端插槽（`@deepseek-ai/dsh-client-ui-layout`、`@deepseek-ai/dsh-client-ui-model-selection`），不需要额外 npm 依赖。

## 结构

```
package.json        DSH 插件清单（dsh.bundle / dsh.client）
cordis.patch.yml    把插件插入 Web 插件表
lib/index.js        Host 半（空）
lib/client.js       全部客户端逻辑：余额、单价、高峰提醒、拖动
```

## 说明

- 余额通过本机 DSH 的账户服务读取；当前模型通过会话的 `modelSelection` 投影和共享模型目录读取。
- 拖动位置、高峰提醒关闭状态保存在浏览器 cookie（并同步 localStorage），不依赖 DSH 端口变化。
- 没有把任何数据发送到 DSH 之外的服务。
- 价格仅供参考，实际扣费以 DeepSeek 官方账单为准。

## License

MIT
