import { synthesize } from './quant-summary.js';

export const regionNames={site:'設計基地',around:'周邊環境',full:'完整分析範圍'};
export const sectionNames={site:'基地基本資訊',buildings:'建築統計',roads:'道路統計',green:'綠地統計',
  height:'高度統計',distance:'距離及方位統計',quality:'資料完整度',summary:'智慧摘要'};
const pct=value=>value==null?null:{percent:value};
const fmt=(value,unit='')=>value==null?'未取得／不適用':`${Number(value.toFixed(2))}${unit}`;
const stateNames={ready:'已涵蓋',partial:'部分取得',insufficient:'涵蓋不足',failed:'查詢失敗',absent:'未取得'};
const familyNames={buildings:'建築',roads:'道路',green:'綠地',points:'設施'};
const greenNames={vegetation:'自然植被',parks:'公園及綠地',public:'有公眾使用標記',water:'水域',restricted:'私人或受限',unknown:'使用權限未知'};
const qualityNames={knownUse:'機能已知',unknownUse:'未知機能',knownLevels:'樓層已知',unknownLevels:'樓層缺失',knownHeight:'有效高度已知',unknownHeight:'高度缺失',manualHeight:'人工高度',estimatedHeight:'推估高度',knownClass:'分類已知',unknownClass:'未分類',width:'寬度缺失',lanes:'車道數缺失',maxspeed:'速限缺失',areas:'有效面幾何',nonAreas:'只有點或線',knownAccess:'有通行標記',unknownAccess:'權限未知',missingName:'名稱缺失'};
const missing='未取得／不適用';
export function statsSections(model,keys,regionKey){
  const r=model.result?.regions[regionKey], h=model.heights?.total?model.heights:null;
  const scope=regionNames[regionKey];
  const values={
    site:[model.scope,`基地中心 ${model.site.lat.toFixed(5)}, ${model.site.lng.toFixed(5)}`,`${scope}面積 ${fmt(r?.m2,' m²')}`],
    buildings:[`建築物件 ${fmt(r?.buildings?.objectCount,' 筆')} · 占地聯集 ${fmt(r?.buildings?.m2,' m²')}`,
      `建築覆蓋率 ${fmt(r?.buildings?.coverage==null?null:r.buildings.coverage*100,'%')}`],
    roads:[`道路中心線 ${fmt(r?.roads?.meters,' m')}`,`道路網密度 ${fmt(r?.roads?.density,' km/km²')}`],
    green:[`綠地及開放空間聯集 ${fmt(r?.green?.m2,' m²')}`,`覆蓋率 ${fmt(r?.green?.coverage==null?null:r.green.coverage*100,'%')}`],
    height:h?[`已載入建築 · 有效 ${h.valid}／${h.total} 筆 · 未知 ${h.unknown} 筆`,`平均 ${fmt(h.average,' m')} · 最高 ${fmt(h.max,' m')} · 不含示意值`]:[missing],
    distance:[`完整分析範圍內可判定的最近設施類別：${model.result?.nearest.some(x=>x.result)?model.result.nearest.filter(x=>x.result).map(x=>x.category).join('、'):missing}`,
      '累計距離與八方位明細可見試算表。'],
    quality:[r?Object.entries(r.status??{}).map(([key,s])=>`${familyNames[key]??key}：${stateNames[s.state]??s.state}`).join(' · '):missing],
    summary:model.result?synthesize(model.result,'all',regionKey,false,false).split('\n').filter(line=>line.includes('。')).slice(0,3):[missing]
  };
  return keys.map(key=>({title:sectionNames[key]+(['buildings','roads','green','quality','summary'].includes(key)?' · '+scope:''),lines:values[key]}));
}
export function statisticSheets(model){
  const q=model.result;
  const regions=Object.entries(regionNames);
  const h=model.heights?.total?model.heights:null;
  return [
    ['基地總覽',[['基地','緯度','經度','分析範圍'],[model.site.name,model.site.lat,model.site.lng,model.scope],[],
      ['統計範圍','有效面積 m²','建築覆蓋率','道路網密度 km/km²','綠地覆蓋率'],
      ...regions.map(([k,label])=>{const r=q?.regions[k];return [label,r?.m2,pct(r?.buildings?.coverage),r?.roads?.density,pct(r?.green?.coverage)];})]],
    ['建築機能',[['統計範圍','類型或狀態','物件數 筆','物件占比','占地 m²','占區域'],
      ...regions.flatMap(([k,label])=>q?.regions[k]?.buildings?.table.map(x=>[label,x.name,x.count,pct(x.countShare),x.m2,pct(x.regionShare)])??[[label,missing]])]],
    ['建築高度',[['範圍','原始 筆','人工 筆','推估 筆','未知 筆','平均 m','最高 m'],
      ['已載入建築，排除示意值',h?.original,h?.manual,h?.estimated,h?.unknown,h?.average,h?.max],[],
      ['識別碼','有效高度 m','高度來源','原始高度標記','人工高度 m','估算高度 m'],...(model.buildingHeights??[])]],
    ['道路交通',[['範圍','道路層級或狀態','線物件數 筆','長度 m','長度占比'],
      ...regions.flatMap(([k,label])=>q?.regions[k]?.roads?.table.map(x=>[label,x.name,x.objects,x.meters,pct(x.share)])??[[label,missing]]),[],
      ['範圍','設施分類','筆數','占比'],...regions.flatMap(([k,label])=>q?.regions[k]?.points?.table.map(x=>[label,x.name,x.count,pct(x.share)])??[[label,missing]])]],
    ['綠地開放空間',[['範圍','聯集指標','面積 m²','占區域'],
      ...regions.flatMap(([k,label])=>Object.entries(q?.regions[k]?.green?.metrics??{}).map(([key,x])=>[label,greenNames[key]??key,x.m2,pct(x.share)]).concat(q?.regions[k]?.green?[]:[[label,missing]]))]],
    ['距離生活圈',[['區間','距離起點 m','距離終點 m','面積 m²','建築 筆','設施 筆','綠地 m²','道路 m'],
      ...(q?.comparisons??[]).flatMap(x=>['total','band'].map(k=>{const r=x[k];return [k==='total'?'累計':'獨立',k==='total'?0:x.from,x.radius,r.m2,r.buildings?.objectCount,r.points?.count,r.green?.m2,r.roads?.meters];})),[],
      ['最近設施類型','名稱','中心直線 m','基地直線 m','資料狀態'],...(q?.nearest??[]).map(x=>[x.category,x.result?.name,x.result?.center,x.result?.site,x.state])]],
    ['八方位分析',[['方位','有效面積 m²','建築 筆','建築覆蓋率','設施 筆','道路長 m','綠地 m²'],
      ...(q?.sectors??[]).map(x=>[x.name,x.m2,x.buildings?.objectCount,pct(x.buildings?.coverage),x.points?.count,x.roads?.meters,x.green?.m2])]],
    ['資料完整度',[['來源','欄位／狀態','筆數','分母','比例'],
      ...Object.entries(q?.dataQuality??{}).flatMap(([key,stats])=>Object.entries(stats).filter(([k])=>k in qualityNames).map(([k,x])=>[familyNames[key]??key,qualityNames[k],x.count,x.total,pct(x.ratio)])),[],
      ['統計範圍','類型','狀態','取得時間'],...regions.flatMap(([key,label])=>Object.entries(q?.regions[key]?.status??{}).map(([k,x])=>[label,familyNames[k]??k,stateNames[x.state]??x.state,x.meta?.fetched_at]))]],
    ['智慧摘要',[['完整分析範圍'],...(q?synthesize(q).split('\n').map(x=>[x]):[[missing]])]],
    ['資料來源及限制',[['項目','內容'],['資料來源',model.source],['限制',model.limitations],['統計日期',q?.generatedAt],...(q?.warnings??[]).map(x=>['資料警告',x])]]
  ];
}
