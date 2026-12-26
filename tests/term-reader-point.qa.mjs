import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {test} from 'node:test';import {resolve,join} from 'node:path';
import {projectReaderBlock,projectReaderPoint,readerOffset,readerRange} from '../src/features/terms/term-reader-projection.ts';import {buildTermIndex,matchTerms} from '../src/features/terms/term-match.ts';
const req=createRequire(join(resolve(process.argv[2]||'qa/node_modules'),'..','package.json'));const {JSDOM}=req('jsdom');
const dom=new JSDOM('<article class="notes-reading"><div class="rich"><p></p></div></article>');globalThis.Element=dom.window.Element;globalThis.Text=dom.window.Text;globalThis.document=dom.window.document;
const p=document.querySelector('p');const definition=text=>({id:text,text,meaning:'பிணையம்',trick:'cue',path:'Synthetic'});const idx=buildTermIndex(['Networking','தமிழ்','New Delhi','Café','AI'].map(definition));
const matchAt=(target,offset)=>{const pr=projectReaderPoint(p,target,offset);if(!pr)return null;assert.ok(pr.text.length<=8192);const at=readerOffset(pr,target,offset);if(at===undefined)return null;return matchTerms(pr.text,idx,20000).find(x=>at>=x.from&&at<x.to)?{pr,m:matchTerms(pr.text,idx,20000).find(x=>at>=x.from&&at<x.to)}:null};
const expectMatch=(target,offset,expected)=>{const a=matchAt(target,offset);assert.ok(a,'lookup exists for '+expected);assert.equal(readerRange(a.pr,a.m.from,a.m.to).toString(),expected);return a};
test('formerly dropped 22k single paragraph now locates first/middle/final occurrences; exact text/source offsets preserved',()=>{
 p.textContent='Networking '.repeat(2000);assert.equal(projectReaderBlock(p),null);const before=p.innerHTML,t=p.firstChild;for(const word of [0,1,850,1000,1999]){const a=expectMatch(t,word*11+4,'Networking');assert.equal(readerRange(a.pr,a.m.from,a.m.to).startOffset,word*11);assert.equal(readerRange(a.pr,a.m.from,a.m.to).endOffset,word*11+10)}assert.equal(p.innerHTML,before);
});
test('inline rich formatting joins adjacent text while preserving exact original ranges in a huge block',()=>{
 p.innerHTML='Networking '.repeat(1900)+'Net<strong>work</strong><em>ing</em> and New <b>Delhi</b> தமிழ் cafe\u0301 '+('ordinary '.repeat(100));const before=p.innerHTML;assert.equal(projectReaderBlock(p),null);const t=p.querySelector('strong').firstChild;expectMatch(t,2,'Networking');expectMatch(p.querySelector('em').firstChild,1,'Networking');expectMatch(p.querySelector('b').firstChild,2,'New Delhi');const suffix=p.querySelector('b').nextSibling;expectMatch(suffix,suffix.data.indexOf('தமிழ்')+1,'தமிழ்');expectMatch(suffix,suffix.data.indexOf('cafe')+2,'cafe\u0301');assert.equal(p.innerHTML,before)
});
test('link/code/BR/excluded boundaries and URL/email substrings never false-join',()=>{
 p.innerHTML='ordinary '.repeat(3000)+'Net<a href="#">work</a>ing Net<code>work</code>ing Net<br>working https://Networking.invalid Networking@example.com Networking';assert.equal(projectReaderBlock(p),null);assert.equal(matchAt(p.querySelector('a').firstChild,1),null);assert.equal(matchAt(p.querySelector('a').nextSibling,1),null);assert.equal(matchAt(p.querySelector('code').nextSibling,1),null);const t=p.querySelector('br').nextSibling;for(const needle of ['working','https://Networking','Networking@example'])assert.equal(matchAt(t,t.data.indexOf(needle)+needle.length-2),null,needle);expectMatch(t,t.data.lastIndexOf('Networking')+3,'Networking');
});
test('very long clipped URL fails closed while following ordinary text remains recoverable',()=>{
 p.textContent='https://example.invalid/'+('x'.repeat(10000))+'/Networking '+('ordinary '.repeat(2500))+' Networking';const t=p.firstChild;assert.equal(matchAt(t,t.data.indexOf('Networking')+4),null);expectMatch(t,t.data.lastIndexOf('Networking')+3,'Networking')
});
test('bounded work on one million characters, while normal projection remains unchanged',()=>{
 p.textContent='Networking '.repeat(100000);const t=p.firstChild;const start=performance.now();const a=expectMatch(t,50000*11+5,'Networking');console.log(JSON.stringify({fixtureChars:t.data.length,projectedChars:a.pr.text.length,elapsedMs:Math.round((performance.now()-start)*100)/100,fullProjection:null}));assert.equal(projectReaderBlock(p),null);p.textContent='Networking and தமிழ்';const pr=projectReaderBlock(p);assert.equal(readerOffset(pr,p.firstChild,5),5);assert.equal(readerRange(pr,0,10).toString(),'Networking');
});

test('very short dense terms are not starved by a default 1,000-match limit in a 22k paragraph',()=>{
 p.textContent='AI '.repeat(7500);const t=p.firstChild;assert.equal(projectReaderBlock(p),null);for(const word of [0,1,3750,7000,7499]){const a=expectMatch(t,word*3+1,'AI');assert.equal(readerRange(a.pr,a.m.from,a.m.to).startOffset,word*3);assert.equal(readerRange(a.pr,a.m.from,a.m.to).endOffset,word*3+2)}
});
