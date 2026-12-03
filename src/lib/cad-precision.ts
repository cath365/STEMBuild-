import {assertCADTransformAllowed,parseAssembly, type CADAssembly, type CADPart} from './robot-cad';

export type CADVector = [number, number, number];
/** Scene centimetres; shared with the legacy renderer so measurements use actual origins. */
export const robotMountOrigins: CADVector[] = [[0,0,0],[0,7.5,-4],[0,7.5,4],[0,7.3,-9.5],[0,8,12],[0,0,0],[0,0,0]];
export function cadOrigin(a:CADAssembly,index:number):CADVector {
 const part=a.parts[index];
 if(!part)throw Error('Choose an existing component.');
 const base=a.version===1&&index<7?robotMountOrigins[index]:[0,0,0];
 return part.offset.map((n,i)=>n+base[i]) as CADVector;
}
function indices(a:CADAssembly,selected:number[]) {
 const ids=[...new Set(selected)];
 if(!ids.length||ids.some(i=>!Number.isInteger(i)||!a.parts[i]))throw Error('Select at least one existing component.');
 return ids;
}
export function translateCADParts(a:CADAssembly,selected:number[],delta:CADVector):CADAssembly {
 const ids=indices(a,selected);
 if(delta.length!==3||delta.some(n=>!Number.isFinite(n)))throw Error('Use finite movement values.');
 return parseAssembly({...a,parts:a.parts.map((p,i)=>{
  if(!ids.includes(i))return p;
  const next={...p,offset:p.offset.map((n,j)=>Math.round((n+delta[j])*1e6)/1e6) as CADVector};
  assertCADTransformAllowed(p,next);return next;
 })});
}
/** Align model origins, not bounding faces or mounting holes. */
export function alignCADParts(a:CADAssembly,selected:number[],reference:number,axis:0|1|2):CADAssembly {
 const ids=indices(a,selected),target=cadOrigin(a,reference)[axis];
 if(!ids.includes(reference))throw Error('Include the active reference component in the selection.');
 return parseAssembly({...a,parts:a.parts.map((p,i)=>{
  if(!ids.includes(i))return p;
  const offset=[...p.offset] as CADVector;offset[axis]+=target-cadOrigin(a,i)[axis];
  const next={...p,offset};assertCADTransformAllowed(p,next);return next;
 })});
}
/** Duplicate library instances and only wires entirely inside the selected set. */
export function duplicateCADParts(a:CADAssembly,selected:number[]):CADAssembly {
 const ids=indices(a,selected);
 if(ids.some(i=>!a.parts[i].kind))throw Error('Legacy template groups cannot be duplicated. Add library components instead.');
 const copies:CADPart[]=ids.map(i=>({...a.parts[i],...(a.parts[i].locked!==undefined?{locked:false}:{}),offset:[a.parts[i].offset[0]+1,a.parts[i].offset[1],a.parts[i].offset[2]+1]}));
 const mapping=new Map(ids.map((id,i)=>[id,a.parts.length+i]));
 const wires=(a.wires??[]).filter(w=>mapping.has(w.from)&&mapping.has(w.to)).map(w=>({...w,from:mapping.get(w.from)!,to:mapping.get(w.to)!}));
 return parseAssembly({...a,parts:[...a.parts,...copies],wires:[...a.wires??[],...wires]});
}
export function measureCADOrigins(a:CADAssembly,from:number,to:number) {
 const start=cadOrigin(a,from),end=cadOrigin(a,to);
 const delta=end.map((n,i)=>(n-start[i])*10) as CADVector;
 return {delta,distance:Math.hypot(...delta)}; // millimetres
}
