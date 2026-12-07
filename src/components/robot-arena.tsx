"use client";
import {RobotBuilder} from '@/components/robot-builder';
import {createRobotModels} from '@/lib/robot-models';
import {useEffect,useRef,useState} from 'react';
import { requiredRobotNets, robotMounts, terminalLabel, validateRobotCircuit } from '@/lib/robot-circuit';
import { buildSheetHtml, openBuildSheet } from '@/components/robot-bench/build-sheet';
import { openRobotInWorkshop } from '@/components/robot-bench/open-in-workshop';
import { obstacleLayout, OBSTACLE_IDS } from '@/lib/parts3d/robot-layout';
import { ROBOT_PROJECT_KEY, parseSavedRobotProject, type RobotBuilderSnapshot, type SavedRobotProject } from '@/lib/robot-save';
import {collides,frontDistance,initialRobot,repositionObstacle,robotParts,robotSketch,stepRobot,stepRobotWheels,type Obstacle} from '@/lib/robot-arena';
import { useRealSketch, type RealSketch } from '@/components/robot-bench/use-real-sketch';
import { RealCodeSwitch } from '@/components/robot-bench/real-code-switch';
import { motorSpeed } from '@/lib/uno-core';
import { useAccountSync } from '@/components/robot-bench/use-account-sync';
import { createDriveBus } from '@/components/robot-bench/drive-bus';
import { useMemo } from 'react';

