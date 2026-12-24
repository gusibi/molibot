/**
 * 公众号主题定义:每个主题给出正文各元素的内联样式,以及代码高亮的 token 配色。
 *
 * 公众号编辑器会丢弃 <style>、class 和自定义 web 字体,因此所有样式必须内联,
 * 字体只能使用系统字体栈。预览与复制共用这一份定义 - 预览 DOM 就是复制内容,
 * 所见即所得。
 *
 * 共 11 套主题:
 *  - 公众号常用:Momo Paper(暖米书卷,移植自参考实现)、Vercel Geist(极简)、
 *    Macaron(甜彩微排)、Geek Mint(极客薄荷)、Warm Amber(暖橙知秋)、
 *    WeChat Green(微信原生绿)、Editorial Red(红刊社论)、Marine Brief(深蓝简报)。
 *  - 大胆风格:Brutalist(粗野黄黑)、Neon Ink(霓虹墨夜)、Riso Pop(孔版波普)。
 *
 * 装饰性差异(h1 色条、h2 描边、代码窗口)由主题上的可选字段 h1Bar / h2Inner /
 * codeWindow 驱动,渲染器只按字段是否存在套用;没有这些字段的主题保持纯排版。
 */

const SANS =
  "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";
const SERIF = "'Songti SC', 'Noto Serif SC', Georgia, 'Times New Roman', serif";
const MONO = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace";

/** 代码高亮配色:键对应 Prism 的 token class。 */
const codeColorsMomoPaper = {
  background: "#F4EFE6",
  border: "#E3DAC9",
  text: "#3a3530",
  comment: "#9a917f",
  keyword: "#244C7A",
  string: "#2F6B4F",
  number: "#B65C3A",
  function: "#3C6587",
  className: "#A46A21",
  operator: "#6b6357",
  punctuation: "#8a8170",
  variable: "#9A3D3D",
  property: "#244C7A",
  inlineBg: "#F2E1D9",
  inlineText: "#9A3D3D"
};

const codeColorsVercel = {
  background: "#fafafa",
  border: "#eaeaea",
  text: "#171717",
  comment: "#8f8f8f",
  keyword: "#8500d1",
  string: "#28a948",
  number: "#ffa600",
  function: "#006bff",
  className: "#00927f",
  operator: "#4d4d4d",
  punctuation: "#8f8f8f",
  variable: "#d8001b",
  property: "#006bff",
  inlineBg: "#f2f2f2",
  inlineText: "#d8001b"
};

/**
 * 列表样式。公众号会丢弃原生 marker 与伪元素,因此渲染器会给每个 <li>
 * 注入一个内联样式的 marker 元素,并用 text-indent 实现悬挂缩进。
 */
const listStyleMomoPaper = {
  ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  li: "margin:9px 0;padding-left:1.7em;text-indent:-1.7em;line-height:1.8;list-style:none;color:#172033;",
  liTask: "margin:9px 0;padding-left:0;line-height:1.8;list-style:none;color:#172033;",
  marker: "display:inline-block;width:1.7em;text-indent:0;",
  bullets: ["◆", "▸", "▪"],
  bulletColors: ["#B65C3A", "#244C7A", "#8a8170"],
  bulletSize: "0.8em",
  orderedColor: "#244C7A",
  orderedExtra: `font-family:${SERIF};font-weight:700;`
};

const listStyleVercel = {
  ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  li: "margin:8px 0;padding-left:1.7em;text-indent:-1.7em;line-height:1.75;list-style:none;color:#333333;",
  liTask: "margin:8px 0;padding-left:0;line-height:1.75;list-style:none;color:#333333;",
  marker: "display:inline-block;width:1.7em;text-indent:0;",
  bullets: ["▪", "–", "·"],
  bulletColors: ["#006bff", "#8f8f8f", "#c9c9c9"],
  bulletSize: "0.95em",
  orderedColor: "#006bff",
  orderedExtra: "font-weight:600;"
};

/** 新主题共用的列表样式工厂,避免每个主题重复整套 marker 结构。 */
function listStyle({ text, bullets, bulletColors, orderedColor, orderedExtra = "font-weight:700;", lineHeight = "1.8", bulletSize = "0.85em" }) {
  return {
    ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
    ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
    li: `margin:8px 0;padding-left:1.7em;text-indent:-1.7em;line-height:${lineHeight};list-style:none;color:${text};`,
    liTask: `margin:8px 0;padding-left:0;line-height:${lineHeight};list-style:none;color:${text};`,
    marker: "display:inline-block;width:1.7em;text-indent:0;",
    bullets,
    bulletColors,
    bulletSize,
    orderedColor,
    orderedExtra
  };
}

/** Macaron / Geek Mint 共用的 macOS 窗口式代码块外框。 */
function macCodeWindow(border, background) {
  return {
    wrapper: `border:1px solid ${border};background:${background};border-radius:8px;margin:22px 0;overflow:hidden;box-shadow:0 3px 12px rgba(56,163,165,0.06);`,
    bar: `background:#EBF4F0;border-bottom:1px solid ${border};height:28px;line-height:28px;padding:0 12px;box-sizing:border-box;`,
    dots: ["#FF9AA2", "#FFE29A", "#B5EAD7"],
    label: "CODE",
    labelStyle: "float:right;font-size:10px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;color:#7B9E94;font-weight:700;letter-spacing:1px;line-height:28px;"
  };
}

