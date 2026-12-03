import {showCADPanel} from './helpers/cad-panels';
import {test,expect} from '@playwright/test';

test('CAD precision units, batch movement, alignment and measurement are reversible and saved',async({page})=>{
 await page.setViewportSize({width:1366,height:900});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/3d-lab#robot-cad');await page.getByRole('tab',{name:/CAD Workspace/}).click();const cad=page.locator('#robot-cad');
 await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();
 await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Resistor',exact:true}).click();
 await showCADPanel(cad,'inspect');const x=cad.getByLabel('X offset (mm)',{exact:true});await expect(x).toHaveValue('70');
 await x.fill('30');await showCADPanel(cad,'inspect');await cad.getByLabel('Y offset (mm)',{exact:true}).fill('40');
 await expect(cad.getByLabel('Origin measurement')).toContainText('50.00 mm');
 await showCADPanel(cad,'inspect');await cad.getByLabel('CAD display units').selectOption('cm');await expect(cad.getByLabel('X offset (cm)',{exact:true})).toHaveValue('3');
 await showCADPanel(cad,'inspect');await cad.getByLabel('CAD display units').selectOption('mm');await expect(x).toHaveValue('30');
 await showCADPanel(cad,'inspect');await cad.getByLabel('CAD movement step').selectOption('1');await showCADPanel(cad,'inspect');await cad.getByRole('button',{name:'Nudge X plus 1 mm',exact:true}).click();await expect(x).toHaveValue('31');
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(x).toHaveValue('30');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Move selection Z plus 1 mm',exact:true}).click();await expect(cad.getByLabel('Z offset (mm)',{exact:true})).toHaveValue('1');
 await expect(cad.getByLabel('Origin measurement')).toContainText('50.00 mm');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Align X origins',exact:true}).click();
 await expect(cad.getByLabel('Origin measurement')).toContainText('40.00 mm');
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad.getByLabel('Origin measurement')).toContainText('50.00 mm');
 await page.reload();await page.getByRole('tab',{name:/CAD Workspace/}).click();
 // Reload selects the first component, whose saved Z shift is also 1 mm.
 await expect(cad.getByLabel('Z offset (mm)',{exact:true})).toHaveValue('1');
 await showCADPanel(cad,'measure');await cad.getByLabel('Measurement destination').selectOption('1');await expect(cad.getByLabel('Origin measurement')).toContainText('50.00 mm');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});

test('CAD duplicate preserves internal wiring and circuit preview lifecycle',async({page})=>{
 await page.goto('/3d-lab#robot-cad');await page.getByRole('tab',{name:/CAD Workspace/}).click();const cad=page.locator('#robot-cad');
 await showCADPanel(cad,'project');await cad.getByRole('button',{name:'Load LED circuit example',exact:true}).click();
 await cad.getByRole('button',{name:'Run circuit preview',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Duplicate selected parts',exact:true}).click();
 await expect(cad).toContainText('Assembly tree (6/100)');await expect(cad.locator('.robot-wire-list li')).toHaveCount(6);
 await expect(cad.locator('.cad-output')).toContainText('preview stopped');
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad).toContainText('Assembly tree (3/100)');await expect(cad.locator('.robot-wire-list li')).toHaveCount(3);
 await expect(cad.getByRole('button',{name:'Run circuit preview',exact:true})).toBeEnabled();
 await cad.getByRole('button',{name:'Redo CAD edit',exact:true}).click();await expect(cad).toContainText('Assembly tree (6/100)');
 await page.reload();await page.getByRole('tab',{name:/CAD Workspace/}).click();await expect(cad).toContainText('Assembly tree (6/100)');await expect(cad.locator('.robot-wire-list li')).toHaveCount(6);
});

test('legacy model origins measure correctly and precision tools fit phone screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/3d-lab#robot-cad');await page.getByRole('tab',{name:/CAD Workspace/}).click();const cad=page.locator('#robot-cad');
 await showCADPanel(cad,'project');await cad.getByRole('button',{name:'Load robot template',exact:true}).click();
 await showCADPanel(cad,'measure');await cad.getByLabel('Measurement destination').selectOption('2');await expect(cad.getByLabel('Origin measurement')).toContainText('80.00 mm');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await expect(cad.getByRole('button',{name:'Duplicate selected parts',exact:true})).toBeDisabled();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Align Z origins',exact:true}).click();await expect(cad.getByLabel('Origin measurement')).toContainText('0.00 mm');
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad.getByLabel('Origin measurement')).toContainText('80.00 mm');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('millimetre and batch edits update actual rendered 3D transforms',async({page})=>{
 test.skip(!process.env.TEST_THREE_BUNDLES||process.env.TEST_WEBGL!=='true','Requires local Three.js bundles and software WebGL.');
 const {readFile}=await import('node:fs/promises');const root=process.env.TEST_THREE_BUNDLES!;
 await page.route('https://esm.sh/three@0.180.0',async route=>route.fulfill({contentType:'text/javascript',body:await readFile(`${root}/three.js`,'utf8')}));
 for(const [name,file] of [['OrbitControls','orbit'],['TransformControls','transform']])await page.route(`https://esm.sh/three@0.180.0/examples/jsm/controls/${name}.js`,async route=>route.fulfill({contentType:'text/javascript',body:await readFile(`${root}/${file}.js`,'utf8')}));
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/3d-lab');await page.getByRole('tab',{name:/CAD Workspace/}).click();const cad=page.locator('#robot-cad');
 await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Red LED',exact:true}).click();await showCADPanel(cad,'components');await cad.getByRole('button',{name:'Add Resistor',exact:true}).click();
 await cad.getByRole('button',{name:'Launch CAD workspace',exact:true}).click();const canvas=cad.locator('canvas');await expect(canvas).toHaveAttribute('data-cad-position','[7,0,0]');
 await showCADPanel(cad,'inspect');await cad.getByLabel('X offset (mm)',{exact:true}).fill('31');await expect(canvas).toHaveAttribute('data-cad-position','[3.1,0,0]');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Align X origins',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Red LED #1',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-position','[3.1,0,0]');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Move selection Z plus 5 mm',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-position','[3.1,0,0.5]');
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Select all parts',exact:true}).click();await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Duplicate selected parts',exact:true}).click();
 await showCADPanel(cad,'assembly');await cad.getByRole('button',{name:'Red LED #3',exact:true}).click();await expect(canvas).toHaveAttribute('data-cad-position','[4.1,0,1.5]');
 await cad.getByRole('button',{name:'Undo CAD edit',exact:true}).click();await expect(cad).toContainText('Assembly tree (2/100)');
 await cad.getByRole('button',{name:'Close CAD view',exact:true}).click();await expect(canvas).toHaveCount(0);expect(errors).toEqual([]);
});
