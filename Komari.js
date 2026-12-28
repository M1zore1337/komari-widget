// Komari 探针小组件（Scriptable）
// 布局、配色和阈值取自 Komari-Glass 主题：https://github.com/imengying/Komari-Glass
//
// 小组件参数（长按小组件 → 编辑 → Parameter）：
//   节点名         Tokyo        留空则显示排在最前面的节点
//   加信息档位     Tokyo 简约   可选 简约 / 标准 / 详细，不写则用下面 CONFIG.level
//   小号用白字     Tokyo 白字   默认跟中号一样随系统深浅色变化，壁纸偏深时可以固定成白字
//   锁屏上的小号   Tokyo 锁屏   不垫深色底。脚本分不清小号在锁屏还是桌面，需要写明；“白字”也不垫
//   圆形选指标     Tokyo 内存   可选 CPU / 内存 / 硬盘 / 流量
//   超大号同时显示两台，参数里写的那台排在前面

const CONFIG = {
  // true：液态玻璃，透出壁纸（需 iPadOS 27.2 以上，低版本自动改用主题底色）
  // false：始终使用主题底色
  glass: true,
  // 深色模式下垫在玻璃和文字之间的深色有多浓，0 到 1。越大字越清楚，越小越透，0 为不垫
  glassShade: 0.7,
  // 默认信息档位：简约 / 标准 / 详细
  level: "详细",
  // 点卡片做什么：刷新 / 网站。选“网站”时，点时间旁的 ↻ 仍可刷新
  // 锁屏长条、圆形、单行不支持点击刷新，总是打开网站
  tap: "刷新",
  // 最快多少分钟刷新一次，实际间隔由系统决定
  refreshMinutes: 10,
};

// 面板地址和 API Key 在首次运行时填写，存在本机钥匙串里，不写进脚本
const KEY_NAME = "komari-widget.api-key";
const SITE_NAME = "komari-widget.site";

let panelSite = Keychain.contains(SITE_NAME) ? Keychain.get(SITE_NAME) : "";

function isConfigured() {
  return Boolean(panelSite) && Keychain.contains(KEY_NAME);
}

// ---------------------------------------------------------------- 配色

// [浅色, 浅色透明度, 深色, 深色透明度]，对应主题 globals.css 里的变量
const THEME = {
  text: ["#11191f", 1, "#f3f6f5", 1],
  muted: ["#59666f", 1, "#9fa9a7", 1],
  success: ["#078a63", 1, "#38c895", 1],
  info: ["#2563b9", 1, "#69a7e8", 1],
  warning: ["#c77a10", 1, "#f0ad3d", 1],
  error: ["#dc3f4f", 1, "#fb7185", 1],
  track: ["#11191f", 0.08, "#f3f6f5", 0.12],
  panel: ["#64748b", 0.08, "#94a3b8", 0.1],
  chip: ["#e7ecee", 0.82, "#242a2b", 0.82],
  empty: ["#59666f", 0.15, "#9fa9a7", 0.15],
  signal1: ["#059669", 1, "#10b981", 1],
  signal2: ["#4ade80", 1, "#4ade80", 1],
  signal3: ["#a3e635", 1, "#a3e635", 1],
  signal4: ["#facc15", 1, "#fde047", 1],
  signal5: ["#f43f5e", 1, "#fb7185", 1],
};

// 玻璃底上，不透明的色块会盖住壁纸，换成更通透的
const GLASS_OVERRIDES = {
  track: ["#11191f", 0.14, "#ffffff", 0.2],
  panel: ["#ffffff", 0.22, "#ffffff", 0.09],
  chip: ["#ffffff", 0.3, "#ffffff", 0.13],
  muted: ["#2a353b", 1, "#e4e9e7", 1],
};

// 深色模式用白字，壁纸偏浅时玻璃也是浅的，不垫一层就看不见字。锁屏由系统上色，不垫
const SHADE_OVERRIDES = {
  shade: ["#0a0e16", 0, "#0a0e16", CONFIG.glassShade],
  chip: ["#ffffff", 0.3, "#ffffff", 0.1],
  warningText: ["#8a5200", 1, "#ffd48a", 1],
  error: ["#dc3f4f", 1, "#ff97a6", 1],
};

const BACKGROUND = {
  light: ["#f8fafb", "#e4eaee"],
  dark: ["#1a2224", "#0a0e16"],
};

/** 默认随系统深浅色变化；alwaysDark 固定用深色那一套（白字） */
function makePalette(alwaysDark, glass, shaded) {
  const source = Object.assign({}, THEME, glass ? GLASS_OVERRIDES : {}, shaded ? SHADE_OVERRIDES : {});
  const palette = {};
  for (const name of Object.keys(source)) {
    const [light, lightAlpha, dark, darkAlpha] = source[name];
    const darkColor = new Color(dark, darkAlpha);
    palette[name] = alwaysDark
      ? darkColor
      : Color.dynamic(new Color(light, lightAlpha), darkColor);
  }
  // 玻璃底上彩色小字看不清，只给图标上色
  palette.upText = glass ? palette.text : palette.success;
  palette.downText = glass ? palette.text : palette.info;
  return palette;
}

/** 离线后数据已不可信，进度条和竖条都变灰，只有离线标记保持红色 */
function dimmed(colors) {
  const gray = {};
  for (const name of ["success", "info", "warning", "upText", "downText", "text"]) gray[name] = colors.muted;
  for (const name of ["signal1", "signal2", "signal3", "signal4", "signal5"]) gray[name] = colors.empty;
  return Object.assign({}, colors, gray);
}

function supportsGlass() {
  const [major, minor] = Device.systemVersion().split(".").map(Number);
  return major > 27 || (major === 27 && (minor || 0) >= 2);
}

// ---------------------------------------------------------------- 数据

