# Komari Widget

把 [Komari](https://github.com/komari-monitor/komari) 探针卡片放到 iPad / iPhone 的锁屏、主屏幕和“今天”视图。基于 [Scriptable](https://apps.apple.com/app/id1405459188)，不需要自签，也不需要开发者账号。

布局、配色和变色阈值取自 [Komari-Glass](https://github.com/imengying/Komari-Glass) 主题。

![预览](docs/preview.png)

<sub>预览图由电脑模拟渲染，数据是虚构的，实际字体和图标以设备为准。</sub>

## 安装

1. 在 Komari 后台新建 API Key，权限只勾 **节点只读（`nodes:read`）**，保持数据脱敏开启。
2. 在 Scriptable 里新建脚本，粘贴 [`Komari.js`](Komari.js) 的全部内容，命名为 `Komari`。
3. 运行一次，填写面板地址和 Key。连接成功后才会保存，两者都只存在本机钥匙串里。
4. 添加 Scriptable 小组件，Script 选 `Komari`。

再次运行脚本可以预览各种尺寸，或修改地址和 Key。

## 参数

写在小组件的 Parameter 里，用空格隔开，都可以省略。

| 写法 | 作用 |
|---|---|
| `Tokyo` | 指定节点，留空则显示排在最前面的节点 |
| `Tokyo 简约` | 信息档位：`简约` / `标准` / `详细`，默认 `详细` |
| `Tokyo 锁屏` | 小号放在锁屏时写上，不垫深色底 |
| `Tokyo 白字` | 小号固定用白字，不垫深色底，适合深色壁纸 |
| `Tokyo 内存` | 锁屏圆形显示的指标：`CPU` / `内存` / `硬盘` / `流量` |

## 各尺寸内容

| 尺寸 | 简约 | 标准 | 详细 |
|---|---|---|---|
| 小号（iPad 锁屏可用） | CPU、内存、流量 | 四项指标和容量 | 四项指标、三网延迟和丢包 |
| 中号 | 四项大数字 | 加网速、累计流量、剩余周期 | 加三网延迟和丢包 |
| 大号 | 四项大数字、容量、网速 | 完整卡片，延迟合并显示 | 完整卡片 |
| 超大号 | 两台并排，内容同大号 | 同左 | 同左 |
| 锁屏长条 | 状态、CPU、内存 | 加网速 | 加硬盘、流量、延迟、丢包 |
| 锁屏单行 | 在线状态 | CPU | CPU、内存、流量 |

## 更新时间

卡片上的 `+3分钟` 表示数据是大约 3 分钟前取的，由系统自动更新，不满一分钟算 `+1分钟`。加号是系统样式自带的。

刷新失败时保留上次的数据，并写出原因，如 `失败：超时`。

## 设置

在脚本开头的 `CONFIG` 里修改：

- `glass`：主屏幕透明背景，需要 iPadOS 27.2 以上，低版本自动使用主题底色
- `glassShade`：深色模式下，透明背景里垫的深色有多浓，默认 `0.7`。越大字越清楚，越小越透，`0` 为不垫。锁屏上的小号请在参数里写 `锁屏`，脚本无法自动识别
- `level`：默认信息档位
- `tap`：点卡片时 `刷新` 或打开 `网站`。点击刷新需要 iPadOS 17 以上和较新版的 Scriptable
- `refreshMinutes`：最短刷新间隔。实际间隔由系统决定，通常更长

## 已知问题

- 自动刷新的时机由系统决定，间隔不固定，长时间没更新时点一下卡片即可。
- 点击后没有“正在刷新”的提示，Scriptable 不支持。刷新完成时，更新时间会回到 `+1分钟`。
- 锁屏会去掉颜色，文字深浅由系统和壁纸决定。

## 兼容性

按 Komari 1.7.0 的接口编写，其他版本未测试。

## 致谢

- [Komari](https://github.com/komari-monitor/komari)
- [Komari-Glass](https://github.com/imengying/Komari-Glass)，MIT 许可证，见 [LICENSE-Komari-Glass](LICENSE-Komari-Glass)

## 许可证

[MIT](LICENSE)