export function RobotArena({active=true,onStart}:{active?:boolean;onStart?:()=>void}){
 const [parts,setParts]=useState<string[]>([]),[wiringReady,setWiringReady]=useState(false);
 const [blocks,setBlocks]=useState<Obstacle[]>([{id:1,x:0,z:0,size:22}]);
 const [running,setRunning]=useState(false),[threshold,setThreshold]=useState(25);
 const [robot,setRobot]=useState(initialRobot),[view,setView]=useState('Top view · low-data mode');
 const [show3D,setShow3D]=useState(false),[blockX,setBlockX]=useState(40),[blockZ,setBlockZ]=useState(-30);
 const [message,setMessage]=useState('Assemble the robot, review its wiring, then start the arena.');
 const [selectedBlock,setSelectedBlock]=useState<number|null>(null);
 const draggingBlock=useRef<number|null>(null);
 const [builder,setBuilder]=useState<RobotBuilderSnapshot>({placements:{},wires:[]});
 const [hydrated,setHydrated]=useState(false),[storageAllowed,setStorageAllowed]=useState(true),[builderRevision,setBuilderRevision]=useState(0);
 const [saveStatus,setSaveStatus]=useState('Checking saved robot project…');
 const inspect=useRef<(()=>void)|null>(null);
 const real=useRealSketch(robotSketch(threshold));
 const [driveBus]=useState(createDriveBus);
 const lastPose=useRef(initialRobot);
 // The assembled robot on the bench drives with the arena: wheel speeds come from how it moved.
 useEffect(()=>{
  const p=lastPose.current;lastPose.current=robot;
  const turn=Math.max(-1,Math.min(1,(robot.heading-p.heading)*20)),fwd=Math.hypot(robot.x-p.x,robot.z-p.z)>0.01?1:0;
  driveBus.publish({pose:{x:robot.x,z:robot.z,heading:robot.heading},left:fwd-turn,right:fwd+turn,arena:{kind:'blocks',blocks}});
 },[robot,blocks,driveBus]);
 // Kept in the learner's account too; the account records the real save time itself.
 const accountDoc=useMemo(()=>({version:1 as const,builder,blocks,threshold,updatedAt:'2026-01-01T00:00:00.000Z'}),[builder,blocks,threshold]);
 const accountStatus=useAccountSync('obstacle',accountDoc,(doc)=>restore(doc),(doc)=>{const p=parseSavedRobotProject(doc);return {version:1 as const,builder:p.builder,blocks:p.blocks,threshold:p.threshold,updatedAt:'2026-01-01T00:00:00.000Z'};});
 const realRef=useRef<RealSketch>(real);
 useEffect(()=>{realRef.current=real;});
 const mount=useRef<HTMLDivElement>(null),latest=useRef({robot,blocks,parts});
 // Preserve mounted assembly, but stop movement and free 3D resources while hidden
 // (adjusted during render when `active` changes, rather than in an effect).
 const [wasActive,setWasActive]=useState(active);
 if(wasActive!==active){setWasActive(active);if(!active){setRunning(false);setShow3D(false);}}
 useEffect(()=>{latest.current={robot,blocks,parts};},[robot,blocks,parts]);
 const ready=parts.length===robotParts.length&&wiringReady;

 function snapshot():SavedRobotProject {
  return {version:1,builder,blocks,threshold,updatedAt:new Date().toISOString()};
 }
 function restore(saved:SavedRobotProject){
  setBuilder(saved.builder);
  setBuilderRevision(v=>v+1);
  const mounted=robotMounts.filter((m,i)=>{
   const p=saved.builder.placements[i];
   return p&&Math.hypot(p.x-m.x,p.y-m.y)<1&&p.rotation===0;
  }).map(m=>m.name);
  setParts(mounted);setWiringReady(validateRobotCircuit(saved.builder.wires).ok);
  setBlocks(saved.blocks);setSelectedBlock(null);setThreshold(saved.threshold);setRobot(initialRobot);setRunning(false);setShow3D(false);
  setMessage('Saved robot assembly, wires and obstacles restored.');
 }
 useEffect(()=>{
  let cancelled=false;
  // Restore once after the server-compatible first render (same pattern as the 3D Lab).
  Promise.resolve().then(()=>{
   if(cancelled)return;
   try{
    const raw=localStorage.getItem(ROBOT_PROJECT_KEY);
    if(raw){restore(parseSavedRobotProject(JSON.parse(raw)));setSaveStatus('Your robot project was restored from this browser.');}
    else setSaveStatus('Autosave is on for your robot project.');
   }catch{
    // Do not overwrite a corrupt save before the user has a chance to download a backup.
    setStorageAllowed(false);
    setSaveStatus('Existing robot save could not be opened. Autosave is paused to protect it; you can import a backup.');
   }
   setHydrated(true);
  });
  return ()=>{cancelled=true;};
 // Restore only once when this workspace mounts.
 },[]);
 useEffect(()=>{
  if(!hydrated||!storageAllowed)return;
  // Writing to storage is the effect; the status message follows it asynchronously.
  let ok=true;
  try{localStorage.setItem(ROBOT_PROJECT_KEY,JSON.stringify(snapshot()));}catch{ok=false;}
  queueMicrotask(()=>{
   if(ok)setSaveStatus('Saved automatically on this device.');
   else{setStorageAllowed(false);setSaveStatus('Browser storage is unavailable. Download a project backup.');}
  });
 // Saving follows every change to the project, not its running animation.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[builder,blocks,threshold,hydrated,storageAllowed]);
 function saveNow(){
  try{localStorage.setItem(ROBOT_PROJECT_KEY,JSON.stringify(snapshot()));setStorageAllowed(true);setSaveStatus('Robot project saved. Reopen this browser to continue.');}
  catch{setSaveStatus('Could not save on this device. Download a backup.');}
 }
 function exportProject(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='stembuild-robot-project.json';a.click();URL.revokeObjectURL(url);
 }
 async function importProject(file:File){
  try{
   if(file.size>100_000)throw Error('Project backup is too large.');
   const saved=parseSavedRobotProject(JSON.parse(await file.text()));
   restore(saved);setStorageAllowed(true);setSaveStatus('Robot project imported and autosave resumed.');
  }catch(error){setSaveStatus(error instanceof Error?error.message:'Could not import this project.');}
 }

 useEffect(()=>{
  if(!running)return;
  let raf=0,last=0;
  function frame(t:number){if(last){const dt=Math.min(.05,(t-last)/1000);const uno=realRef.current.mode==='on'?realRef.current.uno.current:null;
   if(uno){
    // The real sketch: the HC-SR04 echo comes from the arena, the L298N inputs move the wheels.
    const d=frontDistance(latest.current.robot,blocks);uno.setUltrasonic(9,8,d<200?d:null);
    const step=uno.run(dt*1000),l=motorSpeed(step,4,5),r=motorSpeed(step,6,7);
    setRobot(s=>stepRobotWheels(s,blocks,dt,l,r));
   }else setRobot(s=>stepRobot(s,blocks,dt,threshold));}last=t;raf=requestAnimationFrame(frame);}
  raf=requestAnimationFrame(frame);return ()=>cancelAnimationFrame(raf);
 },[running,blocks,threshold]);
 useEffect(()=>{
  if(!show3D)return;
  let dead=false,raf=0,renderer:any,controls:any,scene:any,observer:ResizeObserver|undefined;
  const objects:any[]=[];
  async function boot(){try{
   const imp=new Function('url','return import(url)') as (url:string)=>Promise<any>;
   const [T,O]:any[]=await Promise.all([import('three'),import('three/examples/jsm/controls/OrbitControls.js')]);void imp;
   if(dead||!mount.current)return;
   scene=new T.Scene();scene.background=new T.Color(0x1b1d21);
   renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.85;mount.current.replaceChildren(renderer.domElement);
   {const {RoomEnvironment}=await import('three/examples/jsm/environments/RoomEnvironment.js');const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture;scene.environmentIntensity=.55;pm.dispose();}
   const camera=new T.PerspectiveCamera(45,1,.1,1000);camera.position.set(160,240,230);
   controls=new O.OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.minDistance=20;controls.maxDistance=450;
   inspect.current=()=>{const r=latest.current.robot;camera.position.set(r.x+28,32,r.z+38);controls.target.set(r.x,7,r.z);controls.update();};
   scene.add(new T.HemisphereLight(0xffffff,0x2a2622,.6));{const key=new T.DirectionalLight(0xfff6ea,2.6);key.position.set(-120,260,160);scene.add(key);}
   function box(w:number,h:number,d:number,color:number,x=0,y=0,z=0,parent=scene){const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}));m.position.set(x,y,z);parent.add(m);return m;}
   box(200,1,200,0x2b2f35,0,-1,0);scene.add(new T.GridHelper(200,20,0x4b5563,0x353a42));
   for(const [w,d,x,z] of [[204,3,0,-102],[204,3,0,102],[3,200,-102,0],[3,200,102,0]])box(w,10,d,0x5b6470,x,4,z);
   const car=new T.Group();scene.add(car);
   objects.push(...createRobotModels(T,car));
   const blockGroup=new T.Group();scene.add(blockGroup);let key='';
   function resize(){if(!mount.current)return;const {width,height}=mount.current.getBoundingClientRect();renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();}
   observer=new ResizeObserver(resize);observer.observe(mount.current);resize();setView('3D arena');
   function draw(){if(dead)return;const s=latest.current;car.position.set(s.robot.x,0,s.robot.z);car.rotation.y=s.robot.heading;
    const indices=[1,0,4,6,5,3,2];objects.forEach((o,i)=>o.visible=s.parts.includes(robotParts[indices[i]]));renderer.domElement.dataset.robotPosition=JSON.stringify([s.robot.x,s.robot.z]);
    const next=JSON.stringify(s.blocks);if(next!==key){for(const m of [...blockGroup.children]){blockGroup.remove(m);m.geometry.dispose();m.material.dispose();}for(const b of s.blocks)box(b.size,18,b.size,0xda7650,b.x,9,b.z,blockGroup);key=next;}
    controls.update();renderer.render(scene,camera);raf=requestAnimationFrame(draw);
   }draw();
  }catch{if(!dead)setView('Top view · 3D unavailable on this device');}}
  void boot();return ()=>{dead=true;inspect.current=null;cancelAnimationFrame(raf);observer?.disconnect();controls?.dispose();scene?.traverse((o:any)=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose();});renderer?.dispose();renderer?.domElement?.remove();};
 },[show3D]);
 function moveBlock(id:number,x:number,z:number){
  if(running)return;
  setBlocks(current=>repositionObstacle(current,id,x,z,robot));
 }
 function arenaPoint(event:React.PointerEvent<SVGSVGElement>|React.MouseEvent<SVGSVGElement>){
  const matrix=event.currentTarget.getScreenCTM();if(!matrix)return {x:0,z:0};const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());return {x:p.x,z:p.y};
 }
 function addBlock(x:number,z:number){if(running)return;if(!Number.isFinite(x)||!Number.isFinite(z)){setMessage('Enter valid block coordinates.');return;}if(blocks.length>=20){setMessage('Maximum 20 obstacles. Remove one to add another.');return;}x=Math.max(-78,Math.min(78,x));z=Math.max(-78,Math.min(78,z));if(blocks.some(b=>Math.abs(b.x-x)<23&&Math.abs(b.z-z)<23)){setMessage('Choose a clear position for the new block.');return;}if(collides(robot.x,robot.z,[{id:0,x,z,size:22}])){setMessage('Keep blocks clear of the robot.');return;}setBlocks(b=>[...b,{id:Date.now(),x,z,size:22}]);}
 function download(){const url=URL.createObjectURL(new Blob([robotSketch(threshold)],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='stembuild-obstacle-robot.ino';a.click();URL.revokeObjectURL(url);}
 return <section className="robot-lab" id="robot-arena">
  <div className="eyebrow">Robotics · Build and test</div><h2>Obstacle-avoiding robot</h2>
  <p>Assemble a two-wheel Uno robot and add blocks to its test arena. This model tests the generated avoidance logic; arbitrary Arduino code execution and motor electronics are not connected to this arena yet.</p>
  <div className="lab-project-save">
   <p role="status">{saveStatus}</p>{accountStatus?<p className="small muted rk-account">{accountStatus}</p>:null}
   <div className="inline"><button type="button" className="btn" onClick={saveNow} disabled={!hydrated||running}>Save project</button><button type="button" className="btn" onClick={exportProject} disabled={!hydrated}>Download project backup</button>
    <label className="btn">Import project backup<input type="file" accept="application/json,.json" onChange={async e=>{const file=e.target.files?.[0];if(file)await importProject(file);e.target.value='';}} /></label>
   </div>
   <p className="small muted">Autosave restores this assembly, its connections and obstacles after restarting the computer in the same browser. It is not cloud sync; download a backup before clearing browser data or changing devices.</p>
  </div>
  <div className="robot-lab-grid"><aside className="card">{hydrated?<RobotBuilder key={builderRevision} initial={builder} disabled={running} driveBus={driveBus} onChange={(assembled,wired,snapshot)=>{setParts(assembled);setWiringReady(wired);setBuilder(snapshot);}}/>:<p className="muted">Restoring your robot assembly…</p>}</aside>
  <div className="robot-test-pane"><div className="robot-test-toolbar">  <div className="inline"><button className="btn btn-primary" disabled={!ready||running} onClick={()=>{setRunning(true);setMessage('Robot running. Stop to edit the arena.');onStart?.();}}>Start robot</button><button className="btn" onClick={()=>setRunning(false)}>Stop robot</button><button className="btn" onClick={()=>{setRunning(false);setRobot(initialRobot);setBlocks(b=>b.filter(block=>!collides(initialRobot.x,initialRobot.z,[block])));void real.restart();setMessage('Robot reset. Any block covering its starting position was removed.');}}>Reset robot</button></div></div><RealCodeSwitch real={real} disabled={running}/><div className="robot-stage-view"><button className="btn" onClick={()=>{setShow3D(s=>!s);setView(show3D?"Top view · low-data mode":"Loading 3D…");}}>{show3D?"Close robot 3D":"Launch robot 3D"}</button>{show3D?<button className="btn" onClick={()=>inspect.current?.()}>Inspect robot parts</button>:null}{show3D?<div className="robot-view" ref={mount} aria-label="3D robot arena"/>:null}<p className="small muted">{view} · orbit and zoom in 3D. Place obstacles using the top view below.</p>
  <p className="small muted">Tap empty space to add an obstacle. Drag blocks to move them, or focus a block and use arrow keys. Obstacles cannot overlap each other or the robot.</p>
  <svg className="robot-map" viewBox="-100 -100 200 200" role="group" aria-label="Robot top view: add, select and drag obstacles"
   onPointerMove={e=>{if(draggingBlock.current===null)return;const p=arenaPoint(e);moveBlock(draggingBlock.current,p.x,p.z);}}
   onPointerUp={e=>{if(draggingBlock.current!==null){draggingBlock.current=null;setMessage('Obstacle position updated.');if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}}
   onPointerCancel={()=>{draggingBlock.current=null;}}
   onClick={e=>{const target=e.target as SVGElement;if(target.getAttribute('data-arena-background')!=='true')return;const p=arenaPoint(e);addBlock(p.x,p.z);}}>
   <rect data-arena-background="true" x="-99" y="-99" width="198" height="198" fill="#edf2f7" stroke="#64748b"/>
   {blocks.map((block,index)=><rect key={block.id} x={block.x-block.size/2} y={block.z-block.size/2} width={block.size} height={block.size} fill="#da7650"
    stroke={selectedBlock===block.id?"#124da2":"#a84e30"} strokeWidth={selectedBlock===block.id?4:1}
    role="button" tabIndex={running?-1:0} aria-label={`Select obstacle ${index+1}`} aria-pressed={selectedBlock===block.id}
    style={{touchAction:"none",cursor:running?"default":"grab"}}
    onClick={e=>{e.stopPropagation();setSelectedBlock(block.id);}}
    onPointerDown={e=>{if(running)return;e.stopPropagation();setSelectedBlock(block.id);draggingBlock.current=block.id;e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);}}
    onKeyDown={e=>{
     if(running)return;
     if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedBlock(block.id);return;}
     const delta=e.key==="ArrowLeft"?[-5,0]:e.key==="ArrowRight"?[5,0]:e.key==="ArrowUp"?[0,-5]:e.key==="ArrowDown"?[0,5]:null;
     if(delta){e.preventDefault();setSelectedBlock(block.id);moveBlock(block.id,block.x+delta[0],block.z+delta[1]);setMessage('Obstacle moved using keyboard.');}
    }}
   />)}
   <g transform={`translate(${robot.x} ${robot.z}) rotate(${-robot.heading*180/Math.PI})`}>{parts.includes('Robot chassis')?<image href="/illustrations/robot-chassis.svg" x="-8.5" y="-12.5" width="17" height="25"/>:<rect x="-8" y="-12" width="16" height="24" rx="2" fill="none" stroke="var(--brand-navy)" strokeDasharray="2 1"/>}{parts.includes('Two wheels and caster')&&[-10,10].map(x=><svg key={x} x={x-2} y="-4" width="4" height="8" viewBox="0 0 4 8"><rect width="4" height="8" rx="1" fill="#26303a"/>{[1,3,5,7].map(y=><path key={y} d={`M0 ${y}h4`} stroke="#707b85" strokeWidth=".5"/>)}</svg>)}{parts.includes('Arduino Uno')&&<image href="/images/cad/uno.webp" x="-4" y="-7" width="8" height="8"/>}{parts.includes('L298N motor driver')&&<image href="/images/cad/l298n.webp" x="-3" y="1" width="6" height="6"/>}{parts.includes('HC-SR04 ultrasonic sensor')&&<image href="/images/cad/hcsr04.webp" x="-4" y="8" width="8" height="5"/>}{parts.includes('Motor battery pack')&&<image href="/images/cad/battery.webp" x="-4" y="-12" width="8" height="5"/>}<path d={`M0 12V${Math.min(robot.distance+10,75)}`} stroke="#177c55" strokeWidth="2" strokeDasharray="3 2"/></g>
  </svg>
  </div><div className="robot-arena-controls"><div className="inline"><label>Block X (cm)<input type="number" min="-78" max="78" value={blockX} disabled={running} onChange={e=>setBlockX(Number(e.target.value))}/></label><label>Block Z (cm)<input type="number" min="-78" max="78" value={blockZ} disabled={running} onChange={e=>setBlockZ(Number(e.target.value))}/></label></div>
  <div className="inline"><button className="btn" disabled={running} onClick={()=>addBlock(blockX,blockZ)}>Add block</button><button className="btn" disabled={running||selectedBlock===null} onClick={()=>{setBlocks(current=>current.filter(block=>block.id!==selectedBlock));setSelectedBlock(null);setMessage('Selected obstacle removed.');}}>Remove selected block</button><button className="btn" disabled={running||!blocks.length} onClick={()=>{setBlocks(b=>b.slice(0,-1));setSelectedBlock(null);}}>Remove last block</button><button className="btn" disabled={running} onClick={()=>{setBlocks([]);setSelectedBlock(null);}}>Clear blocks</button></div>
  <p role="status">{message}</p><p><strong>{robot.action}</strong> · sensor {robot.distance.toFixed(0)} cm · {blocks.length}/20 obstacles</p>
  <label>Avoidance distance: {threshold} cm<input type="range" min="15" max="50" value={threshold} disabled={running} onChange={e=>setThreshold(Number(e.target.value))}/></label>

  <h3>3. Take the program to your Uno</h3><p className="small muted">Changing avoidance distance updates both this preview and the exported sketch. The arena simplifies speed, traction and ultrasonic sensing; test the physical robot separately.</p><button className="btn" onClick={download}>Download robot .ino</button><button className="btn" onClick={()=>openBuildSheet(buildSheetHtml({title:'Obstacle-avoiding robot',summary:'An ultrasonic sensor spots blocks; the robot turns before it hits them.',layout:obstacleLayout(),names:(id)=>robotMounts.find(m=>OBSTACLE_IDS[m.name]===id)?.name??id,code:robotSketch(threshold),wires:requiredRobotNets.map(([a,b])=>({from:terminalLabel(a),to:terminalLabel(b),why:/GND|−/.test(a+b)?'Ground: every part shares 0 V.':/5V|VCC|VS|\+/.test(a+b)?'Power.':'Signal or motor connection.'}))}))}>Print build sheet</button><button className="btn" onClick={()=>void openRobotInWorkshop(obstacleLayout(),'Obstacle-avoiding robot')}>Open in 3D Workshop (CAD)</button><details><summary>View generated Arduino code</summary><pre className="robot-code">{robotSketch(threshold)}</pre></details>
  </div></div></div>
 </section>;
}
