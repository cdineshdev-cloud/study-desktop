// The desktop is clean. Exercise the actual accessible
// background context menu, not a removed/invisible button.
export async function openDesktopActions(page){
 const root=page.locator('#desktop .finder-desktop[role="region"]')
 await root.waitFor({state:'visible'});await root.focus();await root.press('Shift+F10')
 await page.getByRole('menu',{name:'File actions',exact:true}).waitFor({state:'visible'})
}
export function openDesktopActionsDOM(){
 const root=document.querySelector('#desktop .finder-desktop[role="region"]')
 if(!root)throw Error('Desktop workspace unavailable')
 root.focus();root.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))
}

export function openDesktopSpotlightDOM(){
 const root=document.querySelector('#desktop .finder-desktop[role="region"]')
 if(!root)throw Error('Desktop workspace unavailable')
 root.focus();root.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}))
}
