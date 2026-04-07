/**
 * SettingsWebview - 插件设置面板（嵌入侧边栏）
 * 使用 vscode.WebviewViewProvider 实现，嵌入在侧边栏的"插件设置"区域
 * 设置即时生效，每个控件变化时立即保存
 */

import * as vscode from 'vscode';
import { PluginSettings, DecorationDisplayOptions } from '../types';
import { IPriceMonitor } from '../business/PriceMonitor';
import { IStockManager } from '../data/StockManager';

/** CommentDecorator 设置同步接口 */
export interface IDecorationSettingsSync {
  setStealthMode(enabled: boolean): void;
  updateDecorationDisplay(options: DecorationDisplayOptions): void;
}

export class SettingsWebviewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'settingsView';

  private _view?: vscode.WebviewView;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly priceMonitor: IPriceMonitor,
    private readonly stockManager: IStockManager,
    private readonly decoratorSync?: IDecorationSettingsSync,
  ) {}

  /** VSCode 调用此方法创建/恢复 WebviewView */
  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
    };

    webviewView.webview.html = this._buildHtml();

    // 监听来自 Webview 的消息
    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message.type) {
        case 'ready':
          this._sendInit();
          break;
        case 'save':
          await this._handleSave(message.settings);
          break;
        case 'previewAlert':
          this._handlePreviewAlert();
          break;
      }
    });

    // 视图变为可见时推送最新设置
    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        this._sendInit();
      }
    });
  }

  /** 主动推送最新设置到 Webview */
  public sendInit(): void {
    this._sendInit();
  }

  private _sendInit(): void {
    if (!this._view) { return; }
    const settings = this.priceMonitor.getSettings();
    this._view.webview.postMessage({ type: 'init', settings });
  }

  private async _handleSave(settings: PluginSettings): Promise<void> {
    try {
      await this.priceMonitor.updateSettings(settings);
      // 同步隐蔽模式和装饰显示选项到 CommentDecorator
      if (this.decoratorSync) {
        this.decoratorSync.setStealthMode(!!settings.stealthMode);
        if (settings.decorationDisplay) {
          this.decoratorSync.updateDecorationDisplay(settings.decorationDisplay);
        }
      }
    } catch (err) {
      vscode.window.showErrorMessage(`保存设置失败：${(err as Error).message}`);
    }
  }

  private _handlePreviewAlert(): void {
    const settings = this.priceMonitor.getSettings();
    const template = settings.popupTemplate || '⚠️ {name} 已达目标价！当前价格：{price}，涨跌幅：{changeRate}%';
    const message = template
      .replace(/\{name\}/g, '招商银行')
      .replace(/\{price\}/g, '42.50')
      .replace(/\{changeRate\}/g, '+5.20');

    const mode = settings.alertMode || 'popup';

    // 预览闪烁效果
    if (mode === 'intense' || mode === 'both') {
      const editor = vscode.window.activeTextEditor;
      if (editor) {
        const doc = editor.document;
        const commentRanges: vscode.Range[] = [];
        let inBlock = false;
        for (let i = 0; i < doc.lineCount; i++) {
          const lineText = doc.lineAt(i).text.trimStart();
          if (inBlock) {
            commentRanges.push(doc.lineAt(i).range);
            if (lineText.includes('*/')) { inBlock = false; }
          } else if (lineText.startsWith('//') || lineText.startsWith('#') || lineText.startsWith('--') || lineText.startsWith('<!--')) {
            commentRanges.push(doc.lineAt(i).range);
          } else if (lineText.startsWith('/*') || lineText.startsWith('/**')) {
            commentRanges.push(doc.lineAt(i).range);
            if (!lineText.includes('*/')) { inBlock = true; }
          } else if (lineText.startsWith('*')) {
            commentRanges.push(doc.lineAt(i).range);
          }
        }
        if (commentRanges.length > 0) {
          const flashDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(255, 0, 0, 0.35)',
            isWholeLine: true,
          });
          const flashCount = settings.alertFlashCount ?? 3;
          const totalSteps = flashCount * 2;
          let count = 0;
          const timer = setInterval(() => {
            if (count % 2 === 0) {
              editor.setDecorations(flashDecoration, commentRanges);
            } else {
              editor.setDecorations(flashDecoration, []);
            }
            count++;
            if (count >= totalSteps) {
              clearInterval(timer);
              editor.setDecorations(flashDecoration, []);
              flashDecoration.dispose();
            }
          }, 400);
        }
      }
    }

    // 预览弹窗
    if (mode === 'popup' || mode === 'both') {
      vscode.window.showWarningMessage(message, '知道了');
    }
  }

  private _buildHtml(): string {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--vscode-font-family);font-size:12px;color:var(--vscode-foreground);background:var(--vscode-sideBar-background);padding:12px}