async function rpc(key, method, params, timeout) {
  const request = new Request(`${panelSite}/api/rpc2`);
  request.method = "POST";
  request.timeoutInterval = timeout || 8;
  request.headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${key}`,
  };
  request.body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params || {} });

  const text = await request.loadString();
  const status = request.response.statusCode;
  if (status === 401 || status === 403) {
    const error = new Error("Key 无效或已过期，请在 Scriptable 里更换");
    error.name = "AuthError";
    throw error;
  }
  if (status !== 200) throw new Error(`面板返回 ${status}`);
  const payload = JSON.parse(text);
  if (payload.error) throw new Error(payload.error.message || "接口出错");
  return payload.result;
}

/** 主题设置里的三网任务名，公开接口，不需要 Key */
async function loadThemeSettings() {
  const request = new Request(`${panelSite}/api/public`);
  request.timeoutInterval = 6;
  const payload = await request.loadJSON();
  return (payload.data && payload.data.theme_settings) || {};
}

async function loadNodes(key) {
  const [nodes, status] = await Promise.all([
    rpc(key, "common:getNodes"),
    rpc(key, "common:getNodesLatestStatus"),
  ]);
  return Object.values(nodes || {})
    .sort((a, b) => a.weight - b.weight)
    .map((node) => mergeNode(node, (status || {})[node.uuid]));
}

/** 只留卡片用得到的字段，缓存里也就不会有 IP 等信息 */
function mergeNode(node, live) {
  const s = live || {};
  const n = (value) => Number(value) || 0;
  return {
    uuid: node.uuid,
    name: node.name,
    region: node.region || "",
    tags: node.tags || "",
    price: n(node.price),
    billingCycle: n(node.billing_cycle),
    currency: node.currency || "¥",
    expiredAt: node.expired_at,
    trafficLimit: n(node.traffic_limit),
    trafficLimitType: node.traffic_limit_type,
    online: Boolean(s.online),
    lastSeen: s.time || node.updated_at,
    cpu: n(s.cpu),
    ram: n(s.ram),
    ramTotal: n(node.mem_total),
    disk: n(s.disk),
    diskTotal: n(node.disk_total),
    load: [n(s.load), n(s.load5), n(s.load15)],
    netIn: n(s.net_in),
    netOut: n(s.net_out),
    totalUp: n(s.net_total_up),
    totalDown: n(s.net_total_down),
    uptime: n(s.uptime),
    pingNow: pingNow(s.ping),
  };
}

/** 状态接口自带的各任务最新延迟，取平均，锁屏长条用 */
function pingNow(ping) {
  const items = Object.values(ping || {}).filter((item) => item.latest > 0);
  if (!items.length) return null;
  const mean = (key) => items.reduce((sum, item) => sum + (Number(item[key]) || 0), 0) / items.length;
  return { latency: mean("latest"), loss: mean("loss") };
}

function pickNode(nodes, wanted) {
  if (!nodes.length) throw new Error("面板里没有节点");
  const name = String(wanted || "").trim().toLowerCase();
  if (!name) return nodes[0];
  const found =
    nodes.find((node) => node.name.toLowerCase() === name) ||
    nodes.find((node) => node.name.toLowerCase().includes(name));
  if (!found) throw new Error(`找不到节点“${wanted}”`);
  return found;
}

const CARRIERS = [
  { label: "电信", color: "#fb7185", setting: "telecomPingTaskName", alias: /电信|telecom|ctcc/i },
  { label: "移动", color: "#34d399", setting: "mobilePingTaskName", alias: /移动|mobile|cmcc/i },
  { label: "联通", color: "#60a5fa", setting: "unicomPingTaskName", alias: /联通|unicom|cucc/i },
];

async function loadPing(key, uuid, settingsTask) {
  const [history, metric, settings] = await Promise.all([
    rpc(key, "public:getPingRecords", { uuid, hours: "1" }, 6),
    rpc(key, "public:getPingMetricStats", { entity_id: uuid, hours: 1, max_points: 6000 }, 6).catch(() => null),
    settingsTask,
  ]);
  const tasks = (history && history.tasks) || [];
  const records = (history && history.records) || [];
  const configured = CARRIERS.some((carrier) => (settings[carrier.setting] || "").trim());

  const rows = [];
  for (const carrier of CARRIERS) {
    const wanted = (settings[carrier.setting] || "").trim();
    const task = tasks.find((item) =>
      configured ? wanted && item.name.trim() === wanted : carrier.alias.test(item.name)
    );
    if (!task) continue;
    const own = records.filter((record) => record.task_id === task.id);
    const valid = own.filter((record) => record.value >= 0);
    if (!valid.length) continue;
    const exact = ((metric && metric.stats) || []).find(
      (item) =>
        item.entity_id === uuid &&
        Number(item.task_id) === task.id &&
        item.total > 0 &&
        item.valid > 0 &&
        !item.loss_approximate &&
        Number.isFinite(item.loss)
    );
    const latest = valid.reduce((a, b) => (Date.parse(b.time) > Date.parse(a.time) ? b : a));
    rows.push({
      label: carrier.label,
      color: carrier.color,
      latency: latest.value,
      loss: exact ? exact.loss : ((own.length - valid.length) / own.length) * 100,
      history: bucketize(own),
    });
  }
  return rows;
}

/** 把一小时的采样分成 20 段，每段一根竖条 */
function bucketize(records) {
  const samples = records
    .map((record) => ({ at: Date.parse(record.time), value: record.value }))
    .filter((sample) => Number.isFinite(sample.at))
    .sort((a, b) => a.at - b.at);
  if (!samples.length) return [];
  const first = samples[0].at;
  const last = samples[samples.length - 1].at;
  const count = Math.min(20, samples.length);
  const size = Math.max(1, (last - first) / count);
  const buckets = Array.from({ length: count }, () => []);
  for (const sample of samples) {
    buckets[Math.min(count - 1, Math.floor((sample.at - first) / size))].push(sample.value);
  }
  return buckets.map((values) => {
    const valid = values.filter((value) => value >= 0);
    return {
      latency: valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null,
      loss: values.length ? ((values.length - valid.length) / values.length) * 100 : null,
    };
  });
}

// ---------------------------------------------------------------- 缓存

function cachePath() {
  const files = FileManager.local();
  return files.joinPath(files.cacheDirectory(), "komari-widget.json");
}

function readCache() {
  try {
    return JSON.parse(FileManager.local().readString(cachePath()));
  } catch (error) {
    return null;
  }
}

/** 锁屏时可能写不了文件，不能因此丢掉刚读到的新数据 */
function writeCache(content) {
  try {
    FileManager.local().writeString(cachePath(), JSON.stringify(content));
  } catch (error) {
    console.error(error);
  }
}

async function loadNodesWithRetry(key) {
  try {
    return await loadNodes(key);
  } catch (error) {
    if (error.name === "AuthError") throw error;
    return loadNodes(key);
  }
}

/** 指定的节点排第一，其余按面板顺序补足 */
function pickNodes(nodes, wanted, count) {
  const first = pickNode(nodes, wanted);
  return [first, ...nodes.filter((node) => node !== first)].slice(0, count);
}

/** 把系统报错缩成卡片放得下的几个字 */
function shortReason(error) {
  const text = String((error && error.message) || error);
  if (/timed? ?out|超时/i.test(text)) return "超时";
  if (/offline|internet connection|断开|网络连接/i.test(text)) return "没网络";
  if (/ssl|tls|secure|安全连接/i.test(text)) return "加密连接失败";
  if (/host|dns|服务器/i.test(text)) return "连不上面板";
  return text.slice(0, 16);
}

// 点一次卡片，系统会先执行动作、再重画卡片，脚本连着跑两遍。这段时间内的结果直接沿用
const REUSE_MS = 20000;

/** 联网失败时用上一次的数据，并记下原因。force 为真时一定重新请求 */
async function loadData(key, wanted, count, withPing, force) {
  const old = readCache() || {};
  const pings = old.pings || {};
  const pingTimes = old.pingTimes || {};
  const recent = (time) => Math.abs(Date.now() - (time || 0)) < REUSE_MS;
  const build = (at, nodes, reason) => {
    const cards = pickNodes(nodes, wanted, count).map((node) => ({ node, ping: pings[node.uuid] || [] }));
    return Object.assign({ at, stale: Boolean(reason), nodes, cards, reason: reason || "", wholeTap: false }, cards[0]);
  };

  if (!force && old.nodes) {
    const { failure } = old;
    if (failure && failure.at > old.at && recent(failure.at)) return build(old.at, old.nodes, shortReason(failure));
    const complete = !withPing || pickNodes(old.nodes, wanted, count).every((node) => recent(pingTimes[node.uuid]));
    if (recent(old.at) && complete) return build(old.at, old.nodes);
  }

  // 节点列表通常没变，先按上次的结果把延迟一起请求，不必排队等
  const settingsTask = withPing ? loadThemeSettings().catch(() => ({})) : null;
  const pingTasks = {};
  const startPing = (node) => {
    if (!pingTasks[node.uuid]) pingTasks[node.uuid] = loadPing(key, node.uuid, settingsTask).catch(() => null);
    return pingTasks[node.uuid];
  };
  if (withPing && old.nodes) {
    try {
      pickNodes(old.nodes, wanted, count).forEach(startPing);
    } catch (error) {
      // 上次的列表里没有这个节点，等新列表回来再请求
    }
  }

  let nodes;
  try {
    nodes = await loadNodesWithRetry(key);
  } catch (error) {
    if (error.name === "AuthError" || !old.nodes) throw error;
    const message = String(error.message || error);
    writeCache(Object.assign({}, old, { failure: { at: Date.now(), message } }));
    return build(old.at, old.nodes, shortReason(error));
  }
  const at = Date.now();
  if (withPing) {
    await Promise.all(
      pickNodes(nodes, wanted, count).map(async (node) => {
        const rows = await startPing(node);
        if (rows) pings[node.uuid] = rows;
        pingTimes[node.uuid] = Date.now();
      })
    );
  }
  writeCache({ at, nodes, pings, pingTimes, failure: old.failure });
  return build(at, nodes);
}

// ---------------------------------------------------------------- 格式化

function formatBytes(bytes, decimals) {
  if (!(bytes > 0)) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1));
  return `${(bytes / 1024 ** index).toFixed(decimals === undefined ? 2 : decimals)} ${units[index]}`;
}

/** 短写法：1.2M、440M */
function formatShort(bytes) {
  if (!(bytes > 0)) return "0B";
  const units = ["B", "K", "M", "G", "T", "P"];
  const index = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1));
  const value = bytes / 1024 ** index;
  return `${index === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)}${units[index]}`;
}

function percent(used, total) {
  return total > 0 ? Math.min(100, Math.max(0, (used / total) * 100)) : 0;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatTime(time) {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDateTime(time) {
  const date = new Date(time);
  if (!time || Number.isNaN(date.getTime())) return "暂无更新时间";
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${formatTime(time)}`;
}

