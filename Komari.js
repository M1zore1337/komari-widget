// Komari 探针小组件（Scriptable）
// 布局、配色和阈值取自 Komari-Glass 主题：https://github.com/imengying/Komari-Glass
//
// 小组件参数（长按小组件 → 编辑 → Parameter）：填节点名称可指定节点，留空则显示排在最前面的节点。

const CONFIG = {
  // 面板地址，结尾不要带斜杠
  site: "https://komari.example.com",
  // true：液态玻璃，透出壁纸（需 iPadOS 27.2 以上，低版本自动改用主题底色）
  // false：始终使用主题底色
  glass: true,
  // 最快多少分钟刷新一次，实际间隔由系统决定
  refreshMinutes: 10,
};

const KEY_NAME = "komari-widget.api-key";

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

const BACKGROUND = {
  light: ["#f8fafb", "#e4eaee"],
  dark: ["#1a2224", "#0a0e16"],
};

/** 固定用深色时，锁屏去色后文字仍是亮的，不会发暗 */
function makePalette(alwaysDark, glass) {
  const source = Object.assign({}, THEME, glass ? GLASS_OVERRIDES : {});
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
  const request = new Request(`${CONFIG.site}/api/rpc2`);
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
  const request = new Request(`${CONFIG.site}/api/public`);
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
  };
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

