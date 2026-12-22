/** Small deterministic wire-equivalence fixture; no personal data or giant files. */
const chunk=4*1024*1024
const pseudo=(n,seed)=>{const result=new Uint8Array(n);let s=seed>>>0;for(let i=0;i<n;i++){s^=s<<13;s^=s>>>17;s^=s<<5;result[i]=s&255}return result}
export function fixture(){
 const assets=[
  {id:'asset-000',name:'Empty file',blob:new Blob([],{type:'text/plain'})},
  {id:'asset-001',name:'Tamil text',blob:new Blob(['தமிழ் English '.repeat(1024)],{type:'text/plain'})},
  {id:'asset-002',name:'Multi frame binary',blob:new Blob([pseudo(chunk+37,123456)],{type:'image/png'})},
  ...Array.from({length:32},(_,i)=>({id:'asset-'+String(i+3).padStart(3,'0'),name:'Small fixture '+i,blob:new Blob([pseudo(1024+i,i+1)],{type:'image/webp'})}))
 ]
 const rows={
  entries:[{id:'card',parentId:'deck',type:'card',name:'அறிவு',answer:'Tamil meaning',trick:'Memory',html:'<p>Extra</p>',order:1,updated:2},{id:'deck',parentId:'folder',type:'deck',name:'Deck',order:1,updated:2},{id:'folder',parentId:'',type:'folder',name:'Folder',order:1,updated:2},{id:'note',parentId:'folder',type:'note',name:'Tamil note',html:'<p><strong>தமிழ்</strong></p><figure data-asset="asset-002"></figure>',order:1,updated:2}],
  progress:[{id:'card',level:'Learning',due:4,wrong:false}],
  history:[{id:'review',card:'card',level:'Learning',time:5,wrong:false}],
  positions:[{id:'desktop',x:0,y:0,w:100,h:100,max:false},{id:'note',x:10,y:20,w:200,h:300,max:false,snap:'right'}],
  preferences:[{id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true}]
 }
 return {rows,assets,source:{manifest:{schema:'study-desktop-v2',counts:{entries:4,progress:1,history:1,positions:2,preferences:1,assets:assets.length},mediaBytes:assets.reduce((n,a)=>n+a.blob.size,0)},records(t){return rows[t]},assets(){return assets}}}
}
