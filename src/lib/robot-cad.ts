import {libraryComponent} from "./cad-component-library";
export type CADPart={offset:[number,number,number];rotation:[number,number,number];visible:boolean;kind?:string;locked?:boolean};
export type CADGroup={id:string;name:string;parts:number[]};
export type CADCircuitId='blink'|'battery'|'button'|'alarm';
export type CADAssembly={version:1|2;circuit?:CADCircuitId;code?:string;parts:CADPart[];groups?:CADGroup[];wires?:{from:number;fromPin:string;to:number;toPin:string;color:string}[]};
export const cadNames=['Chassis','Arduino Uno','L298N driver','Battery holder','HC-SR04 sensor','Wheels and caster','Geared motors'];
export function defaultAssembly():CADAssembly{return {version:2,parts:[],wires:[]};}
export function robotTemplate():CADAssembly{return {version:1,parts:cadNames.map(()=>({offset:[0,0,0],rotation:[0,0,0],visible:true}))};}
export function parseAssembly(value:unknown):CADAssembly{
 const v=value as CADAssembly;
 if(!v||![1,2].includes(v.version)||!Array.isArray(v.parts)||(v.version===1&&v.parts.length<7)||v.parts.length>100)throw Error('Use a STEMBuild robot assembly file, version 1 or 2.');
 for(const p of v.parts)if(!p||typeof p.visible!=='boolean'||![p.offset,p.rotation].every(a=>Array.isArray(a)&&a.length===3&&a.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=360)))throw Error('Assembly contains invalid coordinates or rotations.');
 for(const p of v.parts)if(p.locked!==undefined&&typeof p.locked!=='boolean')throw Error('Invalid component lock.');
 if(v.groups!==undefined){
  if(!Array.isArray(v.groups)||v.groups.length>50)throw Error('Use at most 50 assembly groups.');
  const ids=new Set<string>(),names=new Set<string>(),members=new Set<number>();
  for(const group of v.groups){
   if(!group||typeof group.id!=='string'||!/^[-a-z0-9_]{1,64}$/i.test(group.id)||ids.has(group.id)||typeof group.name!=='string'||!group.name.trim()||group.name!==group.name.trim()||group.name.length>60||names.has(group.name.toLowerCase())||!Array.isArray(group.parts)||!group.parts.length||group.parts.length>100)throw Error('Invalid or duplicate assembly group.');
   ids.add(group.id);names.add(group.name.toLowerCase());
   for(const index of group.parts){if(!Number.isInteger(index)||index<0||index>=v.parts.length||members.has(index))throw Error('Group members must exist and belong to only one group.');members.add(index);}
  }
 }
 if(v.code!==undefined&&(typeof v.code!=="string"||v.code.length>10000))throw Error("Invalid CAD sketch.");
 if(v.circuit!==undefined&&!['blink','battery','button','alarm'].includes(v.circuit))throw Error('Unknown CAD circuit project.');
 for(let i=v.version===1?7:0;i<v.parts.length;i++)if(!libraryComponent(v.parts[i].kind??''))throw Error('Unknown library component.');
 if(v.wires!==undefined){if(!Array.isArray(v.wires)||v.wires.length>300)throw Error('Too many assembly wires.');for(const w of v.wires)if(!w||!Number.isInteger(w.from)||!Number.isInteger(w.to)||w.from<0||w.to<0||w.from>=v.parts.length||w.to>=v.parts.length||!cadPins(v.parts,w.from).includes(w.fromPin)||!cadPins(v.parts,w.to).includes(w.toPin)||!/^#[0-9a-f]{6}$/i.test(w.color)||(w.from===w.to&&w.fromPin===w.toPin))throw Error('Invalid assembly wire.');}
 return structuredClone(v);
}
export function editCADPart(a:CADAssembly,index:number,part:CADPart):CADAssembly{
 if(!a.parts[index])throw Error('Choose an existing component.');
 assertCADTransformAllowed(a.parts[index],part);
 return parseAssembly({...a,parts:a.parts.map((p,i)=>i===index?part:p)});
}

/** Geometry locks do not prevent visibility, wiring, grouping or explicit unlocks. */
export function assertCADTransformAllowed(before:CADPart,after:CADPart){
 if(before.locked&&(['offset','rotation'] as const).some(field=>before[field].some((n,i)=>n!==after[field][i])))throw Error('Unlock the component before changing its position or rotation.');
}

const basePins=[[],['5V','GND','D4','D5','D6','D7','D8','D9'],['VS','GND','IN1','IN2','IN3','IN4','OUT1','OUT2','OUT3','OUT4'],['+','−'],['VCC','TRIG','ECHO','GND'],[],['L+','L−','R+','R−']];
export function cadPins(parts:CADPart[],i:number):string[]{return parts[i]?.kind?libraryComponent(parts[i].kind!)?.pins??[]:basePins[i]??[];}
export function cadPartName(parts:CADPart[],i:number){if(!parts[i])return "No part selected";return !parts[i]?.kind?cadNames[i]??"No part selected":`${libraryComponent(parts[i]?.kind??'')?.name??'Component'} #${parts[0]?.kind?i+1:i-6}`;}

/** Removes incident wires and reindexes retained endpoints. Legacy templates retain their slots. */
export function removeCADPart(a:CADAssembly,index:number):CADAssembly{
 if(!a.parts[index])throw Error('Choose an existing component.');
 if(a.parts[index].locked)throw Error('Unlock the component before removing it.');
 if(a.version===1)throw Error('Hide template parts, or start an empty project to remove individual components.');
 const groups=a.groups?.map(g=>({...g,parts:g.parts.filter(i=>i!==index).map(i=>i>index?i-1:i)})).filter(g=>g.parts.length);
 return parseAssembly({...a,...(groups?{groups}:{}),parts:a.parts.filter((_,i)=>i!==index),wires:(a.wires??[]).filter(w=>w.from!==index&&w.to!==index).map(w=>({...w,from:w.from>index?w.from-1:w.from,to:w.to>index?w.to-1:w.to}))});
}