function trafficOf(node) {
  const { totalUp: up, totalDown: down } = node;
  const used =
    { sum: up + down, min: Math.min(up, down), up, down }[node.trafficLimitType] ?? Math.max(up, down);
  return { used, limited: node.trafficLimit > 0, percent: percent(used, node.trafficLimit) };
}

function usageStatus(value) {
  return value >= 80 ? "error" : value >= 60 ? "warning" : "success";
}

function trafficStatus(value) {
  return value >= 95 ? "error" : value >= 80 ? "warning" : value >= 60 ? "info" : "success";
}

function latencySignal(ms) {
  if (ms === null) return "empty";
  return ms <= 60 ? "signal1" : ms <= 100 ? "signal2" : ms <= 160 ? "signal3" : ms <= 200 ? "signal4" : "signal5";
}

function lossSignal(value) {
  if (value === null) return "empty";
  return value <= 1 ? "signal1" : value <= 3 ? "signal2" : value <= 6 ? "signal3" : value <= 9 ? "signal4" : "signal5";
}

const SYMBOLS = {
  CNY: "¥", RMB: "¥", "￥": "¥", USD: "$", HKD: "HK$", EUR: "€", GBP: "£", JPY: "¥",
  RUB: "₽", CHF: "₣", INR: "₹", VND: "₫", THB: "฿", CAD: "CA$",
};

/** 剩余天数和剩余价值，算法与主题一致。没有设置价格时返回 null */
function billingOf(node) {
  if (node.price === -1) return { price: "免费", remaining: "长期", value: "免费" };
  if (!(node.price > 0)) return null;
  const symbol = SYMBOLS[node.currency.trim().toUpperCase()] || node.currency;
  const cycles = [
    [27, 32, "月"], [87, 95, "季"], [175, 185, "半年"], [360, 370, "年"],
    [720, 750, "两年"], [1080, 1150, "三年"], [1800, 1850, "五年"],
  ];
  const cycle = cycles.find(([min, max]) => node.billingCycle >= min && node.billingCycle <= max);
  const cycleText = node.billingCycle === -1 ? "一次" : cycle ? cycle[2] : "周期";

  const left = node.expiredAt ? Date.parse(node.expiredAt) - Date.now() : NaN;
  const days = Math.ceil(left / 86400000);
  let remaining = `${days} 天`;
  let value = node.billingCycle > 0 ? node.price * Math.min(days / node.billingCycle, 1) : node.price;
  if (Number.isNaN(left)) [remaining, value] = ["未设置", 0];
  else if (left <= 0) [remaining, value] = ["已过期", 0];
  else if (days > 36500) [remaining, value] = ["长期", node.price];
  return {
    price: `${symbol}${node.price} / ${cycleText}`,
    remaining,
    value: `${symbol}${Number(value.toFixed(2))}`,
  };
}

// ---------------------------------------------------------------- 绘制

/** 小组件尺寸（点）。Scriptable 不提供，按 Apple 设计规范里的 iPad 尺寸表估算 */
function widgetSize(family) {
  const screen = Device.screenSize();
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  let sizes = { small: 141, wide: 305.5, extra: 634.5 };
  if (!Device.isPad()) sizes = short >= 390 ? { small: 158, wide: 338, extra: 338 } : { small: 141, wide: 292, extra: 292 };
  else if (short >= 1000) sizes = { small: 170, wide: 378.5, extra: 795 };
  else if (short >= 820 && long >= 1180) sizes = { small: 155, wide: 342, extra: 715 };
  else if (short >= 820) sizes = { small: 150, wide: 327.5, extra: 682 };
  else if (short >= 800) sizes = { small: 146, wide: 320.5, extra: 669 };
  if (family === "small") return { width: sizes.small, height: sizes.small };
  if (family === "medium") return { width: sizes.wide, height: sizes.small };
  if (family === "extraLarge") return { width: sizes.extra, height: sizes.wide };
  if (family === "extraLargePortrait") return { width: sizes.wide, height: sizes.wide * 1.62 };
  return { width: sizes.wide, height: sizes.wide };
}

function addText(parent, text, font, color, shrink) {
  const node = parent.addText(String(text));
  node.font = font;
  node.textColor = color;
  node.lineLimit = 1;
  if (shrink) node.minimumScaleFactor = shrink;
  return node;
}

function row(parent, width, height) {
  const stack = parent.addStack();
  stack.layoutHorizontally();
  stack.centerAlignContent();
  if (width || height) stack.size = new Size(width || 0, height || 0);
  return stack;
}

function column(parent, width, height) {
  const stack = parent.addStack();
  stack.layoutVertically();
  if (width || height) stack.size = new Size(width || 0, height || 0);
  return stack;
}

function addIcon(parent, name, size, color) {
  const symbol = SFSymbol.named(name);
  symbol.applyFont(Font.boldSystemFont(size));
  const image = parent.addImage(symbol.image);
  image.imageSize = new Size(size, size);
  image.tintColor = color;
  return image;
}

function addBar(parent, value, color, track, width, height) {
  const bar = row(parent, width, height);
  bar.backgroundColor = track;
  bar.cornerRadius = height / 2;
  const length = value > 0 ? Math.max(height, (width * Math.min(value, 100)) / 100) : 0;
  if (length) {
    const fill = bar.addStack();
    fill.size = new Size(length, height);
    fill.backgroundColor = color;
    fill.cornerRadius = height / 2;
  }
  if (length < width) bar.addSpacer(width - length);
}

function addHeader(parent, node, colors, k, width) {
  const header = row(parent, width, 18 * k);
  // 离线时换形状，锁屏没有颜色也能分清
  addIcon(header, node.online ? "circle.fill" : "xmark.circle.fill", (node.online ? 9 : 12) * k, node.online ? colors.success : colors.error);
  header.addSpacer(7 * k);
  addText(header, node.name, Font.boldSystemFont(14 * k), colors.text, 0.8);
  header.addSpacer(6 * k);
  header.addSpacer();
  if (node.region) addText(header, node.region, Font.systemFont(14 * k), colors.text);
}

function addChip(parent, text, colors, k) {
  const chip = row(parent, 0, 17 * k);
  chip.backgroundColor = colors.chip;
  chip.cornerRadius = 8.5 * k;
  chip.setPadding(0, 7 * k, 0, 7 * k);
  addText(chip, text, Font.systemFont(10 * k), colors.muted);
}

function addChips(parent, data, colors, k, width) {
  const { node } = data;
  const billing = billingOf(node);
  const chips = row(parent, width, 17 * k);
  addChip(chips, node.online ? `在线 ${Math.floor(node.uptime / 86400)} 天` : `离线 · ${formatDateTime(node.lastSeen)}`, colors, k);
  addReason(chips, data, colors, k, 10);
  chips.addSpacer();
  addUpdateTime(chips, data, colors, k, 10);
  if (billing) {
    chips.addSpacer(8 * k);
    addChip(chips, billing.price, colors, k);
  }
}

