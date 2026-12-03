"use client";

import {CADPanelTabs} from './cad-panel-tabs';
import {CADGroupTools} from './cad-group-tools';
import {lockCADParts} from '@/lib/cad-groups';
import {useState} from 'react';
import {cadPartName, type CADAssembly} from '@/lib/robot-cad';
import {alignCADParts, duplicateCADParts, measureCADOrigins, translateCADParts, type CADVector} from '@/lib/cad-precision';

type Props={assembly:CADAssembly;ids:number[];onBatchSelect:(ids:number[])=>void;selected:number;onSelect:(index:number)=>void;onCommit:(a:CADAssembly)=>void;onStatus:(message:string)=>void;stepMm:number};
export function CADPrecisionTools({assembly,ids,onBatchSelect,selected,onSelect,onCommit,onStatus,stepMm}:Props){
 const [tool,setTool]=useState<'edit'|'groups'|'measure'>('edit');
 const movementBlocked=ids.some(i=>assembly.parts[i].locked);
 const alignmentBlocked=ids.some(i=>i!==selected&&assembly.parts[i].locked);
 const [target,setTarget]=useState(0);
 const measurement=assembly.parts[selected]&&assembly.parts[target]?measureCADOrigins(assembly,selected,target):null;
 function apply(edit:()=>CADAssembly){try{onCommit(edit());onStatus('Precision edit saved. Undo restores the previous assembly.');}catch(error){onStatus(error instanceof Error?error.message:'Could not edit assembly.');}}
 return <div className="cad-precision-tools" id="cad-precision-tools" tabIndex={-1}>
  <h3>Assembly tree ({assembly.parts.length}/100)</h3>
  <p>Select a part to inspect. Tick parts for batch edits.</p>
  <div className="inline"><button className="btn" disabled={!assembly.parts.length} onClick={()=>onBatchSelect(assembly.parts.map((_,i)=>i))}>Select all parts</button><button className="btn" disabled={!ids.length} onClick={()=>onBatchSelect([])}>Clear selection</button></div>
  <div className="cad-assembly-tree" aria-label="Assembly components">{assembly.parts.map((part,i)=>{
   const name=cadPartName(assembly.parts,i);
   return <div className="cad-tree-row" data-batch-selected={ids.includes(i)} key={i}><input type="checkbox" aria-label={`Select ${name} for batch edit`} checked={ids.includes(i)} onChange={e=>onBatchSelect(e.target.checked?[...ids,i]:ids.filter(id=>id!==i))}/><button className="btn" aria-label={name} aria-pressed={selected===i} onClick={()=>onSelect(i)}>{name}<small>{part.locked?'Locked · ':''}{part.visible?'Visible':'Hidden'} · {assembly.version===1&&i<7?'Template group':'Library part'}</small></button><button className="btn cad-part-lock" aria-label={`${part.locked?'Unlock':'Lock'} ${name}`} onClick={()=>apply(()=>lockCADParts(assembly,[i],!part.locked))}>{part.locked?'Unlock':'Lock'}</button></div>;
  })}</div>
  <CADPanelTabs label="Assembly tools" prefix="cad-tools" value={tool} onChange={setTool} items={[{id:'edit',label:'Transform'},{id:'groups',label:'Groups'},{id:'measure',label:'Measure'}]}/>
  <div className="cad-tool-pane" role="tabpanel" id="cad-tools-panel-edit" aria-labelledby="cad-tools-tab-edit" hidden={tool!=='edit'}><details className="cad-batch-tools" open><summary>Precision tools · {ids.length} selected</summary>
   <button className="btn" disabled={!ids.length||ids.some(i=>!assembly.parts[i].kind)} onClick={()=>apply(()=>duplicateCADParts(assembly,ids))}>Duplicate selected parts</button>
   <details className="cad-help"><summary>How duplication works</summary><p>Unlocked copies are offset +10 mm on X/Z, outside saved groups. Only internal wires are copied. Legacy groups cannot be duplicated.</p></details>
   {movementBlocked&&<p className="cad-lock-notice">Selection contains locked parts. Unlock them before moving. A locked active component may still be an alignment reference.</p>}
   <strong>Move selection · {stepMm} mm</strong>
   <div className="inline">{(['X','Y','Z'] as const).map((axis,i)=><span key={axis}>{[-1,1].map(sign=><button className="btn" key={sign} disabled={!ids.length||movementBlocked} aria-label={`Move selection ${axis} ${sign<0?'minus':'plus'} ${stepMm} mm`} onClick={()=>{const delta:CADVector=[0,0,0];delta[i]=sign*stepMm/10;apply(()=>translateCADParts(assembly,ids,delta));}}>{axis}{sign<0?'−':'+'}</button>)}</span>)}</div>
   <strong>Align to active origin</strong><p>Include the active part. Aligns origins, not faces.</p>
   <div className="inline">{(['X','Y','Z'] as const).map((axis,i)=><button className="btn" key={axis} disabled={ids.length<2||!ids.includes(selected)||alignmentBlocked} onClick={()=>apply(()=>alignCADParts(assembly,ids,selected,i as 0|1|2))}>Align {axis} origins</button>)}</div>
  </details></div>
  <div className="cad-tool-pane" role="tabpanel" id="cad-tools-panel-groups" aria-labelledby="cad-tools-tab-groups" hidden={tool!=='groups'}><CADGroupTools assembly={assembly} ids={ids} onEdit={apply} onSelectGroup={parts=>{onBatchSelect([...parts]);onSelect(parts[0]);onStatus(`Group selected: ${parts.length} parts. Use the precision tools to move or align them.`);}}/></div>
  <div className="cad-tool-pane" role="tabpanel" id="cad-tools-panel-measure" aria-labelledby="cad-tools-tab-measure" hidden={tool!=='measure'}><details className="cad-measure-tools" open><summary>Measure between model origins</summary>
   <p>From the active component to:</p><label>Measurement destination<select value={assembly.parts[target]?target:''} onChange={e=>setTarget(Number(e.target.value))}><option value="" disabled>Choose a component</option>{assembly.parts.map((_,i)=><option key={i} value={i}>{cadPartName(assembly.parts,i)}</option>)}</select></label>
   <output aria-label="Origin measurement">{measurement?`${measurement.distance.toFixed(2)} mm · ΔX ${measurement.delta[0].toFixed(2)} · ΔY ${measurement.delta[1].toFixed(2)} · ΔZ ${measurement.delta[2].toFixed(2)} mm`:'Add components to measure.'}</output>
   <p>Origin distance only; not surface clearance. Generic models are not manufacturing-certified.</p>
  </details></div>
 </div>;
}
