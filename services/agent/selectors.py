"""Brand-independent, read-only DOM inspection for native/custom selectors."""
import json

SELECTORS_JS = r'''() => {
 const visible = e => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
 const text = e => (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 300);
 const found = [...document.querySelectorAll('select,[role="combobox"],[aria-haspopup],[aria-expanded],[aria-label]')]
   .filter(e => visible(e) && (e.matches('select,[role="combobox"],[aria-haspopup],[aria-expanded]') || /select|trim|grade|drive|configuration/i.test(e.getAttribute('aria-label') || '')));
 // Styled selects pair a hidden native SELECT with a custom trigger of the same label; list the SELECT only.
 const nativeLabels = new Set(found.filter(e => e.tagName === 'SELECT').map(e => e.getAttribute('aria-label')).filter(Boolean));
 const controls = found.filter(e => e.tagName === 'SELECT' || !nativeLabels.has(e.getAttribute('aria-label')))
   .slice(0, 60).map(e => ({tag: e.tagName, role: e.getAttribute('role'), label: e.getAttribute('aria-label') || text(e),
     id: e.id, expanded: e.getAttribute('aria-expanded'), native: e.tagName === 'SELECT', disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true',
     in_dialog: !!e.closest('[role="dialog"],[aria-modal="true"]'),
     options: e.tagName === 'SELECT' ? [...e.options].map(o => ({text:text(o), value:o.value, disabled:o.disabled})).filter(o => /\w/.test(o.text)) : []}));
 const options = [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] li,[role="dialog"] li')]
   .filter(visible).slice(0, 100).map(e => ({text:text(e), role:e.getAttribute('role'), id:e.id}));
 return {controls, options, guidance:'Native SELECT: dropdown actions. Custom control: click trigger, inspect, then click visible option; never use native dropdown actions on a DIV.'};
}'''

async def inspect_selectors(page):
    result = await page.evaluate(SELECTORS_JS)
    return json.loads(result) if isinstance(result, str) else result

# Only selector controls/options are eligible; never submit forms or click links.
INTERACT_JS = r'''() => {
 const args = __ARGS__;
 const visible = e => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
 const clean = s => (s || '').trim().replace(/\s+/g, ' ');
 const label = e => e.getAttribute('aria-label') || e.id || clean(e.innerText);
 let controls = [...document.querySelectorAll('select,[role="combobox"],[aria-haspopup],[aria-expanded],[aria-label]')]
   .filter(e => visible(e) && label(e) === args.label && (e.tagName === 'SELECT' || e.matches('[role="combobox"],[aria-haspopup],[aria-expanded]') || /select|trim|grade|drive|configuration/i.test(label(e))));
 // An open dialog is where the user is choosing; a styled select's hidden native SELECT is the real control.
 const narrow = keep => { const kept = controls.filter(keep); if (kept.length) controls = kept; };
 if (controls.length > 1) narrow(e => e.closest('[role="dialog"],[aria-modal="true"]'));
 if (controls.length > 1) narrow(e => e.tagName === 'SELECT');
 if (controls.length > 1 && args.position) controls = controls.slice(args.position - 1, args.position);
 if (controls.length !== 1) return {error:`Selector not uniquely identified (${controls.length} matches). Pass position (1 = first on the page) or use a unique label.`};
 const control = controls[0];
 if (control.disabled || control.getAttribute('aria-disabled') === 'true')
   return {error:'This selector is disabled until an earlier selector is chosen (for example configuration or grade before trim). Choose that first.'};
 if (control.tagName === 'SELECT') {
   if (!args.option) return {native:true, options:[...control.options].filter(o => !o.disabled).map(o => clean(o.textContent)).filter(t => /\w/.test(t))};
   const options = [...control.options].filter(o => !o.disabled && clean(o.textContent) === args.option);
   if (options.length !== 1) return {error:'Option not unique or unavailable.'};
   control.value = options[0].value;
   options[0].selected = true;
   control.dispatchEvent(new Event('input', {bubbles:true}));
   control.dispatchEvent(new Event('change', {bubbles:true}));
   if (window.jQuery) window.jQuery(control).trigger('change');  // styled selects often listen through jQuery
   return {selected:args.option, native:true};
 }
 if (!args.option) {
   if (control.getAttribute('aria-expanded') !== 'true') control.click();
   return {opened:true, native:false, next:'Inspect visible options, then select an exact option label.'};
 }
 const options = [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] li,[role="dialog"] li')]
   .filter(e => visible(e) && clean(e.innerText || e.textContent) === args.option && e.getAttribute('aria-disabled') !== 'true');
 if (options.length !== 1) return {error:'Custom option not uniquely identified. Use the browser click action on its visible index.'};
 options[0].click();
 return {selected:args.option, native:false};
}'''

async def interact_selector(page, label, option='', position=0):
    script = INTERACT_JS.replace('__ARGS__', json.dumps({'label': label, 'option': option, 'position': position}))
    result = await page.evaluate(script)
    return json.loads(result) if isinstance(result, str) else result
