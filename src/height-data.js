// 整棟記錄與部件、屋頂高度分開處理。僅接受可明確解讀的單一數值。
export function heightMeters(input) {
  let meters;
  if (typeof input === 'number') meters=input;
  else if (typeof input === 'string') {
    const text=input.trim().toLowerCase().replace(/[′’]/g,"'").replace(/[″”]/g,'"');
    const combined=text.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches))?$/);
    if(combined){
      const inches=Number(combined[2]??0);
      if(inches>=12)return null;
      meters=Number(combined[1])*.3048+inches*.0254;
    }else{
      const match=text.match(/^(\d+(?:[.,]\d+)?|[.,]\d+)\s*(m|metres?|meters?|in|inch|inches)?$/);
      if(!match)return null;
      // 避免把看似有千分位的輸入解讀為極低建築。
      if(/^\d+,\d{3}$/.test(match[1]))return null;
      meters=Number(match[1].replace(',','.'))*(match[2]?.startsWith('in')?.0254:1);
    }
  }
  return Number.isFinite(meters)&&meters>0&&meters<=1000?meters:null;
}

export function buildingLevels(value) {
  if(typeof value==='string'&&!/^\d+(?:\.\d+)?$/.test(value.trim()))return null;
  return (typeof value==='number'||typeof value==='string')&&Number(value)>0&&Number(value)<=300?Number(value):null;
}

export const isBuildingPart=(tags={})=>Boolean(tags['building:part']&&tags['building:part']!=='no');

export function recordedBuilding(properties={}) {
  const tags=properties.tags??{};
  if(isBuildingPart(tags))return {raw:null,meters:null,key:null,levels:null};
  const candidates=[
    [tags.height,'height'],[tags['building:height'],'building:height'],
    [properties.originalHeight,properties.height_source||'公開高度欄位'],
    [properties.height,properties.height_source||'公開高度欄位'],
    [properties['building:height'],'building:height']
  ];
  const found=candidates.find(([value])=>heightMeters(value)!=null);
  return {
    raw:found?.[0]??candidates.find(([v])=>v!=null&&v!=='')?.[0]??null,
    meters:heightMeters(found?.[0]),key:found?.[1]??null,
    levels:buildingLevels(tags['building:levels'])??buildingLevels(properties.levels)??buildingLevels(properties['building:levels'])
  };
}