const momoPaper = {
  id: "momo-paper",
  label: "Momo Paper(暖米书卷)",
  container: `font-family:${SANS};font-size:16px;line-height:1.75;color:#172033;background:#FAF8F4;letter-spacing:0.2px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-family:${SERIF};font-size:27px;font-weight:700;line-height:1.3;color:#172033;margin:8px 0 24px;letter-spacing:-0.01em;text-align:center;`,
    h2: `font-family:${SERIF};font-size:21px;font-weight:700;line-height:1.35;color:#244C7A;margin:34px 0 16px;text-align:center;letter-spacing:-0.01em;`,
    h3: `font-family:${SERIF};font-size:18px;font-weight:600;line-height:1.4;color:#172033;margin:26px 0 12px;padding-left:12px;border-left:3px solid #B65C3A;`,
    h4: `font-family:${SANS};font-size:16px;font-weight:600;color:#172033;margin:22px 0 10px;`,
    h5: `font-family:${SANS};font-size:15px;font-weight:600;color:#4C566A;margin:18px 0 8px;`,
    h6: `font-family:${SANS};font-size:14px;font-weight:600;color:#4C566A;margin:16px 0 8px;letter-spacing:0.04em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#172033;line-height:1.8;",
    a: "color:#244C7A;border-bottom:1px solid #DCE7F2;text-decoration:none;",
    strong: "font-weight:700;color:#172033;",
    em: "font-style:italic;color:#4C566A;",
    del: "text-decoration:line-through;color:#8a8472;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:18px 0;padding:14px 18px;background:#F2E1D9;border-left:4px solid #B65C3A;border-radius:8px;color:#5b4a40;",
    hr: "border:none;border-top:1px solid #D8D2C4;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:10px;border:1px solid #E3DAC9;box-shadow:0 2px 4px rgba(23,32,51,0.06),0 14px 30px -12px rgba(23,32,51,0.20);",
    figcaption: "text-align:center;font-size:13px;color:#8a8472;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:18px 0;padding:16px 18px;border-radius:8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.6;`,
    table: "width:100%;border-collapse:collapse;margin:18px 0;font-size:14px;",
    th: "border:1px solid #D8D2C4;background:#F2EFE8;padding:8px 12px;text-align:left;font-weight:600;color:#172033;",
    td: "border:1px solid #D8D2C4;padding:8px 12px;color:#172033;"
  },
  list: listStyleMomoPaper,
  code: codeColorsMomoPaper
};

const vercelGeist = {
  id: "vercel",
  label: "Vercel Geist(极简)",
  container: "font-family:" + SANS + ";font-size:16px;line-height:1.7;color:#171717;background:#ffffff;word-break:break-word;padding:32px 24px;",
  styles: {
    h1: "font-size:30px;font-weight:700;line-height:1.2;color:#171717;margin:8px 0 8px;letter-spacing:-0.03em;text-align:center;",
    h2: "font-size:22px;font-weight:600;line-height:1.3;color:#171717;margin:36px 0 16px;letter-spacing:-0.02em;text-align:center;padding-bottom:8px;border-bottom:1px solid #ebebeb;",
    h3: "font-size:18px;font-weight:600;line-height:1.4;color:#171717;margin:28px 0 10px;letter-spacing:-0.01em;padding-left:10px;border-left:3px solid #006bff;",
    h4: "font-size:16px;font-weight:600;color:#171717;margin:22px 0 8px;letter-spacing:-0.01em;",
    h5: "font-size:15px;font-weight:600;color:#4d4d4d;margin:18px 0 8px;",
    h6: "font-size:12px;font-weight:600;color:#8f8f8f;margin:16px 0 8px;letter-spacing:0.06em;text-transform:uppercase;",
    p: "margin:0 0 18px;color:#333333;line-height:1.75;",
    a: "color:#006bff;font-weight:500;text-decoration:none;border-bottom:1px solid #94ccff;",
    strong: "font-weight:600;color:#171717;",
    em: "font-style:italic;color:#4d4d4d;",
    del: "text-decoration:line-through;color:#8f8f8f;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:5px 0;line-height:1.75;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#f0f7ff;border:1px solid #dfefff;border-left:3px solid #006bff;border-radius:6px;color:#3a3f47;",
    hr: "border:none;border-top:1px solid #eaeaea;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:12px;border:1px solid #eaeaea;box-shadow:0 1px 2px rgba(0,0,0,0.04),0 14px 30px -12px rgba(0,0,0,0.14);",
    figcaption: "text-align:center;font-size:13px;color:#8f8f8f;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:18px 0;padding:16px 18px;border-radius:8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.6;`,
    table: "width:100%;border-collapse:collapse;margin:18px 0;font-size:14px;",
    th: "border:1px solid #eaeaea;background:#fafafa;padding:8px 12px;text-align:left;font-weight:600;color:#171717;",
    td: "border:1px solid #eaeaea;padding:8px 12px;color:#333333;"
  },
  list: listStyleVercel,
  code: codeColorsVercel
};

const codeColorsMacaron = {
  background: "#F4F8F7",
  border: "#D8ECE5",
  text: "#243746",
  comment: "#8FA39E",
  keyword: "#38A3A5",
  string: "#2E8B57",
  number: "#D96B43",
  function: "#4C6EF5",
  className: "#8A5CB8",
  operator: "#5A736E",
  punctuation: "#7D9690",
  variable: "#C25975",
  property: "#38A3A5",
  inlineBg: "#EFF8F5",
  inlineText: "#2B785B"
};

