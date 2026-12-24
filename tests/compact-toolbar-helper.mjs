import assert from 'node:assert/strict'
/** An exact allowlist for the deliberately smaller editor toolbar. This is
 * separate from the underlying rich HTML schema and the explicit image action. */
export function assertCompactToolbar(scope,{linked=false}={}){
 const toolbar=scope.querySelector('.basic-editor-tools[role="toolbar"]')
 assert.ok(toolbar,'compact toolbar is present')
 assert.deepEqual([...toolbar.querySelectorAll('button')].map(x=>x.getAttribute('aria-label')),['Bold','Italic','Underline','Strikethrough','Quote','Checklist','Bullets','Numbered list'])
 assert.deepEqual([...toolbar.querySelectorAll('input')].map(x=>[x.type,x.getAttribute('aria-label')]),[['color','Text color'],['color','Highlight color']])
 const selects=[...toolbar.querySelectorAll('select')];assert.equal(selects.length,1);assert.equal(selects[0].getAttribute('aria-label'),'Heading')
 assert.deepEqual([...selects[0].options].map(x=>x.value),['p','1','2','3','4','5','6'])
 const images=[...scope.querySelectorAll('button[aria-label="Insert image"]')]
 if(linked)assert.equal(images.length,0,'Quick linked text editor is text-only as before')
 else {assert.equal(images.length,1,'existing explicit image picker must remain reachable');assert.ok(!toolbar.contains(images[0]),'image action belongs outside formatting controls')}
 return toolbar
}