function metricsOf(node) {
  const memory = percent(node.ram, node.ramTotal);
  const disk = percent(node.disk, node.diskTotal);
  const traffic = trafficOf(node);
  return {
    cpu: { label: "CPU", value: node.cpu, status: usageStatus(node.cpu), sub: node.load.map((v) => v.toFixed(2)).join(", "), short: `负载 ${node.load[0].toFixed(2)}` },
    memory: { label: "内存", value: memory, status: usageStatus(memory), sub: `${formatBytes(node.ram)} / ${formatBytes(node.ramTotal)}`, short: `${formatShort(node.ram)}/${formatShort(node.ramTotal)}` },
    disk: { label: "硬盘", value: disk, status: usageStatus(disk), sub: `${formatBytes(node.disk)} / ${formatBytes(node.diskTotal)}`, short: `${formatShort(node.disk)}/${formatShort(node.diskTotal)}` },
    traffic: {
      label: "流量",
      value: traffic.percent,
      text: traffic.limited ? undefined : "∞",
      status: trafficStatus(traffic.percent),
      sub: `${formatBytes(traffic.used)} / ${traffic.limited ? formatBytes(node.trafficLimit) : "∞"}`,
      short: `${formatShort(traffic.used)}/${traffic.limited ? formatShort(node.trafficLimit) : "∞"}`,
    },
  };
}

function addMetric(parent, metric, colors, k, width, showSub, shortSub) {
  const box = column(parent, width);
  const head = row(box, width, 14 * k);
  addText(head, metric.label, Font.systemFont(11 * k), colors.muted);
  head.addSpacer();
  // 窄格子放不下“内存 71.6%”，两位数以上就不带小数
  const digits = width < 68 * k && metric.value >= 9.95 ? 0 : 1;
  addText(head, metric.text || `${metric.value.toFixed(digits)}%`, Font.mediumSystemFont(11 * k), colors.text, 0.7);
  box.addSpacer(3 * k);
  addBar(box, metric.value, colors[metric.status], colors.track, width, 4 * k);
  if (showSub) {
    box.addSpacer(3 * k);
    textRow(box, shortSub ? metric.short : metric.sub, Font.systemFont(9.5 * k), colors.muted, width, 12 * k, 0.6);
  }
}

function addPanel(parent, lines, colors, k, width) {
  const panel = column(parent, width, 38 * k);
  panel.backgroundColor = colors.panel;
  panel.cornerRadius = 8 * k;
  panel.setPadding(4 * k, 7 * k, 4 * k, 7 * k);
  for (const [icon, text, color, textColor] of lines) {
    const line = row(panel, width - 14 * k, 15 * k);
    addIcon(line, icon, 8 * k, color);
    line.addSpacer(4 * k);
    addText(line, text, Font.systemFont(10 * k), textColor || color, 0.6);
    line.addSpacer();
  }
}

function addPanels(parent, node, colors, k, width, brief) {
  const billing = brief ? null : billingOf(node);
  const panels = [
    [
      ["chevron.up", `${formatBytes(node.netOut)}/s`, colors.success, colors.upText],
      ["chevron.down", `${formatBytes(node.netIn)}/s`, colors.info, colors.downText],
    ],
    [
      ["arrow.up", formatBytes(node.totalUp), colors.muted],
      ["arrow.down", formatBytes(node.totalDown), colors.muted],
    ],
  ];
  if (billing) {
    panels.push([
      ["calendar", billing.remaining, colors.muted],
      ["creditcard", billing.value, colors.muted],
    ]);
  }
  const gap = 6 * k;
  const each = (width - gap * (panels.length - 1)) / panels.length;
  const line = row(parent, width, 38 * k);
  panels.forEach((lines, index) => {
    if (index) line.addSpacer(gap);
    addPanel(line, lines, colors, k, each);
  });
}

function addPingColumn(parent, title, rows, kind, colors, k, width) {
  const inner = width - 14 * k;
  const height = (21 + 23 * rows.length) * k;
  const panel = column(parent, width, height);
  panel.backgroundColor = colors.panel;
  panel.cornerRadius = 8 * k;
  panel.setPadding(5 * k, 7 * k, 5 * k, 7 * k);
  textRow(panel, title, Font.systemFont(9.5 * k), colors.muted, inner, 11 * k);
  for (const item of rows) {
    const line = row(panel, inner, 14 * k);
    const dot = line.addStack();
    dot.size = new Size(6 * k, 6 * k);
    dot.cornerRadius = 3 * k;
    dot.backgroundColor = new Color(item.color);
    line.addSpacer(4 * k);
    addText(line, item.label, Font.systemFont(10 * k), colors.text);
    line.addSpacer();
    const value = kind === "latency" ? `${Math.round(item.latency)} ms` : `${item.loss.toFixed(1)}%`;
    addText(line, value, Font.semiboldSystemFont(10 * k), colors.text);

    addSignalBars(panel, item.history, kind, colors, inner, 7 * k);
    panel.addSpacer(2 * k);
  }
}

function addTags(parent, node, colors, k, width) {
  const line = row(parent, width, 16 * k);
  let used = 0;
  for (const raw of node.tags.split(";")) {
    const tag = raw.trim().replace(/<[^<>]+>$/, "").trim();
    if (!tag) continue;
    const length = [...tag].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 10 : 6), 18) * k;
    if (used + length > width) break;
    if (used) line.addSpacer(4 * k);
    used += length + 4 * k;
    const box = row(line, 0, 16 * k);
    box.cornerRadius = 8 * k;
    box.borderWidth = 0.7;
    box.borderColor = colors.muted;
    box.setPadding(0, 6 * k, 0, 6 * k);
    addText(box, tag, Font.systemFont(9.5 * k), colors.muted);
  }
  line.addSpacer();
}

/** 一行靠左的文字。固定宽度的行必须带占位，否则内容会居中 */
function textRow(parent, text, font, color, width, height, shrink) {
  const line = row(parent, width, height);
  const node = addText(line, text, font, color, shrink);
  line.addSpacer();
  return node;
}

/** 简约版的指标：大数字加粗条 */
function addBigMetric(parent, metric, colors, k, width, fontSize, sub) {
  const box = column(parent, width);
  textRow(box, metric.label, Font.systemFont(11 * k), colors.muted, width, 14 * k);
  const text = metric.text || `${Math.round(metric.value)}%`;
  textRow(box, text, Font.semiboldSystemFont(fontSize * k), colors.text, width, fontSize * 1.2 * k, 0.6);
  box.addSpacer(3 * k);
  addBar(box, metric.value, colors[metric.status], colors.track, width, 5 * k);
  if (sub) {
    box.addSpacer(3 * k);
    textRow(box, sub, Font.systemFont(10 * k), colors.muted, width, 13 * k, 0.6);
  }
}

/** 两两一行排开 */
function addMetricGrid(parent, metrics, width, gap, rowGap, add) {
  const half = (width - gap) / 2;
  [[metrics.cpu, metrics.memory], [metrics.disk, metrics.traffic]].forEach((pair, index) => {
    if (index) rowGap();
    const line = row(parent, width);
    add(line, pair[0], half);
    line.addSpacer(gap);
    add(line, pair[1], half);
  });
}

/** 数据过期时网速没有意义，改为写明刷新失败的原因 */
function speedOrReason(data) {
  return data.stale ? `失败：${data.reason}` : speedText(data.node);
}

function speedText(node) {
  return `↑${formatShort(node.netOut)} ↓${formatShort(node.netIn)}`;
}

