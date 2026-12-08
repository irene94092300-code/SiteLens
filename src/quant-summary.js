const number=(n)=>n==null?'未取得可計算資料':Number(n.toFixed(2)).toLocaleString('zh-TW');
const percent=(n)=>n==null?'未取得可計算資料':`${number(n*100)}%`;
const regionNames={full:'完整分析範圍',site:'設計基地內部',around:'周邊環境'};

export function synthesize(result, topic='all', regionKey='full', showDesign=true, showSurvey=true) {
  const key=['site','around'].includes(topic)?topic:regionKey;
  const region=result.regions[key];
  if(!region) return '尚未建立基地，無法產生這個區域的分析摘要。';
  const data=[],design=[],survey=[];
  const major=region.buildings?.table.filter(r=>!['未知機能','分類衝突'].includes(r.name)&&r.m2>0).sort((a,b)=>b.m2-a.m2)[0];
  const building=region.buildings
    ? `相交建築物件 ${region.buildings.objectCount} 筆，已辨識建築占地聯集 ${number(region.buildings.m2)} m²，建築覆蓋率 ${percent(region.buildings.coverage)}。`
    : '建築來源未取得或涵蓋不足，無法計算覆蓋率。';
  const roads=region.roads?`已取得道路在區域內的中心線總長 ${number(region.roads.meters)} m，密度 ${number(region.roads.density)} km/km²。`:'道路資料無法判定。';
  const green=region.green?`已辨識有效開放空間及綠地面聯集 ${number(region.green.m2)} m²，水域比例 ${percent(region.green.metrics.water.share)}。`:'綠地與開放空間無可用統計。';
  const sector=(category)=>result.sectors.map(s=>({name:s.name,value:s.points?.table.find(r=>r.name===category)?.count??0}))
    .filter(r=>r.value>0).sort((a,b)=>b.value-a.value);
  const commercial=sector('商業');
  const rich=commercial[0];
  const latest=result.comparisons.filter(c=>c.band.points).at(-1);
  const transit=result.nearest.filter(r=>['公車站','捷運站','火車站'].includes(r.category)&&r.result)
    .sort((a,b)=>a.result[a.basis]-b.result[b.basis])[0];
  const include=(...topics)=>['all','site','around',...topics].includes(topic);
  data.push(`${regionNames[key]}為 ${number(region.m2)} m²。${result.analysisScope.scope?'基地邊界緩衝':'中心圓形'} ${result.analysisScope.radius} m。`);
  if(include('buildings')){
    data.push(building);
    if(major) data.push(`已可判定的主要占地類別為${major.name}，互斥占地 ${number(major.m2)} m²。`);
  }
  if(include('roads')) {
    data.push(roads);
    if(transit) data.push(`完整分析範圍最近已取得的交通節點為${transit.result.name}，${transit.basis==='site'?'基地最短':'中心'}距離 ${number(transit.result[transit.basis])} m。`);
  }
  if(include('green')) data.push(green);
  if(include('direction','distance')) {
    if(rich&&(!commercial[1]||rich.value>commercial[1].value)) {
      data.push(`完整分析範圍的${rich.name}側已取得 ${rich.value} 筆商業設施，為本次八方位最高筆數。`);
      design.push(`可研究${rich.name}側與商業活動的連結，並對照其他方向的街道使用情形。`);
    }
    if(latest) data.push(`目前最遠可統計的獨立區間 ${latest.from}–${latest.radius} m，共取得 ${latest.band.points.count} 筆設施點。`);
  }
  if(include('quality')) data.push(`已取得建築的未知機能比例 ${percent(result.dataQuality.buildings.unknownUse.ratio)}。此比例的分母是本次取得的有效建築物件。`);
  if(region.points&&include('distance','roads','direction')) data.push(`本區已取得 ${region.points.count} 筆設施點。`);
  if(result.regions.site?.buildings&&result.regions.around?.buildings)
    design.push('可比較基地內外的已辨識覆蓋程度，並比對現地開放空間與建築連續性。');
  if(result.dataQuality.buildings.unknownUse.count) survey.push('確認用途未知建築的實際使用情形。');
  if(result.dataQuality.buildings.unknownHeight.count) survey.push('補充樓層及建築高度調查。');
  if(result.dataQuality.green.unknownAccess.count) survey.push('確認開放空間的出入條件及公眾使用權限。');
  if(result.regions.full.roads?.table.some(r=>r.name==='主要道路')) survey.push('沿已辨識主要道路觀察不同時段的車流、噪音感受及行人穿越條件。');
  if(!survey.length) survey.push('核對未收錄的地物、街道植栽與現況，再補齊資料限制。');
  const coverage=result.sourceMetadata?.query;
  data.push(coverage?`統計來源依目前已載入成果（原成果中心 ${coverage.lat.toFixed(5)}、${coverage.lng.toFixed(5)}，距離 ${coverage.radius} m）。`:'目前無可核對的來源涵蓋範圍。');
  if(Object.keys(result.sourceMetadata?.failures??{}).length) data.push('近期查詢有失敗項目，原有成果如仍可使用會保留，請核對來源欄。');
  data.push('本摘要由空間統計規則自動生成，供初步建築設計分析參考。');
  return ['客觀數據\n'+data.join('\n'),showDesign?'建築設計觀察\n'+(design.join('\n')||'目前資料不足以支持進一步的方向或配置觀察。'):'',
    showSurvey?'現地調查建議\n'+survey.join('\n'):''].filter(Boolean).join('\n\n');
}