async function loadPing(key, uuid) {
  const [history, metric, settings] = await Promise.all([
    rpc(key, "public:getPingRecords", { uuid, hours: "1" }, 6),
    rpc(key, "public:getPingMetricStats", { entity_id: uuid, hours: 1, max_points: 6000 }, 6).catch(() => null),
    loadThemeSettings().catch(() => ({})),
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

/** 联网失败时用上一次的数据，标出是什么时候的，并记下原因 */
async function loadData(key, wanted, withPing) {
  const old = readCache() || {};
  const pings = old.pings || {};
  let nodes;
  try {
    nodes = await loadNodesWithRetry(key);
  } catch (error) {
    if (error.name === "AuthError" || !old.nodes) throw error;
    writeCache(Object.assign({}, old, { failure: { at: Date.now(), message: String(error.message || error) } }));
    const node = pickNode(old.nodes, wanted);
    return { at: old.at, stale: true, nodes: old.nodes, node, ping: pings[node.uuid] || [] };
  }
  const node = pickNode(nodes, wanted);
  const at = Date.now();
  if (withPing) pings[node.uuid] = await loadPing(key, node.uuid).catch(() => pings[node.uuid] || []);
  writeCache({ at, nodes, pings, failure: old.failure });
  return { at, stale: false, nodes, node, ping: pings[node.uuid] || [] };
}

// ---------------------------------------------------------------- 格式化

function formatBytes(bytes, decimals) {
  if (!(bytes > 0)) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1));
  return `${(bytes / 1024 ** index).toFixed(decimals === undefined ? 2 : decimals)} ${units[index]}`;
}

/** 锁屏用的短写法：1.2M */
function formatShort(bytes) {
  return formatBytes(bytes, bytes >= 1024 ? 1 : 0).replace(" ", "").replace(/(.)B$/, (all, unit) => (/\d/.test(unit) ? all : unit));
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
  let sizes = { small: 141, wide: 305.5 };
  if (!Device.isPad()) sizes = short >= 390 ? { small: 158, wide: 338 } : { small: 141, wide: 292 };
  else if (short >= 1000) sizes = { small: 170, wide: 378.5 };
  else if (short >= 820 && long >= 1180) sizes = { small: 155, wide: 342 };
  else if (short >= 820) sizes = { small: 150, wide: 327.5 };
  else if (short >= 800) sizes = { small: 146, wide: 320.5 };
  if (family === "small") return { width: sizes.small, height: sizes.small };
  if (family === "medium") return { width: sizes.wide, height: sizes.small };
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
  bar.addSpacer();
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
  chips.addSpacer(6 * k);
  addText(chips, `${data.stale ? "旧数据 " : ""}${formatTime(data.at)}`, Font.systemFont(10 * k), data.stale ? colors.warning : colors.muted);
  chips.addSpacer();
  if (billing) addChip(chips, billing.price, colors, k);
}

function metricsOf(node) {
  const memory = percent(node.ram, node.ramTotal);
  const disk = percent(node.disk, node.diskTotal);
  const traffic = trafficOf(node);
  return {
    cpu: { label: "CPU", value: node.cpu, status: usageStatus(node.cpu), sub: node.load.map((v) => v.toFixed(2)).join(", ") },
    memory: { label: "内存", value: memory, status: usageStatus(memory), sub: `${formatBytes(node.ram)} / ${formatBytes(node.ramTotal)}` },
    disk: { label: "硬盘", value: disk, status: usageStatus(disk), sub: `${formatBytes(node.disk)} / ${formatBytes(node.diskTotal)}` },
    traffic: {
      label: "流量",
      value: traffic.percent,
      text: traffic.limited ? undefined : "∞",
      status: trafficStatus(traffic.percent),
      sub: `${formatBytes(traffic.used)} / ${traffic.limited ? formatBytes(node.trafficLimit) : "∞"}`,
    },
  };
}

function addMetric(parent, metric, colors, k, width, showSub) {
  const box = column(parent, width);
  const head = row(box, width, 14 * k);
  addText(head, metric.label, Font.systemFont(11 * k), colors.muted);
  head.addSpacer();
  addText(head, metric.text || `${metric.value.toFixed(1)}%`, Font.mediumSystemFont(11 * k), colors.text);
  box.addSpacer(3 * k);
  addBar(box, metric.value, colors[metric.status], colors.track, width, 4 * k);
  if (showSub) {
    box.addSpacer(3 * k);
    addText(row(box, width, 12 * k), metric.sub, Font.systemFont(9.5 * k), colors.muted, 0.6);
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

function addPanels(parent, node, colors, k, width) {
  const billing = billingOf(node);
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
  addText(row(panel, 0, 11 * k), title, Font.systemFont(9.5 * k), colors.muted);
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

    const bars = row(panel, inner, 7 * k);
    const count = Math.max(1, item.history.length);
    const barWidth = (inner - (count - 1)) / count;
    item.history.forEach((point, index) => {
      if (index) bars.addSpacer(1);
      const bar = bars.addStack();
      bar.size = new Size(barWidth, 7 * k);
      bar.cornerRadius = 1;
      bar.backgroundColor = colors[kind === "latency" ? latencySignal(point.latency) : lossSignal(point.loss)];
    });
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

/** 大号：完整卡片 */
function drawLarge(widget, data, baseColors, size) {
  const { node, ping } = data;
  const k = size.width / 342;
  const width = size.width - 28 * k;
  const metrics = metricsOf(node);
  const colors = node.online ? baseColors : dimmed(baseColors);
  // 有延迟数据时让各段均匀铺满，没有时保持紧凑
  const gap = () => (ping.length ? widget.addSpacer() : widget.addSpacer(10 * k));
  widget.setPadding(12 * k, 14 * k, 12 * k, 14 * k);
  addHeader(widget, node, baseColors, k, width);
  widget.addSpacer(6 * k);
  addChips(widget, data, baseColors, k, width);
  gap();
  const half = (width - 16 * k) / 2;
  [[metrics.cpu, metrics.memory], [metrics.disk, metrics.traffic]].forEach((pair, index) => {
    if (index) widget.addSpacer(7 * k);
    const line = row(widget, width);
    addMetric(line, pair[0], colors, k, half, true);
    line.addSpacer(16 * k);
    addMetric(line, pair[1], colors, k, half, true);
  });
  gap();
  addPanels(widget, node, colors, k, width);
  if (ping.length) {
    gap();
    const line = row(widget, width);
    const each = (width - 6 * k) / 2;
    addPingColumn(line, "延迟", ping, "latency", colors, k, each);
    line.addSpacer(6 * k);
    addPingColumn(line, "丢包", ping, "loss", colors, k, each);
  }
  if (node.tags.trim()) {
    gap();
    addTags(widget, node, colors, k, width);
  }
  if (!ping.length) widget.addSpacer();
}

/** 中号：四项指标加流量面板 */
function drawMedium(widget, data, baseColors, size) {
  const { node } = data;
  const colors = node.online ? baseColors : dimmed(baseColors);
  const k = Math.min(size.width / 342, size.height / 155);
  const width = size.width - 28 * k;
  const metrics = metricsOf(node);
  widget.setPadding(10 * k, 14 * k, 10 * k, 14 * k);
  addHeader(widget, node, baseColors, k, width);
  widget.addSpacer(4 * k);
  addChips(widget, data, baseColors, k, width);
  widget.addSpacer(8 * k);
  const gap = 12 * k;
  const each = (width - gap * 3) / 4;
  const line = row(widget, width);
  [metrics.cpu, metrics.memory, metrics.disk, metrics.traffic].forEach((metric, index) => {
    if (index) line.addSpacer(gap);
    addMetric(line, metric, colors, k, each, false);
  });
  widget.addSpacer(8 * k);
  addPanels(widget, node, colors, k, width);
  widget.addSpacer();
}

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
  const label = cell(22);
  addText(label, item.label, Font.systemFont(9.5 * k), colors.muted);
  label.addSpacer();

  const bars = line.addStack();
  bars.layoutHorizontally();
  bars.bottomAlignContent();
  bars.size = new Size(43 * k, 9 * k);
  for (const [index, point] of item.history.entries()) {
    if (index) bars.addSpacer(0.6 * k);
    const bar = bars.addStack();
    const level = point.latency === null ? 0 : Math.min(1, point.latency / 250);
    bar.size = new Size(1.5 * k, Math.max(1.5, 9 * level) * k);
    bar.backgroundColor = colors[latencySignal(point.latency)];
  }
  bars.addSpacer();
  line.addSpacer();
  addText(cell(33, true), `${Math.round(item.latency)}ms`, Font.semiboldSystemFont(9.5 * k), colors.text, 0.7);
  addText(cell(26, true), `${item.loss > 0 && item.loss < 10 ? item.loss.toFixed(1) : Math.round(item.loss)}%`, Font.systemFont(9.5 * k), colors.muted, 0.7);
}

/** 小号：给锁屏用。四项指标、三网延迟和丢包、网速 */
function drawSmall(widget, data, colors, size) {
  const { node, ping } = data;
  const k = size.width / 155;
  const width = size.width - 26 * k;
  const metrics = metricsOf(node);
  widget.setPadding(11 * k, 13 * k, 11 * k, 13 * k);

  const header = row(widget, width, 16 * k);
  addIcon(header, node.online ? "circle.fill" : "xmark.circle.fill", (node.online ? 8 : 12) * k, node.online ? colors.success : colors.error);
  header.addSpacer(5 * k);
  addText(header, node.name, Font.boldSystemFont(13 * k), colors.text, 0.8);
  header.addSpacer(4 * k);
  header.addSpacer();
  const uptime = node.online ? `${Math.floor(node.uptime / 86400)} 天` : "离线";
  addText(header, [regionCode(node.region), uptime].filter(Boolean).join(" · "), Font.systemFont(9.5 * k), colors.muted);

  if (!node.online) {
    widget.addSpacer(7 * k);
    addText(widget, "离线", Font.boldSystemFont(24 * k), colors.error);
    widget.addSpacer(3 * k);
    addText(widget, `最后更新 ${formatDateTime(node.lastSeen)}`, Font.systemFont(10 * k), colors.muted, 0.7);
  } else {
    const gap = 10 * k;
    const half = (width - gap) / 2;
    [[metrics.cpu, metrics.memory], [metrics.disk, metrics.traffic]].forEach((pair) => {
      widget.addSpacer(5 * k);
      const line = row(widget, width);
      addMetric(line, pair[0], colors, k * 0.92, half, false);
      line.addSpacer(gap);
      addMetric(line, pair[1], colors, k * 0.92, half, false);
    });
    if (ping.length) {
      widget.addSpacer(6 * k);
      for (const item of ping) addPingRow(widget, item, colors, k, width);
    } else {
      widget.addSpacer(8 * k);
      addText(widget, `流量 ${metrics.traffic.sub}`, Font.systemFont(9.5 * k), colors.muted, 0.7);
    }
  }
  widget.addSpacer();
  const foot = row(widget, width, 12 * k);
  if (node.online) {
    addText(foot, `↑${formatShort(node.netOut)} ↓${formatShort(node.netIn)}`, Font.mediumSystemFont(9.5 * k), colors.text, 0.7);
  }
  foot.addSpacer();
  addText(foot, `${data.stale ? "旧 " : ""}${formatTime(data.at)}`, Font.systemFont(9.5 * k), colors.muted);
}

/** 锁屏上用白色，由系统再处理；App 预览是浅色底，要跟随外观才看得见 */
function accessoryInk() {
  return config.runsInWidget ? Color.white() : Color.dynamic(Color.black(), Color.white());
}

/** 锁屏长条、圆形、单行 */
function drawAccessory(widget, data, family) {
  const { node, nodes } = data;
  const ink = accessoryInk();
  const state = node.online ? "在线" : "离线";
  const metrics = metricsOf(node);
  if (family === "accessoryInline") {
    addText(widget, node.online ? `${node.name} CPU ${Math.round(node.cpu)}%` : `${node.name} 离线`, Font.body(), ink);
    return;
  }
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const online = nodes.filter((item) => item.online).length;
    const top = widget.addText(`${online}/${nodes.length}`);
    top.textColor = ink;
    top.font = Font.boldSystemFont(17);
    top.centerAlignText();
    const bottom = widget.addText("在线");
    bottom.textColor = ink;
    bottom.font = Font.systemFont(10);
    bottom.centerAlignText();
    return;
  }
  const head = row(widget);
  addIcon(head, node.online ? "circle.fill" : "xmark.circle.fill", node.online ? 8 : 12, ink);
  head.addSpacer(5);
  addText(head, `${node.name} ${state}`, Font.semiboldSystemFont(14), ink, 0.7);
  if (!node.online) {
    addText(widget, `最后更新 ${formatDateTime(node.lastSeen)}`, Font.systemFont(12), ink, 0.7);
    return;
  }
  addText(widget, `CPU ${Math.round(node.cpu)}%  内存 ${Math.round(metrics.memory.value)}%`, Font.systemFont(13), ink, 0.7);
  addText(widget, `↑${formatShort(node.netOut)} ↓${formatShort(node.netIn)}  ${data.stale ? "旧 " : ""}${formatTime(data.at)}`, Font.systemFont(12), ink, 0.7);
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
  widget.url = CONFIG.site;
  widget.spacing = 0;
  widget.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60000);
  return widget;
}

async function createWidget(family, wanted, onError) {
  const widget = newWidget();
  const accessory = family.startsWith("accessory");
  const small = family === "small";
  // App 预览没有壁纸可透，透明背景只会变成一片白
  const glass = CONFIG.glass && config.runsInWidget && supportsGlass();
  const colors = makePalette(small, glass);
  // 锁屏上暗的字会变淡，浅色壁纸上看不清，次要文字也用亮色
  if (small) colors.muted = new Color("#ffffff", 0.85);
  if (!accessory) applyBackground(widget, small, glass);
  try {
    if (!Keychain.contains(KEY_NAME)) throw new Error("请先在 Scriptable 里运行一次并填写 Key");
    const large = !accessory && !small && family !== "medium";
    const data = await loadData(Keychain.get(KEY_NAME), wanted, large || small);
    if (accessory) drawAccessory(widget, data, family);
    else if (small) drawSmall(widget, data, colors, widgetSize(family));
    else if (large) drawLarge(widget, data, colors, widgetSize("large"));
    else drawMedium(widget, data, colors, widgetSize(family));
  } catch (error) {
    console.error(error);
    if (onError) onError(error);
    const color = accessory ? accessoryInk() : colors.text;
    if (!accessory) widget.setPadding(14, 14, 14, 14);
    addText(widget, "Komari", Font.boldSystemFont(13), color);
    const message = widget.addText(String(error.message || error));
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

async function askForKey() {
  const alert = new Alert();
  alert.title = "填写 Komari API Key";
  alert.message = "只需要勾选 nodes:read 权限。Key 只存在这台设备的钥匙串里。";
  alert.addSecureTextField("kmk_…");
  alert.addAction("保存");
  alert.addCancelAction("取消");
  if ((await alert.presentAlert()) !== 0) return false;
  const key = alert.textFieldValue(0).trim();
  try {
    const nodes = await loadNodes(key);
    Keychain.set(KEY_NAME, key);
    await tell("连接成功", `读到 ${nodes.length} 个节点：${nodes.map((node) => node.name).join("、")}`);
    return true;
  } catch (error) {
    await tell("没有保存", String(error.message || error));
    return false;
  }
}

async function runInApp() {
  if (!Keychain.contains(KEY_NAME) && !(await askForKey())) return;
  const previews = [
    ["小号（锁屏）", "small", "presentSmall"],
    ["中号", "medium", "presentMedium"],
    ["大号", "large", "presentLarge"],
    ["锁屏长条", "accessoryRectangular", "presentAccessoryRectangular"],
  ];
  const menu = new Alert();
  menu.title = "Komari 小组件";
  const failure = (readCache() || {}).failure;
  if (failure) menu.message = `最近一次刷新失败：${formatDateTime(failure.at)}\n${failure.message}`;
  previews.forEach(([title]) => menu.addAction(`预览${title}`));
  menu.addAction("更换 Key");
  menu.addDestructiveAction("删除 Key 和缓存");
  menu.addCancelAction("关闭");
  const choice = await menu.presentAlert();
  if (choice === previews.length) {
    await askForKey();
  } else if (choice === previews.length + 1) {
    Keychain.remove(KEY_NAME);
    const files = FileManager.local();
    if (files.fileExists(cachePath())) files.remove(cachePath());
  } else if (choice >= 0) {
    const [, family, present] = previews[choice];
    let failure = null;
    const widget = await createWidget(family, "", (error) => (failure = error));
    if (failure) await tell("没能生成卡片", String(failure.message || failure));
    else await widget[present]();
  }
}

if (config.runsInWidget) {
  Script.setWidget(await createWidget(config.widgetFamily || "small", args.widgetParameter));
} else {
  await runInApp();
}
Script.complete();
