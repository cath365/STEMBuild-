# Workshop geometry kernel

- `manifold-3.5.5.wasm`: copied unchanged from the npm package `manifold-3d@3.5.5`
  (https://github.com/elalish/manifold), licensed Apache-2.0 (see `manifold-LICENSE.txt`).
- Served from STEMBuild so the 3D Engineering Workshop works offline and does not depend on bundler
  asset handling. `tests/unit/workshop-project.test.ts` checks it is byte-identical to the installed package.