const listStyleMacaron = {
  ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  li: "margin:8px 0;padding-left:1.7em;text-indent:-1.7em;line-height:1.85;list-style:none;color:#243746;",
  liTask: "margin:8px 0;padding-left:0;line-height:1.85;list-style:none;color:#243746;",
  marker: "display:inline-block;width:1.7em;text-indent:0;",
  bullets: ["●", "▸", "▪"],
  bulletColors: ["#38A3A5", "#FF9AA2", "#9B89B3"],
  bulletSize: "0.85em",
  orderedColor: "#38A3A5",
  orderedExtra: "font-weight:700;"
};

const macaron = {
  id: "macaron",
  label: "Macaron(甜彩微排)",
  container: `font-family:${SANS};font-size:16px;line-height:1.85;color:#243746;background:#FAFDFB;letter-spacing:0.3px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:25px;font-weight:800;line-height:1.35;color:#38A3A5;margin:8px 0 24px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-size:19px;font-weight:800;line-height:1.4;color:#38A3A5;margin:36px 0 16px;text-align:center;letter-spacing:0.02em;`,
    h3: `font-size:17px;font-weight:700;line-height:1.45;color:#38A3A5;margin:26px 0 12px;padding-left:10px;border-left:4px solid #FF9AA2;`,
    h4: `font-size:16px;font-weight:600;color:#243746;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#5A736E;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:600;color:#8FA39E;margin:16px 0 8px;letter-spacing:0.04em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#243746;line-height:1.85;",
    a: "color:#38A3A5;font-weight:500;text-decoration:none;border-bottom:1.5px solid #A8E6CF;",
    strong: "font-weight:700;color:#1B6A4C;",
    em: "font-style:italic;color:#5A736E;",
    del: "text-decoration:line-through;color:#8FA39E;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.85;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#F0F8F6;border-left:4px solid #38A3A5;border-radius:8px;color:#3D5650;box-shadow:0 2px 8px rgba(56,163,165,0.06);",
    hr: "border:none;height:2px;background:linear-gradient(90deg,transparent,#38A3A5,transparent);margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:10px;border:1px solid #D8ECE5;box-shadow:0 2px 6px rgba(56,163,165,0.08),0 12px 24px -10px rgba(56,163,165,0.14);",
    figcaption: "text-align:center;font-size:13px;color:#8FA39E;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:14px 16px;border-radius:0 0 8px 8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.6;`,
    table: "width:100%;border-collapse:collapse;margin:22px 0;font-size:14px;border-top:2px solid #38A3A5;border-bottom:2px solid #38A3A5;",
    th: "border-bottom:1px solid #38A3A5;background:#F0F8F6;padding:9px 12px;text-align:left;font-weight:700;color:#38A3A5;",
    td: "border-bottom:1px solid #E2EFEA;padding:8px 12px;color:#243746;"
  },
  h1Bar: "width:40px;height:4px;background:#FF9AA2;border-radius:2px;margin:10px auto 0;",
  h2Inner: "display:inline-block;padding:0 8px 4px;border-bottom:3px solid #FF9AA2;",
  codeWindow: macCodeWindow("#D8ECE5", "#F4F8F7"),
  list: listStyleMacaron,
  code: codeColorsMacaron
};

const codeColorsGeekMint = {
  background: "#1E222B",
  border: "#2D333F",
  text: "#E6EDF3",
  comment: "#7D8590",
  keyword: "#2DD4BF",
  string: "#7EE787",
  number: "#F69D50",
  function: "#58A6FF",
  className: "#D2A8FF",
  operator: "#79C0FF",
  punctuation: "#8B949E",
  variable: "#FFA657",
  property: "#2DD4BF",
  inlineBg: "#E6FAF8",
  inlineText: "#0F766E"
};

const listStyleGeekMint = {
  ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  li: "margin:8px 0;padding-left:1.7em;text-indent:-1.7em;line-height:1.8;list-style:none;color:#1E293B;",
  liTask: "margin:8px 0;padding-left:0;line-height:1.8;list-style:none;color:#1E293B;",
  marker: "display:inline-block;width:1.7em;text-indent:0;",
  bullets: ["▸", "▪", "•"],
  bulletColors: ["#0D9488", "#14B8A6", "#64748B"],
  bulletSize: "0.85em",
  orderedColor: "#0D9488",
  orderedExtra: "font-weight:700;"
};

