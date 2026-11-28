import {readPdfTable} from './pdf-table.js';
import {previewPrices,previewPDF} from './remaris-native.js';
import {recipeCandidates} from './remaris-recipe-preview.js';
export async function readNative(file,venue,kind,readers){
 if(!file||file.size>10000000||!['NOMAD','Artist'].includes(venue))throw Error('Odaberi datoteku do 10 MB i lokal.');
 const bytes=await file.arrayBuffer();
 if(file.name.toLowerCase().endsWith('.xlsx')){
 if(kind!=='prices')throw Error('XLSX trenutno podržava cjenik.');
 const rows=await readers.xlsx(bytes);return {kind,venue,rows:previewPrices(rows,venue),review:true};
 }
 if(file.name.toLowerCase().endsWith('.pdf')){
 const tables = [];
 const ocrPages = [];
 const pages=await readers.pdf(bytes, (items, usedOcr, page) => {
   tables.push(readPdfTable(items));
   if (usedOcr) ocrPages.push(page);
 });
 const raw=previewPDF(pages);
 const pagesWithoutText = raw.filter(page => !page.text.trim()).map(page => page.page);
 if (pagesWithoutText.length === pages.length) {
   return {kind, venue, rows: [], raw, review: true, pagesWithoutText};
 }
 if (['prices', 'sales', 'invoices'].includes(kind) && tables.length === pages.length &&
     tables.length && tables.every(rows => rows.length)) {
   return {kind, venue, rows: tables.flatMap((rows, index) => rows.map(row => ({
     stranica: index + 1, ...row,
   }))), raw, review: true, pdfTable: true, ocrPages};
 }
 return {kind,venue,rows:kind==='recipes'?recipeCandidates(pages):raw.filter(page=>page.text.trim()),raw,review:true,pagesWithoutText,ocrPages};
 }
 throw Error('Podržani formati: XLSX i PDF.');
}
export async function localReaders(kind='both'){
 if(!['xlsx','pdf','both'].includes(kind))throw Error('Nepodržan format');
 const x=kind!=='pdf'?await import('../vendor/xlsx.mjs'):null;
 const p=kind!=='xlsx'?await import('../vendor/pdf.mjs'):null;
 if(p)p.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdf.worker.mjs',import.meta.url).href;
 return {xlsx:async bytes=>{const w=x.read(bytes,{type:'array'});return x.utils.sheet_to_json(w.Sheets[w.SheetNames[0]],{header:1,defval:null});},pdf: async (bytes, onPage) => {
   const pdf = await p.getDocument({data: bytes, isEvalSupported: false, enableXfa: false}).promise;
   let ocr;
   let ocrUnavailable = false;
   let attempts = 0;
   try {
     if (pdf.numPages > 200) throw Error('Najviše 200 stranica.');
     const pages = [];
     for (let number = 1; number <= pdf.numPages; number++) {
       const page = await pdf.getPage(number);
       try {
         const {items} = await page.getTextContent();
         let text = items.map(item => item.str + (item.hasEOL ? '\n' : '  ')).join('');
         let usedOcr = false;
         let tableItems = items;
         if (!text.trim() && typeof document !== 'undefined' && !ocrUnavailable && attempts < 10) {
           attempts++;
           try {
             if (!ocr) {
               const {createPdfOcr} = await import('./pdf-ocr.js');
               ocr = await createPdfOcr();
             }
             const recognized = await ocr.recognize(page);
             text = recognized.text;
             tableItems = recognized.items;
             usedOcr = !!text;
           } catch {
             ocrUnavailable = true;
           }
         }
         onPage?.(tableItems, usedOcr, number);
         pages.push(text);
       } finally {
         page.cleanup();
       }
     }
     return pages;
   } finally {
     try {
       await ocr?.close();
     } finally {
       await pdf.destroy();
     }
   }
 }};
}
