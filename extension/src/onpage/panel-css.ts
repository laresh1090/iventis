/**
 * Styles of the on-page panel, inside its shadow root (so they only apply to
 * the panel). A white card with Iventis's colours: forest-green text, gold
 * mark and main button, brand green for "done", amber for "check this".
 * Never blue: links are forest-green and underlined, so nothing here looks
 * like the platform's own links.
 * System fonts here: the panel lives on the platform's page, where the
 * extension's bundled fonts aren't loaded.
 */
export const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { font: 14px/1.45 Roboto, "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif; color: #12302F; }
.card { width: 320px; max-height: min(70vh, 560px); overflow: auto; background: #fff; border-radius: 18px;
  box-shadow: 0 24px 50px -20px rgba(6,32,31,.35), 0 0 0 1px rgba(12,49,48,.1); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 10px 14px;
  border-bottom: 1px solid #E2E9E7; position: sticky; top: 0; background: #fff; }
.brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mark { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; background: #E8B04B; color: #06201F; flex: none; }
.mark svg { transform: rotate(-12deg); }
.word { font: 700 17px/1 "K2D", Roboto, system-ui, sans-serif; letter-spacing: -.01em; color: #0C3130; }
.chip { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px; background: #F5F1E8; color: #2F4A50;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.iconBtn { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: #5D7275; }
.iconBtn:hover, .iconBtn:focus-visible { background: #F5F1E8; color: #0C3130; }
.body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
p { margin: 0; }
.lead { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.row { display: flex; align-items: center; gap: 8px; }
.muted { color: #5D7275; }
.small { font-size: 12px; color: #5D7275; }
.warnText { color: #8A5F0D; }
.ok { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 999px; background: #2FB683; color: #06201F; flex: none; }
.icon { display: inline-grid; place-items: center; flex: none; }
.check { background: #FBF0D9; border: 1px solid rgba(232,176,75,.55); border-radius: 12px; padding: 10px 12px; }
.check .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #8A5F0D; margin-bottom: 6px; }
.check ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.check li { display: flex; flex-direction: column; }
.linkish { all: unset; cursor: pointer; font-weight: 600; color: #0C3130; text-decoration: underline; text-decoration-color: rgba(12,49,48,.35); text-underline-offset: 2px; }
.linkish:hover, .linkish:focus-visible { text-decoration-color: #E8B04B; }
.why { font-size: 12px; color: #5D7275; }
.notice { display: flex; gap: 10px; padding: 10px 12px; border-radius: 12px; }
.notice b { display: block; margin-bottom: 2px; }
.notice p { font-size: 13px; color: #2F4A50; }
.notice.warn { background: #FBF0D9; border: 1px solid rgba(232,176,75,.55); color: #8A5F0D; }
.notice.good { background: #EBF8F2; border: 1px solid rgba(47,182,131,.45); color: #086244; }
.notice .icon { margin-top: 2px; }
.actions { display: flex; gap: 8px; }
.btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 14px;
  border-radius: 10px; font-weight: 600; font-size: 13px; background: #fff; color: #0C3130; box-shadow: inset 0 0 0 1px #E2E9E7; }
.btn:hover, .btn:focus-visible { background: #F5F1E8; }
.btn.primary { background: #E8B04B; color: #06201F; box-shadow: none; }
.btn.primary:hover, .btn.primary:focus-visible { background: #F0C977; }
.btn.ghost { background: transparent; color: #5D7275; box-shadow: none; }
.btn.ghost:hover, .btn.ghost:focus-visible { background: #F5F1E8; color: #0C3130; }
.foot { font-size: 12px; color: #5D7275; border-top: 1px solid #E2E9E7; padding-top: 10px; }
.pill { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px 8px 8px; border-radius: 999px;
  background: #fff; color: #0C3130; font-weight: 600; font-size: 13px; box-shadow: 0 12px 30px -12px rgba(6,32,31,.35), 0 0 0 1px rgba(12,49,48,.1); }
.pill .mark { width: 22px; height: 22px; }
.spinner { width: 16px; height: 16px; border-radius: 999px; border: 2px solid #E2E9E7; border-top-color: #E8B04B; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;
