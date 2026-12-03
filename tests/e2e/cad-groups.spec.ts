import {showCADPanel} from './helpers/cad-panels';
import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';

async function openCAD(page:Page){
 await page.goto('/3d-lab');await page.getByRole('tab',{name:/CAD Workspace/}).click();return page.locator('#robot-cad');
}

test('named CAD groups move together, rename, export/import and restore after reload',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const cad=await openCAD(page);
 await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Resistor',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'groups');await cad.getByLabel('New group name',{exact:true}).fill('Front sensors');await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Group selected parts',exact:true}).click();
 await expect(cad.getByRole('button',{name:'Select group: Front sensors',exact:true})).toBeVisible();
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Select group: Front sensors',exact:true}).click();await expect(cad.getByLabel('Select Red LED #1 for batch edit',{exact:true})).toBeChecked();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Move selection Z plus 5 mm',exact:true}).click();await expect(cad.getByLabel('Z offset (mm)',{exact:true})).toHaveValue('5');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Resistor #2',exact:true}).click();await expect(cad.getByLabel('Z offset (mm)',{exact:true})).toHaveValue('5');
 await showCADPanel(cad,'groups');await cad.getByLabel('Rename group Front sensors',{exact:true}).fill('Sensor deck');await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Save group name Front sensors',exact:true}).click();
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Lock group Sensor deck',exact:true}).click();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeDisabled();
 await cad.getByRole('button',{name:'Save assembly',exact:true}).click();
 const downloadEvent=page.waitForEvent('download');await cad.getByRole('button',{name:'Export assembly',exact:true}).click();const download=await downloadEvent;
 const raw=await readFile((await download.path())!,'utf8');const backup=JSON.parse(raw);expect(backup.groups[0]).toMatchObject({name:'Sensor deck',parts:[0,1]});expect(backup.parts.every((part:{locked:boolean})=>part.locked)).toBe(true);
 await page.reload();await page.getByRole('tab',{name:/CAD Workspace/}).click();await showCADPanel(cad,'groups');await expect(cad.getByRole('button',{name:'Unlock group Sensor deck',exact:true})).toBeVisible();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeDisabled();
 await cad.getByRole('button',{name:'New empty project',exact:true}).click();await cad.getByLabel('Import assembly').setInputFiles({name:'grouped.json',mimeType:'application/json',buffer:Buffer.from(raw)});
 await expect(cad.getByRole('button',{name:'Unlock group Sensor deck',exact:true})).toBeVisible();await expect(cad.getByLabel('Z offset (mm)',{exact:true})).toHaveValue('5');
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Ungroup Sensor deck',exact:true}).click();await expect(cad).toContainText('No saved groups yet.');await expect(cad).toContainText('Assembly tree (2/100)');await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeDisabled();
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad.getByRole('button',{name:'Select group: Sensor deck',exact:true})).toBeVisible();expect(errors).toEqual([]);
});

test('locks disable geometry edits, allow wiring and visibility, and respect undo/redo',async({page})=>{
 const cad=await openCAD(page);await showCADPanel(cad,'project');await cad.getByRole('button',{name:'Load LED circuit example',exact:true}).click();
 await cad.getByRole('button',{name:'Run circuit preview',exact:true}).click();await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Lock selected part',exact:true}).click();
 await expect(cad.locator('.cad-output')).toContainText('preview stopped');
 for(const label of ['X offset (mm)','Y offset (mm)','Z offset (mm)','X rotation (°)'])await expect(cad.getByLabel(label,{exact:true})).toBeDisabled();
 for(const name of ['Nudge X plus 5 mm','Snap to reference mount','Remove selected component'])await expect(cad.getByRole('button',{name,exact:true})).toBeDisabled();
 await showCADPanel(cad,'wiring');await expect(cad.getByRole('button',{name:'D8',exact:true})).toBeEnabled();await expect(cad.getByRole('button',{name:'Run circuit preview',exact:true})).toBeEnabled();
 await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Hide selected part',exact:true}).click();await expect(cad.getByRole('button',{name:'Show selected part',exact:true})).toBeEnabled();await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Show selected part',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await expect(cad.getByRole('button',{name:'Move selection X plus 5 mm',exact:true})).toBeDisabled();await expect(cad).toContainText('Selection contains locked parts.');
 await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Unlock selected part',exact:true}).click();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeEnabled();
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeDisabled();
 await expect(cad.getByLabel('Select Arduino Uno #1 for batch edit',{exact:true})).not.toBeChecked();
 await cad.getByRole('button',{name:'Redo CAD edit',exact:true}).click();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeEnabled();
});

