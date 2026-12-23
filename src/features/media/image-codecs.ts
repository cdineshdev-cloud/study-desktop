import {defaultOptions} from '@jsquash/webp/meta.js'
import {initEmscriptenModule} from '@jsquash/webp/utils.js'
import {simd} from 'wasm-feature-detect'
export type Pixels={width:number;height:number;data:Uint8ClampedArray<ArrayBuffer>}
export type WasmLoader=(name:string)=>Promise<WebAssembly.Module>
export const LOSSLESS_WEBP_OPTIONS={...defaultOptions,lossless:1,exact:1,near_lossless:100,quality:60,method:1,alpha_quality:100,thread_level:0}
export interface RasterCodecs {png(data:ArrayBuffer):Promise<Pixels>;webp(data:ArrayBuffer):Promise<Pixels>;encode(data:Pixels):Promise<ArrayBuffer>;encodePhoto?(data:Pixels,quality?:number):Promise<ArrayBuffer>}
const ownPixels=(v:ImageData):Pixels=>({width:v.width,height:v.height,data:new Uint8ClampedArray(v.data)})
export function createImageCodecs(load:WasmLoader):RasterCodecs{
 let pngModule:Promise<typeof import('@jsquash/png/decode.js')>|undefined
 let decoder:Promise<import('@jsquash/webp/codec/dec/webp_dec.js').WebPModule>|undefined
 let encoder:Promise<import('@jsquash/webp/codec/enc/webp_enc.js').WebPModule>|undefined
 async function getEncoder(){
  if(await simd()){
   const [mod,wasm]=await Promise.all([import('@jsquash/webp/codec/enc/webp_enc_simd.js'),load('image-webp_enc_simd.wasm')])
   return initEmscriptenModule(mod.default,wasm)
  }
  const [mod,wasm]=await Promise.all([import('@jsquash/webp/codec/enc/webp_enc.js'),load('image-webp_enc.wasm')])
  return initEmscriptenModule(mod.default,wasm)
 }
 return {
  async png(data){pngModule??=(async()=>{const [png,wasm]=await Promise.all([import('@jsquash/png/decode.js'),load('image-squoosh_png_bg.wasm')]);await png.init(wasm);return png})();return ownPixels(await (await pngModule).decode(data))},
  async webp(data){decoder??=(async()=>{const [mod,wasm]=await Promise.all([import('@jsquash/webp/codec/dec/webp_dec.js'),load('image-webp_dec.wasm')]);const instance=await initEmscriptenModule(mod.default,wasm);if(!instance)throw Error('WebP module unavailable');return instance})();const result=(await decoder).decode(data);if(!result)throw Error('WebP decode failed');return ownPixels(result)},
  async encode(data){encoder??=getEncoder();const result=(await encoder).encode(data.data,data.width,data.height,LOSSLESS_WEBP_OPTIONS);if(!result)throw Error('Lossless WebP encode failed');return new Uint8Array(result).buffer},
  async encodePhoto(data,quality=84){encoder??=getEncoder();const result=(await encoder).encode(data.data,data.width,data.height,{...defaultOptions,lossless:0,quality,method:2,use_sharp_yuv:1,thread_level:0});if(!result)throw Error('Photo WebP encode failed');return new Uint8Array(result).buffer}
 }
}