const geekMint = {
  id: "geek-mint",
  label: "Geek Mint (极客薄荷)",
  container: `font-family:${SANS};font-size:16px;line-height:1.8;color:#1E293B;background:#FFFFFF;letter-spacing:0.2px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:26px;font-weight:800;line-height:1.3;color:#0F766E;margin:8px 0 24px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-size:20px;font-weight:700;line-height:1.35;color:#0F766E;margin:34px 0 16px;text-align:left;padding-left:12px;border-left:4px solid #14B8A6;`,
    h3: `font-size:17px;font-weight:600;line-height:1.4;color:#0F766E;margin:26px 0 12px;`,
    h4: `font-size:16px;font-weight:600;color:#1E293B;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#64748B;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:600;color:#64748B;margin:16px 0 8px;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#334155;line-height:1.8;",
    a: "color:#0D9488;font-weight:500;text-decoration:none;border-bottom:1px solid #99F6E4;",
    strong: "font-weight:700;color:#0F766E;",
    em: "font-style:italic;color:#64748B;",
    del: "text-decoration:line-through;color:#94A3B8;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#F0FDFA;border-left:4px solid #14B8A6;border-radius:6px;color:#134E4A;",
    hr: "border:none;border-top:1px solid #CCFBF1;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:8px;border:1px solid #E2E8F0;box-shadow:0 4px 12px rgba(15,118,110,0.08);",
    figcaption: "text-align:center;font-size:13px;color:#94A3B8;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:16px 18px;border-radius:0 0 8px 8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.6;background:#1E222B;color:#E6EDF3;`,
    table: "width:100%;border-collapse:collapse;margin:20px 0;font-size:14px;",
    th: "border:1px solid #CCFBF1;background:#F0FDFA;padding:8px 12px;text-align:left;font-weight:700;color:#0F766E;",
    td: "border:1px solid #E2E8F0;padding:8px 12px;color:#334155;"
  },
  codeWindow: macCodeWindow("#2D333F", "#1E222B"),
  list: listStyleGeekMint,
  code: codeColorsGeekMint
};

const codeColorsWarmAmber = {
  background: "#FFFBF5",
  border: "#F7E6D0",
  text: "#3C2A1E",
  comment: "#9A8778",
  keyword: "#C25E00",
  string: "#2E7D32",
  number: "#D84315",
  function: "#B71C1C",
  className: "#8D6E63",
  operator: "#6D4C41",
  punctuation: "#8D6E63",
  variable: "#C25E00",
  property: "#C25E00",
  inlineBg: "#FFF3E0",
  inlineText: "#E65100"
};

const listStyleWarmAmber = {
  ul: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  ol: "margin:16px 0;padding-left:0.4em;list-style:none;text-indent:0;",
  li: "margin:8px 0;padding-left:1.7em;text-indent:-1.7em;line-height:1.8;list-style:none;color:#3C2A1E;",
  liTask: "margin:8px 0;padding-left:0;line-height:1.8;list-style:none;color:#3C2A1E;",
  marker: "display:inline-block;width:1.7em;text-indent:0;",
  bullets: ["◆", "▸", "▪"],
  bulletColors: ["#E65100", "#FF9800", "#A1887F"],
  bulletSize: "0.85em",
  orderedColor: "#E65100",
  orderedExtra: `font-family:${SERIF};font-weight:700;`
};

const warmAmber = {
  id: "warm-amber",
  label: "Warm Amber (暖橙知秋)",
  container: `font-family:${SANS};font-size:16px;line-height:1.8;color:#3C2A1E;background:#FFFCF8;letter-spacing:0.2px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-family:${SERIF};font-size:26px;font-weight:700;line-height:1.3;color:#BF360C;margin:8px 0 24px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-family:${SERIF};font-size:20px;font-weight:700;line-height:1.35;color:#E65100;margin:34px 0 16px;text-align:center;letter-spacing:-0.01em;`,
    h3: `font-family:${SERIF};font-size:17px;font-weight:600;line-height:1.4;color:#BF360C;margin:26px 0 12px;padding-left:10px;border-left:4px solid #FF9800;`,
    h4: `font-family:${SANS};font-size:16px;font-weight:600;color:#3C2A1E;margin:22px 0 10px;`,
    h5: `font-family:${SANS};font-size:15px;font-weight:600;color:#8D6E63;margin:18px 0 8px;`,
    h6: `font-family:${SANS};font-size:13px;font-weight:600;color:#8D6E63;margin:16px 0 8px;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#4E342E;line-height:1.8;",
    a: "color:#E65100;border-bottom:1px solid #FFE0B2;text-decoration:none;",
    strong: "font-weight:700;color:#BF360C;",
    em: "font-style:italic;color:#8D6E63;",
    del: "text-decoration:line-through;color:#BCAAA4;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#FFF3E0;border-left:4px solid #FF9800;border-radius:6px;color:#5D4037;",
    hr: "border:none;border-top:1px solid #FFE0B2;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:8px;border:1px solid #FFE0B2;box-shadow:0 4px 14px rgba(191,54,12,0.08);",
    figcaption: "text-align:center;font-size:13px;color:#A1887F;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:18px 0;padding:16px 18px;border-radius:8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.6;background:#FFFBF5;border:1px solid #F7E6D0;`,
    table: "width:100%;border-collapse:collapse;margin:20px 0;font-size:14px;",
    th: "border:1px solid #FFE0B2;background:#FFF3E0;padding:8px 12px;text-align:left;font-weight:700;color:#BF360C;",
    td: "border:1px solid #FFE0B2;padding:8px 12px;color:#4E342E;"
  },
  list: listStyleWarmAmber,
  code: codeColorsWarmAmber
};

// - 新增:公众号常用主题 -

const codeColorsWechatGreen = {
  background: "#F7F8FA",
  border: "#E5E7EB",
  text: "#1F2937",
  comment: "#8A94A6",
  keyword: "#0B7A3E",
  string: "#B45309",
  number: "#1D4ED8",
  function: "#0F766E",
  className: "#7C3AED",
  operator: "#4B5563",
  punctuation: "#9CA3AF",
  variable: "#BE123C",
  property: "#0B7A3E",
  inlineBg: "#ECFDF3",
  inlineText: "#057A55"
};

