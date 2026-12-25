/** Assumes the specific scoped export dialog was explicitly opened. */
export async function chooseVisualFormat(dialog,format){
 await dialog.waitFor()
 if(format==='print')await dialog.getByRole('button',{name:'Print',exact:true}).click()
 else{await dialog.getByRole('combobox',{name:'Export format'}).selectOption(format);await dialog.getByRole('button',{name:'Save export',exact:true}).click()}
}
