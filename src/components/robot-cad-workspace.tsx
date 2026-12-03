"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {lockCADParts} from '@/lib/cad-groups';
import {CADPanelTabs} from './cad-panel-tabs';
import {CADPrecisionTools} from './cad-precision-tools';
import Image from 'next/image';
import {createRobotModels} from '@/lib/robot-models';
import {cadLibrary,createLibraryModel} from "@/lib/cad-component-library";
import {cadPartName,cadPins,cadNames,defaultAssembly,robotTemplate,removeCADPart,editCADPart,parseAssembly,type CADAssembly,type CADCircuitId} from '@/lib/robot-cad';

import {checkCADCircuit} from '@/lib/cad-circuit-test';
import {defaultLedSketch} from '@/lib/lab3d';
import {cadCircuitProjects,cadProject,cadCircuitExample} from '@/lib/cad-projects';
import {cadTerminalPosition} from '@/lib/cad-terminals';

export function RobotCADWorkspace({active=true}:{active?:boolean}){
 const [history,setHistory]=useState<{past:CADAssembly[];current:CADAssembly;future:CADAssembly[]}>({past:[],current:defaultAssembly(),future:[]});
 const [browserTab,setBrowserTab]=useState<'parts'|'assembly'>('parts');
 const [inspectorTab,setInspectorTab]=useState<'inspect'|'wire'|'test'>('inspect');
 const [mobilePanel,setMobilePanel]=useState<'browser'|'inspector'>('browser');
 const projectMenu=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  const close=(event:PointerEvent)=>{if(projectMenu.current&&!projectMenu.current.contains(event.target as Node))projectMenu.current.open=false;};
  document.addEventListener('pointerdown',close);return ()=>document.removeEventListener('pointerdown',close);
 },[]);
 const assembly=history.current;
 const [batchSelection,setBatchSelection]=useState<{revision:typeof history;ids:number[]}|null>(null);
 const batchIds=useMemo(()=>batchSelection?.revision===history?batchSelection.ids:[],[batchSelection,history]);
 const [selectedRaw,setSelected]=useState(0),[enabled,setEnabled]=useState(false),[mode,setMode]=useState<'translate'|'rotate'>('translate');
 const selected=Math.max(0,Math.min(selectedRaw,history.current.parts.length-1));
 const [running,setRunning]=useState(false),[ledOn,setLedOn]=useState(false),[pressed,setPressed]=useState(false);
 const [sound,setSound]=useState(false),[volume,setVolume]=useState(20);
 const audio=useRef<AudioContext|null>(null);
 const circuit=checkCADCircuit(history.current),project=cadProject(circuit.kind);
 const playing=running&&active&&circuit.ready;
 const lightOn=playing&&(circuit.kind==='battery'||(circuit.kind==='button'?pressed:circuit.kind==='blink'&&ledOn));
 const alarmActive=playing&&circuit.kind==='alarm'&&pressed;
 const alarmOn=alarmActive&&sound;
 useEffect(()=>{if(!alarmOn||!audio.current)return;const context=audio.current,oscillator=context.createOscillator(),gain=context.createGain();oscillator.type='square';oscillator.frequency.value=1000;gain.gain.setValueAtTime(volume/100*.08,context.currentTime);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();return ()=>{oscillator.stop();oscillator.disconnect();gain.disconnect();};},[alarmOn,volume]);
 useEffect(()=>()=>{void audio.current?.close();},[]);
 async function toggleSound(){if(sound){setSound(false);return;}try{audio.current??=new AudioContext();await audio.current.resume();setSound(true);setStatus('Sound enabled. Press the test button while the checked alarm is running.');}catch{setStatus('Audio is unavailable in this browser. The visual alarm still works.');}}
 useEffect(()=>{if(!running||!active||!circuit.ready||circuit.kind!=='blink')return;let timer:ReturnType<typeof setTimeout>;let on=true;const tick=()=>{setLedOn(on);timer=setTimeout(()=>{on=!on;tick();},Math.max(50,on?circuit.sketch.highDelayMs:circuit.sketch.lowDelayMs));};timer=setTimeout(tick,0);return ()=>clearTimeout(timer);},[running,active,circuit.ready,circuit.kind,circuit.sketch.highDelayMs,circuit.sketch.lowDelayMs]);
 const [wireMode,setWireMode]=useState(false),[wireColor,setWireColor]=useState('#297aad');
 const [search,setSearch]=useState(''),[wireStart,setWireStart]=useState<{index:number;pin:string}|null>(null);
 const pendingTerminal=useRef<{index:number;pin:string}|null>(null);
 const chooseTerminal=useCallback((value:{index:number;pin:string}|null)=>{pendingTerminal.current=value;setWireStart(value);},[]);
 // The edits remain in React state when another workspace is selected.
 // Unmount the active WebGL renderer to avoid wasting GPU/battery on phones.
 useEffect(()=>{const timer=setTimeout(()=>{if(!active){setEnabled(false);setRunning(false);setLedOn(false);setPressed(false);}},0);return ()=>clearTimeout(timer);},[active]);

 const [unit,setUnit]=useState<'mm'|'cm'>('mm');
 const [stepMm,setStepMm]=useState(5),[angleStep,setAngleStep]=useState(15);
 const scale=unit==='mm'?10:1;
 const [status,setStatus]=useState('Launch 3D to edit the assembly directly.'),[snap,setSnap]=useState(true);
 const mount=useRef<HTMLDivElement>(null),latest=useRef({assembly:history.current,batchIds,selected,mode,snap,stepMm,angleStep,ledOn:false,alarmActive:false,canPress:false,wireMode:false,wireStart:null as {index:number;pin:string}|null});
 const commitRef=useRef<(a:CADAssembly)=>void>(()=>{}),selectRef=useRef(setSelected);
 const terminalAction=useRef<(index:number,pin:string,reset?:boolean)=>void>(()=>{});
 const cameraAction=useRef<((view:string)=>void)|null>(null);
 const [fit,setFit]=useState('Contact check not run.'),[dimensions,setDimensions]=useState('Launch 3D to measure the rendered part.');
 const fitAction=useRef<(()=>void)|null>(null);

 const [restored,setRestored]=useState(false),[autosaveAllowed,setAutosaveAllowed]=useState(true);
 const [autosaveStatus,setAutosaveStatus]=useState('Checking for saved CAD work…');
 // Auto-restore from the last edit; retain the older manual-save slot unchanged
 // so Save assembly / Load assembly continue to work as snapshots.
 useEffect(()=>{
  const timer=setTimeout(()=>{
  try{
   const raw=localStorage.getItem('stembuild-robot-cad-autosave-v1')??localStorage.getItem('stembuild-robot-cad-v1');
   if(raw){
    setHistory({past:[],current:parseAssembly(JSON.parse(raw)),future:[]});
    setAutosaveStatus('Your last CAD assembly was restored.');
   }else setAutosaveStatus('Autosave enabled for CAD edits.');
  }catch{
   setAutosaveAllowed(false);
   setAutosaveStatus('Could not restore the saved CAD file. Existing data has been kept; import a backup.');
  }
  setRestored(true);
  },0);return ()=>clearTimeout(timer);
 },[]);
 useEffect(()=>{
  if(!restored||!autosaveAllowed)return;
  const timer=setTimeout(()=>{
  try{
   localStorage.setItem('stembuild-robot-cad-autosave-v1',JSON.stringify(history.current));
   setAutosaveStatus('CAD changes saved automatically on this device.');
  }catch{
   setAutosaveAllowed(false);
   setAutosaveStatus('Browser storage is unavailable. Export an assembly backup.');
  }
  },100);return ()=>clearTimeout(timer);
 },[history,restored,autosaveAllowed]);

 const persist=useCallback((a:CADAssembly)=>{if(!restored||!autosaveAllowed)return;try{localStorage.setItem('stembuild-robot-cad-autosave-v1',JSON.stringify(a));setAutosaveStatus('CAD changes saved automatically on this device.');}catch{setAutosaveAllowed(false);setAutosaveStatus('Browser storage is unavailable. Export an assembly backup.');}},[restored,autosaveAllowed]);
 function stopTest(){setRunning(false);setLedOn(false);setPressed(false);setStatus('Circuit preview stopped.');}
 const commit=useCallback((a:CADAssembly)=>{setStatus('CAD edit saved. Circuit preview stopped; check the connections before running again.');pendingTerminal.current=null;setRunning(false);setLedOn(false);setPressed(false);setWireStart(null);persist(a);setHistory(h=>({past:[...h.past,h.current].slice(-50),current:a,future:[]}));},[persist]);
 const connectTerminal=useCallback((index:number,pin:string)=>{
  const start=pendingTerminal.current;
  if(!assembly.parts[index]?.visible||!cadPins(assembly.parts,index).includes(pin))return;
  setSelected(index);
  if(start&&(!assembly.parts[start.index]?.visible||!cadPins(assembly.parts,start.index).includes(start.pin))){chooseTerminal(null);setStatus('Choose a new wire endpoint.');return;}
  if(!start){chooseTerminal({index,pin});setStatus(`Choose a second terminal to connect ${cadPartName(assembly.parts,index)} ${pin}.`);return;}
  if(start.index===index&&start.pin===pin){chooseTerminal(null);return;}
  const ws=assembly.wires??[];
  if(ws.length>=300){setStatus('This assembly supports up to 300 wires.');return;}
  const duplicate=ws.some(w=>(w.from===start.index&&w.fromPin===start.pin&&w.to===index&&w.toPin===pin)||(w.to===start.index&&w.toPin===start.pin&&w.from===index&&w.fromPin===pin));
  if(!duplicate){commit(parseAssembly({...assembly,wires:[...ws,{from:start.index,fromPin:start.pin,to:index,toPin:pin,color:wireColor}]}));setStatus('Cable connected. Check your circuit, then run the supported preview.');}else setStatus('These terminals already have a cable.');
  chooseTerminal(null);
 },[assembly,wireColor,commit,chooseTerminal]);
 function connectPin(pin:string){connectTerminal(selected,pin);}

 useEffect(()=>{latest.current={assembly:history.current,batchIds,selected,mode,snap,stepMm,angleStep,ledOn:lightOn,alarmActive,canPress:playing&&(circuit.kind==='button'||circuit.kind==='alarm'),wireMode,wireStart};terminalAction.current=(index,pin,reset)=>{if(reset)chooseTerminal(null);connectTerminal(index,pin);};commitRef.current=commit;selectRef.current=setSelected;},[history,batchIds,selected,mode,snap,stepMm,angleStep,running,active,ledOn,commit,wireMode,wireStart,wireColor,connectTerminal,chooseTerminal,lightOn,alarmActive,playing,circuit.kind]);
 useEffect(()=>{
  if(!enabled)return;let dead=false,raf=0,renderer:any,scene:any,orbit:any,gizmo:any,observer:ResizeObserver|undefined;
  let down:{x:number;y:number}|null=null;let dragging=false;
  async function boot(){try{
   const imp=new Function('url','return import(url)') as (url:string)=>Promise<any>;
   const [T,O,C]=await Promise.all([imp('https://esm.sh/three@0.180.0'),imp('https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js'),imp('https://esm.sh/three@0.180.0/examples/jsm/controls/TransformControls.js')]);
   if(dead||!mount.current)return;
   scene=new T.Scene();scene.background=new T.Color(0xeaf0f5);
   renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));mount.current.replaceChildren(renderer.domElement);
   const camera=new T.PerspectiveCamera(42,1,.1,500);camera.position.set(35,35,45);
   orbit=new O.OrbitControls(camera,renderer.domElement);orbit.target.set(0,6,0);orbit.enableDamping=true;orbit.minDistance=2;orbit.maxDistance=160;
   scene.add(new T.HemisphereLight(0xffffff,0x687c91,3));scene.add(new T.GridHelper(60,60,0x718ca3,0xbdccd8));scene.add(new T.AxesHelper(18));
   const car=new T.Group();scene.add(car);let objects:any[]=[];let bases:any[]=[];let assemblyVersion=0;const wireGroup=new T.Group();scene.add(wireGroup);let wireKey="";const terminals=new T.Group();scene.add(terminals);let terminalKey='';const selectionBoxes:any[]=[];
   let draggedPin:{index:number;pin:string}|null=null;
   const preview=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x297aad}));preview.visible=false;scene.add(preview);
   function terminalPoint(index:number,pin:string){return objects[index].localToWorld(new T.Vector3(...cadTerminalPosition(latest.current.assembly.parts,index,pin)));}
   function dispose(o:any){o.traverse((m:any)=>{m.geometry?.dispose();m.material?.map?.dispose();m.material?.dispose();});}
   gizmo=new C.TransformControls(camera,renderer.domElement);gizmo.setSpace('world');scene.add(gizmo.getHelper());
   gizmo.addEventListener('dragging-changed',(e:any)=>{dragging=e.value;orbit.enabled=!e.value;});
   gizmo.addEventListener('mouseUp',()=>{const l=latest.current,o=objects[l.selected];if(!o)return;const part={...l.assembly.parts[l.selected],offset:[o.position.x-bases[l.selected].x,o.position.y-bases[l.selected].y,o.position.z-bases[l.selected].z] as [number,number,number],rotation:[o.rotation.x*180/Math.PI,o.rotation.y*180/Math.PI,o.rotation.z*180/Math.PI] as [number,number,number]};try{commitRef.current(editCADPart(l.assembly,l.selected,part));}catch(error){setStatus(error instanceof Error?error.message:'Move exceeds the supported assembly range.');}});
   const ray=new T.Raycaster();
   function hitTerminal(e:PointerEvent){const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);return latest.current.wireMode?ray.intersectObjects(terminals.children).find((h:any)=>h.object.visible)?.object.userData:null;}
   renderer.domElement.addEventListener('pointerdown',(e:PointerEvent)=>{if(e.button!==0)return;down={x:e.clientX,y:e.clientY};const pin=hitTerminal(e);if(pin){draggedPin=pin;orbit.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);}});
   renderer.domElement.addEventListener('pointermove',(e:PointerEvent)=>{const pin=hitTerminal(e);renderer.domElement.title=pin?`${cadPartName(latest.current.assembly.parts,pin.index)} · ${pin.pin}`:'';renderer.domElement.style.cursor=pin?'crosshair':latest.current.wireMode?'default':'grab';if(!draggedPin)return;const a=terminalPoint(draggedPin.index,draggedPin.pin);const b=pin?terminalPoint(pin.index,pin.pin):ray.ray.at(a.distanceTo(camera.position),new T.Vector3());const mid=a.clone().add(b).multiplyScalar(.5);mid.y+=2;preview.geometry.dispose();preview.geometry=new T.BufferGeometry().setFromPoints(new T.QuadraticBezierCurve3(a,mid,b).getPoints(24));preview.visible=true;});
   function endDrag(){draggedPin=null;preview.visible=false;orbit.enabled=true;down=null;}
   renderer.domElement.addEventListener('pointercancel',endDrag);
   renderer.domElement.addEventListener('pointerup',(e:PointerEvent)=>{
    const pin=hitTerminal(e);const moved=down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>4;
    if(draggedPin){const from=draggedPin;if(moved&&pin&&(pin.index!==from.index||pin.pin!==from.pin)){terminalAction.current(from.index,from.pin,true);terminalAction.current(pin.index,pin.pin);}else if(!moved&&pin)terminalAction.current(pin.index,pin.pin);else setStatus('Cable cancelled. Drop on another terminal marker to connect.');endDrag();if(renderer.domElement.hasPointerCapture(e.pointerId))renderer.domElement.releasePointerCapture(e.pointerId);return;}
    if(!down||moved||gizmo.axis){down=null;return;}const hits=ray.intersectObjects(objects,true).filter((h:any)=>h.object.isMesh);for(const h of hits){let p=h.object;while(p&&p.parent!==car)p=p.parent;const i=objects.indexOf(p);if(i>=0&&objects[i].visible){selectRef.current(i);if(latest.current.canPress&&latest.current.assembly.parts[i]?.kind==='button')setPressed(value=>!value);break;}}down=null;
   });
   cameraAction.current=(view)=>{const damping=orbit.enableDamping;orbit.enableDamping=false;orbit.update();camera.updateMatrixWorld(true);orbit.enableDamping=damping;camera.up.set(0,1,0);if(view==='Selected'||view==='Fit assembly'){scene.updateMatrixWorld(true);const box=new T.Box3();for(const [i,o] of objects.entries())if(o.visible&&(view==='Fit assembly'||i===latest.current.selected))box.union(new T.Box3().setFromObject(o));if(!box.isEmpty()){const target=box.getCenter(new T.Vector3());const size=box.getSize(new T.Vector3());const distance=Math.max(3,Math.max(size.x/camera.aspect,size.y,size.z)*1.8);orbit.target.copy(target);camera.position.copy(target).add(new T.Vector3(0,distance*.8,distance));orbit.update();camera.updateMatrixWorld(true);}return;}if(view==='Top'){camera.position.set(0,65,0);camera.up.set(0,0,-1);}else if(view==='Front')camera.position.set(0,8,65);else if(view==='Side')camera.position.set(65,8,0);else camera.position.set(35,35,45);orbit.target.set(0,6,0);orbit.update();camera.updateMatrixWorld(true);};
   fitAction.current=()=>{scene.updateMatrixWorld(true);const boxes=objects.map((o:any)=>new T.Box3().setFromObject(o));const pairs:string[]=[];const indices=latest.current.assembly.version===1?[1,2,3,4]:objects.map((_,i)=>i);for(const i of indices)for(const j of indices)if(j>i&&objects[i]?.visible&&objects[j]?.visible&&boxes[i].intersectsBox(boxes[j]))pairs.push(`${cadPartName(latest.current.assembly.parts,i)} / ${cadPartName(latest.current.assembly.parts,j)}`);setFit(pairs.length?`Possible electronics overlap: ${pairs.join('; ')}`:'No electronics bounding-box overlaps detected.');};
   function resize(){if(!mount.current)return;const r=mount.current.getBoundingClientRect();renderer.setSize(r.width,r.height);camera.aspect=r.width/r.height;camera.updateProjectionMatrix();}observer=new ResizeObserver(resize);observer.observe(mount.current);resize();setStatus('3D assembly ready. Select a part and drag an axis handle.');
   let dimensionKey='';let fitCount=-1;
   function draw(){if(dead)return;const l=latest.current;
    if(assemblyVersion!==l.assembly.version){for(const o of objects){car.remove(o);dispose(o);}objects=[];bases=[];assemblyVersion=l.assembly.version;if(assemblyVersion===1){objects=createRobotModels(T,car);bases=objects.map(o=>o.position.clone());}}
    for(let i=assemblyVersion===1?7:0;i<Math.max(objects.length,l.assembly.parts.length);i++){const kind=l.assembly.parts[i]?.kind;if(objects[i]?.userData.catalogKind!==kind){if(objects[i]){car.remove(objects[i]);dispose(objects[i]);}if(kind){const o=createLibraryModel(T,kind);o.userData.catalogKind=kind;car.add(o);objects[i]=o;bases[i]=new T.Vector3();}}}objects.length=l.assembly.parts.length;bases.length=l.assembly.parts.length;
    objects.forEach((o:any,i:number)=>{const p=l.assembly.parts[i];o.visible=p.visible;if(!(dragging&&i===l.selected)){o.position.copy(bases[i]).add(new T.Vector3(...p.offset));o.rotation.set(...p.rotation.map(n=>n*Math.PI/180));}});
    if(fitCount!==objects.length){fitCount=objects.length;cameraAction.current?.('Fit assembly');}
    if(!l.wireMode&&!l.assembly.parts[l.selected]?.locked&&objects[l.selected]?.visible){if(gizmo.object!==objects[l.selected])gizmo.attach(objects[l.selected]);}else gizmo.detach();gizmo.setMode(l.mode);gizmo.setTranslationSnap(l.snap?l.stepMm/10:null);gizmo.setRotationSnap(l.snap?l.angleStep*Math.PI/180:null);
    const wk=JSON.stringify([l.assembly.parts,l.assembly.wires]);if(wk!==wireKey&&!dragging){for(const o of [...wireGroup.children]){wireGroup.remove(o);dispose(o);}car.updateMatrixWorld(true);for(const w of l.assembly.wires??[]){if(!objects[w.from].visible||!objects[w.to].visible)continue;const a=terminalPoint(w.from,w.fromPin),b=terminalPoint(w.to,w.toPin);const mid=a.clone().add(b).multiplyScalar(.5);mid.y+=3;const curve=new T.QuadraticBezierCurve3(a,mid,b);wireGroup.add(new T.Mesh(new T.TubeGeometry(curve,16,.06,5,false),new T.MeshStandardMaterial({color:w.color})));}wireKey=wk;}
    const tk=JSON.stringify(l.assembly.parts.map(p=>p.kind??'template'));if(tk!==terminalKey){for(const o of [...terminals.children]){terminals.remove(o);dispose(o);}l.assembly.parts.forEach((_,index)=>cadPins(l.assembly.parts,index).forEach(pin=>{const marker=new T.Mesh(new T.SphereGeometry(.16,10,8),new T.MeshBasicMaterial({color:0x168b9c,depthTest:false}));marker.userData={index,pin};marker.renderOrder=10;terminals.add(marker);}));terminalKey=tk;}
    car.updateMatrixWorld(true);for(const marker of terminals.children){const {index,pin}=marker.userData;marker.visible=l.wireMode&&!!objects[index]?.visible;if(marker.visible){marker.position.copy(terminalPoint(index,pin));const pending=l.wireStart?.index===index&&l.wireStart?.pin===pin;marker.material.color.setHex(pending?0xf5b437:0x168b9c);marker.scale.setScalar(pending?1.5:1);}}
    while(selectionBoxes.length>l.batchIds.length){const helper=selectionBoxes.pop();scene.remove(helper);dispose(helper);}
    while(selectionBoxes.length<l.batchIds.length){const helper=new T.Box3Helper(new T.Box3(),0x297aad);helper.material.depthTest=false;helper.renderOrder=9;selectionBoxes.push(helper);scene.add(helper);}
    selectionBoxes.forEach((helper:any,i:number)=>{const object=objects[l.batchIds[i]];helper.visible=!!object?.visible;if(helper.visible)helper.box.setFromObject(object);});
    renderer.domElement.dataset.cadBatchHighlights=String(selectionBoxes.filter(helper=>helper.visible).length);
    const dk=JSON.stringify([l.selected,l.assembly.parts[l.selected]]);if(objects[l.selected]&&dk!==dimensionKey&&!dragging){scene.updateMatrixWorld(true);const bounds=new T.Box3();objects[l.selected].traverse((m:any)=>{if(m.isMesh){m.geometry.computeBoundingBox();bounds.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));}});const size=bounds.getSize(new T.Vector3());setDimensions(`Rendered bounds: ${(size.x*10).toFixed(2)} × ${(size.y*10).toFixed(2)} × ${(size.z*10).toFixed(2)} mm (X × Y × Z).`);dimensionKey=dk;}
    renderer.domElement.dataset.cadGizmoAttached=gizmo.object?'true':'false';renderer.domElement.dataset.cadLocked=l.assembly.parts[l.selected]?.locked?'true':'false';renderer.domElement.dataset.cadPosition=JSON.stringify(objects[l.selected]?.position.toArray()??[]);renderer.domElement.dataset.cadSelection=cadPartName(l.assembly.parts,l.selected);renderer.domElement.dataset.cadOffset=JSON.stringify(l.assembly.parts[l.selected]?.offset??[]);objects.forEach((o,i)=>{if(l.assembly.parts[i]?.kind==='led')o.traverse((m:any)=>{if(m.material?.emissive&&m.material.color?.getHex()===0xc43b43){m.material.emissive.setHex(l.ledOn?0x8f160d:0);}});});objects.forEach((o,i)=>{if(l.assembly.parts[i]?.kind==='buzzer')o.traverse((m:any)=>{if(m.material?.emissive)m.material.emissive.setHex(l.alarmActive?0x164e65:0);});});renderer.domElement.dataset.cadAlarm=l.alarmActive?'on':'off';renderer.domElement.dataset.cadLed=l.ledOn?'on':'off';renderer.domElement.dataset.cadWires=String(l.assembly.wires?.length??0);renderer.domElement.dataset.cadTerminals=String(terminals.children.filter((m:any)=>m.visible).length);orbit.update();renderer.render(scene,camera);raf=requestAnimationFrame(draw);
   }draw();
  }catch{if(!dead)setStatus('3D could not load. Coordinate editing and assembly export remain available.');}}
  void boot();return ()=>{dead=true;cancelAnimationFrame(raf);observer?.disconnect();gizmo?.dispose();orbit?.dispose();cameraAction.current=null;fitAction.current=null;scene?.traverse((o:any)=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose();});renderer?.dispose();renderer?.domElement?.remove();};
 },[enabled]);
 const part=history.current.parts[selected];

 function nudgeSelected(axis:number,amount:number){
  if(!part||part.locked)return;
  const offset=[...part.offset] as [number,number,number];
  const value=Math.round((offset[axis]+amount)*100)/100;
  if(value<-360||value>360){setStatus('This part exceeds the supported movement range.');return;}
  offset[axis]=value;
  commit(editCADPart(history.current,selected,{...part,offset}));
  setStatus(`${cadPartName(history.current.parts,selected)} moved ${amount>0?"+":""}${amount*10} mm on ${["X","Y","Z"][axis]}.`);
 }
 function save(){try{localStorage.setItem('stembuild-robot-cad-v1',JSON.stringify(history.current));setStatus('Assembly saved on this device.');}catch{setStatus('Device saving unavailable. Export the assembly instead.');}}
 function load(){try{const raw=localStorage.getItem('stembuild-robot-cad-v1');if(!raw)throw Error('No assembly saved on this device.');commit(parseAssembly(JSON.parse(raw)));setStatus('Saved assembly loaded.');}catch(e){setStatus(e instanceof Error?e.message:'Cannot load this assembly.');}}
 function exportFile(){const url=URL.createObjectURL(new Blob([JSON.stringify(history.current,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='stembuild-robot-assembly.json';a.click();URL.revokeObjectURL(url);}
 return <section className="robot-cad cad-shell card" id="robot-cad" data-mobile-panel={mobilePanel} onKeyDown={event=>{if(event.key==='Escape'&&projectMenu.current?.open){event.stopPropagation();projectMenu.current.open=false;projectMenu.current.querySelector('summary')?.focus();}}}>
 <header className="cad-app-header"><div className="cad-app-title"><span className="cad-app-mark" aria-hidden="true">◇</span><div><h2>CAD workspace</h2><span>Design · wire · test</span></div></div><div className="cad-document-state" data-error={!autosaveAllowed} title={autosaveStatus}><span aria-hidden="true">●</span> {autosaveAllowed?'Local project':'Backup needed'}</div><details className="cad-project-menu" ref={projectMenu}><summary>Project setup <span aria-hidden="true">⌄</span></summary><div className="cad-project-toolbar" onClick={event=>{if((event.target as HTMLElement).closest('button')&&projectMenu.current){projectMenu.current.open=false;projectMenu.current.querySelector('summary')?.focus();}}}><h3>Start with a project</h3><button className="btn" onClick={()=>{commit(robotTemplate());setSelected(1);setStatus("Optional robot template loaded. Undo restores your previous project.");}}>Load robot template</button><button className="btn" onClick={()=>{commit(cadCircuitExample('blink'));setSelected(0);setStatus('Working LED example loaded. Run circuit preview to test it. Undo restores your previous project.');}}>Load LED circuit example</button><label className="cad-project-picker">CAD test project<select aria-label="CAD test project" value={circuit.kind} onChange={e=>{const id=e.target.value as CADCircuitId;commit({...assembly,circuit:id,code:id==='blink'?defaultLedSketch:cadProject(id).code});setStatus('Project selected. Start empty or load its circuit example. Undo keeps previous work available.');}}>{cadCircuitProjects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button className="btn" onClick={()=>{commit(cadCircuitExample(circuit.kind));setSelected(0);setStatus(`${project.name} example loaded. Check and run it; Undo restores previous work.`);}}>Load selected circuit example</button><button className="btn" onClick={()=>{commit(cadCircuitExample(circuit.kind,false));setSelected(0);setStatus('Empty circuit project ready. Add the required components, then follow the connection schedule.');}}>Start empty circuit project</button><p>Examples replace the current table. Undo restores your work.</p></div></details></header>
 <div className="cad-command-bar"><div className="cad-new-action"><button aria-label="New empty project" className="btn" onClick={()=>{commit(defaultAssembly());setSelected(0);setStatus("Empty project ready. Add your first component from the library. Previous work can be restored with Undo.");}}>New</button></div><div className="inline"><button aria-label="Undo CAD edit" className="btn" disabled={!history.past.length} onClick={()=>{stopTest();chooseTerminal(null);const next={past:history.past.slice(0,-1),current:history.past.at(-1)!,future:[history.current,...history.future]};persist(next.current);setHistory(next);}}>Undo</button><button aria-label="Redo CAD edit" className="btn" disabled={!history.future.length} onClick={()=>{stopTest();chooseTerminal(null);const next={past:[...history.past,history.current],current:history.future[0],future:history.future.slice(1)};persist(next.current);setHistory(next);}}>Redo</button><button aria-label="Save assembly" className="btn" onClick={save}>Save</button><button aria-label="Load assembly" className="btn" onClick={load}>Open</button><button aria-label="Export assembly" className="btn" onClick={exportFile}>Export</button><label className="btn">Import assembly<input type="file" accept="application/json,.json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>100000)throw Error('Assembly file is too large.');commit(parseAssembly(JSON.parse(await f.text())));setStatus('Assembly imported.');}catch(err){setStatus(err instanceof Error?err.message:'Import failed.');}e.target.value='';}}/></label></div><span className="cad-command-hint">Assembly editor / {unit}</span></div>
 <div className="cad-mobile-switch"><button type="button" aria-pressed={mobilePanel==='browser'} onClick={()=>setMobilePanel('browser')}>Components &amp; assembly</button><button type="button" aria-pressed={mobilePanel==='inspector'} onClick={()=>setMobilePanel('inspector')}>Inspector &amp; testing</button></div>
 <div className="cad-workspace-layout">
 <aside className="cad-library-panel" aria-label="CAD component browser"><CADPanelTabs label="CAD browser" prefix="cad-browser" value={browserTab} onChange={setBrowserTab} items={[{id:'parts',label:'Components'},{id:'assembly',label:`Assembly (${assembly.parts.length})`}]}/><div className="cad-browser-content" id="cad-browser-panel-parts" role="tabpanel" aria-labelledby="cad-browser-tab-parts" hidden={browserTab!=='parts'}><details className="cad-required"><summary>Parts for {project.name}</summary><ul>{project.parts.map(p=><li key={p.id}>{p.name}</li>)}</ul></details><label>Search components<input value={search} onChange={e=>setSearch(e.target.value)}/></label><p className="small muted">{cadLibrary.length} components · educational models</p><div className="cad-library">{cadLibrary.filter(c=>`${c.name} ${c.category}`.toLowerCase().includes(search.toLowerCase())).map(c=><button className="btn" key={c.id} disabled={history.current.parts.length>=100} onClick={()=>{const index=history.current.parts.length;commit(parseAssembly({...history.current,parts:[...history.current.parts,{kind:c.id,offset:[(index%4)*7,0,Math.floor(index/4)*7],rotation:[0,0,0],visible:true}]}));setSelected(index);}} aria-label={`Add ${c.name}`}><Image src={`/images/cad/${c.id}.webp`} alt="" width={120} height={90} unoptimized loading="lazy"/>{c.name}<small>{c.category}</small></button>)}</div></div><div className="cad-browser-content" id="cad-browser-panel-assembly" role="tabpanel" aria-labelledby="cad-browser-tab-assembly" hidden={browserTab!=='assembly'}><CADPrecisionTools assembly={assembly} ids={batchIds} onBatchSelect={ids=>setBatchSelection({revision:history,ids})} selected={selected} onSelect={setSelected} onCommit={commit} onStatus={setStatus} stepMm={stepMm}/></div></aside>
 <div className="cad-stage-panel"><div className="cad-stage-heading"><span>ASSEMBLY VIEW</span><span>{assembly.parts.length} parts · {assembly.wires?.length??0} wires</span></div><div className="inline"><button className="btn btn-primary" onClick={()=>setEnabled(v=>!v)}>{enabled?'Close CAD view':'Launch CAD workspace'}</button><button className="btn" aria-pressed={wireMode} onClick={()=>{setWireMode(v=>!v);setInspectorTab('wire');setMobilePanel('inspector');chooseTerminal(null);}}>Wire mode</button>{['Top','Front','Side','Perspective','Selected','Fit assembly'].map(v=><button className="btn" key={v} disabled={!enabled} onClick={()=>cameraAction.current?.(v)}>{v==='Selected'?'Zoom selected':v==='Fit assembly'?v:`${v} view`}</button>)}</div>
 {enabled?<div className="robot-cad-canvas" ref={mount} aria-label="3D CAD assembly workspace"/>:<div className="cad-launch-placeholder"><strong>Your assembly starts here</strong><p>Add components, position them precisely and connect their terminals. Launch 3D when you’re ready.</p></div>}

<div className="cad-run-bar"><div className="inline"><button aria-label="Check circuit" className="btn" onClick={()=>{stopTest();setStatus(circuit.message);}}>Check</button><button aria-label="Run circuit preview" className="btn btn-primary" disabled={!circuit.ready||!active} onClick={()=>{setPressed(false);setRunning(true);setStatus(`${project.name} preview running.`);}}>Run preview</button><button aria-label="Stop circuit preview" className="btn" onClick={stopTest}>Stop</button></div><p className="cad-output" aria-live="polite">{circuit.kind==='alarm'?`Piezo ${alarmActive?'ACTIVE':'inactive'}`:`LED ${lightOn?'ON':'OFF'}`} · {playing?'preview running':'preview stopped'}</p></div></div>
 <aside className="cad-wiring-panel" aria-label="CAD inspector"><CADPanelTabs label="CAD inspector" prefix="cad-inspector" value={inspectorTab} onChange={setInspectorTab} items={[{id:'inspect',label:'Inspect'},{id:'wire',label:'Wiring'},{id:'test',label:'Test & code'}]}/><div className="cad-inspector-content" id="cad-inspector-panel-inspect" role="tabpanel" aria-labelledby="cad-inspector-tab-inspect" hidden={inspectorTab!=='inspect'}><details className="cad-properties" open><summary>Selected component · position and rotation</summary><div className="cad-precision-toolbar" role="group" aria-label="CAD precision settings"><label>Display units<select aria-label="CAD display units" value={unit} onChange={e=>setUnit(e.target.value as 'mm'|'cm')}><option value="mm">Millimetres (mm)</option><option value="cm">Centimetres (cm)</option></select></label><label>Move step<select aria-label="CAD movement step" value={stepMm} onChange={e=>setStepMm(Number(e.target.value))}>{[1,2,5,10].map(n=><option key={n} value={n}>{n} mm</option>)}</select></label><label>Rotation step<select aria-label="CAD rotation step" value={angleStep} onChange={e=>setAngleStep(Number(e.target.value))}>{[1,5,15,45,90].map(n=><option key={n} value={n}>{n}°</option>)}</select></label></div>{part?<><h3>{cadPartName(history.current.parts,selected)}</h3><button className="btn" onClick={()=>commit(lockCADParts(assembly,[selected],!part.locked))}>{part.locked?'Unlock selected part':'Lock selected part'}</button>{part.locked&&<p className="cad-lock-notice">Position locked · unlock to move, rotate, reset or remove. Wiring and visibility are still editable.</p>}<p className="small muted">{dimensions}</p>
 <div className="inline"><button className="btn" disabled={!!part.locked} aria-pressed={mode==='translate'} onClick={()=>setMode('translate')}>Move</button><button className="btn" disabled={!!part.locked} aria-pressed={mode==='rotate'} onClick={()=>setMode('rotate')}>Rotate</button><label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Snap: {stepMm} mm / {angleStep}°</label></div>
 {(['offset','rotation'] as const).map(field=><div className="cad-coordinate-row" key={field}>{['X','Y','Z'].map((axis,i)=><label key={axis}>{axis} {field==='offset'?`offset (${unit})`:'rotation (°)'}<input disabled={!!part.locked} type="number" min={field==='offset'?-360*scale:-360} max={field==='offset'?360*scale:360} step={field==='offset'?stepMm/10*scale:angleStep} value={Number((part[field][i]*(field==='offset'?scale:1)).toFixed(6))} onChange={e=>{const n=Number(e.target.value)/(field==='offset'?scale:1);if(!Number.isFinite(n)||Math.abs(n)>360)return;const a=[...part[field]] as [number,number,number];a[i]=n;commit(editCADPart(history.current,selected,{...part,[field]:a}));}}/></label>)}</div>)}
 <div className="cad-nudge" role="group" aria-label="Move selected CAD part in precision steps">
  <strong>Fine-position selected part</strong>
  <p className="small muted">Adjust by {stepMm} mm. Every movement can be undone and is saved automatically.</p>
  <div className="cad-nudge-controls">
   {(["X","Y","Z"] as const).map((axis,i)=><div key={axis}><span>{axis} axis</span>
     <button type="button" className="btn" disabled={!!part.locked} aria-label={`Nudge ${axis} minus ${stepMm/10*scale} ${unit}`} onClick={()=>nudgeSelected(i,-stepMm/10)}>− {stepMm/10*scale}</button>
     <button type="button" className="btn" disabled={!!part.locked} aria-label={`Nudge ${axis} plus ${stepMm/10*scale} ${unit}`} onClick={()=>nudgeSelected(i,stepMm/10)}>+ {stepMm/10*scale}</button>
   </div>)}
  </div>
 </div>
 <div className="inline"><button className="btn" disabled={history.current.version!==2||!!part.locked} onClick={()=>{commit(removeCADPart(history.current,selected));setSelected(Math.max(0,selected-1));}}>Remove selected component</button><button className="btn" disabled={!!part.locked} onClick={()=>commit(editCADPart(history.current,selected,{...part,offset:[0,0,0],rotation:[0,0,0],visible:true}))}>Snap to reference mount</button><button className="btn" onClick={()=>commit(editCADPart(history.current,selected,{...part,visible:!part.visible}))}>{part.visible?'Hide selected part':'Show selected part'}</button></div></>:<p>Your table is empty. Choose a component from the library to start building.</p>}</details><details className="cad-fit-checks"><summary>Fit checks &amp; limitations</summary><button className="btn" disabled={!enabled} onClick={()=>fitAction.current?.()}>Check electronics overlap</button><p role="status">{fit}</p><p className="small muted">Overlap checks use bounding boxes for visible parts (the legacy robot template checks its four electronics modules). Mounting holes, shafts, fasteners, cable routing and manufacturing tolerances are not validated yet. Export is a STEMBuild assembly file, not DWG or STEP.</p></details></div><div className="cad-inspector-content" id="cad-inspector-panel-wire" role="tabpanel" aria-labelledby="cad-inspector-tab-wire" hidden={inspectorTab!=='wire'}><div className="cad-wire-tools"><details><summary>Connection schedule · {project.name}</summary><ol>{project.wires.map((w,i)=>{const name=(key:string)=>{const [id,pin]=key.split(':');return `${project.parts.find(p=>p.id===id)?.name} ${pin}`;};return <li key={i}>{name(w.a)} → {name(w.b)}</li>;})}</ol></details><h3>Connect cables</h3><p className="small muted">Choose a component and tap two named terminals, or turn on Wire mode to drag between terminal markers in 3D.</p><label className="cad-part-picker">Component to wire<select aria-label="CAD wiring component" value={part?selected:''} onChange={e=>setSelected(Number(e.target.value))}><option value="" disabled>Select a component</option>{history.current.parts.map((p,i)=><option key={i} value={i} disabled={!p.visible}>{cadPartName(history.current.parts,i)}</option>)}</select></label><label>Cable colour<select aria-label="CAD cable colour" value={wireColor} onChange={e=>setWireColor(e.target.value)}><option value="#297aad">Blue</option><option value="#168b9c">Teal</option><option value="#b56a21">Orange</option><option value="#16334f">Navy</option></select></label><div className="robot-pins">{cadPins(history.current.parts,selected).map(pin=><button disabled={!part?.visible} className="btn" key={pin} aria-pressed={wireStart?.index===selected&&wireStart.pin===pin} onClick={()=>connectPin(pin)}>{pin}</button>)}</div><p>{wireStart?`Wire from ${cadPartName(history.current.parts,wireStart.index)} ${wireStart.pin}`:'Choose a first terminal.'}</p><button className="btn" onClick={()=>chooseTerminal(null)}>Cancel wire</button><ul className="robot-wire-list">{(history.current.wires??[]).map((w,i)=><li key={i}>{cadPartName(history.current.parts,w.from)} {w.fromPin} → {cadPartName(history.current.parts,w.to)} {w.toPin}<button onClick={()=>commit({...history.current,wires:history.current.wires?.filter((_,n)=>n!==i)})}>Remove CAD wire {i+1}</button></li>)}</ul>
 </div></div><div className="cad-inspector-content" id="cad-inspector-panel-test" role="tabpanel" aria-labelledby="cad-inspector-tab-test" hidden={inspectorTab!=='test'}><div className="cad-test card"><h3>Test · {project.name}</h3><p>{project.summary}</p><p role="status">{circuit.message}</p>{(circuit.kind==='button'||circuit.kind==='alarm')&&<button className="btn" disabled={!playing} aria-pressed={pressed} onClick={()=>setPressed(value=>!value)}>{pressed?'Release test button':'Press test button'}</button>}{circuit.kind==='alarm'&&<div className="cad-sound"><button className="btn" aria-pressed={sound} onClick={()=>void toggleSound()}>{sound?'Mute alarm sound':'Enable alarm sound'}</button><label>Alarm volume<input aria-label="CAD alarm volume" type="range" min="0" max="100" value={volume} onChange={e=>setVolume(Number(e.target.value))}/></label><p role="status">{alarmOn?'Alarm tone playing':sound?'Sound enabled · waiting for alarm':'Sound muted'}</p></div>}<details className="cad-code"><summary>{circuit.kind==='battery'?'Battery wiring notes':'Arduino sketch'}</summary><label>{circuit.kind==='battery'?'CAD battery notes':'CAD Arduino sketch'}<textarea aria-label={circuit.kind==='battery'?'CAD battery notes':'CAD Arduino sketch'} value={history.current.code??(circuit.kind==='blink'?defaultLedSketch:project.code)} maxLength={10000} onChange={e=>commit({...history.current,code:e.target.value})}/></label><button className="btn" onClick={()=>{const text=history.current.code??(circuit.kind==='blink'?defaultLedSketch:project.code);const url=URL.createObjectURL(new Blob([text],{type:'text/plain'}));const link=document.createElement('a');link.href=url;link.download=`stembuild-cad-${circuit.kind}.${circuit.kind==='battery'?'txt':'ino'}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Download CAD {circuit.kind==='battery'?'wiring notes':'sketch'}</button></details><details><summary>What this preview checks</summary><p className="small muted">Wiring and supported logic only; no measured voltage, current, heat or arbitrary firmware. LED circuits use a 330 Ω series resistor. Battery LED represents two AA cells (about 3 V). Alarm represents a low-current piezo and an optional synthesised 1 kHz tone. Edits stop the preview.</p></details></div></div></aside></div>
 <footer className="cad-status-bar" data-error={!autosaveAllowed}><p role="status" title={autosaveAllowed?status:autosaveStatus}>{autosaveAllowed?status:autosaveStatus}</p><span title={autosaveStatus}>Device autosave · JSON backup</span></footer>
 </section>;
}