.section{margin-bottom:16px}
.section-title{font-size:11px;font-weight:600;color:var(--vscode-foreground);opacity:.7;margin-bottom:8px;padding-bottom:4px;border-bottom:1px solid var(--vscode-widget-border)}
.row{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.row label{font-size:11px;color:var(--vscode-foreground)}
.row-v{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}
.row-v label{font-size:11px;color:var(--vscode-foreground)}
input[type=number],input[type=text],select{background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);color:var(--vscode-input-foreground);font-size:11px;padding:3px 6px;width:72px;outline:none}
input[type=number]:focus,input[type=text]:focus,select:focus{border-color:var(--vscode-focusBorder)}
input.full{width:100%;padding:4px 8px}
textarea.full{width:100%;padding:4px 8px;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);color:var(--vscode-input-foreground);font-family:var(--vscode-font-family);outline:none}
textarea.full:focus{border-color:var(--vscode-focusBorder)}
select{width:auto;min-width:90px}
.toggle{position:relative;width:32px;height:16px;flex-shrink:0}
.toggle input{opacity:0;width:0;height:0;position:absolute}
.track{position:absolute;inset:0;background:#6c6c6c;border-radius:8px;cursor:pointer;transition:background .2s}
.track::after{content:'';position:absolute;width:12px;height:12px;background:#fff;border-radius:50%;top:2px;left:2px;transition:transform .2s}
.toggle input:checked+.track{background:var(--vscode-button-background)}
.toggle input:checked+.track::after{transform:translateX(16px)}
.hint{font-size:10px;color:var(--vscode-descriptionForeground);margin-top:2px}
</style>
</head>
<body>
<div class="section">
  <div class="section-title">基础设置</div>
  <div class="row"><label>隐蔽模式</label><label class="toggle"><input type="checkbox" id="stealthMode"><span class="track"></span></label></div>
  <div class="row"><label>刷新频率（秒）</label><input type="number" id="refreshInterval" min="1" max="3600" value="10"></div>
</div>
<div class="section">
  <div class="section-title">状态栏轮播</div>
  <div class="row"><label>启用轮播</label><label class="toggle"><input type="checkbox" id="carouselEnabled"><span class="track"></span></label></div>
  <div class="row"><label>轮播间隔（秒）</label><input type="number" id="carouselInterval" min="1" max="60" value="5"></div>
  <div class="section-title" style="margin-top:8px">轮播显示内容</div>
  <div class="row"><label>涨跌幅</label><label class="toggle"><input type="checkbox" id="cShowChangeRate"><span class="track"></span></label></div>
  <div class="row"><label>涨跌额</label><label class="toggle"><input type="checkbox" id="cShowChangeAmount"><span class="track"></span></label></div>
  <div class="row"><label>持仓盈亏</label><label class="toggle"><input type="checkbox" id="cShowPositionProfit"><span class="track"></span></label></div>
  <div class="row"><label>当日盈亏</label><label class="toggle"><input type="checkbox" id="cShowDailyProfit"><span class="track"></span></label></div>
  <div class="row"><label>显示别名</label><label class="toggle"><input type="checkbox" id="cShowAlias"><span class="track"></span></label></div>
  <div class="section-title" style="margin-top:8px">指数轮播</div>
  <div class="hint" style="margin-bottom:6px">选择哪些指数参与状态栏轮播</div>
  <div id="carouselKwList"></div>
</div>
<div class="section">
  <div class="section-title">注释显示内容</div>
  <div class="row"><label>当前价格</label><label class="toggle"><input type="checkbox" id="showPrice"><span class="track"></span></label></div>
  <div class="row"><label>涨跌幅</label><label class="toggle"><input type="checkbox" id="showChangeRate"><span class="track"></span></label></div>
  <div class="row"><label>涨跌额</label><label class="toggle"><input type="checkbox" id="showChangeAmount"><span class="track"></span></label></div>
  <div class="row"><label>持仓盈亏</label><label class="toggle"><input type="checkbox" id="showPositionProfit"><span class="track"></span></label></div>
  <div class="row"><label>当日盈亏</label><label class="toggle"><input type="checkbox" id="showDailyProfit"><span class="track"></span></label></div>
</div>
<div class="section">
  <div class="section-title">价格预警</div>
  <div class="row"><label>预警方式</label><select id="alertMode"><option value="popup">弹窗提示</option><option value="intense">强烈闪烁</option><option value="both">两者都用</option></select></div>
  <div class="row"><label>持续时间（秒）</label><input type="number" id="alertDuration" min="1" max="3600" value="60"></div>
  <div class="row"><label>闪烁次数</label><input type="number" id="alertFlashCount" min="1" max="20" value="3"></div>
  <div class="row-v">
    <label>弹窗内容模板</label>
    <textarea class="full" id="popupTemplate" rows="3" style="resize:vertical;font-size:11px;line-height:1.4" placeholder="⚠️ {name} 已达目标价！当前价格：{price}，涨跌幅：{changeRate}%"></textarea>
    <div class="hint">支持占位符：{name} {price} {changeRate}</div>
    <button id="previewAlertBtn" style="margin-top:4px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:none;padding:4px 12px;cursor:pointer;font-size:11px;border-radius:2px">预览预警效果</button>
  </div>
</div>
<div class="section">
  <div class="section-title">特殊词汇别名</div>
  <div class="hint" style="margin-bottom:6px">设置别名后，在注释中输入别名也能显示对应信息</div>
  <div id="kwList"></div>
</div>
<script>
const vscode = acquireVsCodeApi();
const $ = id => document.getElementById(id);

let debounceTimer = null;
let currentKeywords = {};

window.addEventListener('message', e => {
  const msg = e.data;
  if (msg.type === 'init') fill(msg.settings);
});

function fill(s) {
  if (!s) return;
  $('stealthMode').checked = !!s.stealthMode;
  $('refreshInterval').value = s.refreshInterval ?? 10;
  $('carouselEnabled').checked = !!s.carouselEnabled;
  $('carouselInterval').value = s.carouselInterval ?? 5;
  // 轮播显示内容
  const cd = s.carouselDisplay || {};
  $('cShowChangeRate').checked = cd.showChangeRate !== false;
  $('cShowChangeAmount').checked = !!cd.showChangeAmount;
  $('cShowPositionProfit').checked = !!cd.showPositionProfit;
  $('cShowDailyProfit').checked = !!cd.showDailyProfit;
  $('cShowAlias').checked = cd.showAlias !== false;
  $('alertMode').value = s.alertMode ?? 'popup';
  $('alertDuration').value = s.alertDuration ?? 60;
  $('alertFlashCount').value = s.alertFlashCount ?? 3;
  $('popupTemplate').value = s.popupTemplate ?? '';
  // 注释显示内容
  const dd = s.decorationDisplay || {};
  $('showPrice').checked = dd.showPrice !== false;
  $('showChangeRate').checked = dd.showChangeRate !== false;
  $('showChangeAmount').checked = !!dd.showChangeAmount;
  $('showPositionProfit').checked = !!dd.showPositionProfit;
  $('showDailyProfit').checked = !!dd.showDailyProfit;
  // 特殊词汇别名
  // currentKeywords 只保留默认的5个原名条目用于展示
  const defaultNames = ['上证指数','深证成指','创业板指','沪深300','科创50'];
  const defaultCodes = {'上证指数':'sh000001','深证成指':'sz399001','创业板指':'sz399006','沪深300':'sh000300','科创50':'sh000688'};
  currentKeywords = defaultCodes;
  kwAliases = {};
  carouselKw = s.carouselKeywords || {};
  const raw = s.customKeywords || {};
  for (const [k, v] of Object.entries(raw)) {
    if (!defaultNames.includes(k)) {
      // 用户设置的别名
      kwAliases[v] = k;
    }
  }
  renderKeywords();
  renderCarouselKw();
}

function read() {
  return {
    stealthMode: $('stealthMode').checked,
    refreshInterval: parseInt($('refreshInterval').value) || 10,
    carouselEnabled: $('carouselEnabled').checked,
    carouselInterval: parseInt($('carouselInterval').value) || 5,
    carouselDisplay: {
      showChangeRate: $('cShowChangeRate').checked,
      showChangeAmount: $('cShowChangeAmount').checked,
      showPositionProfit: $('cShowPositionProfit').checked,
      showDailyProfit: $('cShowDailyProfit').checked,
      showAlias: $('cShowAlias').checked,
    },
    alertMode: $('alertMode').value,
    alertDuration: parseInt($('alertDuration').value) || 60,
    alertFlashCount: parseInt($('alertFlashCount').value) || 3,
    popupTemplate: $('popupTemplate').value.trim(),
    decorationDisplay: {
      showPrice: $('showPrice').checked,
      showChangeRate: $('showChangeRate').checked,
      showChangeAmount: $('showChangeAmount').checked,
      showPositionProfit: $('showPositionProfit').checked,
      showDailyProfit: $('showDailyProfit').checked,
    },
    customKeywords: buildCustomKeywords(),
    carouselKeywords: { ...carouselKw },
  };
}

function buildCustomKeywords() {
  // 基础：原名 → 代码
  const result = { ...currentKeywords };
  // 追加：别名 → 代码
  for (const [code, alias] of Object.entries(kwAliases)) {
    if (alias && alias.trim()) {
      result[alias.trim()] = code;
    }
  }
  return result;
}

function autoSave() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    vscode.postMessage({ type: 'save', settings: read() });
  }, 300);
}

