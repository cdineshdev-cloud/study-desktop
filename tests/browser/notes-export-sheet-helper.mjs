export async function chooseNotesExport(page,win,scope,format){
 if(scope==='note'){
  if(!['pdf','png','html'].includes(format))throw Error('Expected a direct download format.')
  const direct=win.getByRole('button',{name:'Save as '+format.toUpperCase(),exact:true})
  await direct.click();return
 }
 const back=win.getByRole('button',{name:'All notes',exact:true});if(await back.count())await back.click()
 await win.getByRole('button',{name:'Export',exact:true}).click()
 const sheet=page.getByRole('dialog',{name:'Export Notes',exact:true});await sheet.waitFor()
 if(!['pdf','png','html'].includes(format))throw Error('Expected a direct download format.')
 await sheet.getByRole('combobox',{name:'Export format'}).selectOption(format);if(format!=='html')await sheet.getByRole('combobox',{name:'Export scope'}).selectOption(scope);await sheet.getByRole('button',{name:'Save export',exact:true}).click()
}
