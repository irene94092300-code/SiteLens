import { escape } from './board-render.js';

const encode=new TextEncoder();
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRel='http://schemas.openxmlformats.org/package/2006/relationships';
const xmlText=value=>escape(String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,''));
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let bit=0;bit<8;bit++)i=(i>>>1)^((i&1)?0xedb88320:0);
  return i>>>0;
});
function crc(bytes){
  let value=0xffffffff;
  for(const byte of bytes)value=(value>>>8)^crcTable[(value^byte)&255];
  return (value^0xffffffff)>>>0;
}
function header(length,fields){
  const bytes=new Uint8Array(length), view=new DataView(bytes.buffer);
  for(const [offset,value,size=2] of fields) {
    if(size===4)view.setUint32(offset,value,true);
    else view.setUint16(offset,value,true);
  }
  return bytes;
}
function zip(files){
  const local=[], directory=[];
  let offset=0,size=0;
  for(const [path,xml] of Object.entries(files)){
    const name=encode.encode(path), data=encode.encode(declaration+xml), checksum=crc(data);
    const entry=header(30,[[0,0x04034b50,4],[4,20],[12,33],[14,checksum,4],[18,data.length,4],[22,data.length,4],[26,name.length]]);
    const central=header(46,[[0,0x02014b50,4],[4,20],[6,20],[14,33],[16,checksum,4],[20,data.length,4],[24,data.length,4],[28,name.length],[42,offset,4]]);
    local.push(entry,name,data);directory.push(central,name);
    offset+=entry.length+name.length+data.length;
    size+=central.length+name.length;
  }
  const count=Object.keys(files).length;
  const end=header(22,[[0,0x06054b50,4],[8,count],[10,count],[12,size,4],[16,offset,4]]);
  return new Blob([...local,...directory,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function column(i){
  return (i>=26?column(Math.floor(i/26)-1):'')+String.fromCharCode(65+i%26);
}
function sheet(rows){
  const columns=rows[0]?.length??1;
  const widths=Array.from({length:columns},(_,i)=>`<col min="${i+1}" max="${i+1}" width="${i===0?24:20}" customWidth="1"/>`).join('');
  return `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData>`+
    rows.map((row,i)=>`<row r="${i+1}">`+row.map((value,j)=>{
      if(value==null)return '';
      const ref=column(j)+(i+1);
      const number=typeof value==='number'?value:value?.percent;
      if(Number.isFinite(number))return `<c r="${ref}"${typeof value==='object'?' s="2"':''}><v>${number}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${i===0?' s="1"':''}><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
    }).join('')+'</row>').join('')+'</sheetData></worksheet>';
}
export function workbook(sheets){
  const files={
    '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`+
      sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>',
    '_rels/.rels':`<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${spreadsheet}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>`+
      sheets.map(([name],i)=>`<sheet name="${xmlText(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${packageRel}">`+sheets.map((_,i)=>
      `<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')+
      `<Relationship Id="styles" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':`<styleSheet xmlns="${spreadsheet}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E9DF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="10" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  };
  sheets.forEach(([,rows],i)=>{files[`xl/worksheets/sheet${i+1}.xml`]=sheet(rows);});
  return zip(files);
}
