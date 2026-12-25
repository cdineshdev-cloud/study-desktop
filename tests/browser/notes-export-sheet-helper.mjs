export async function chooseNotesExport(page,win,scope,format){
 await win.getByRole('button',{name:'Export',exact:true}).click()
 const sheet=page.getByRole('dialog',{name:'Export Notes',exact:true});await sheet.waitFor()
 await sheet.getByRole('combobox',{name:'Export scope'}).selectOption(scope)
 if(format==='print')await sheet.getByRole('button',{name:'Print',exact:true}).click()
 else{await sheet.getByRole('combobox',{name:'Export format'}).selectOption(format);await sheet.getByRole('button',{name:'Save export',exact:true}).click()}
}
