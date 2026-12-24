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

// The context root keeps New Folder distinct and now groups authored file
// types. The dedicated Finder + still opens all creation choices directly.
const compactFileNames=new Map([['New Terms File (.terms)','Terms .terms'],['New Notes File (.notes)','Notes .notes'],['New Concept File (.concept)','Concept .concept'],['New Flowchart File (.flowchart)','Flowchart .flowchart'],['New Sticky File (.sticky)','Sticky .sticky']])
export async function openNewFilesDOM(label,until){
 if(!compactFileNames.has(label))return label
 const compact=compactFileNames.get(label)
 const entry=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label||el.textContent===compact||el.textContent==='New File'),label+' creation route')
 if(entry.textContent==='New File'){entry.click();await until(()=>document.querySelector('[role=menu][aria-label="New File"]'),'New File submenu');return compact}
 return entry.textContent
}
export async function openNewFiles(page,label){
 if(!compactFileNames.has(label))return label
 const compact=compactFileNames.get(label),target=page.getByRole('menuitem',{name:label,exact:true}),child=page.getByRole('menuitem',{name:compact,exact:true}),launcher=page.getByRole('menuitem',{name:'New File',exact:true})
 await target.or(child).or(launcher).first().waitFor({state:'visible'})
 if(await child.isVisible())return compact
 if(await launcher.isVisible()){await launcher.click();await page.getByRole('menu',{name:'New File',exact:true}).waitFor({state:'visible'});return compact}
 return label
}

// The user requested one Settings launcher, not scattered direct system actions.
// Exercise its real tile in the ordinary managed window.
export async function openSettingsTileDOM(label,until){
 const launcher=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent==='Settings'),'Settings menu launcher')
 launcher.click()
 const settings=await until(()=>document.querySelector('.window[data-system-window="Settings"]:not([hidden])'),'Settings window')
 const tile=await until(()=>[...settings.querySelectorAll('button')].find(el=>el.textContent.trim()===label&&!el.disabled),label+' Settings tile')
 tile.click()
 return settings
}
export async function closeSettingsWindowDOM(until){
 const settings=document.querySelector('.window[data-system-window="Settings"]')
 if(!settings)return
 const close=await until(()=>[...settings.querySelectorAll('button[aria-label="Close window"]')].find(el=>!el.disabled),'Settings close')
 close.click()
 await until(()=>!settings.isConnected,'Settings closed')
}
export async function openSettingsTile(page,label){
 await page.getByRole('menuitem',{name:'Settings',exact:true}).click()
 const settings=page.locator('.window[data-system-window="Settings"]:not([hidden])')
 await settings.waitFor({state:'visible'})
 await settings.getByRole('button',{name:label,exact:true}).click()
 return settings
}
export async function closeSettingsWindow(page){
 const settings=page.locator('.window[data-system-window="Settings"]')
 if(!await settings.count())return
 await settings.locator('button[aria-label="Close window"]:visible').click()
 await settings.waitFor({state:'detached'})
}