/**
 * 数据有多旧，如“+3分钟”“+2小时”，刷新成功就回到“+1分钟”。
 * 卡片刷完就不再运行脚本，写死的“3分钟前”会一直停在那里，所以用系统会自己更新的样式，加号是它自带的。
 * 这种文字会占满可用宽度，放进固定宽度的格子里靠右。
 * 点卡片是打开网站时，后面加 ↻ 作为刷新键。
 */
function addUpdateTime(parent, data, colors, k, size) {
  const color = data.stale ? colors.warningText || colors.warning : colors.muted;
  const box = row(parent, 54 * k, size * 1.7 * k);
  // 系统在第一分钟里会按秒跳，提前一分钟起算就只显示分钟和小时：不满一分钟算“+1分钟”
  const age = box.addDate(new Date(data.at - 61000));
  age.applyOffsetStyle();
  age.font = Font.systemFont(size * k);
  age.textColor = color;
  age.lineLimit = 1;
  age.minimumScaleFactor = 0.6;
  age.rightAlignText();
  if (!data.wholeTap && typeof box.setAction === "function") {
    box.setAction("刷新", { id: "refresh" });
    box.addSpacer(3 * k);
    addIcon(box, "arrow.clockwise", size * 0.95 * k, color);
  }
}

/** 刷新失败时写明原因 */
function addReason(parent, data, colors, k, size) {
  if (!data.stale) return;
  parent.addSpacer(6 * k);
  addText(parent, `刷新失败：${data.reason}`, Font.systemFont(size * k), colors.warningText || colors.warning, 0.6);
}

function timeText(data) {
  return `${data.stale ? "旧 " : ""}${formatTime(data.at)}`;
}

/** 三条线路合成一条，标准版用，对应主题关闭三网时的样子 */
function summarizePing(ping) {
  const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  const count = Math.max(...ping.map((item) => item.history.length));
  const history = Array.from({ length: count }, (_, index) => {
    const points = ping.map((item) => item.history[index]).filter(Boolean);
    return {
      latency: mean(points.map((point) => point.latency).filter((value) => value !== null)),
      loss: mean(points.map((point) => point.loss).filter((value) => value !== null)),
    };
  });
  return { latency: mean(ping.map((item) => item.latency)), loss: mean(ping.map((item) => item.loss)), history };
}

function signalOf(point, kind) {
  return kind === "latency" ? latencySignal(point.latency) : lossSignal(point.loss);
}

/** 等高的彩色竖条，正好铺满宽度 */
function addSignalBars(parent, history, kind, colors, width, height) {
  const bars = row(parent, width, height);
  const count = Math.max(1, history.length);
  const barWidth = (width - (count - 1)) / count;
  history.forEach((point, index) => {
    if (index) bars.addSpacer(1);
    const bar = bars.addStack();
    bar.size = new Size(barWidth, height);
    bar.cornerRadius = 1;
    bar.backgroundColor = colors[signalOf(point, kind)];
  });
}

function addPingSummary(parent, title, text, history, kind, colors, k, width) {
  const inner = width - 14 * k;
  const panel = column(parent, width, 44 * k);
  panel.backgroundColor = colors.panel;
  panel.cornerRadius = 8 * k;
  panel.setPadding(6 * k, 7 * k, 6 * k, 7 * k);
  const head = row(panel, inner, 13 * k);
  addText(head, title, Font.systemFont(10.5 * k), colors.muted);
  head.addSpacer();
  addText(head, text, Font.semiboldSystemFont(10.5 * k), colors.text);
  panel.addSpacer(3 * k);
  addSignalBars(panel, history, kind, colors, inner, 16 * k);
}

// ---- 大号 342×342：完整卡片。超大号的每一半也用它

function drawLarge(box, data, baseColors, size, level) {
  const { node, ping } = data;
  const k = Math.min(size.width, size.height) / 342;
  const width = size.width - 28 * k;
  const metrics = metricsOf(node);
  const colors = node.online ? baseColors : dimmed(baseColors);
  box.setPadding(12 * k, 14 * k, 12 * k, 14 * k);
  addHeader(box, node, baseColors, k, width);
  box.addSpacer(6 * k);
  addChips(box, data, baseColors, k, width);
  box.addSpacer();

  if (level === "简约") {
    addMetricGrid(box, metrics, width, 20 * k, () => box.addSpacer(), (line, metric, half) =>
      addBigMetric(line, metric, colors, k, half, 30, metric.sub)
    );
    box.addSpacer();
    addPanels(box, node, colors, k, width, true);
    return;
  }

  const scale = level === "标准" ? 1.12 : 1;
  addMetricGrid(box, metrics, width, 16 * k, () => box.addSpacer(7 * k * scale), (line, metric, half) =>
    addMetric(line, metric, colors, k * scale, half, true)
  );
  box.addSpacer();
  addPanels(box, node, colors, k, width);
  if (ping.length) {
    box.addSpacer();
    const each = (width - 6 * k) / 2;
    const line = row(box, width);
    if (level === "标准") {
      const all = summarizePing(ping);
      addPingSummary(line, "延迟", `${Math.round(all.latency)} ms`, all.history, "latency", colors, k, each);
      line.addSpacer(6 * k);
      addPingSummary(line, "丢包", `${all.loss.toFixed(1)}%`, all.history, "loss", colors, k, each);
    } else {
      addPingColumn(line, "延迟", ping, "latency", colors, k, each);
      line.addSpacer(6 * k);
      addPingColumn(line, "丢包", ping, "loss", colors, k, each);
    }
  }
  if (node.tags.trim()) {
    box.addSpacer();
    addTags(box, node, colors, k, width);
  }
  if (!ping.length) box.addSpacer();
}

// ---- 中号 342×155：横向排开

function addMediumHeader(parent, data, colors, k, width) {
  const { node } = data;
  const header = row(parent, width, 18 * k);
  addIcon(header, node.online ? "circle.fill" : "xmark.circle.fill", (node.online ? 9 : 12) * k, node.online ? colors.success : colors.error);
  header.addSpacer(7 * k);
  addText(header, node.name, Font.boldSystemFont(14 * k), colors.text, 0.8);
  header.addSpacer(8 * k);
  addChip(header, node.online ? `在线 ${Math.floor(node.uptime / 86400)} 天` : `离线 · ${formatDateTime(node.lastSeen)}`, colors, k);
  addReason(header, data, colors, k, 10);
  header.addSpacer();
  addUpdateTime(header, data, colors, k, 10);
  if (node.region) {
    header.addSpacer(7 * k);
    addText(header, node.region, Font.systemFont(14 * k), colors.text);
  }
}

/** 三网合并面板：延迟、丢包写在一行，下面是延迟走势 */
function addPingPanel(parent, ping, colors, k, width, height) {
  const inner = width - 16 * k;
  const panel = column(parent, width, height);
  panel.backgroundColor = colors.panel;
  panel.cornerRadius = 8 * k;
  panel.setPadding(4 * k, 8 * k, 4 * k, 8 * k);
  ping.forEach((item, index) => {
    if (index) panel.addSpacer(6 * k);
    const line = row(panel, inner, 13 * k);
    const dot = line.addStack();
    dot.size = new Size(6 * k, 6 * k);
    dot.cornerRadius = 3 * k;
    dot.backgroundColor = new Color(item.color);
    line.addSpacer(4 * k);
    addText(line, item.label, Font.systemFont(10 * k), colors.text);
    line.addSpacer();
    addText(line, `${Math.round(item.latency)} ms`, Font.semiboldSystemFont(10 * k), colors.text);
    const loss = row(line, 36 * k, 13 * k);
    loss.addSpacer();
    addText(loss, `${item.loss.toFixed(1)}%`, Font.systemFont(10 * k), colors.muted, 0.7);
    addSignalBars(panel, item.history, "latency", colors, inner, 6 * k);
  });
}

