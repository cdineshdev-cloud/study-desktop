import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildTermIndex,matchTerms} from '../src/features/terms/term-match.ts'
const e=(id,text,path='Desktop / Terms')=>({id,text,path,meaning:'meaning',trick:'hook'})
const idx=buildTermIndex([e('1','Networking'),e('2','Network'),e('3','TCP/IP'),e('4','தமிழ்'),e('5','New Delhi'),e('6','Café'),e('7','networking','Other / Terms')])
test('whole Unicode words and duplicate definitions',()=>{const text='Networking NETWORKING networking2 internetworking Network networking.';const m=matchTerms(text,idx);assert.deepEqual(m.map(x=>text.slice(x.from,x.to)),['Networking','NETWORKING','Network','networking']);assert.equal(m[0].definitions.length,2)})
test('phrases punctuation and normalized source offsets',()=>{const text='New   Delhi / Café cafe\u0301 தமிழ் தமிழ்நாடு TCP/IP';const m=matchTerms(text,idx);assert.deepEqual(m.map(x=>text.slice(x.from,x.to)),['New   Delhi','Café','cafe\u0301','தமிழ்','TCP/IP'])})
test('URL email and embedded words excluded',()=>{const text='https://Networking.com www.Networking.com Networking@example.com Networking';assert.deepEqual(matchTerms(text,idx).map(m=>text.slice(m.from,m.to)),['Networking'])})
test('rename/delete index rebuilt and no input mutation',()=>{const rows=[e('1','Networking')];const first=buildTermIndex(rows);assert.equal(matchTerms('Networking',first).length,1);rows[0]={...rows[0],text:'Changed'};assert.equal(matchTerms('Networking',buildTermIndex(rows)).length,0);assert.equal(matchTerms('Changed',buildTermIndex(rows)).length,1)})
