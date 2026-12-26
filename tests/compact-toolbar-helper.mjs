import assert from 'node:assert/strict'
/** An exact allowlist for the deliberately smaller editor toolbar. This is
 * separate from the underlying rich HTML schema and the explicit image action. */
export function assertCompactToolbar(scope,{linked=false,images:showImage=true,tables=false}={}){
 const toolbar=scope.querySelector('.basic-editor-tools[role="toolbar"]')
 assert.ok(toolbar,'compact toolbar is present')
 const labels=[...toolbar.querySelectorAll('button')].map(x=>x.getAttribute('aria-label'))
 assert.deepEqual(labels.filter(x=>!['Clear text color','Clear highlight'].includes(x)),['Bold','Italic','Underline','Strikethrough','Text color palette','Highlight color palette','Quote','Checklist','Bullets','Numbered list',...(tables?['Table']:[])])
 for(const [clear,palette] of [['Clear text color','Text color palette'],['Clear highlight','Highlight color palette']])if(labels.includes(clear)){assert.equal(labels.filter(x=>x===clear).length,1);assert.equal(labels.indexOf(clear),labels.indexOf(palette)+1)}
 assert.deepEqual([...toolbar.querySelectorAll('input')].map(x=>[x.type,x.getAttribute('aria-label')]),[['color','Text color'],['color','Highlight color']])
 const selects=[...toolbar.querySelectorAll('select')];assert.equal(selects.length,1);assert.equal(selects[0].getAttribute('aria-label'),'Heading')
 assert.deepEqual([...selects[0].options].map(x=>x.value),['p','1','2','3','4','5','6'])
 assert.equal(toolbar.querySelectorAll('button[aria-label="Table"]').length,tables?1:0)
 if(!tables)assert.equal(scope.querySelector('[aria-label="Table actions"]'),null)
 const images=[...scope.querySelectorAll('button[aria-label="Insert image"]')]
 if(linked||!showImage)assert.equal(images.length,0,'Text-only formatting does not expose an image picker')
 else {assert.equal(images.length,1,'allowed explicit image picker must remain reachable');assert.ok(!toolbar.contains(images[0]),'image action belongs outside formatting controls')}
 return toolbar
}
