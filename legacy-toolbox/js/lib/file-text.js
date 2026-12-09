// Format-aware, bounded Assistant reading. Reuse the editors' parsers; never
// decode document containers as UTF-8 or imply a partial extract is complete.
import { modelToText } from './docs/model.js';
export async function extractFileText(item, options = {}) {
  if(item.blob.size>20*1024*1024) throw new Error('This file exceeds the 20 MB reading limit. Select a smaller document or extract a section in its editor.');
  const ext=item.name.split('.').pop().toLowerCase();
  const limit=options.limit??50000, offset=options.offset??0;
  let sections=[], details={}, more=false;
  if(ext==='pdf') {
    const {openPdfJs}=await import('./pdf/pdfjs-loader.js');
    const {doc}=await openPdfJs(new Uint8Array(await item.blob.arrayBuffer()));
    try {
      const first=options.page??1, end=Math.min(doc.numPages,first+(options.pageCount??5)-1);
      if(first>doc.numPages) throw new Error('That PDF page does not exist.');
      for(let page=first;page<=end;page++) {
        const content=await (await doc.getPage(page)).getTextContent();
        sections.push({location:{page},text:content.items.map(run=>run.str+(run.hasEOL?'\n':' ')).join('').trim()});
      }
      more=first>1||end<doc.numPages;
      details={totalPages:doc.numPages,firstPage:first,lastPage:end,nextPage:end<doc.numPages?end+1:null};
      if(sections.every(section=>!section.text)) details.warning='These pages have no extractable text. Scanned pages require OCR.';
    } finally { await doc.loadingTask.destroy(); }
  } else if(['xlsx','xls','ods','csv','tsv'].includes(ext)) {
    const {readWorkbook}=await import('./docs/sheets.js');
    const book=await readWorkbook(item.blob,item.name);
    details.sheets=book.sheets.map(sheet=>({name:sheet.name,rows:sheet.rows,columns:sheet.cols}));
    if(book.sheets.length>1&&!options.sheet&&!options.allSheets) return {text:'',sections:[],format:'spreadsheet',truncated:false,needsSelection:true,...details,message:'Choose a sheet by name before reading its cells.'};
    if(options.allSheets) {
      for(const sheet of book.sheets) {
        const end=Math.min(sheet.rows,options.rowCount??100),columns=Math.min(sheet.cols,80);
        for(let row=0;row<end;row++)sections.push({location:{sheet:sheet.name,row:row+1},text:`${sheet.name}: `+Array.from({length:columns},(_,column)=>String(sheet.cells.get(`${row}:${column}`)?.v??'')).join(',')});
        more ||= end<sheet.rows||columns<sheet.cols;
      }
    } else {
    const sheet=options.sheet?book.sheets.find(sheet=>sheet.name===options.sheet):book.sheets[0];
    if(!sheet) throw new Error('That sheet does not exist.');
    const first=options.row??1, end=Math.min(sheet.rows,first+(options.rowCount??100)-1), columns=Math.min(sheet.cols,80);
    if(first>sheet.rows&&sheet.rows>0) throw new Error('That row does not exist.');
    for(let row=first;row<=end;row++) {
      const cells=Array.from({length:columns},(_,column)=>sheet.cells.get(`${row-1}:${column}`)?.v??'');
      sections.push({location:{sheet:sheet.name,row},text:cells.map(value=>{const text=String(value);return /[",\r\n]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;}).join(',')});
    }
    more=first>1||end<sheet.rows||columns<sheet.cols;
    Object.assign(details,{sheet:sheet.name,totalRows:sheet.rows,firstRow:first,lastRow:end,nextRow:end<sheet.rows?end+1:null,columnsRead:columns});
    if(columns<sheet.cols) details.warning='Only the first 80 columns are included. Use the spreadsheet editor for the remaining columns.';
    }
  } else if(ext==='pptx') {
    const {pptxToDeck}=await import('./docs/pptx.js');
    const deck=await pptxToDeck(new Uint8Array(await item.blob.arrayBuffer()));
    sections=deck.slides.map((slide,index)=>({location:{slide:index+1},text:[...slide.elements.flatMap(element=>(element.paragraphs||[]).map(paragraph=>(paragraph.runs||[]).map(run=>run.text||'').join(''))),slide.notes||''].join('\n')}));
    details.totalSlides=deck.slides.length;
  } else if(['docx','odt','rtf','doc'].includes(ext)) {
    const bytes=new Uint8Array(await item.blob.arrayBuffer()); let text;
    if(ext==='doc') text=await (await import('./docs/legacy.js')).docToText(bytes);
    else {
      const blocks=ext==='docx'?await (await import('./docs/docx.js')).docxToModel(bytes):ext==='odt'?await (await import('./docs/odf.js')).odtToModel(bytes):(await import('./docs/rtf.js')).rtfToModel(new TextDecoder('latin1').decode(bytes));
      text=modelToText(blocks);
    }
    sections=text.split('\n').map((text,index)=>({location:{paragraph:index+1},text}));
  } else if(/^(text\/|application\/(json|xml|javascript))/.test(item.blob.type)||['text','md','json','code'].includes(item.kind)||['txt','md','json','js','ts','css','html','xml','yaml','yml','log'].includes(ext)) {
    sections=(await item.blob.text()).split('\n').map((text,index)=>({location:{line:index+1},text}));
  } else return {text:undefined,sections:[],format:ext,truncated:false,unsupported:true,message:'This format needs a specialist tool; no text was inferred from its binary bytes.'};
  const total=sections.reduce((sum,section)=>sum+section.text.length+1,0); let position=0;
  const selected=[];
  for(const section of sections) {
    const start=position;position+=section.text.length+1;
    if(position<=offset||start>=offset+limit) continue;
    selected.push({...section,text:section.text.slice(Math.max(0,offset-start),Math.max(0,Math.min(section.text.length,offset+limit-start)))});
  }
  const nextOffset=offset+limit<total?offset+limit:null;
  return {text:selected.map(section=>section.text).join('\n'),sections:selected,format:ext,...details,totalCharacters:total,offset,nextOffset,truncated:more||offset>0||nextOffset!==null,message:more||offset>0||nextOffset!==null?'This is a partial extract. Use the returned continuation fields to read more.':'Read the complete text available in this file.'};
}
