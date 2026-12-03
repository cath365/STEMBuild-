"use client";

import {useState} from 'react';
import {createCADGroup,lockCADParts,renameCADGroup,ungroupCADParts} from '@/lib/cad-groups';
import type {CADAssembly,CADGroup} from '@/lib/robot-cad';

type Props={assembly:CADAssembly;ids:number[];onSelectGroup:(ids:number[])=>void;onEdit:(edit:()=>CADAssembly)=>void};
export function CADGroupTools({assembly,ids,onSelectGroup,onEdit}:Props){
 const [name,setName]=useState('');
 return <details className="cad-group-tools" open><summary>Saved groups &amp; locks</summary>
  <p>Save a selection as a named group.</p>
  <label>New group name<input value={name} maxLength={60} placeholder="e.g. Sensor assembly" onChange={e=>setName(e.target.value)}/></label>
  <button className="btn" disabled={ids.length<2||!name.trim()} onClick={()=>onEdit(()=>createCADGroup(assembly,ids,name,crypto.randomUUID()))}>Group selected parts</button>
  <div className="inline"><button className="btn" disabled={!ids.length||ids.every(i=>assembly.parts[i].locked)} onClick={()=>onEdit(()=>lockCADParts(assembly,ids,true))}>Lock selection</button><button className="btn" disabled={!ids.some(i=>assembly.parts[i].locked)} onClick={()=>onEdit(()=>lockCADParts(assembly,ids,false))}>Unlock selection</button></div>
  <details className="cad-help"><summary>About groups &amp; locks</summary><p>Each part belongs to one group. Locks protect geometry and removal, not wiring or visibility. Undo and project replacement can restore different geometry.</p></details>
  {!assembly.groups?.length?<p>No saved groups yet. Tick two or more parts above to create one.</p>:<ul className="cad-group-list">{assembly.groups.map(group=><GroupRow key={`${group.id}:${group.name}`} assembly={assembly} group={group} onSelect={()=>onSelectGroup(group.parts)} onEdit={onEdit}/>)}</ul>}
 </details>;
}
function GroupRow({assembly,group,onSelect,onEdit}:{assembly:CADAssembly;group:CADGroup;onSelect:()=>void;onEdit:Props['onEdit']}){
 const [name,setName]=useState(group.name);
 const locked=group.parts.every(i=>assembly.parts[i].locked);
 return <li aria-label={`Group ${group.name}`}>
  <button className="btn cad-select-group" onClick={onSelect}>Select group: {group.name}</button>
  <p>{group.parts.length} parts · {group.parts.filter(i=>assembly.parts[i].locked).length} locked</p>
  <label>Rename {group.name}<input aria-label={`Rename group ${group.name}`} value={name} maxLength={60} onChange={e=>setName(e.target.value)}/></label>
  <div className="inline"><button className="btn" disabled={!name.trim()||name.trim()===group.name} aria-label={`Save group name ${group.name}`} onClick={()=>onEdit(()=>renameCADGroup(assembly,group.id,name))}>Save name</button><button className="btn" aria-label={`${locked?'Unlock':'Lock'} group ${group.name}`} onClick={()=>onEdit(()=>lockCADParts(assembly,group.parts,!locked))}>{locked?'Unlock group':'Lock group'}</button><button className="btn" aria-label={`Ungroup ${group.name}`} onClick={()=>onEdit(()=>ungroupCADParts(assembly,group.id))}>Ungroup</button></div>
 </li>;
}
