# Workshop geometry kernel

- `manifold-3.5.5.wasm`: copied unchanged from the npm package `manifold-3d@3.5.5`
  (https://github.com/elalish/manifold), licensed Apache-2.0 (see `manifold-LICENSE.txt`).
- Served from STEMBuild so the 3D Engineering Workshop works offline and does not depend on bundler
  asset handling. `tests/unit/workshop-project.test.ts` checks it is byte-identical to the installed package.

# STEP reader

- `occt-import-js-0.0.23.js` and `.wasm`: copied unchanged (only renamed) from the npm package `occt-import-js@0.0.23`
  (https://github.com/kovacsv/occt-import-js), which is Open CASCADE Technology built for the browser. Both are licensed
  LGPL-2.1 (see `occt-import-js-LICENSE.txt` and `opencascade-LICENSE.txt`). They are kept as separate files, so they can
  be replaced by another build. `tests/unit/workshop-step.test.ts` checks they are byte-identical to the installed package.
- `step-worker.js`: STEMBuild's own small worker around it. Loaded only when a STEP file is imported.
