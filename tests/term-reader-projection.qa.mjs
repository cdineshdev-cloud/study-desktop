import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {test} from 'node:test'
import {buildTermIndex,matchTerms} from '../src/features/terms/term-match.ts'
import {termReaderBlock,projectReaderBlock,readerOffset,readerRange} from '../src/features/terms/term-reader-projection.ts'
const req=createRequire(join(resolve(process.argv[2]||'qa/node_modules'),'..','package.json')), {JSDOM}=req('jsdom')
const fixture=new JSDOM('<article class="notes-reading"><div class="rich"><p id="split">Net<strong>work</strong><em>ing</em> and New <b>Delhi</b></p><p id="a">Net</p><p id="b">working</p><p id="blocked">Net<a href="#">work</a>ing Net<code>work</code>ing Net<br>working <a href="#">Networking</a></p><p id="url">https://Net<strong>work</strong>ing.example</p></div></article>')
globalThis.Element=fixture.window.Element;globalThis.Text=fixture.window.Text;globalThis.document=fixture.window.document
const index=buildTermIndex([{id:'1',text:'Networking',meaning:'a',trick:'b',path:'Desktop / A'},{id:'2',text:'networking',meaning:'c',trick:'d',path:'Desktop / B'},{id:'3',text:'New Delhi',meaning:'e',trick:'f',path:'Desktop / C'}])
test('format split projects one exact multi-node range with duplicate definitions and source offsets',()=>{
 const block=document.getElementById('split'),before=block.innerHTML,p=projectReaderBlock(block),matches=matchTerms(p.text,index)
 assert.equal(matches.length,2);assert.equal(matches[0].definitions.length,2);assert.equal(readerRange(p,matches[0].from,matches[0].to).toString(),'Networking')
 assert.equal(readerRange(p,matches[1].from,matches[1].to).toString(),'New Delhi');assert.equal(readerOffset(p,block.querySelector('strong').firstChild,1),4)
 assert.equal(termReaderBlock(block.querySelector('em').firstChild),block);assert.equal(block.innerHTML,before)
})
test('no false joins between paragraphs, excluded links, code, line breaks or URL split across inline formatting',()=>{
 for(const id of ['a','b','blocked','url']){const p=projectReaderBlock(document.getElementById(id));assert.deepEqual(matchTerms(p.text,index),[],id)}
 const p=projectReaderBlock(document.querySelector('.rich'));assert.deepEqual(matchTerms(p.text,index),[]);assert.equal(projectReaderBlock(document.getElementById('split'),5),null)
})