const wechatGreen = {
  id: "wechat-green",
  label: "WeChat Green(微信原生绿)",
  container: `font-family:${SANS};font-size:16px;line-height:1.8;color:#2B2B2B;background:#FFFFFF;letter-spacing:0.2px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:25px;font-weight:700;line-height:1.35;color:#111827;margin:4px 0 20px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-size:19px;font-weight:700;line-height:1.4;color:#0B7A3E;margin:36px 0 16px;padding:6px 12px;border-left:4px solid #07C160;background:#F2FBF6;border-radius:4px;`,
    h3: `font-size:17px;font-weight:700;line-height:1.45;color:#111827;margin:26px 0 12px;padding-left:10px;border-left:3px solid #9AE6B4;`,
    h4: `font-size:16px;font-weight:600;color:#191919;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#4B5563;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:600;color:#6B7280;margin:16px 0 8px;letter-spacing:0.04em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#2B2B2B;line-height:1.8;",
    a: "color:#576B95;border-bottom:1px solid #B8C4DC;text-decoration:none;",
    strong: "font-weight:700;color:#0B7A3E;",
    em: "font-style:italic;color:#4B5563;",
    del: "text-decoration:line-through;color:#9CA3AF;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#F7F7F7;border-left:4px solid #07C160;border-radius:6px;color:#4B5563;",
    hr: "border:none;border-top:1px solid #E5E7EB;margin:30px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:8px;border:1px solid #EBEDF0;box-shadow:0 4px 14px rgba(0,0,0,0.06);",
    figcaption: "text-align:center;font-size:13px;color:#9CA3AF;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:18px 0;padding:14px 16px;border-radius:8px;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:20px 0;font-size:14px;",
    th: "border:1px solid #E5E7EB;background:#F2FBF6;padding:8px 12px;text-align:left;font-weight:600;color:#0B7A3E;",
    td: "border:1px solid #E5E7EB;padding:8px 12px;color:#374151;"
  },
  h1Bar: "width:44px;height:4px;background:#07C160;border-radius:2px;margin:14px auto 0;",
  list: listStyle({
    text: "#2B2B2B",
    bullets: ["●", "▸", "▪"],
    bulletColors: ["#07C160", "#576B95", "#9CA3AF"],
    orderedColor: "#058C42"
  }),
  code: codeColorsWechatGreen
};

const codeColorsEditorialRed = {
  background: "#F8F7F4",
  border: "#E3DED6",
  text: "#1F1F1F",
  comment: "#8A8378",
  keyword: "#C8102E",
  string: "#1F6F43",
  number: "#B45309",
  function: "#1D4ED8",
  className: "#7C3AED",
  operator: "#444444",
  punctuation: "#777777",
  variable: "#9F1239",
  property: "#1D4ED8",
  inlineBg: "#FBF1F2",
  inlineText: "#A30D24"
};

const editorialRed = {
  id: "editorial-red",
  label: "Editorial Red(红刊社论)",
  container: `font-family:${SANS};font-size:16px;line-height:1.85;color:#262626;background:#FFFFFF;letter-spacing:0.1px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-family:${SERIF};font-size:29px;font-weight:700;line-height:1.28;color:#111111;margin:6px 0 22px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-family:${SERIF};font-size:21px;font-weight:700;line-height:1.35;color:#111111;margin:38px 0 16px;padding:8px 0;border-top:2px solid #111111;border-bottom:1px solid #111111;`,
    h3: `font-family:${SERIF};font-size:18px;font-weight:700;line-height:1.45;color:#111111;margin:26px 0 12px;padding-left:12px;border-left:3px solid #C8102E;`,
    h4: `font-family:${SANS};font-size:16px;font-weight:700;color:#111111;margin:22px 0 10px;`,
    h5: `font-family:${SANS};font-size:15px;font-weight:600;color:#555555;margin:18px 0 8px;`,
    h6: `font-family:${SANS};font-size:13px;font-weight:600;color:#777777;margin:16px 0 8px;letter-spacing:0.04em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#262626;line-height:1.85;",
    a: "color:#C8102E;border-bottom:1px solid #F0B4BC;text-decoration:none;",
    strong: "font-weight:700;color:#111111;",
    em: "font-style:italic;color:#555555;",
    del: "text-decoration:line-through;color:#9A938A;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.85;",
    blockquote: `margin:22px 0;padding:16px 20px;background:#FFF8F8;border-left:4px solid #C8102E;border-right:4px solid #C8102E;color:#3A1E22;font-family:${SERIF};line-height:1.8;`,
    hr: "border:none;border-top:3px double #111111;margin:34px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:0;border:1px solid #111111;",
    figcaption: "text-align:center;font-size:13px;color:#6B7280;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:20px 0;padding:16px 18px;border-radius:0;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:22px 0;font-size:14px;border-top:2px solid #111111;border-bottom:2px solid #111111;",
    th: `border-bottom:1px solid #111111;background:#FFFFFF;padding:9px 12px;text-align:left;font-weight:700;color:#111111;font-family:${SERIF};`,
    td: "border-bottom:1px solid #E5E0DA;padding:8px 12px;color:#262626;"
  },
  h1Bar: "width:56px;height:4px;background:#C8102E;margin:14px auto 0;",
  list: listStyle({
    text: "#262626",
    lineHeight: "1.85",
    bullets: ["—", "–", "·"],
    bulletColors: ["#C8102E", "#111111", "#9CA3AF"],
    orderedColor: "#C8102E",
    orderedExtra: `font-family:${SERIF};font-weight:700;`,
    bulletSize: "0.9em"
  }),
  code: codeColorsEditorialRed
};

