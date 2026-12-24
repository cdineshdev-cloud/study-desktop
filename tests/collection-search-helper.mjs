// Deliberately open a real icon-only collection search before using the
// original accessible searchbox. Never alter a query through a hidden input.
export async function collectionSearch(scope,label){
 const input=scope.getByRole('searchbox',{name:label,exact:true})
 if(!await input.isVisible())await scope.getByRole('button',{name:'Open '+label.toLowerCase(),exact:true}).click()
 await input.waitFor({state:'visible'});return input
}
export async function collectionSearchDOM(scope,label,until){
 const selector='input[aria-label='+JSON.stringify(label)+']'
 if(!scope.querySelector(selector)){
  const open=await until(()=>scope.querySelector('button[aria-label='+JSON.stringify('Open '+label.toLowerCase())+']'),'open '+label)
  open.click()
 }
 return until(()=>scope.querySelector(selector),label)
}