test('removing group members reindexes groups and malformed imports do not replace work',async({page})=>{
 const cad=await openCAD(page);await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Resistor',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'groups');await cad.getByLabel('New group name',{exact:true}).fill('All parts');await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Group selected parts',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Red LED #2',exact:true}).click();await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Remove selected component',exact:true}).click();
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Select group: All parts',exact:true}).click();await expect(cad.getByLabel('Select Resistor #2 for batch edit',{exact:true})).toBeChecked();
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('stembuild-robot-cad-autosave-v1')!));expect(saved.groups[0].parts).toEqual([0,1]);
 saved.groups[0].parts=[99];await cad.getByLabel('Import assembly').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
 await expect(cad).toContainText('Group members must exist');await expect(cad).toContainText('Assembly tree (2/100)');await expect(cad.getByRole('button',{name:'Select group: All parts',exact:true})).toBeVisible();
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad).toContainText('Assembly tree (3/100)');
});

test('group controls fit phone widths and duplicate locked groups creates editable copies',async({page})=>{
 await page.setViewportSize({width:390,height:844});const cad=await openCAD(page);
 await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Resistor',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();
 await showCADPanel(cad,'groups');await cad.getByLabel('New group name',{exact:true}).fill('SensorDeckWithALongUnbrokenNameForPhoneWidthChecks');await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Group selected parts',exact:true}).click();
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:/^Lock group SensorDeck/}).click();await showCADPanel(cad,'groups');await cad.getByRole('button',{name:/^Select group: SensorDeck/}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Duplicate selected parts',exact:true}).click();
 await expect(cad).toContainText('Assembly tree (4/100)');await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Red LED #3',exact:true}).click();await expect(cad.getByLabel('X offset (mm)',{exact:true})).toBeEnabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('locking detaches the actual 3D gizmo, while wire terminals remain available',async({page})=>{
 test.skip(!process.env.TEST_THREE_BUNDLES||process.env.TEST_WEBGL!=='true','Requires local Three.js bundles and software WebGL.');
 const root=process.env.TEST_THREE_BUNDLES!;const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://esm.sh/three@0.180.0',async r=>r.fulfill({contentType:'text/javascript',body:await readFile(`${root}/three.js`,'utf8')}));
 for(const [name,file]of [['OrbitControls','orbit'],['TransformControls','transform']])await page.route(`https://esm.sh/three@0.180.0/examples/jsm/controls/${name}.js`,async r=>r.fulfill({contentType:'text/javascript',body:await readFile(`${root}/${file}.js`,'utf8')}));
 const cad=await openCAD(page);await showCADPanel(cad,'project');await cad.getByRole('button',{name:'Load LED circuit example',exact:true}).click();await cad.getByRole('button',{name:'Launch CAD workspace',exact:true}).click();const canvas=cad.locator('canvas');
 await expect(canvas).toHaveAttribute('data-cad-gizmo-attached','true');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-batch-highlights','3');
 await showCADPanel(cad,'groups');await cad.getByLabel('New group name',{exact:true}).fill('Circuit module');await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Group selected parts',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-batch-highlights','0');
 await showCADPanel(cad,'groups');await cad.getByRole('button',{name:'Select group: Circuit module',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-batch-highlights','3');
 await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Lock selected part',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-batch-highlights','0');await expect(canvas).toHaveAttribute('data-cad-gizmo-attached','false');await expect(canvas).toHaveAttribute('data-cad-position','[-6,0,0]');
 await cad.getByRole('button',{name:'Wire mode',exact:true}).click();await expect.poll(async()=>Number(await canvas.getAttribute('data-cad-terminals'))).toBeGreaterThan(0);
 await cad.getByRole('button',{name:'Wire mode',exact:true}).click();await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Unlock selected part',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-gizmo-attached','true');
 await cad.getByRole('button',{name:'Close CAD view',exact:true}).click();expect(errors).toEqual([]);
});
