import assert from 'node:assert/strict'
// Require maximum supported integer density, without exceeding 12M pixels.
export function verifyPngDensity(bytes){const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),s=width/800;assert.ok([1,2,3].includes(s)&&height%s===0&&width*height<=12000000&&height<=12000);assert.equal(s,Math.max(1,Math.min(3,Math.floor(Math.sqrt(12000000/(800*(height/s+8)))),Math.floor(12000/(height/s+8)))));return s}
