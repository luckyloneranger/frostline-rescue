// OWNER: level-editor-ui (P2 stage B, P2-1). Editor styles. Sizes follow the player's text size
// (--fr-ts), high contrast (.fr-high-contrast) and reduced motion (.fr-reduced-motion) on the game
// root. Every control is at least 44px tall; focus rings match the rest of the app.
export const EDITOR_CSS = `
.fr-ed{position:absolute;inset:0;z-index:36;display:flex;flex-direction:column;background:#dfe9f2;color:#1D3142;font-family:Nunito,system-ui,sans-serif;font-size:calc(14px*var(--fr-ts,1));box-sizing:border-box}
.fr-ed[hidden]{display:none}
.fr-ed *{box-sizing:border-box}
.fr-ed-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:6px 8px;background:#1D3142;color:#fff}
.fr-ed-title{margin:0;font-size:calc(18px*var(--fr-ts,1));flex:1 1 auto;min-width:8em}
.fr-ed-tools{display:flex;flex-wrap:wrap;gap:6px;width:100%}
.fr-ed-btn{min-height:44px;min-width:44px;border:0;border-radius:10px;padding:6px 12px;font:800 calc(14px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#FFB347;color:#1D3142;cursor:pointer}
.fr-ed-btn.secondary{background:#E8EEF5}
.fr-ed-btn.primary{background:#7fd69a}
.fr-ed-btn.blocked{background:#E8EEF5;color:#59636d;background-image:repeating-linear-gradient(135deg,transparent 0 6px,rgba(29,49,66,.14) 6px 9px)}
.fr-ed-btn.danger{background:#f4b6b0}
.fr-ed-btn.icon{padding:6px 0;font-size:calc(20px*var(--fr-ts,1))}
.fr-ed-btn[disabled]{opacity:.45;cursor:not-allowed}
.fr-ed-main{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.fr-ed-view{position:relative;flex:1 1 40%;min-height:180px;background:#9fb4c8;overflow:hidden}
.fr-ed-canvas{display:block;touch-action:none;cursor:crosshair;user-select:none;-webkit-user-select:none}
.fr-ed-status{position:absolute;left:0;right:0;bottom:0;padding:4px 8px;background:rgba(29,49,66,.85);color:#fff;font-weight:700;min-height:1.6em;pointer-events:none}
.fr-ed-side{flex:0 0 auto;max-height:50%;display:flex;flex-direction:column;min-height:0;background:#eef3f8}
.fr-ed-tabs{display:flex;gap:2px;overflow-x:auto;flex:0 0 auto;background:#c9d8e6;padding:2px 2px 0}
.fr-ed-tab{flex:0 0 auto;min-height:44px;min-width:44px;border:0;border-radius:10px 10px 0 0;padding:6px 12px;font:800 calc(14px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#c9d8e6;color:#1D3142;cursor:pointer}
.fr-ed-tab[aria-selected=true]{background:#eef3f8;box-shadow:inset 0 -3px 0 #FFB347}
.fr-ed-tab[aria-selected=true]::before{content:"\\25B8 "}
.fr-ed-panel{flex:1 1 auto;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:8px;-webkit-overflow-scrolling:touch}
.fr-ed-h{margin:4px 0 0;font-size:calc(15px*var(--fr-ts,1))}
.fr-ed-note{margin:0;font-weight:600;line-height:1.35}
.fr-ed-strong{font-weight:800}
.fr-ed-ok::before{content:"\\2713 "}
.fr-ed-error{color:#8a1020;font-weight:800}
.fr-ed-error::before{content:"\\26A0\\FE0E "}
.fr-ed-palette{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px}
.fr-ed-tool{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:44px;padding:6px 10px;border:2px solid transparent;border-radius:10px;background:#fff;color:#1D3142;font:800 calc(13px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;cursor:pointer;text-align:left}
.fr-ed-tool kbd{font:700 11px ui-monospace,monospace;background:#E8EEF5;border-radius:4px;padding:1px 5px}
.fr-ed-tool[aria-pressed=true]{border-color:#1D3142;background:#FFD27A}
.fr-ed-tool[aria-pressed=true]::before{content:"\\2713";font-weight:900}
.fr-ed-opts,.fr-ed-inspector{display:flex;flex-direction:column;gap:6px}
.fr-ed-inspector{border-top:2px solid rgba(29,49,66,.25);padding-top:4px}
.fr-ed-row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}
.fr-ed-fieldrow{display:flex;flex-direction:column;gap:2px;flex:1 1 130px}
.fr-ed-field{font-weight:800}
.fr-ed-input{min-height:44px;border:2px solid #7d93a8;border-radius:8px;padding:4px 8px;font:700 calc(15px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#fff;color:#1D3142;width:100%}
.fr-ed-checkrow{display:flex;align-items:center;gap:8px;min-height:44px}
.fr-ed-check{width:24px;height:24px;flex:none}
.fr-ed-group{border:2px solid rgba(29,49,66,.25);border-radius:10px;margin:0;padding:6px 8px;display:flex;flex-direction:column;gap:4px}
.fr-ed-group legend{font-weight:800;padding:0 4px}
.fr-ed-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.fr-ed-item{background:#fff;border-radius:10px;padding:6px 8px;display:flex;flex-direction:column;gap:4px}
.fr-ed-issue{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;min-height:44px;border:0;background:transparent;text-align:left;font:inherit;color:inherit;cursor:pointer;padding:4px}
.fr-ed-issue-msg{font-weight:800}
.fr-ed-issue-msg::before{content:"\\26A0\\FE0E ";}
.fr-ed-issue-detail{font-size:.85em;color:#4a5d70}
.fr-ed-issue-jump{font-size:.85em;font-weight:800;text-decoration:underline}
.fr-ed-draft-name{font-weight:800;overflow-wrap:anywhere}
.fr-ed-help li{background:#fff;border-radius:8px;padding:6px 8px;font-weight:600}
.fr-a11y-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.fr-ed :is(button,input,select,[tabindex]):focus-visible{outline:3px solid #FFD27A!important;outline-offset:2px!important;box-shadow:0 0 0 6px #1D3142!important}
.fr-ed-canvas:focus-visible{outline-offset:-6px!important}
.fr-high-contrast .fr-ed{background:#000;color:#fff}
.fr-high-contrast .fr-ed-side,.fr-high-contrast .fr-ed-tabs{background:#000}
.fr-high-contrast .fr-ed-tab,.fr-high-contrast .fr-ed-btn,.fr-high-contrast .fr-ed-tool,.fr-high-contrast .fr-ed-input,.fr-high-contrast .fr-ed-item{background:#000;color:#fff;border:2px solid #fff}
.fr-high-contrast .fr-ed-tool[aria-pressed=true],.fr-high-contrast .fr-ed-tab[aria-selected=true]{background:#fff;color:#000}
.fr-high-contrast .fr-ed-issue-detail,.fr-high-contrast .fr-ed-error{color:#ff0}
.fr-reduced-motion .fr-ed *{animation:none!important;transition:none!important}
@media (min-width:820px) and (orientation:landscape){
.fr-ed-main{flex-direction:row}
.fr-ed-view{flex:1 1 auto}
.fr-ed-side{flex:0 0 380px;max-height:none}
}
@media (max-height:520px){.fr-ed-side{max-height:60%}.fr-ed-bar{padding:2px 6px}}
`;
