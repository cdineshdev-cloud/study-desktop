/** Assumes the specific scoped export dialog was explicitly opened. */
export async function chooseVisualFormat(dialog,format){
 await dialog.waitFor()
 if(!['pdf','png','html'].includes(format))throw Error('Expected a direct download format.')
 await dialog.getByRole('combobox',{name:'Export format'}).selectOption(format);await dialog.getByRole('button',{name:'Save export',exact:true}).click()
}