const codeColorsOceanBlue = {
  background: "#0B1F3A",
  border: "#1E3A5F",
  text: "#E2E8F0",
  comment: "#7C93B5",
  keyword: "#7DD3FC",
  string: "#86EFAC",
  number: "#FDBA74",
  function: "#93C5FD",
  className: "#C4B5FD",
  operator: "#93C5FD",
  punctuation: "#94A3B8",
  variable: "#FCA5A5",
  property: "#7DD3FC",
  inlineBg: "#EAF2FF",
  inlineText: "#1D4ED8"
};

const oceanBlue = {
  id: "ocean-blue",
  label: "Marine Brief(深蓝简报)",
  container: `font-family:${SANS};font-size:16px;line-height:1.8;color:#334155;background:#FFFFFF;letter-spacing:0.1px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:27px;font-weight:800;line-height:1.25;color:#0B3B70;margin:4px 0 22px;letter-spacing:-0.02em;padding-bottom:12px;border-bottom:3px solid #0B3B70;`,
    h2: `font-size:19px;font-weight:700;line-height:1.4;color:#FFFFFF;background:#0B3B70;padding:8px 14px;border-radius:6px;margin:34px 0 16px;letter-spacing:0.01em;`,
    h3: `font-size:17px;font-weight:700;line-height:1.45;color:#0B3B70;margin:26px 0 12px;padding-left:10px;border-left:3px solid #60A5FA;`,
    h4: `font-size:16px;font-weight:600;color:#0F172A;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#475569;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:600;color:#64748B;margin:16px 0 8px;letter-spacing:0.04em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#334155;line-height:1.8;",
    a: "color:#1D4ED8;border-bottom:1px solid #BFDBFE;text-decoration:none;",
    strong: "font-weight:700;color:#0B3B70;",
    em: "font-style:italic;color:#475569;",
    del: "text-decoration:line-through;color:#94A3B8;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#F0F6FF;border-left:4px solid #1D4ED8;border-radius:0 8px 8px 0;color:#1E3A5F;",
    hr: "border:none;border-top:1px solid #DBEAFE;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:8px;border:1px solid #D6E4F7;box-shadow:0 10px 26px -14px rgba(11,59,112,0.35);",
    figcaption: "text-align:center;font-size:13px;color:#64748B;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:16px 18px;border-radius:0;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:20px 0;font-size:14px;",
    th: "border:1px solid #C7DBF5;background:#EAF2FF;padding:9px 12px;text-align:left;font-weight:700;color:#0B3B70;",
    td: "border:1px solid #D6E4F7;padding:8px 12px;color:#334155;"
  },
  codeWindow: {
    wrapper: "border:1px solid #0B3B70;background:#0B1F3A;border-radius:8px;margin:22px 0;overflow:hidden;box-shadow:0 12px 28px -18px rgba(11,59,112,0.55);",
    bar: "background:#122B4F;border-bottom:1px solid #24466F;height:28px;line-height:28px;padding:0 12px;box-sizing:border-box;",
    dots: ["#60A5FA", "#34D399", "#FBBF24"],
    label: "BRIEF",
    labelStyle: "float:right;font-size:10px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;color:#93C5FD;font-weight:700;letter-spacing:1px;line-height:28px;"
  },
  list: listStyle({
    text: "#334155",
    bullets: ["▸", "▪", "·"],
    bulletColors: ["#1D4ED8", "#0B3B70", "#94A3B8"],
    orderedColor: "#1D4ED8"
  }),
  code: codeColorsOceanBlue
};

// - 新增:更大胆的风格 -

const codeColorsBrutalist = {
  background: "#0A0A0A",
  border: "#0A0A0A",
  text: "#F5F5F5",
  comment: "#8C8C8C",
  keyword: "#FFE600",
  string: "#86EFAC",
  number: "#FDBA74",
  function: "#7DD3FC",
  className: "#F0ABFC",
  operator: "#F5F5F5",
  punctuation: "#A3A3A3",
  variable: "#FCA5A5",
  property: "#FFE600",
  inlineBg: "#FFE600",
  inlineText: "#0A0A0A"
};

const brutalist = {
  id: "brutalist",
  label: "Brutalist(粗野黄黑)",
  container: `font-family:${SANS};font-size:16px;line-height:1.75;color:#0A0A0A;background:#FFFFFF;letter-spacing:0.1px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:31px;font-weight:900;line-height:1.18;color:#0A0A0A;margin:4px 0 22px;letter-spacing:-0.02em;`,
    h2: `font-size:20px;font-weight:800;line-height:1.4;color:#0A0A0A;margin:36px 0 16px;`,
    h3: `font-size:17px;font-weight:800;line-height:1.45;color:#0A0A0A;margin:26px 0 12px;padding-bottom:2px;border-bottom:4px solid #FFE600;`,
    h4: `font-size:16px;font-weight:800;color:#0A0A0A;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:700;color:#3F3F46;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:700;color:#0A0A0A;margin:16px 0 8px;letter-spacing:0.08em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#0A0A0A;line-height:1.75;",
    a: "color:#0A0A0A;font-weight:700;border-bottom:3px solid #FFE600;text-decoration:none;",
    strong: "font-weight:800;color:#0A0A0A;background:#FFE600;padding:0 3px;",
    em: "font-style:italic;color:#0A0A0A;",
    del: "text-decoration:line-through;color:#737373;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.75;",
    blockquote: "margin:22px 0;padding:14px 18px;background:#FFFFFF;border:2px solid #0A0A0A;border-left:8px solid #0A0A0A;box-shadow:5px 5px 0 #FFE600;color:#0A0A0A;",
    hr: "border:none;border-top:4px solid #0A0A0A;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border:2px solid #0A0A0A;border-radius:0;box-shadow:8px 8px 0 #FFE600;",
    figcaption: "text-align:center;font-size:13px;font-weight:600;color:#0A0A0A;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:16px 18px;border-radius:0;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:22px 0;font-size:14px;border:2px solid #0A0A0A;",
    th: "border:2px solid #0A0A0A;background:#FFE600;padding:9px 12px;text-align:left;font-weight:800;color:#0A0A0A;",
    td: "border:2px solid #0A0A0A;padding:8px 12px;color:#0A0A0A;"
  },
  h1Bar: "width:72px;height:10px;background:#0A0A0A;margin:14px 0 0;",
  h2Inner: "display:inline-block;padding:6px 14px;background:#FFE600;border:2px solid #0A0A0A;box-shadow:4px 4px 0 #0A0A0A;color:#0A0A0A;",
  codeWindow: {
    wrapper: "border:2px solid #0A0A0A;background:#0A0A0A;border-radius:0;margin:24px 0;overflow:hidden;box-shadow:6px 6px 0 #FFE600;",
    bar: "background:#FFE600;border-bottom:2px solid #0A0A0A;height:28px;line-height:28px;padding:0 12px;box-sizing:border-box;",
    label: "CODE",
    labelStyle: "float:right;font-size:10px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;color:#0A0A0A;font-weight:800;letter-spacing:1px;line-height:28px;"
  },
  list: listStyle({
    text: "#0A0A0A",
    lineHeight: "1.75",
    bullets: ["■", "▸", "▪"],
    bulletColors: ["#0A0A0A", "#0A0A0A", "#525252"],
    bulletSize: "0.8em",
    orderedColor: "#0A0A0A",
    orderedExtra: "font-weight:800;"
  }),
  code: codeColorsBrutalist
};

const codeColorsNeonInk = {
  background: "#070B15",
  border: "#1E2A44",
  text: "#E2E8F0",
  comment: "#64748B",
  keyword: "#F472B6",
  string: "#5EEAD4",
  number: "#FDBA74",
  function: "#22D3EE",
  className: "#C4B5FD",
  operator: "#93C5FD",
  punctuation: "#94A3B8",
  variable: "#FDA4AF",
  property: "#67E8F9",
  inlineBg: "#111A2E",
  inlineText: "#67E8F9"
};

const neonInk = {
  id: "neon-ink",
  label: "Neon Ink(霓虹墨夜)",
  container: `font-family:${SANS};font-size:16px;line-height:1.8;color:#C7D2E3;background:#0B1020;letter-spacing:0.15px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:28px;font-weight:800;line-height:1.3;color:#F8FAFC;margin:4px 0 22px;text-align:center;letter-spacing:-0.01em;`,
    h2: `font-size:19px;font-weight:700;line-height:1.4;color:#F1F5F9;margin:34px 0 16px;padding:10px 14px;background:#111A2E;border-left:4px solid #22D3EE;border-radius:6px;`,
    h3: `font-size:17px;font-weight:700;line-height:1.45;color:#7DD3FC;margin:26px 0 12px;padding-left:10px;border-left:3px solid #F472B6;`,
    h4: `font-size:16px;font-weight:600;color:#E2E8F0;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#94A3B8;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:600;color:#67E8F9;margin:16px 0 8px;letter-spacing:0.08em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#C7D2E3;line-height:1.8;",
    a: "color:#67E8F9;border-bottom:1px solid #155E75;text-decoration:none;",
    strong: "font-weight:700;color:#5EEAD4;",
    em: "font-style:italic;color:#CBD5E1;",
    del: "text-decoration:line-through;color:#64748B;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.8;",
    blockquote: "margin:20px 0;padding:14px 18px;background:#111A2E;border-left:4px solid #F472B6;border-radius:0 8px 8px 0;color:#CBD5E1;",
    hr: "border:none;height:1px;background:linear-gradient(90deg,#22D3EE,#F472B6,transparent);margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border-radius:8px;border:1px solid #1E2A44;box-shadow:0 18px 40px -18px rgba(34,211,238,0.45);",
    figcaption: "text-align:center;font-size:13px;color:#7C8BA1;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:16px 18px;border-radius:0;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:22px 0;font-size:14px;",
    th: "border:1px solid #1E2A44;background:#111A2E;padding:8px 12px;text-align:left;font-weight:700;color:#67E8F9;",
    td: "border:1px solid #1E2A44;padding:8px 12px;color:#CBD5E1;"
  },
  h1Bar: "width:64px;height:4px;background:linear-gradient(90deg,#22D3EE,#F472B6);border-radius:2px;margin:14px auto 0;",
  codeWindow: {
    wrapper: "border:1px solid #1E2A44;background:#070B15;border-radius:10px;margin:22px 0;overflow:hidden;box-shadow:0 14px 30px -18px rgba(34,211,238,0.35);",
    bar: "background:#0F172A;border-bottom:1px solid #1E2A44;height:28px;line-height:28px;padding:0 12px;box-sizing:border-box;",
    dots: ["#F472B6", "#22D3EE", "#A78BFA"],
    label: "TERMINAL",
    labelStyle: "float:right;font-size:10px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;color:#67E8F9;font-weight:700;letter-spacing:1px;line-height:28px;"
  },
  list: listStyle({
    text: "#C7D2E3",
    bullets: ["▹", "▸", "•"],
    bulletColors: ["#22D3EE", "#F472B6", "#64748B"],
    orderedColor: "#22D3EE"
  }),
  code: codeColorsNeonInk
};

const codeColorsRisoPop = {
  background: "#141414",
  border: "#141414",
  text: "#FFFDF5",
  comment: "#9CA3AF",
  keyword: "#FF8FA3",
  string: "#93C5FD",
  number: "#FDE68A",
  function: "#7DD3FC",
  className: "#C4B5FD",
  operator: "#E5E7EB",
  punctuation: "#A3A3A3",
  variable: "#FCA5A5",
  property: "#FF8FA3",
  inlineBg: "#FFE6EA",
  inlineText: "#BE123C"
};

const risoPop = {
  id: "riso-pop",
  label: "Riso Pop(孔版波普)",
  container: `font-family:${SANS};font-size:16px;line-height:1.75;color:#1F1F1F;background:#FFFDF5;letter-spacing:0.15px;word-break:break-word;padding:32px 24px;`,
  styles: {
    h1: `font-size:30px;font-weight:800;line-height:1.22;color:#141414;margin:4px 0 22px;text-align:center;letter-spacing:-0.02em;`,
    h2: `font-size:20px;font-weight:800;line-height:1.4;color:#141414;margin:36px 0 16px;`,
    h3: `font-size:17px;font-weight:800;line-height:1.45;color:#2547F4;margin:26px 0 12px;padding-left:10px;border-left:5px solid #FF4D6D;`,
    h4: `font-size:16px;font-weight:700;color:#141414;margin:22px 0 10px;`,
    h5: `font-size:15px;font-weight:600;color:#52525B;margin:18px 0 8px;`,
    h6: `font-size:13px;font-weight:700;color:#2547F4;margin:16px 0 8px;letter-spacing:0.06em;text-transform:uppercase;`,
    p: "margin:0 0 18px;color:#1F1F1F;line-height:1.75;",
    a: "color:#2547F4;font-weight:600;border-bottom:2px solid #FF4D6D;text-decoration:none;",
    strong: "font-weight:800;color:#2547F4;",
    em: "font-style:italic;color:#52525B;",
    del: "text-decoration:line-through;color:#A1A1AA;",
    ul: "margin:0 0 18px;padding-left:24px;",
    ol: "margin:0 0 18px;padding-left:24px;",
    li: "margin:6px 0;line-height:1.75;",
    blockquote: "margin:22px 0;padding:14px 18px;background:#EEF1FF;border:2px solid #141414;border-left:8px solid #2547F4;box-shadow:5px 5px 0 #FF4D6D;color:#1E293B;",
    hr: "border:none;border-top:3px dashed #2547F4;margin:32px 0;",
    img: "display:block;max-width:100%;margin:24px auto;border:2px solid #141414;border-radius:0;box-shadow:8px 8px 0 #FF4D6D;",
    figcaption: "text-align:center;font-size:13px;color:#57534E;margin-top:-8px;margin-bottom:18px;",
    pre: `margin:0;padding:16px 18px;border-radius:0;overflow-x:auto;font-family:${MONO};font-size:13px;line-height:1.65;`,
    table: "width:100%;border-collapse:collapse;margin:22px 0;font-size:14px;border:2px solid #141414;",
    th: "border:2px solid #141414;background:#2547F4;padding:9px 12px;text-align:left;font-weight:800;color:#FFFDF5;",
    td: "border:2px solid #141414;padding:8px 12px;color:#141414;"
  },
  h1Bar: "width:72px;height:6px;background:#FF4D6D;box-shadow:4px 4px 0 #2547F4;margin:14px auto 0;",
  h2Inner: "display:inline-block;padding:6px 14px;background:#FF4D6D;color:#FFFDF5;border:2px solid #141414;box-shadow:4px 4px 0 #2547F4;",
  codeWindow: {
    wrapper: "border:2px solid #141414;background:#141414;border-radius:0;margin:24px 0;overflow:hidden;box-shadow:6px 6px 0 #2547F4;",
    bar: "background:#FF4D6D;border-bottom:2px solid #141414;height:28px;line-height:28px;padding:0 12px;box-sizing:border-box;",
    dots: ["#FFFDF5", "#2547F4", "#141414"],
    label: "ZINE",
    labelStyle: "float:right;font-size:10px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;color:#141414;font-weight:800;letter-spacing:1px;line-height:28px;"
  },
  list: listStyle({
    text: "#1F1F1F",
    lineHeight: "1.75",
    bullets: ["●", "▸", "▪"],
    bulletColors: ["#FF4D6D", "#2547F4", "#141414"],
    orderedColor: "#2547F4",
    orderedExtra: "font-weight:800;"
  }),
  code: codeColorsRisoPop
};

export const THEMES = {
  "momo-paper": momoPaper,
  vercel: vercelGeist,
  macaron,
  "geek-mint": geekMint,
  "warm-amber": warmAmber,
  "wechat-green": wechatGreen,
  "editorial-red": editorialRed,
  "ocean-blue": oceanBlue,
  brutalist,
  "neon-ink": neonInk,
  "riso-pop": risoPop
};
export const DEFAULT_THEME_ID = "momo-paper";