/** 底部一条：网速、累计流量、剩余周期 */
function addStrip(parent, node, colors, k, width) {
  const strip = row(parent, width, 20 * k);
  strip.backgroundColor = colors.panel;
  strip.cornerRadius = 8 * k;
  strip.setPadding(0, 8 * k, 0, 8 * k);
  const add = (icon, text, color, textColor) => {
    addIcon(strip, icon, 8 * k, color);
    strip.addSpacer(3 * k);
    addText(strip, text, Font.systemFont(10 * k), textColor || color, 0.6);
  };
  add("chevron.up", `${formatShort(node.netOut)}/s`, colors.success, colors.upText);
  strip.addSpacer(8 * k);
  add("chevron.down", `${formatShort(node.netIn)}/s`, colors.info, colors.downText);
  strip.addSpacer();
  add("arrow.up", formatShort(node.totalUp), colors.muted);
  strip.addSpacer(8 * k);
  add("arrow.down", formatShort(node.totalDown), colors.muted);
  const billing = billingOf(node);
  if (billing) {
    strip.addSpacer();
    add("calendar", billing.remaining, colors.muted);
  }
}

function drawMedium(box, data, baseColors, size, level) {
  const { node, ping } = data;
  const k = Math.min(size.width / 342, size.height / 155);
  const width = size.width - 28 * k;
  const colors = node.online ? baseColors : dimmed(baseColors);
  const metrics = metricsOf(node);
  const all = [metrics.cpu, metrics.memory, metrics.disk, metrics.traffic];
  box.setPadding(11 * k, 14 * k, 11 * k, 14 * k);
  addMediumHeader(box, data, baseColors, k, width);
  box.addSpacer();

  if (level === "详细") {
    const half = ping.length ? (width - 12 * k) * 0.52 : width;
    const body = row(box, width, 78 * k);
    const left = column(body, half, 78 * k);
    addMetricGrid(left, metrics, half, 12 * k, () => left.addSpacer(6 * k), (line, metric, each) =>
      addMetric(line, metric, colors, k, each, true, ping.length > 0)
    );
    if (ping.length) {
      body.addSpacer(12 * k);
      addPingPanel(body, ping, colors, k, width - 12 * k - half, 78 * k);
    }
    box.addSpacer();
    addStrip(box, node, colors, k, width);
    return;
  }

  const gap = 14 * k;
  const each = (width - gap * 3) / 4;
  const line = row(box, width);
  all.forEach((metric, index) => {
    if (index) line.addSpacer(gap);
    if (level === "简约") addBigMetric(line, metric, colors, k, each, 24);
    else addMetric(line, metric, colors, k, each, true, true);
  });
  box.addSpacer();
  if (level === "简约") {
    const foot = row(box, width, 14 * k);
    addText(foot, speedText(node), Font.mediumSystemFont(11 * k), colors.text);
    foot.addSpacer();
    addText(foot, metrics.traffic.sub, Font.systemFont(11 * k), colors.muted, 0.7);
  } else {
    addPanels(box, node, colors, k, width);
  }
}

// ---- 超大号：两台服务器各一张完整卡片

function addDivider(parent, colors, width, height) {
  const line = parent.addStack();
  line.size = new Size(width, height);
  line.backgroundColor = colors.track;
}

function drawExtraLarge(widget, data, colors, size, level) {
  widget.setPadding(0, 0, 0, 0);
  const [first, second] = data.cards.map((card) => Object.assign({}, data, card));
  if (!second) {
    drawLarge(widget, first, colors, size, level);
    return;
  }
  const board = row(widget, size.width, size.height);
  const each = { width: (size.width - 1) / 2, height: size.height };
  drawLarge(column(board, each.width, each.height), first, colors, each, level);
  addDivider(board, colors, 1, size.height - 36);
  drawLarge(column(board, each.width, each.height), second, colors, each, level);
}

/** 竖长的超大号（iPadOS 27 起）：上面一张完整卡片，下面第二台用中号排法 */
function drawPortrait(widget, data, colors, size, level) {
  widget.setPadding(0, 0, 0, 0);
  const [first, second] = data.cards.map((card) => Object.assign({}, data, card));
  if (!second) {
    drawLarge(widget, first, colors, size, level);
    return;
  }
  const bottom = Math.min(size.height * 0.31, size.width * 0.5);
  const top = size.height - bottom - 1;
  drawLarge(column(widget, size.width, top), first, colors, { width: size.width, height: top }, level);
  const middle = row(widget, size.width, 1);
  addDivider(middle, colors, size.width - 36, 1);
  drawMedium(column(widget, size.width, bottom), second, colors, { width: size.width, height: bottom }, level);
}

// ---- 小号 155×155：给锁屏用，不靠颜色区分

/** 🇺🇸 → US。锁屏去色后国旗只剩一块白斑 */
function regionCode(region) {
  return [...region]
    .map((char) => char.codePointAt(0) - 0x1f1e6)
    .filter((index) => index >= 0 && index < 26)
    .map((index) => String.fromCharCode(65 + index))
    .join("");
}

/** 一条线路：名称、延迟走势、延迟、丢包。竖条越高延迟越大，不靠颜色也能看懂 */
function addPingRow(parent, item, colors, k, width) {
  const line = row(parent, width, 12 * k);
  const cell = (length, right) => {
    const box = row(line, length * k, 12 * k);
    if (right) box.addSpacer();
    return box;
  };
  // 四格宽度 21 + 40 + 37 + 31，正好铺满一行
  addText(cell(21), item.label, Font.systemFont(9.5 * k), colors.muted, 0.7);

  const bars = line.addStack();
  bars.layoutHorizontally();
  // 和文字同一条中线。贴底的话，竖条矮的时候会显得旁边的数字偏高
  bars.centerAlignContent();
  bars.size = new Size(40 * k, 9 * k);
  bars.addSpacer(2 * k);
  let used = 2 * k;
  for (const [index, point] of item.history.entries()) {
    if (index) bars.addSpacer(0.6 * k);
    used += (index ? 1.9 : 1.3) * k;
    const bar = bars.addStack();
    const level = point.latency === null ? 0 : Math.min(1, point.latency / 250);
    bar.size = new Size(1.3 * k, Math.max(1.5, 9 * level) * k);
    bar.backgroundColor = colors[latencySignal(point.latency)];
  }
  bars.addSpacer(Math.max(0, 40 * k - used));
  addText(cell(37, true), `${Math.round(item.latency)}ms`, Font.semiboldSystemFont(9.5 * k), colors.text, 0.7);
  addText(cell(31, true), `${item.loss > 0 && item.loss < 10 ? item.loss.toFixed(1) : Math.round(item.loss)}%`, Font.systemFont(9.5 * k), colors.muted, 0.7);
}

