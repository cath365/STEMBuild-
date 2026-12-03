import test from 'node:test';
import assert from 'node:assert/strict';
import {createCADGroup,lockCADParts,renameCADGroup,ungroupCADParts} from '../../src/lib/cad-groups';
import {alignCADParts,duplicateCADParts,translateCADParts} from '../../src/lib/cad-precision';
import {editCADPart,parseAssembly,removeCADPart,robotTemplate,type CADAssembly} from '../../src/lib/robot-cad';

function fixture():CADAssembly {return {version:2,parts:Array.from({length:4},(_,i)=>({kind:'led',offset:[i,0,0],rotation:[0,0,0],visible:true})),wires:[{from:0,fromPin:'Anode +',to:2,toPin:'Cathode −',color:'#297aad'}]};}
test('named groups and locks round-trip in old v1/v2 files without mutating snapshots',()=>{
 for(const a of [fixture(),robotTemplate()]){
  const before=structuredClone(a),grouped=createCADGroup(a,[0,1,1],'  Front sensors  ','front');
  const locked=lockCADParts(grouped,[0,1],true);
  assert.deepEqual(a,before);assert.deepEqual(grouped.groups,[{id:'front',name:'Front sensors',parts:[0,1]}]);
  assert.deepEqual(parseAssembly(JSON.parse(JSON.stringify(locked))),locked);assert.equal(locked.parts[0].locked,true);assert.equal(grouped.parts[0].locked,undefined);
 }
});
test('regroup moves selected members out of former groups and discards empty groups',()=>{
 let a=createCADGroup(fixture(),[0,1],'First','one');a=createCADGroup(a,[2,3],'Second','two');
 const b=createCADGroup(a,[1,2],'Middle','middle');assert.deepEqual(b.groups?.map(g=>g.parts),[[0],[3],[1,2]]);
 const c=createCADGroup(b,[0,1,2,3],'Together','all');assert.equal(c.groups?.length,1);assert.equal(a.groups?.length,2);
 assert.throws(()=>createCADGroup(a,[0],'Too small','small'));assert.throws(()=>createCADGroup(a,[0,99],'Bad members','bad'));
 assert.throws(()=>createCADGroup(a,[0,1],'Duplicate id','one'));
});
test('rename trims names, rejects duplicates, and ungroup preserves all parts, locks and wires',()=>{
 let a=createCADGroup(fixture(),[0,1],'First','one');a=createCADGroup(a,[2,3],'Second','two');a=lockCADParts(a,[0],true);
 const b=renameCADGroup(a,'one','  Controller  ');assert.equal(b.groups?.[0].name,'Controller');assert.equal(a.groups?.[0].name,'First');
 assert.throws(()=>renameCADGroup(a,'one','second'));assert.throws(()=>renameCADGroup(a,'missing','Anything'));assert.throws(()=>renameCADGroup(a,'one',' '.repeat(5)));assert.throws(()=>renameCADGroup(a,'one','x'.repeat(61)));
 const c=ungroupCADParts(b,'one');assert.deepEqual(c.parts,b.parts);assert.deepEqual(c.wires,b.wires);assert.equal(c.groups?.length,1);assert.throws(()=>ungroupCADParts(c,'missing'));
});
test('malformed groups and nonboolean locks are rejected by the import boundary',()=>{
 const invalid:unknown[]=[null,{},[{id:'ok',name:'',parts:[0]}],[{id:'bad id',name:'Good',parts:[0]}],[{id:'x',name:' Good ',parts:[0]}],[{id:'x',name:'Good',parts:[]}],[{id:'x',name:'Good',parts:[0,0]}],[{id:'x',name:'Good',parts:[4]}],[{id:'x',name:'Good',parts:[.5]}],[{id:'x',name:'Good',parts:[0]},{id:'y',name:'Other',parts:[0]}],[{id:'x',name:'Good',parts:[0]},{id:'x',name:'Other',parts:[1]}],[{id:'x',name:'Good',parts:[0]},{id:'y',name:'GOOD',parts:[1]}],Array.from({length:51},(_,i)=>({id:`g${i}`,name:`Group ${i}`,parts:[0]}))];
 for(const groups of invalid)assert.throws(()=>parseAssembly({...fixture(),groups}));
 assert.throws(()=>parseAssembly({...fixture(),parts:[{...fixture().parts[0],locked:'true'}]}));
});
test('locked transforms and removal fail atomically; visibility and unlock still work',()=>{
 const a=lockCADParts(fixture(),[1],true),before=structuredClone(a);
 assert.throws(()=>editCADPart(a,1,{...a.parts[1],offset:[4,5,6]}),/Unlock/);
 assert.throws(()=>editCADPart(a,1,{...a.parts[1],rotation:[0,90,0]}),/Unlock/);
 assert.throws(()=>editCADPart(a,1,{...a.parts[1],locked:false,offset:[4,5,6]}),/Unlock/);
 assert.throws(()=>removeCADPart(a,1),/Unlock/);
 assert.throws(()=>translateCADParts(a,[0,1],[1,0,0]),/Unlock/);assert.throws(()=>alignCADParts(a,[0,1],0,0),/Unlock/);
 assert.deepEqual(a,before);assert.equal(editCADPart(a,1,{...a.parts[1],visible:false}).parts[1].visible,false);
 const unlocked=lockCADParts(a,[1],false);assert.deepEqual(translateCADParts(unlocked,[1],[1,0,0]).parts[1].offset,[2,0,0]);
 const aligned=alignCADParts(a,[0,1],1,0);assert.deepEqual(aligned.parts[0].offset,[1,0,0]);assert.equal(aligned.parts[1].locked,true);
});
test('removal reindexes groups and wires and removes emptied groups',()=>{
 let a=createCADGroup(fixture(),[0,1],'Pair','pair');a=createCADGroup(a,[2,3],'Other pair','other');
 const b=removeCADPart(a,1);assert.deepEqual(b.groups?.map(g=>g.parts),[[0],[1,2]]);assert.deepEqual(b.wires,[{...a.wires![0],to:1}]);
 const c=removeCADPart(b,0);assert.deepEqual(c.groups?.map(g=>g.parts),[[0,1]]);assert.deepEqual(c.wires,[]);assert.equal(a.parts.length,4);
});
test('duplicate creates unlocked copies without inheriting group membership',()=>{
 const a=lockCADParts(createCADGroup(fixture(),[0,1],'Pair','pair'),[0,1],true),b=duplicateCADParts(a,[0,1]);
 assert.equal(b.parts.length,6);assert.equal(b.parts[4].locked,false);assert.equal(b.parts[5].locked,false);assert.deepEqual(b.groups,a.groups);assert.equal(a.parts[0].locked,true);
});
