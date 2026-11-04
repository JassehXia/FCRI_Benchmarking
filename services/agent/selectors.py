"""Brand-independent, read-only DOM inspection for native/custom selectors."""
import json

SELECTORS_JS = r'''() => {
 const visible = e => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
 const text = e => (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100);
 const found = [...document.querySelectorAll('select,[role="combobox"],[aria-haspopup],[aria-expanded],[aria-label]')]
   .filter(e => visible(e) && (e.matches('select,[role="combobox"],[aria-haspopup],[aria-expanded]') || /select|trim|grade|drive|configuration/i.test(e.getAttribute('aria-label') || '')));
 // Styled selects pair a hidden native SELECT with a custom trigger of the same label; list the SELECT only.
 const nativeLabels = new Set(found.filter(e => e.tagName === 'SELECT').map(e => e.getAttribute('aria-label')).filter(Boolean));
 const controls = found.filter(e => e.tagName === 'SELECT' || !nativeLabels.has(e.getAttribute('aria-label')))
   .slice(0, 30).map(e => ({tag: e.tagName, role: e.getAttribute('role'), label: e.getAttribute('aria-label') || text(e),
     id: e.id, expanded: e.getAttribute('aria-expanded'), native: e.tagName === 'SELECT', disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true',
     in_dialog: !!e.closest('[role="dialog"],[aria-modal="true"]'),
     options: e.tagName === 'SELECT' ? [...e.options].map(o => ({text:text(o), value:o.value, disabled:o.disabled})).filter(o => /\w/.test(o.text)) : []}));
 const options = [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] li,[role="dialog"] li')]
   .filter(visible).slice(0, 40).map(e => ({text:text(e), role:e.getAttribute('role'), id:e.id}));
 return {controls, options};
}'''

async def inspect_selectors(page):
    result = await page.evaluate(SELECTORS_JS)
    return json.loads(result) if isinstance(result, str) else result


def selectors_summary(found):
    """inspect_selectors' result as short lines plus the call to make next (models misread the raw JSON)."""
    lines = []
    for control in found.get('controls') or []:
        options = [o['text'] for o in control.get('options') or [] if not o.get('disabled')]
        notes = ['in dialog'] if control.get('in_dialog') else []
        if control.get('disabled'):
            notes.append('disabled until an earlier dropdown is chosen')
        elif options:
            notes.append(f'options: {", ".join(options[:20])}')
        lines.append(f'- {control["label"]!r}' + (f' ({"; ".join(notes)})' if notes else ''))
    visible = list(dict.fromkeys(o['text'] for o in found.get('options') or [] if o.get('text')))
    if not lines and not visible:
        return 'No dropdowns found on this page. Look at the screenshot for buttons or tabs that change the trims shown.'
    reply = 'Dropdowns on the page:\n' + '\n'.join(lines) if lines else 'No labelled dropdowns.'
    if visible:
        reply += f'\nOpen list options: {", ".join(visible[:30])}.'
    return reply + "\nTo see a dropdown's options call interact_selector(label=...); to choose, interact_selector(label=..., option=...)."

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
   if (!args.option) return {native:true, options:[...control.options].filter(o => !o.disabled).map(o => clean(o.textContent)).filter(t => /\w/.test(t)),
     locked:[...(control.closest('[role="dialog"],[aria-modal="true"]') || document).querySelectorAll('select')]
       .filter(e => e !== control && e.disabled).map(e => e.getAttribute('aria-label') || e.name || e.id).filter(Boolean)};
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
   // Custom lists render just after the click: read the visible options (and still-locked selectors) a moment later.
   const scope = control.closest('[role="dialog"],[aria-modal="true"]') || document;
   return new Promise(done => setTimeout(() => done({opened:true, native:false,
     options:[...new Set([...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] li,[role="dialog"] li')]
       .filter(e => visible(e) && e.getAttribute('aria-disabled') !== 'true').map(e => clean(e.innerText || e.textContent)).filter(t => /\w/.test(t) && t.length < 80))].slice(0, 40),
     locked:[...scope.querySelectorAll('select,[role="combobox"],[aria-haspopup]')]
       .filter(e => e !== control && visible(e) && (e.disabled || e.getAttribute('aria-disabled') === 'true')).map(label).filter(Boolean)}), 400));
 }
 const options = [...document.querySelectorAll('[role="option"],[role="menuitem"],[role="listbox"] li,[role="dialog"] li')]
   .filter(e => visible(e) && clean(e.innerText || e.textContent) === args.option && e.getAttribute('aria-disabled') !== 'true');
 if (options.length !== 1) return {error:'Custom option not uniquely identified. Use the browser click action on its visible index.'};
 options[0].click();
 return {selected:args.option, native:false};
}'''

def selector_reply(label, result):
    """interact_selector's result as one instruction the agent can act on: what is open, the exact next call, and
    what unlocks after it. Models stalled on the raw JSON, re-opening the control instead of choosing an option."""
    if result.get('error'):
        return result['error']
    locked = [l for l in result.get('locked') or [] if l != label]
    after = f' {", ".join(repr(l) for l in locked)} unlock{"s" if len(locked) == 1 else ""} after that.' if locked else ''
    if result.get('selected'):
        return (f'Selected {result["selected"]!r} in {label!r}.{after} If a dialog is open, confirm it (Submit/Apply/Done); '
                f'then capture_page once the comparison shows the new trim.')
    options = result.get('options') or []
    if not options:
        return (f'{label!r} is open but its options could not be read. Look at the screenshot and click the option you need, '
                f'or call inspect_selectors.')
    return (f'{label!r} is open. Options: {", ".join(options)}. To choose one, call interact_selector(label={label!r}, '
            f'option=<one of these, exactly>).{after}')


async def interact_selector(page, label, option='', position=0):
    script = INTERACT_JS.replace('__ARGS__', json.dumps({'label': label, 'option': option, 'position': position}))
    result = await page.evaluate(script)
    return json.loads(result) if isinstance(result, str) else result
