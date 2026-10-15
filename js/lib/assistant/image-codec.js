// Shared by the worker and the Safari fallback. Originals are never modified.
export function imageSize(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length>=24&&view.getUint32(0)===0x89504e47)return {width:view.getUint32(16),height:view.getUint32(20)};
  if(bytes.length>=30&&view.getUint32(0)===0x52494646&&view.getUint32(8)===0x57454250){
    const kind=view.getUint32(12);
    if(kind===0x56503858)return {width:1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),height:1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)};
    if(kind===0x5650384c&&bytes[20]===47){const bits=view.getUint32(21,true);return {width:1+(bits&16383),height:1+((bits>>>14)&16383)};}
    if(kind===0x56503820)return {width:view.getUint16(26,true)&16383,height:view.getUint16(28,true)&16383};
  }
  if(bytes.length>=10&&view.getUint32(0)>>>8===0x474946)return {width:view.getUint16(6,true),height:view.getUint16(8,true)};
  if(bytes[0]===255&&bytes[1]===216){
    let offset=2,width,height,orientation=1;
    while(offset+4<=bytes.length){
      if(bytes[offset]!==255)break;
      const marker=bytes[offset+1],length=view.getUint16(offset+2);if(length<2||offset+2+length>bytes.length)break;
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7){height=view.getUint16(offset+5);width=view.getUint16(offset+7);}
      if(marker===225&&length>=16&&view.getUint32(offset+4)===0x45786966){
        try{const start=offset+10,little=view.getUint16(start)===0x4949,ifd=start+view.getUint32(start+4,little),count=view.getUint16(ifd,little);for(let i=0;i<Math.min(count,128);i++){const at=ifd+2+i*12;if(view.getUint16(at,little)===274){orientation=view.getUint16(at+8,little);break;}}}catch{}
      }
      offset+=length+2;
    }
    if(width&&height)return orientation>=5&&orientation<=8?{width:height,height:width}:{width,height};
  }
  return null;
}
export async function encodeImage(blob,{canvas,decode,signal}={}) {
  const aborted=()=>{if(signal?.aborted)throw new DOMException('Attachment cancelled.','AbortError');};
  aborted();
  if(blob.size>20*1024*1024)throw Error('Choose an image smaller than 20 MB.');
  if(!/^image\/(jpeg|png|webp|gif|avif|bmp|svg\+xml)$/.test(blob.type))throw Error('Choose a JPEG, PNG, WebP, GIF, AVIF or SVG image.');
  const dimensions=imageSize(new Uint8Array(await blob.slice(0,128*1024).arrayBuffer()));
  if(dimensions&&(!dimensions.width||!dimensions.height||dimensions.width*dimensions.height>100_000_000))throw Error('This image is too large to prepare safely. Choose a smaller version.');
  const scale=dimensions?Math.min(1,1536/Math.max(dimensions.width,dimensions.height)):1;
  const bitmap=await decode(blob,dimensions&&scale<1?{resizeWidth:Math.max(1,Math.round(dimensions.width*scale)),resizeHeight:Math.max(1,Math.round(dimensions.height*scale)),resizeQuality:'high'}:{});
  try{
    aborted();const width=bitmap.width,height=bitmap.height;
    if(!width||!height||width*height>100_000_000)throw Error('This image is too large. Choose a smaller version.');
    const k=Math.min(1,1536/Math.max(width,height)),surface=canvas(Math.max(1,Math.round(width*k)),Math.max(1,Math.round(height*k))),context=surface.getContext('2d');
    if(!context)throw Error('Image processing is unavailable in this browser.');
    context.drawImage(bitmap,0,0,surface.width,surface.height);
    const write=(target,type,quality)=>target.convertToBlob?target.convertToBlob({type,quality}):new Promise(resolve=>target.toBlob(resolve,type,quality));
    const small=blob.size<=350000&&k===1&&(!dimensions||scale===1)&&['image/png','image/jpeg','image/webp'].includes(blob.type);
    let output=small?blob:await write(surface,'image/webp',.84);
    if(output?.size>650000)output=await write(surface,'image/webp',.7);
    if(!output)throw Error('This image could not be encoded. Try a JPEG or PNG version.');
    const previewScale=Math.min(1,160/Math.max(surface.width,surface.height)),preview=canvas(Math.max(1,Math.round(surface.width*previewScale)),Math.max(1,Math.round(surface.height*previewScale)));
    preview.getContext('2d').drawImage(surface,0,0,preview.width,preview.height);
    const thumb=await write(preview,'image/webp',.72),result={blob:output,thumb,width:surface.width,height:surface.height};
    surface.width=surface.height=preview.width=preview.height=0;aborted();return result;
  }finally{bitmap.close?.();}
}
