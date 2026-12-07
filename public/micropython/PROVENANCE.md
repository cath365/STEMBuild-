# MicroPython for WebAssembly

`micropython.mjs` and `micropython.wasm` are unmodified files from the npm package
`@micropython/micropython-webassembly-pyscript@1.29.0-6` (the official MicroPython WebAssembly
port, PyScript variant), published by the MicroPython project.

- Source: https://github.com/micropython/micropython/tree/master/ports/webassembly
- Package: https://registry.npmjs.org/@micropython/micropython-webassembly-pyscript/-/micropython-webassembly-pyscript-1.29.0-6.tgz
- Licence: MIT, Copyright (c) 2013-2025 Damien P. George and contributors.

STEMBuild uses it to run learners' MicroPython programs for the virtual ESP32 in the 3D Hardware
Lab. The ESP32 chip itself is not emulated: `machine`, `time`, `dht` and the I²C bus are provided
by `esp32-worker.js` and connected to the board model.