function drawSmall(widget, data, colors, size, level) {
  const { node, ping } = data;
  const k = size.width / 155;
  const width = size.width - 26 * k;
  const metrics = metricsOf(node);
  widget.setPadding(11 * k, 13 * k, 11 * k, 13 * k);

  const header = row(widget, width, 16 * k);
  addIcon(header, node.online ? "circle.fill" : "xmark.circle.fill", (node.online ? 8 : 12) * k, node.online ? colors.success : colors.error);
  header.addSpacer(5 * k);
  addText(header, node.name, Font.boldSystemFont(13 * k), colors.text, 0.8);
  header.addSpacer();
  const uptime = node.online ? `${Math.floor(node.uptime / 86400)} 天` : "离线";
  const corner = level === "简约" ? uptime : [regionCode(node.region), uptime].filter(Boolean).join(" · ");
  addText(header, corner, Font.systemFont(9.5 * k), colors.muted, 0.7);

  if (!node.online) {
    widget.addSpacer(7 * k);
    textRow(widget, "离线", Font.boldSystemFont(24 * k), colors.error, width, 30 * k);
    widget.addSpacer(3 * k);
    textRow(widget, `最后更新 ${formatDateTime(node.lastSeen)}`, Font.systemFont(10 * k), colors.muted, width, 13 * k, 0.7);
  } else if (level === "简约") {
    const gap = 12 * k;
    const half = (width - gap) / 2;
    widget.addSpacer();
    const line = row(widget, width);
    addBigMetric(line, metrics.cpu, colors, k, half, 25);
    line.addSpacer(gap);
    addBigMetric(line, metrics.memory, colors, k, half, 25);
    widget.addSpacer();
    addMetric(widget, metrics.traffic, colors, k, width, false);
  } else if (level === "标准" || !ping.length) {
    // 详细版暂时没有延迟数据时也用这个排法，不留空
    widget.addSpacer();
    addMetricGrid(widget, metrics, width, 11 * k, () => widget.addSpacer(), (line, metric, half) =>
      addMetric(line, metric, colors, k, half, true, true)
    );
  } else {
    widget.addSpacer(5 * k);
    addMetricGrid(widget, metrics, width, 10 * k, () => widget.addSpacer(5 * k), (line, metric, half) =>
      addMetric(line, metric, colors, k * 0.92, half, false)
    );
    widget.addSpacer(6 * k);
    for (const item of ping) addPingRow(widget, item, colors, k, width);
  }

  widget.addSpacer();
  const foot = row(widget, width, 16 * k);
  if (node.online || data.stale) addText(foot, speedOrReason(data), Font.mediumSystemFont(9.5 * k), colors.text, 0.7);
  foot.addSpacer();
  addUpdateTime(foot, data, colors, k, 9.5);
}

// ---- 锁屏长条、圆形、单行

/** 锁屏上用白色，由系统再处理；App 预览是浅色底，要跟随外观才看得见 */
function accessoryInk() {
  return config.runsInWidget ? Color.white() : Color.dynamic(Color.black(), Color.white());
}

function drawRectangular(widget, data, level) {
  const { node } = data;
  const ink = accessoryInk();
  const metrics = metricsOf(node);
  const whole = (metric) => metric.text || `${Math.round(metric.value)}%`;
  const head = row(widget);
  addIcon(head, node.online ? "circle.fill" : "xmark.circle.fill", node.online ? 8 : 12, ink);
  head.addSpacer(5);
  addText(head, `${node.name} ${node.online ? "在线" : "离线"}`, Font.semiboldSystemFont(level === "简约" ? 16 : 13), ink, 0.7);
  head.addSpacer();
  if (!node.online) {
    addText(widget, `最后更新 ${formatDateTime(node.lastSeen)}`, Font.systemFont(12), ink, 0.7);
    return;
  }
  if (level === "简约") {
    addText(widget, `CPU ${whole(metrics.cpu)}  内存 ${whole(metrics.memory)}`, Font.systemFont(14), ink, 0.7);
    return;
  }
  const size = level === "标准" ? 12 : 10.5;
  const add = (text) => addText(widget, text, Font.systemFont(size), ink, 0.6);
  add(`CPU ${whole(metrics.cpu)}  内存 ${whole(metrics.memory)}${level === "详细" ? `  硬盘 ${whole(metrics.disk)}` : ""}`);
  if (level === "详细") {
    const now = node.pingNow;
    add(`流量 ${whole(metrics.traffic)}${now ? `  延迟 ${Math.round(now.latency)}ms  丢包 ${Math.round(now.loss)}%` : ""}`);
  }
  add(`${speedOrReason(data)}  ${timeText(data)}`);
}

/** 圆环图。Scriptable 没有画弧线的接口，用短线段拼 */
function ringImage(value, side, ink) {
  const context = new DrawContext();
  context.size = new Size(side, side);
  context.opaque = false;
  context.respectScreenScale = true;
  const thickness = 5;
  const radius = (side - thickness) / 2;
  const arc = (share, alpha) => {
    const steps = Math.max(2, Math.round(share * 90));
    const points = [];
    for (let step = 0; step <= steps; step++) {
      const angle = (step / steps) * share * 2 * Math.PI - Math.PI / 2;
      points.push(new Point(side / 2 + radius * Math.cos(angle), side / 2 + radius * Math.sin(angle)));
    }
    const path = new Path();
    path.addLines(points);
    context.addPath(path);
    context.setStrokeColor(new Color(ink, alpha));
    context.setLineWidth(thickness);
    context.strokePath();
  };
  arc(1, 0.28);
  if (value > 0) arc(Math.min(100, value) / 100, 1);
  return context.getImage();
}

const RING_METRICS = { CPU: "cpu", 内存: "memory", 硬盘: "disk", 流量: "traffic" };

function drawCircular(widget, data, metricName) {
  const { node } = data;
  const metrics = metricsOf(node);
  const fallback = node.trafficLimit > 0 ? "流量" : "CPU";
  const metric = metrics[RING_METRICS[metricName || fallback]];
  const ink = accessoryInk();
  const side = 56;
  widget.setPadding(0, 0, 0, 0);
  const ring = column(widget, side, side);
  const dark = !config.runsInWidget && !Device.isUsingDarkAppearance();
  ring.backgroundImage = ringImage(node.online ? metric.value : 0, side, dark ? "#000000" : "#ffffff");
  const centered = (text, font, height) => {
    const line = row(ring, side, height);
    line.addSpacer();
    addText(line, text, font, ink, 0.6);
    line.addSpacer();
  };
  ring.addSpacer();
  centered(node.online ? metric.text || `${Math.round(metric.value)}%` : "离线", Font.boldSystemFont(14), 17);
  centered(node.online ? metric.label : node.name, Font.systemFont(9), 11);
  ring.addSpacer();
}

function drawInline(widget, data, level) {
  const { node } = data;
  const { cpu, memory, traffic } = metricsOf(node);
  let text = `${node.name} ${node.online ? "在线" : "离线"}`;
  if (node.online && level !== "简约") {
    text = `${node.name} CPU ${Math.round(cpu.value)}%`;
    if (level === "详细") text += ` 内存 ${Math.round(memory.value)}% 流量 ${traffic.text || `${Math.round(traffic.value)}%`}`;
  }
  addText(widget, text, Font.body(), accessoryInk());
}

// ---------------------------------------------------------------- 组装

const LEVELS = [
  { name: "简约", pattern: /^(简约|简洁|精简)版?$/ },
  { name: "标准", pattern: /^(标准|正常|普通)版?$/ },
  { name: "详细", pattern: /^(详细|完整|全部)版?$/ },
];

/** “Tokyo 简约” → { name: "Tokyo", level: "简约" }；圆形可写“Tokyo 内存” */
function parseParameter(raw) {
  const words = String(raw || "").trim().split(/[\s|｜,，]+/).filter(Boolean);
  const options = { name: "", level: CONFIG.level, metric: "", white: false, lock: false };
  while (words.length) {
    const word = words[words.length - 1];
    const level = LEVELS.find((item) => item.pattern.test(word));
    const metric = Object.keys(RING_METRICS).find((name) => name === word.toUpperCase());
    if (level) options.level = level.name;
    else if (metric) options.metric = metric;
    else if (word === "白字") options.white = true;
    else if (word === "锁屏") options.lock = true;
    else break;
    words.pop();
  }
  options.name = words.join(" ");
  return options;
}

/** 铺满整个小组件的衬底，返回里面放内容的一层。透明模式下系统会丢掉小组件自己的背景，只能画在内容里 */
function addShade(widget, color) {
  const shade = column(widget);
  shade.backgroundColor = color;
  // 尺寸是估算的，四周用占位撑满，免得衬底边缘露出一圈
  shade.addSpacer();
  const middle = row(shade);
  middle.addSpacer();
  const content = column(middle);
  middle.addSpacer();
  shade.addSpacer();
  return content;
}

