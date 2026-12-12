// Reads STEP files with Open CASCADE (occt-import-js, see PROVENANCE.md), off the main thread.
// In: { id, bytes, linear, angular }. Out: { id, result } or { id, error }.
/* global importScripts, occtimportjs, self */
importScripts("/workshop/occt-import-js-0.0.23.js");
const ready = occtimportjs({ locateFile: () => "/workshop/occt-import-js-0.0.23.wasm" });
self.onmessage = async (e) => {
  const { id, bytes, linear, angular } = e.data;
  try {
    const occt = await ready;
    const r = occt.ReadStepFile(bytes, { linearUnit: "millimeter", linearDeflectionType: "absolute_value", linearDeflection: linear, angularDeflection: angular });
    // Only what STEMBuild uses goes back (no normals or face lists).
    self.postMessage({ id, result: { success: r.success, meshes: (r.meshes || []).map((m) => ({ name: m.name, color: m.color, attributes: { position: { array: m.attributes.position.array } }, index: { array: m.index.array } })) } });
  } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
