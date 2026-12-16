/** 样式随组件注入；全部颜色走 CSS 变量，宿主可通过覆盖 --gw-* 适配自己的主题。 */
export const STYLES = `
.gw{--gw-bg:#eef1ef;--gw-panel:#fff;--gw-ink:#1b2430;--gw-muted:#5d6a78;--gw-line:#cfd7d4;--gw-accent:#34508f;--gw-accent-ink:#fff;--gw-warn:#d4a017;--gw-bad:#d23b2f;
 --gw-wood:#dcb35c;--gw-wood-line:#6b4f1d;
 display:grid;grid-template-columns:minmax(0,1.15fr) minmax(280px,.85fr);gap:16px;padding:14px;border-radius:12px;box-sizing:border-box;
 background:var(--gw-bg);color:var(--gw-ink);font:14px/1.5 system-ui,-apple-system,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
@media (prefers-color-scheme:dark){.gw{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}}
.gw[data-theme=light]{--gw-bg:#eef1ef;--gw-panel:#fff;--gw-ink:#1b2430;--gw-muted:#5d6a78;--gw-line:#cfd7d4;--gw-accent:#34508f;--gw-accent-ink:#fff}
.gw[data-theme=dark]{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}
@media (max-width:760px){.gw{grid-template-columns:1fr}}
.gw:focus-visible{outline:2px solid var(--gw-accent);outline-offset:2px}
.gw-left,.gw-right{display:flex;flex-direction:column;gap:10px;min-width:0}
.gw-board svg{display:block;width:100%;height:auto;touch-action:manipulation}
.gw-card{background:var(--gw-panel);border:1px solid var(--gw-line);border-radius:10px;padding:10px 12px}
.gw-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.gw-modes{display:inline-flex;border:1px solid var(--gw-line);border-radius:9px;overflow:hidden;background:var(--gw-panel)}
.gw-modes button{border:0;background:transparent;color:var(--gw-muted);padding:7px 14px;font:inherit;cursor:pointer}
.gw-modes button[aria-selected=true]{background:var(--gw-accent);color:var(--gw-accent-ink);font-weight:600}
.gw-btns{display:inline-flex;gap:4px;flex-wrap:wrap}
.gw button.gw-btn{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer;min-width:36px}
.gw button.gw-btn[aria-pressed=true]{border-color:var(--gw-accent);color:var(--gw-accent)}
.gw button:focus-visible{outline:2px solid var(--gw-accent);outline-offset:1px}
.gw button:disabled{opacity:.45;cursor:default}
.gw-eval{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline}
.gw-eval .k{color:var(--gw-muted);font-size:12px;margin-right:4px}
.gw-eval b{font-variant-numeric:tabular-nums}
.gw .muted{color:var(--gw-muted)}
.gw-players{font-weight:600}
.gw-comment{white-space:pre-wrap;word-break:break-word;max-height:9em;overflow:auto}
.gw-vars,.gw-keys{display:flex;flex-wrap:wrap;gap:6px}
.gw-keys button.blunder{border-color:var(--gw-bad)}.gw-keys button.mistake{border-color:var(--gw-warn)}
.gw-status{min-height:1.5em;color:var(--gw-muted)}
.gw-h{font-size:12px;color:var(--gw-muted);margin:0 0 6px;font-weight:600}
.gc{display:block;width:100%;height:auto;cursor:crosshair;touch-action:none;user-select:none}
.gc-mid{stroke:var(--gw-line);stroke-dasharray:3 3}.gc-grid{stroke:var(--gw-line)}
.gc-area{fill:var(--gw-accent);opacity:.16}.gc-win{fill:none;stroke:var(--gw-ink);stroke-width:2}
.gc-score{fill:none;stroke:var(--gw-accent);stroke-width:1.6;stroke-dasharray:5 3}
.gc-cursor{stroke:var(--gw-accent);stroke-width:1.5}.gc-hit{fill:transparent}
.gc-mark.mistake{fill:var(--gw-warn)}.gc-mark.blunder{fill:var(--gw-bad)}.gc-axis text{font-size:10px;fill:var(--gw-muted)}
.gb-wood{fill:var(--gw-wood)}.gb-grid{stroke:var(--gw-wood-line);stroke-width:1;fill:none}.gb-star{fill:var(--gw-wood-line)}
.gb-coords text{font:11px system-ui,sans-serif;fill:var(--gw-wood-line);text-anchor:middle;dominant-baseline:central}
.gb-stone{filter:drop-shadow(0 1px 1.3px rgba(0,0,0,.45))}.gb-w{stroke:#9aa0aa;stroke-width:.6}
.gb-num{font:600 13px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.gb-num.on-b,.gb-label.on-b{fill:#fff}.gb-num.on-w,.gb-label.on-w{fill:#111}.gb-label.on-empty{fill:#111}
.gb-label{font:700 12px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central;pointer-events:none}
.gb-last{fill:none;stroke-width:2;pointer-events:none}.gb-last.on-b{stroke:#fff}.gb-last.on-w{stroke:#111}
.gb-ko{fill:none;stroke:var(--gw-bad);stroke-width:2;pointer-events:none}
.gb-mk{fill:none;stroke-width:2;pointer-events:none;stroke-linecap:round}.gb-mk.on-b{stroke:#fff}.gb-mk.on-w,.gb-mk.on-empty{stroke:#111}
.gb-own{pointer-events:none}.own-b{fill:#111}.own-w{fill:#fff;stroke:#555;stroke-width:.5}
.gb-pt{cursor:pointer}.gb-pt rect{fill:transparent}.gb-ghost{opacity:0;pointer-events:none}.gb-pt:hover .gb-ghost{opacity:.4}
.gb-ghost.gb-b{fill:#111}.gb-ghost.gb-w{fill:#fff}
.gb-cand{cursor:pointer}.gb-cand circle{opacity:.9}.gb-cand circle.best{stroke:#fff;stroke-width:2}
.gb-wr,.gb-sc{fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.5);stroke-width:2.2px}
.gb-wr{font:700 11px system-ui,sans-serif}.gb-sc{font:600 9px system-ui,sans-serif}
.gb-pvstone{opacity:.84;pointer-events:none}
@media (prefers-reduced-motion:no-preference){.gb-ghost{transition:opacity .08s}}

/* ── 控制台 / 设置 / 引擎（实施书 v1.1） ── */
body[data-ds-dark-theme] .gw{--gw-bg:#12161d;--gw-panel:#1a2029;--gw-ink:#e6eaf0;--gw-muted:#93a0b0;--gw-line:#2b3440;--gw-accent:#8fa8e8;--gw-accent-ink:#0f1522}
.gw-right{display:flex;flex-direction:column;min-height:0}
.gw-console{display:flex;flex-direction:column;gap:10px;min-height:0;overflow:auto;overscroll-behavior:contain}
.gw-console-collapsed{grid-template-columns:1fr}
.gw-console-collapsed .gw-console{display:none}
.gw-topbar{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;
 background:color-mix(in srgb,var(--gw-bg) 92%,transparent);padding:8px 10px;border:1px solid var(--gw-line);border-radius:10px;margin-bottom:10px}
.gw-topbar-summary{color:var(--gw-muted);font-size:12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gw-topbar-spacer{flex:1}
.gw-check{display:inline-flex;align-items:center;gap:4px;color:var(--gw-muted);font-size:12px;cursor:pointer}
.gw-icon{border:0;background:transparent;color:var(--gw-muted);font:inherit;font-size:16px;line-height:1;padding:4px 6px;border-radius:6px;cursor:pointer}
.gw-icon:hover{background:color-mix(in srgb,var(--gw-ink) 8%,transparent);color:var(--gw-ink)}
.gw-dot{width:9px;height:9px;border-radius:50%;display:inline-block;flex:none;background:#9aa4b2;box-shadow:0 0 0 2px color-mix(in srgb,#9aa4b2 25%,transparent)}
.gw-dot[data-tone=gray]{background:#9aa4b2;box-shadow:0 0 0 2px color-mix(in srgb,#9aa4b2 25%,transparent)}
.gw-dot[data-tone=blue]{background:#3b82f6;box-shadow:0 0 0 2px color-mix(in srgb,#3b82f6 25%,transparent)}
.gw-dot[data-tone=green]{background:#22a06b;box-shadow:0 0 0 2px color-mix(in srgb,#22a06b 25%,transparent)}
.gw-dot[data-tone=red]{background:#dc3b30;box-shadow:0 0 0 2px color-mix(in srgb,#dc3b30 25%,transparent)}
.gw-dot[data-tone=amber]{background:#d4a017;box-shadow:0 0 0 2px color-mix(in srgb,#d4a017 25%,transparent)}
.gw-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.gw-card-title{font-weight:700;font-size:13px}
.gw-form-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}
.gw-field-label{font-size:12px;color:var(--gw-muted);min-width:32px}
.gw-field-hint{font-size:11px;color:var(--gw-muted)}
.gw-stepper{display:inline-flex;align-items:center;border:1px solid var(--gw-line);border-radius:8px;overflow:hidden;background:var(--gw-panel)}
.gw-step{border:0;background:transparent;color:var(--gw-ink);font:inherit;font-size:15px;width:30px;height:30px;cursor:pointer}
.gw-step:hover:not(:disabled){background:color-mix(in srgb,var(--gw-accent) 14%,transparent)}
.gw-input{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:6px;padding:4px 6px;font:inherit;min-width:0}
.gw-stepper .gw-input{width:70px;text-align:center;border:0;border-left:1px solid var(--gw-line);border-right:1px solid var(--gw-line);border-radius:0}
.gw-select{max-width:100%;padding:5px 6px}
.gw-input[aria-invalid=true]{outline:2px solid var(--gw-bad);outline-offset:-1px}
.gw-presets{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}
.gw-pill{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:999px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer}
.gw-pill[aria-pressed=true]{border-color:var(--gw-accent);color:var(--gw-accent);font-weight:600}
.gw-current,.gw-source{font-size:12px;margin-top:2px}
.gw-source{color:var(--gw-warn)}
.gw-dirty{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;margin-top:8px;padding:7px 9px;border-radius:8px;
 border:1px solid color-mix(in srgb,var(--gw-warn) 55%,var(--gw-line));background:color-mix(in srgb,var(--gw-warn) 12%,transparent);font-size:12px}
.gw-dirty-actions{display:inline-flex;gap:6px;flex-wrap:wrap}
.gw-primary{border-color:var(--gw-accent);color:var(--gw-accent);font-weight:600}
.gw-form-error{margin-top:6px;padding:6px 8px;border-radius:6px;font-size:12px;color:var(--gw-bad);
 background:color-mix(in srgb,var(--gw-bad) 10%,transparent);border:1px solid color-mix(in srgb,var(--gw-bad) 45%,var(--gw-line))}
.gw-engine-state{font-size:13px}
.gw-engine-summary{font-size:12px;color:var(--gw-muted);margin:4px 0 8px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gw-engine-actions{display:flex;flex-wrap:wrap;gap:6px}
.gw-engine-auto{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
.gw-logs{margin-top:8px;border-top:1px dashed var(--gw-line);padding-top:6px;font-size:12px}
.gw-logs summary{cursor:pointer;color:var(--gw-muted)}
.gw-log-list{list-style:none;margin:6px 0 0;padding:0;max-height:12em;overflow:auto;display:flex;flex-direction:column;gap:3px}
.gw-log{display:flex;gap:8px;line-height:1.4}
.gw-log-time{color:var(--gw-muted);font-variant-numeric:tabular-nums;flex:none}
.gw-log-text{word-break:break-word}
.gw-log-warn .gw-log-text{color:var(--gw-warn)}
.gw-log-error .gw-log-text{color:var(--gw-bad)}
.gw-log-empty{color:var(--gw-muted)}
.gw-badge{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--gw-line);color:var(--gw-muted);white-space:nowrap}
.gw-badge[data-tone=done]{border-color:color-mix(in srgb,#22a06b 60%,var(--gw-line));color:#22a06b}
.gw-badge[data-tone=busy]{border-color:color-mix(in srgb,var(--gw-accent) 60%,var(--gw-line));color:var(--gw-accent)}
.gw-badge[data-tone=stale]{border-color:color-mix(in srgb,var(--gw-warn) 60%,var(--gw-line));color:var(--gw-warn)}
.gw-live-empty{font-size:12px;color:var(--gw-muted);padding:2px 0 6px}
.gw-stale-hint{font-size:11px;color:var(--gw-warn);margin-top:4px}
.gw-cand-title{font-size:12px;color:var(--gw-muted);margin:8px 0 2px}
.gw-cand-head,.gw-cand{display:grid;grid-template-columns:3.2em 4em 3.8em 3.6em 1fr;gap:6px;align-items:center;width:100%;text-align:left}
.gw-cand-head{font-size:11px;color:var(--gw-muted);padding:2px 6px}
.gw-cand-head span:not(:first-child){text-align:right}
.gw-cand{grid-template-columns:3.2em 4em 3.8em 3.6em 1fr;border:1px solid transparent;background:transparent;color:var(--gw-ink);font:inherit;font-size:12px;padding:4px 6px;border-radius:6px;cursor:pointer}
.gw-cand span:not(.gw-cand-move){text-align:right;font-variant-numeric:tabular-nums}
.gw-cand:hover,.gw-cand.is-focus{background:color-mix(in srgb,var(--gw-accent) 12%,transparent);border-color:color-mix(in srgb,var(--gw-accent) 45%,var(--gw-line))}
.gw-cand-move{font-weight:700}
.gw-cands{display:flex;flex-direction:column;gap:2px;margin-top:2px}
.gw-adv{margin-top:8px;border-top:1px dashed var(--gw-line);padding-top:6px;font-size:12px}
.gw-adv summary{cursor:pointer;color:var(--gw-muted)}
.gw-adv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px 10px;margin-top:6px}
.gw-adv-grid label{display:flex;flex-direction:column;gap:2px;color:var(--gw-muted)}
.gw-adv-grid .gw-input,.gw-adv-grid input[type=number]{border:1px solid var(--gw-line);background:var(--gw-panel);color:var(--gw-ink);border-radius:6px;padding:3px 5px;font:inherit}
.gw-muted-hint{margin-top:6px;font-size:12px;color:var(--gw-muted)}
@media (max-width:760px){
  .gw{padding:8px;gap:8px}
  .gw-topbar{position:sticky;top:0;padding:6px 8px;margin-bottom:8px}
  .gw-console{max-height:none}
  .gw-cand-head,.gw-cand{grid-template-columns:3.2em 1fr 1fr}
  .gw-cand-head span:nth-child(4),.gw-cand .gw-cand-delta{display:none}
  .gw-cand-head span:nth-child(5),.gw-cand .gw-cand-visits{display:none}
}
`;

export function injectStyles(doc: Document = document): void {
  if (doc.querySelector('style[data-gw]')) return;
  const el = doc.createElement('style');
  el.setAttribute('data-gw', '');
  el.textContent = STYLES;
  doc.head.appendChild(el);
}
