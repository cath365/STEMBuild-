import test from 'node:test';
import assert from 'node:assert/strict';
import {alignCADParts,cadOrigin,duplicateCADParts,measureCADOrigins,translateCADParts} from '../../src/lib/cad-precision';
import {parseAssembly,robotTemplate,type CADAssembly} from '../../src/lib/robot-cad';
function fixture():CADAssembly{return {version:2,parts:[
 {kind:'led',offset:[0,0,0],rotation:[0,90,0],visible:true},
 {kind:'resistor',offset:[3,4,0],rotation:[0,0,0],visible:false},
 {kind:'uno',offset:[6,0,0],rotation:[0,0,0],visible:true}
],wires:[{from:0,fromPin:'Anode +',to:1,toPin:'Lead 1',color:'#297aad'},{from:1,fromPin:'Lead 2',to:2,toPin:'D8',color:'#297aad'}]};}
test('batch translate is immutable, deduplicates indices and preserves wires and relative spacing',()=>{
 const a=fixture(),before=structuredClone(a),b=translateCADParts(a,[0,1,1],[.1,-.2,1]);
 assert.deepEqual(a,before);assert.deepEqual(b.parts[0].offset,[.1,-.2,1]);assert.deepEqual(b.parts[1].offset,[3.1,3.8,1]);assert.deepEqual(b.parts[2],a.parts[2]);assert.deepEqual(b.wires,a.wires);
 assert.deepEqual(b.parts[0].rotation,a.parts[0].rotation);
});
test('batch edits reject invalid indices and bounds atomically',()=>{
 const a=fixture(),before=structuredClone(a);
 for(const ids of [[],[-1],[1.5],[99]])assert.throws(()=>translateCADParts(a,ids,[1,0,0]));
 assert.throws(()=>translateCADParts(a,[0,1],[360,0,0]));assert.throws(()=>translateCADParts(a,[0],[NaN,0,0]));assert.deepEqual(a,before);
});
test('duplicate retains component properties and only internal selected wires',()=>{
 const a=fixture(),before=structuredClone(a),b=duplicateCADParts(a,[0,1,1]);
 assert.equal(b.parts.length,5);assert.equal(b.wires?.length,3);assert.deepEqual(b.parts[3],{...a.parts[0],offset:[1,0,1]});assert.equal(b.parts[4].visible,false);
 assert.deepEqual(b.wires?.[2],{...a.wires![0],from:3,to:4});assert.deepEqual(a,before);assert.deepEqual(parseAssembly(b),b);
 assert.throws(()=>duplicateCADParts(robotTemplate(),[1]));
});
test('duplicates respect both part and wire limits and coordinate limits',()=>{
 const a=fixture();a.parts=Array.from({length:100},()=>structuredClone(a.parts[0]));assert.throws(()=>duplicateCADParts(a,[0]));
 const b=fixture();b.wires=Array.from({length:300},()=>({...b.wires![0]}));assert.throws(()=>duplicateCADParts(b,[0,1]));
 const c=fixture();c.parts[0].offset[0]=360;assert.throws(()=>duplicateCADParts(c,[0]));
});
test('origin measurement returns millimetres and legacy reference mounting positions',()=>{
 assert.deepEqual(measureCADOrigins(fixture(),0,1),{delta:[30,40,0],distance:50});
 assert.deepEqual(cadOrigin(robotTemplate(),1),[0,7.5,-4]);assert.equal(measureCADOrigins(robotTemplate(),1,2).distance,80);
 assert.throws(()=>cadOrigin(fixture(),99));assert.equal(measureCADOrigins(fixture(),1,1).distance,0);
});
test('alignment uses real origins, preserves other axes, and includes the active reference',()=>{
 const a=fixture(),b=alignCADParts(a,[0,1],1,0);assert.deepEqual(b.parts[0].offset,[3,0,0]);assert.deepEqual(b.parts[2],a.parts[2]);assert.deepEqual(a.parts[0].offset,[0,0,0]);
 const legacy=robotTemplate(),aligned=alignCADParts(legacy,[1,2],1,2);assert.equal(cadOrigin(aligned,2)[2],cadOrigin(legacy,1)[2]);assert.equal(aligned.parts[2].offset[1],0);
 assert.throws(()=>alignCADParts(a,[0,1],2,0));
});
