"use client";
import {useMemo,useState} from 'react';
import { RobotBench } from '@/components/robot-bench/robot-bench';
import type { DriveBus } from '@/components/robot-bench/drive-bus';
import { BuildGuide, StepStrip } from '@/components/robot-bench/build-guide';
import { obstacleLayout, OBSTACLE_IDS } from '@/lib/parts3d/robot-layout';
import Image from 'next/image';
import type { RobotBuilderSnapshot, RobotPlacement } from '@/lib/robot-save';
import {robotMounts,requiredRobotNets,terminal,terminalLabel,validateRobotCircuit,type RobotWire} from '@/lib/robot-circuit';
type Placement=RobotPlacement;
// The 3D bench names parts by id ("driver:IN1"); this builder stores terminals by part index ("4:IN1").
const BENCH_ID=robotMounts.map(m=>OBSTACLE_IDS[m.name]);
const toBench=(t:string)=>{const k=t.indexOf(':');return `${BENCH_ID[Number(t.slice(0,k))]}:${t.slice(k+1)}`;};
const fromBench=(e:string)=>{const k=e.indexOf(':');return terminal(BENCH_ID.indexOf(e.slice(0,k)),e.slice(k+1));};
const ENDPOINTS=robotMounts.flatMap((m,i)=>m.pins.map(p=>toBench(terminal(i,p))));
const benchName=(id:string)=>robotMounts[BENCH_ID.indexOf(id)]?.name??id;
const hardware=['uno','chassis','motor','wheel','l298n','hcsr04','battery'];
const picture=(i:number)=>`/images/cad/${hardware[i]}.webp`;
export function RobotBuilder({disabled,onChange,initial,driveBus}:{disabled:boolean;onChange:(parts:string[],ready:boolean,snapshot:RobotBuilderSnapshot)=>void;initial?:RobotBuilderSnapshot;driveBus?:DriveBus}){
 const [placements,setPlacements]=useState<Record<number,Placement>>(()=>initial?.placements??{});
 const [wires,setWires]=useState<RobotWire[]>(()=>initial?.wires??[]),[pending,setPending]=useState<string|null>(null);
 const [selected,setSelected]=useState(0),[message,setMessage]=useState('Fit each part on the bench, or choose it below and attach it.');
 const [highlight,setHighlight]=useState<string|null>(null);
 const mounted=(ps:Record<number,Placement>)=>robotMounts.filter((m,i)=>ps[i]&&Math.hypot(ps[i].x-m.x,ps[i].y-m.y)<1&&ps[i].rotation===0).map(m=>m.name);
 function update(ps:Record<number,Placement>,ws:RobotWire[]){setPlacements(ps);setWires(ws);const parts=mounted(ps);onChange(parts,validateRobotCircuit(ws).ok,{placements:ps,wires:ws});}
 function place(i:number,x:number,y:number){if(disabled)return;const m=robotMounts[i];const snap=Math.hypot(x-m.x,y-m.y)<35;const ps={...placements,[i]:{x:snap?m.x:Math.max(30,Math.min(370,x)),y:snap?m.y:Math.max(25,Math.min(270,y)),rotation:placements[i]?.rotation??0}};update(ps,wires);setMessage(snap?`${m.name} attached to its mounting zone.`:'Part placed. Move it onto its matching mounting zone.');}
 function connect(id:string){if(disabled)return;if(!pending){setPending(id);return;}if(id===pending){setPending(null);return;}if(!wires.some(w=>(w.from===pending&&w.to===id)||(w.from===id&&w.to===pending))){update(placements,[...wires,{from:pending,to:id}]);setMessage('Wire added. Check the circuit feedback below.');}setPending(null);}
 const circuit=validateRobotCircuit(wires),parts=mounted(placements);
 const layout=useMemo(()=>obstacleLayout(),[]);
 const placedIds=parts.map(n=>OBSTACLE_IDS[n]);
 const nextId=layout.items.map(i=>i.id).find(id=>!placedIds.includes(id))??null;
 const benchWires=useMemo(()=>wires.map(w=>({a:toBench(w.from),b:toBench(w.to)})),[wires]);
 const firstMissing=parts.length===robotMounts.length?circuit.missing[0]:undefined;
 const hint=firstMissing?{a:toBench(firstMissing[0]),b:toBench(firstMissing[1])}:null;
 function benchPlaced(id:string){const i=BENCH_ID.indexOf(id);const m=robotMounts[i];if(!m||disabled)return;update({...placements,[i]:{x:m.x,y:m.y,rotation:0}},wires);setMessage(`${m.name} fitted and fastened.`);}
 return <div className="robot-builder"><h3>1. Assemble the robot</h3><p className="small muted">Build it on the bench in the order a real kit goes together: bring each part over its outline, then fit its standoffs, screws and bolts. Or choose a part below and attach it with the buttons.</p>
 <div className="rb-editor"><div className="rb-controls"> <div className="robot-tray">{robotMounts.map((m,i)=><button className={selected===i?'btn active':'btn'} type="button" key={m.name} disabled={disabled} draggable={!disabled} onDragStart={e=>e.dataTransfer.setData('text/plain',String(i))} onClick={()=>setSelected(i)} aria-pressed={selected===i}><Image src={picture(i)} alt="" width={80} height={60} unoptimized/><span>{m.name}</span></button>)}</div>
<div className="rb-wiring"><h3>2. Connect terminals</h3><p className="small muted">Select two pin buttons to create a connection. ENA/ENB are enabled in this fixed-speed driver model. Uno uses a separate regulated supply; this model checks the supported wiring topology, not battery ratings.</p>
 {robotMounts.map((m,i)=>placements[i]&&m.pins.length?<div key={m.name}><strong>{m.name}</strong><div className="robot-pins">{m.pins.map(pin=><button className="btn" key={pin} disabled={disabled} aria-pressed={pending===terminal(i,pin)} onClick={()=>connect(terminal(i,pin))} aria-label={`${m.name} ${pin}`}>{pin}</button>)}</div></div>:null)}
 <p>{pending?`Connect ${terminalLabel(pending)} to another terminal.`:'Select the first terminal.'}</p>
 <ul className="robot-wire-list">{wires.map((w,i)=><li key={`${w.from}-${w.to}`}>{terminalLabel(w.from)} → {terminalLabel(w.to)} <button disabled={disabled} onClick={()=>update(placements,wires.filter((_,n)=>n!==i))} aria-label={`Remove wire ${i+1}`}>Remove</button></li>)}</ul>
 <div role="status">{circuit.errors.map(e=><p className="notice" key={e}>{e}</p>)}{circuit.ok?<p>Supported wiring topology passes ✓</p>:<p>{circuit.missing.length}/{requiredRobotNets.length} required paths missing</p>}</div>
 <details><summary>Required pin map</summary>{requiredRobotNets.map(([a,b])=><p className="small" key={a+b}>{terminalLabel(a)} → {terminalLabel(b)}</p>)}</details>
</div></div><div className="rb-stage"> <RobotBench layout={layout} layoutKey="obstacle" label="Obstacle-avoiding robot: 3D assembly bench" names={benchName} placed={placedIds} next={nextId} wires={benchWires} endpoints={ENDPOINTS} pending={pending?toBench(pending):null} hint={hint} wiring={parts.length===robotMounts.length} onPlaced={benchPlaced} onPin={e=>connect(fromBench(e))} onMessage={setMessage} highlight={highlight} driveBus={driveBus}/>
 <StepStrip layout={layout} placed={placedIds} next={nextId} names={benchName} wired={circuit.ok}/>
 <div className="card rb-guide"><BuildGuide layout={layout} placed={placedIds} next={nextId} names={benchName} jumpers={requiredRobotNets.length} onHighlight={setHighlight}/></div>
 <div className="inline"><button className="btn" disabled={disabled} onClick={()=>place(selected,robotMounts[selected].x,robotMounts[selected].y)}>Attach selected part</button><button className="btn" disabled={disabled||parts.length===robotMounts.length} onClick={()=>{update(Object.fromEntries(robotMounts.map((m,i)=>[i,{x:m.x,y:m.y,rotation:0}])),wires);setMessage('Every part attached for you. Now connect the terminals, or use Wire it for me.');}}>Attach all parts for me</button><button className="btn" disabled={disabled||parts.length!==robotMounts.length||circuit.ok} onClick={()=>{update(placements,requiredRobotNets.map(([from,to])=>({from,to})));setPending(null);setMessage('All wires connected for you. Open the required pin map to see each connection.');}}>Wire it for me</button><button className="btn" disabled={disabled||!placements[selected]} onClick={()=>update({...placements,[selected]:{...placements[selected],rotation:(placements[selected].rotation+90)%360}},wires)}>Rotate selected part</button><button className="btn" disabled={disabled||!placements[selected]} onClick={()=>{const ps={...placements};delete ps[selected];update(ps,wires.filter(w=>!w.from.startsWith(`${selected}:`)&&!w.to.startsWith(`${selected}:`)));setPending(null);}}>Remove selected part</button></div>
 <p role="status">{message}</p><p>{parts.length}/7 parts correctly mounted</p></div></div>
 </div>;
}