function applyBackground(widget, alwaysDark, glass) {
  const gradient = new LinearGradient();
  gradient.locations = [0, 1];
  gradient.startPoint = new Point(0, 0);
  gradient.endPoint = new Point(1, 1);
  gradient.colors = [0, 1].map((index) => {
    const dark = new Color(BACKGROUND.dark[index]);
    return alwaysDark ? dark : Color.dynamic(new Color(BACKGROUND.light[index]), dark);
  });
  widget.backgroundGradient = gradient;
  // 系统支持时会用玻璃替换上面的渐变
  if (glass) widget.backgroundStyle = "transparent";
}

function newWidget() {
  const widget = new ListWidget();
  if (panelSite) widget.url = panelSite;
  widget.spacing = 0;
  widget.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60000);
  return widget;
}

async function createWidget(family, parameter, onError) {
  const widget = newWidget();
  const { name, level, metric, white, lock } = parseParameter(parameter);
  const accessory = family.startsWith("accessory");
  const small = family === "small";
  // App 预览没有壁纸可透，透明背景只会变成一片白
  const glass = CONFIG.glass && config.runsInWidget && supportsGlass();
  const alwaysDark = small && white;
  const shaded = glass && !accessory && !(small && (lock || white));
  const colors = makePalette(alwaysDark, glass, shaded);
  if (alwaysDark) colors.muted = colors.warningText = new Color("#ffffff", 0.85);
  if (!accessory) applyBackground(widget, alwaysDark, glass);
  const size = widgetSize(family);
  let root = widget;
  let wholeTap = false;
  if (!accessory && (shaded || CONFIG.tap === "刷新")) {
    const card = column(shaded ? addShade(widget, colors.shade) : widget, size.width, size.height);
    // 旧版 Scriptable 没有这个接口，退回点击打开网站
    if (CONFIG.tap === "刷新" && typeof card.setAction === "function") {
      card.setAction("刷新", { id: "refresh" });
      wholeTap = true;
    }
    widget.setPadding(0, 0, 0, 0);
    root = card;
  }
  try {
    if (!isConfigured()) throw new Error("请先在 Scriptable 里运行一次，填写面板地址和 Key");
    const extra = family.startsWith("extraLarge");
    // 用不到延迟走势的版式不去请求，刷新更快也更不容易超时
    const withPing = extra || family === "large" ? level !== "简约" : !accessory && level === "详细";
    // 点击卡片或在 App 里预览时一定取新数据
    const force = !config.runsInWidget || Boolean(args["widgetAction"]);
    const data = await loadData(Keychain.get(KEY_NAME), name, extra ? 2 : 1, withPing, force);
    data.wholeTap = wholeTap;
    if (family === "accessoryRectangular") drawRectangular(widget, data, level);
    else if (family === "accessoryCircular") drawCircular(widget, data, metric);
    else if (family === "accessoryInline") drawInline(widget, data, level);
    else if (small) drawSmall(root, data, colors, size, level);
    else if (family === "medium") drawMedium(root, data, colors, size, level);
    else if (family === "extraLarge") drawExtraLarge(root, data, colors, size, level);
    else if (family === "extraLargePortrait") drawPortrait(root, data, colors, size, level);
    else drawLarge(root, data, colors, size, level);
  } catch (error) {
    console.error(error);
    if (onError) onError(error);
    const color = accessory ? accessoryInk() : colors.text;
    if (!accessory) root.setPadding(14, 14, 14, 14);
    addText(root, "Komari", Font.boldSystemFont(13), color);
    const message = root.addText(String(error.message || error));
    message.font = Font.systemFont(11);
    message.textColor = color;
    message.minimumScaleFactor = 0.7;
  }
  return widget;
}

// ---------------------------------------------------------------- 在 App 里运行

async function tell(title, message) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction("好");
  await alert.presentAlert();
}

/** 补上 https://，去掉路径和结尾的斜杠 */
function normalizeSite(text) {
  const site = text.trim();
  const match = (/^https?:\/\//i.test(site) ? site : `https://${site}`).match(/^https?:\/\/[^\/\s?#]+/i);
  return site && match ? match[0] : "";
}

function removeCache() {
  const files = FileManager.local();
  if (files.fileExists(cachePath())) files.remove(cachePath());
}

/** 先试连，成功才保存 */
async function askForSetup() {
  const hasKey = Keychain.contains(KEY_NAME);
  const alert = new Alert();
  alert.title = "连接 Komari 面板";
  alert.message = `Key 只需要勾选 nodes:read 权限。地址和 Key 只存在这台设备的钥匙串里。${hasKey ? "\nKey 留空则沿用已保存的。" : ""}`;
  alert.addTextField("https://komari.example.com", panelSite);
  alert.addSecureTextField(hasKey ? "Key（留空则不变）" : "kmk_…");
  alert.addAction("保存");
  alert.addCancelAction("取消");
  if ((await alert.presentAlert()) !== 0) return false;

  const previous = panelSite;
  const site = normalizeSite(alert.textFieldValue(0));
  const typed = alert.textFieldValue(1).trim();
  try {
    if (!site) throw new Error("请填写面板地址");
    // 换了面板就必须重新填 Key，避免把旧 Key 发给别的网站
    if (!typed && !(hasKey && (!previous || site === previous))) throw new Error("请填写 Key");
    const key = typed || Keychain.get(KEY_NAME);
    panelSite = site;
    const nodes = await loadNodes(key);
    if (site !== previous) removeCache();
    Keychain.set(SITE_NAME, site);
    Keychain.set(KEY_NAME, key);
    await tell("连接成功", `读到 ${nodes.length} 个节点：${nodes.map((node) => node.name).join("、")}`);
    return true;
  } catch (error) {
    panelSite = previous;
    await tell("没有保存", String(error.message || error));
    return false;
  }
}

async function choose(title, message, options) {
  const menu = new Alert();
  menu.title = title;
  if (message) menu.message = message;
  options.forEach((option) => menu.addAction(option));
  menu.addCancelAction("关闭");
  return menu.presentAlert();
}

async function runInApp() {
  if (!isConfigured() && !(await askForSetup())) return;
  const sample = new ListWidget();
  const previews = [
    ["小号（锁屏可用）", "small", "presentSmall"],
    ["中号", "medium", "presentMedium"],
    ["大号", "large", "presentLarge"],
    ["超大号", "extraLarge", "presentExtraLarge"],
    ["竖长超大号", "extraLargePortrait", "presentExtraLargePortrait"],
    ["锁屏长条", "accessoryRectangular", "presentAccessoryRectangular"],
    ["锁屏圆形", "accessoryCircular", "presentAccessoryCircular"],
    ["锁屏单行", "accessoryInline", "presentAccessoryInline"],
  ].filter(([, , present]) => typeof sample[present] === "function");

  const { failure } = readCache() || {};
  const note = failure ? `最近一次刷新失败：${formatDateTime(failure.at)}\n${failure.message}` : "";
  const choice = await choose("Komari 小组件", note, [...previews.map(([title]) => `预览${title}`), "修改地址和 Key", "删除地址、Key 和缓存"]);
  if (choice < 0) return;
  if (choice === previews.length) {
    await askForSetup();
    return;
  }
  if (choice > previews.length) {
    for (const name of [KEY_NAME, SITE_NAME]) if (Keychain.contains(name)) Keychain.remove(name);
    removeCache();
    return;
  }

  const [title, family, present] = previews[choice];
  const options = family === "accessoryCircular" ? Object.keys(RING_METRICS) : LEVELS.map((item) => item.name);
  const picked = await choose(title, "在小组件的 Parameter 里写“节点名 + 空格 + 下面的词”就能固定用它", options);
  if (picked < 0) return;
  let failed = null;
  const widget = await createWidget(family, options[picked], (error) => (failed = error));
  if (failed) await tell("没能生成卡片", String(failed.message || failed));
  else await widget[present]();
}

if (config.runsInWidget) {
  Script.setWidget(await createWidget(config.widgetFamily || "small", args.widgetParameter));
} else {
  await runInApp();
}
Script.complete();
