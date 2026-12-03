import {parseAssembly, type CADAssembly} from './robot-cad';

function selectedIndices(a:CADAssembly,selected:number[]){
 const ids=[...new Set(selected)];
 if(!ids.length||ids.some(i=>!Number.isInteger(i)||!a.parts[i]))throw Error('Select existing components first.');
 return ids;
}
function groupName(name:string){
 const trimmed=name.trim();
 if(!trimmed||trimmed.length>60)throw Error('Use a group name between 1 and 60 characters.');
 return trimmed;
}
/** Flat groups: regrouping moves members out of their old groups; no nesting. */
export function createCADGroup(a:CADAssembly,selected:number[],name:string,id:string):CADAssembly {
 const parts=selectedIndices(a,selected);
 if(parts.length<2)throw Error('Select at least two components to create a group.');
 if(a.groups?.some(g=>g.id===id))throw Error('This group identifier already exists.');
 const groups=(a.groups??[]).map(g=>({...g,parts:g.parts.filter(i=>!parts.includes(i))})).filter(g=>g.parts.length);
 return parseAssembly({...a,groups:[...groups,{id,name:groupName(name),parts}]});
}
export function renameCADGroup(a:CADAssembly,id:string,name:string):CADAssembly {
 if(!a.groups?.some(g=>g.id===id))throw Error('Choose an existing group.');
 return parseAssembly({...a,groups:a.groups.map(g=>g.id===id?{...g,name:groupName(name)}:g)});
}
export function ungroupCADParts(a:CADAssembly,id:string):CADAssembly {
 if(!a.groups?.some(g=>g.id===id))throw Error('Choose an existing group.');
 return parseAssembly({...a,groups:a.groups.filter(g=>g.id!==id)});
}
export function lockCADParts(a:CADAssembly,selected:number[],locked:boolean):CADAssembly {
 const ids=selectedIndices(a,selected);
 return parseAssembly({...a,parts:a.parts.map((p,i)=>ids.includes(i)?{...p,locked}:p)});
}