// 为所有控件绑定即时保存
['stealthMode','carouselEnabled','showPrice','showChangeRate','showChangeAmount','showPositionProfit','showDailyProfit','cShowChangeRate','cShowChangeAmount','cShowPositionProfit','cShowDailyProfit','cShowAlias'].forEach(id => {
  $(id).addEventListener('change', autoSave);
});
['refreshInterval','carouselInterval','alertDuration','alertFlashCount'].forEach(id => {
  $(id).addEventListener('input', autoSave);
});
$('alertMode').addEventListener('change', autoSave);
$('popupTemplate').addEventListener('input', autoSave);

$('previewAlertBtn').addEventListener('click', () => {
  vscode.postMessage({ type: 'previewAlert' });
});

// ── 特殊词汇别名管理 ──
// customKeywords 结构: { "上证指数": "sh000001", ... }
// 用户只能编辑别名（额外的别名映射到同一代码）
// kwAliases 结构: { "sh000001": "大盘", ... } 存储用户设置的别名
let kwAliases = {};
let carouselKw = {};

function renderKeywords() {
  const container = $('kwList');
  const keys = Object.entries(currentKeywords);
  if (keys.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = '<div style="display:flex;gap:4px;margin-bottom:4px;font-size:10px;color:var(--vscode-descriptionForeground)"><span style="width:30%">原名</span><span style="width:30%">代码</span><span style="flex:1">别名</span></div>'
    + keys.map(([name, code]) =>
    '<div style="display:flex;align-items:center;gap:4px;margin-bottom:3px;font-size:11px">'
    + '<span style="width:30%;color:var(--vscode-foreground)">' + esc(name) + '</span>'
    + '<span style="width:30%;color:var(--vscode-descriptionForeground);font-family:Consolas,monospace;font-size:10px">' + esc(code) + '</span>'
    + '<input class="kw-alias-input" data-name="' + esc(name) + '" data-code="' + esc(code) + '" value="' + esc(kwAliases[code] || '') + '" placeholder="输入别名..." style="flex:1;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);color:var(--vscode-input-foreground);padding:3px 6px;font-size:11px">'
    + '</div>'
  ).join('');
  container.querySelectorAll('.kw-alias-input').forEach(inp => {
    inp.addEventListener('change', () => {
      const code = inp.dataset.code;
      const val = inp.value.trim();
      if (val) { kwAliases[code] = val; } else { delete kwAliases[code]; }
      autoSave();
    });
  });
}
function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

function renderCarouselKw() {
  const container = $('carouselKwList');
  const keys = Object.entries(currentKeywords);
  if (keys.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = keys.map(([name, code]) => {
    const checked = carouselKw[name] ? 'checked' : '';
    return '<div class="row"><label>' + esc(name) + '</label><label class="toggle"><input type="checkbox" class="ckw-toggle" data-name="' + esc(name) + '" ' + checked + '><span class="track"></span></label></div>';
  }).join('');
  container.querySelectorAll('.ckw-toggle').forEach(inp => {
    inp.addEventListener('change', () => {
      carouselKw[inp.dataset.name] = inp.checked;
      autoSave();
    });
  });
}

// 通知 Extension 已就绪，请求初始数据
vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
  }
}
