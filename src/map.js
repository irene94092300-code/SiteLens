import { tiles } from './config.js';
import { dataLabel, formatDistance } from './results.js';
import { buildingPopup } from './buildings.js';
import { heightBands,heightReading } from './environment.js';
import { bufferSite, circleGeometry } from './site-scope.js';
import { connectSpatialLayers } from './spatial-layers.js';

export function createSiteMap(site, radius, status, onSelect) {
  const map = L.map('map', { maxZoom: 19 }).setView([site.lat, site.lng], 15);
  const environmentPane=map.createPane('environment');
  environmentPane.style.zIndex=385;
  environmentPane.style.pointerEvents='none';
  const shade=L.geoJSON(null,{pane:'environment',interactive:false,style:{stroke:false,color:'#4c505a',fillOpacity:.3}}).addTo(map);
  const sunLine=L.polyline([],{pane:'environment',interactive:false,color:'#a97833',dashArray:'5 4',weight:3}).addTo(map);
  const quantOverlay=L.geoJSON(null,{
    interactive:false,style:{color:'#8b6054',weight:3,fillColor:'#b88370',fillOpacity:.16},
    pointToLayer:(_,location)=>L.circleMarker(location,{radius:10,color:'#8b6054',fillOpacity:.4,interactive:false}),
    onEachFeature(feature,layer) {
      if(feature.properties?.label) layer.bindTooltip(feature.properties.label,{permanent:true,direction:'center',interactive:false});
    }
  }).addTo(map);
  let picking = false;
  let siteTool;
  let siteVectors = [];
  let environmentCoverage;
  let siteBuildings = [];
  const studyPane = map.createPane('studyArea');
  studyPane.style.zIndex = 435;
  studyPane.style.pointerEvents = 'none';
  const center = L.circleMarker([site.lat, site.lng], {
    pane:'studyArea', radius: 7, color: '#fffdf8', weight: 2, fillColor: '#ad7770', fillOpacity: 1, interactive: false
  }).addTo(map);
  const range = L.circle([site.lat, site.lng], {
    pane:'studyArea', radius, color: '#526b53', weight: 2, dashArray: '5 4', fillColor: '#8c9c88', fillOpacity: 0.12, interactive: false
  }).addTo(map);
  const tileLayer = L.tileLayer(tiles, { maxZoom: 19 }).addTo(map);
  const facilities = L.layerGroup().addTo(map);
  map.createPane('osmOutlines').style.zIndex = 390;
  const normal = { color: '#68685f', weight: 1, fillColor: '#a7a394', fillOpacity: 0.4 };
  let buildingPresentation = {
    style: () => normal, isEditing: () => false, onSelect: () => {}, effective: () => undefined
  };
  let figure = false;
  let showImportedPoints = true;
  let showOsmPoints = true;
  let showBuildings = true;
  let showAnalysisRange = true;
  let bufferMode = false;
  let studyInk = '#829bae', studyOpacity = 0.08;
  let solo = '';
  const hover = { color: '#4a4d44', weight: 2, fillOpacity: 0.55 };
  const selected = { color: '#71443d', weight: 2.5, fillColor: '#ad7770', fillOpacity: 0.64 };
  function readHeight(feature) {
    const effective=buildingPresentation.effective(feature);
    return heightReading({properties:{...feature.properties,manualHeight:effective?.manual,estimatedHeight:effective?.estimate}});
  }
  const buildingInfo = L.popup({ maxWidth: 360 });
  let selectedBuilding;
  buildingInfo.on('remove', () => {
    if (selectedBuilding) restyle(selectedBuilding);
    selectedBuilding = undefined;
  });
  const osmOutlines = L.geoJSON(null, {
    pane: 'osmOutlines', style: (feature) => buildingPresentation.style(feature), className: 'building-outline',
    onEachFeature(feature, layer) {
      // 優先保留地圖選點，只有一般瀏覽狀態才打開建築資訊。
      layer.on({
        mouseover: () => { if (selectedBuilding !== layer && !buildingPresentation.isEditing()) layer.setStyle(hover); },
        mouseout: () => { if (selectedBuilding !== layer) restyle(layer); },
        click: ({ latlng }) => {
          if (picking || siteTool) return;
          if (buildingPresentation.isEditing()) {
            buildingPresentation.onSelect(feature);
            return;
          }
          const centerPoint = center.getLatLng();
          if (selectedBuilding) restyle(selectedBuilding);
          selectedBuilding = layer;
          layer.setStyle(selected);
          const effective=buildingPresentation.effective(feature);
          const content=buildingPopup(feature,centerPoint,effective);
          const reading=readHeight(feature);
          const heightLine=document.createElement('div');
          heightLine.textContent=reading.meters==null?'高度分析：未知或無有效高度':`高度分析：${reading.meters} m（${reading.source}）`;
          content.append(heightLine);
          buildingInfo.setLatLng(latlng).setContent(content).openOn(map);
        },
        remove: () => { if (selectedBuilding === layer) buildingInfo.remove(); }
      });
    }
  }).addTo(map);
  function restyle(layer) {
    const style = buildingPresentation.style(layer.feature);
    layer.setStyle(style);
    const path = layer.getElement();
    if (path) path.style.display = style.visible === false ? 'none' : '';
  }
  const osmPoints = L.geoJSON(null, {
    pointToLayer: (_, point) => L.circleMarker(point, {
      radius: 5, color: '#f4f1e9', weight: 1, fillColor: '#4f796c', fillOpacity: 1
    }),
    onEachFeature: (feature, layer) => layer.bindPopup(osmPopup(feature.properties))
  }).addTo(map);
  const byId = (id) => document.getElementById(id);
  const spatial = connectSpatialLayers(map, {
    openInfo(latlng, content) {
      if (picking || siteTool || buildingPresentation.isEditing()) return;
      if (selectedBuilding) restyle(selectedBuilding);
      selectedBuilding = undefined;
      buildingInfo.setLatLng(latlng).setContent(content).openOn(map);
    },
    getSite: () => center.getLatLng(),
    onBasemap: syncBase,
    getCore: () => ({ buildings:showBuildings || solo==='buildings', points:showOsmPoints || showImportedPoints, range:showAnalysisRange || solo==='range' })
  });
  function syncBase() {
    const base = byId('b2-basemap').value;
    map.getContainer().dataset.basemap = base;
    if (!figure && ['street','gray'].includes(base)) {
      if (!map.hasLayer(tileLayer)) tileLayer.addTo(map);
    } else {
      tileLayer.remove();
      status.hidden = true;
    }
  }
  function syncCore() {
    const allowed = (kind) => !solo || solo === kind;
    const toggle = (layer, enabled) => {
      if (enabled && !map.hasLayer(layer)) layer.addTo(map);
      if (!enabled && map.hasLayer(layer)) layer.remove();
    };
    toggle(osmOutlines, (showBuildings || solo==='buildings') && allowed('buildings'));
    toggle(osmPoints, showOsmPoints && !figure && allowed('points'));
    toggle(facilities, showImportedPoints && !figure && allowed('points'));
    toggle(range, !bufferMode && ((showAnalysisRange && !solo) || solo === 'range'));
    osmOutlines.eachLayer(restyle);
    spatial.legend();
  }
  let figureBeforeSolo;
  function changeSolo(value) {
    const checkbox = byId('be-figure');
    if (figureBeforeSolo === undefined) figureBeforeSolo = checkbox.checked;
    solo = value === 'figure' ? 'buildings' : value;
    const nextFigure = value === 'figure' || (!value && figureBeforeSolo);
    if (!value) figureBeforeSolo = undefined;
    if (checkbox.checked !== Boolean(nextFigure)) {
      checkbox.checked = Boolean(nextFigure);
      checkbox.dispatchEvent(new Event('input'));
    }
    map.closePopup();
    spatial.setSolo(solo);
    syncCore();
    byId('b2-solo-status').textContent = value ? `單一分析 · ${byId('b2-solo').selectedOptions[0].textContent}` : '已恢復原本圖層配置。';
  }
  byId('b2-only').onclick = () => changeSolo(byId('b2-solo').value);
  byId('b2-restore').onclick = () => changeSolo('');
  let tileLoaded = false;
  tileLayer.on('tileload', () => {
    tileLoaded = true;
    status.hidden = true;
  });
  tileLayer.on('loading', () => { tileLoaded = false; });
  tileLayer.on('load', () => {
    if (!tileLoaded) {
      status.textContent = '底圖無法載入，目前顯示座標格線。';
      status.hidden = false;
    }
  });
  status.textContent = '正在載入底圖…';
  status.hidden = false;

  L.control.scale({ imperial: false }).addTo(map);
  map.getContainer().querySelector('.leaflet-control-zoom-in').setAttribute('aria-label', '放大地圖');
  map.getContainer().querySelector('.leaflet-control-zoom-out').setAttribute('aria-label', '縮小地圖');
  map.on('click', ({ latlng }) => {
    if (siteTool) siteTool(latlng.wrap());
    else if (picking) onSelect(latlng.lat, latlng.wrap().lng);
  });
  return {
    outputLayers(){
      const entries=(layer,group,label,visible=true)=>visible&&!map.hasLayer(layer)?[]:layer.getLayers()
        .filter(item=>!item.feature||item.feature.geometry)
        .map(item=>({geometry:item.toGeoJSON().geometry,group,label:typeof label==='function'?label(item):label,style:item.options}));
      return {
        roads:[...spatial.output('roads'),...spatial.output('traffic')],
        green:spatial.output('green'),
        shadows:entries(shade,'shadows','投影陰影',false),
        points:[...entries(osmPoints,'facilities','OSM 設施',false),...entries(facilities,'facilities',item=>item.options.outputLabel,false)],
        visible:[...spatial.output('green',true),...spatial.output('roads',true),...spatial.output('traffic',true),
          ...entries(shade,'shadows','投影陰影'),...entries(osmOutlines,'buildings',item=>figure?'建築輪廓':(byId('env-height').checked?heightBands.find(b=>b.key===readHeight(item.feature).band)?.label:buildingPresentation.effective(item.feature)?.category))
            .filter(item=>item.style.visible!==false),
          ...entries(osmPoints,'facilities','OSM 設施'),
          ...entries(facilities,'facilities',item=>item.options.outputLabel),
          ...(map.hasLayer(range)?[{geometry:circleGeometry({lat:center.getLatLng().lat,lng:center.getLatLng().lng,radius:range.getRadius()}),group:'analysis-range',label:'分析範圍',style:range.options}]:[])]
      };
    },
    environmentContext:()=>({roads:siteVectors.filter(f=>f.properties.kind==='road'),green:siteVectors.filter(f=>f.properties.kind==='green'),coverage:environmentCoverage}),
    showSun(shadows,path) { shade.clearLayers().addData(shadows);sunLine.setLatLngs(path); },
    highlightQuant(feature, focus=false) {
      quantOverlay.clearLayers();
      if(!feature)return;
      quantOverlay.addData(feature);
      const bounds=quantOverlay.getBounds();
      if(focus&&bounds.isValid())map.fitBounds(bounds,{maxZoom:18});
    },
    buildBuffer: bufferSite,
    circleGeometry,
    setStudyMode(active,ink,opacity) {
      bufferMode=active;studyInk=ink;studyOpacity=opacity;
      range.setStyle({color:figure?'#8299aa':ink,fillColor:ink,fillOpacity:figure?0:opacity});
      syncCore();
    },
    leaflet: map,
    snapFeatures: () => [...siteBuildings, ...siteVectors],
    setSiteTool(tool) {
      siteTool = tool;
      if (tool) map.closePopup();
      map.getContainer().classList.toggle('site-tool', Boolean(tool));
    },
    setSpatialData(next, outlines, coverage) {
      environmentCoverage=coverage;
      siteVectors = [...next.roads, ...next.green];
      spatial.setData(next, outlines, coverage);
    },
    setBuildingPresentation(presentation) {
      buildingPresentation = presentation;
    },
    refreshBuildings() {
      map.closePopup();
      osmOutlines.eachLayer(restyle);
      map.getPane('osmOutlines').style.zIndex = buildingPresentation.isEditing() ? 440 : 390;
      spatial.legend();
    },
    setFigureMode(active, background) {
      figure = active;
      const container = map.getContainer();
      container.classList.toggle('figure-mode', active);
      container.style.setProperty('--figure-background', background);
      range.setStyle({ color: active ? '#8299aa' : studyInk, fillOpacity: active ? 0 : studyOpacity });
      syncBase();
      spatial.setFigure(active);
      syncCore();
    },
    showOsmLayer(kind, visible) {
      if (kind === 'buildings') showBuildings = visible;
      else showOsmPoints = visible;
      map.closePopup();
      syncCore();
    },
    setOsmFeatures(outlines, points) {
      siteBuildings = outlines;
      osmOutlines.clearLayers().addData(outlines);
      osmPoints.clearLayers().addData(points);
      osmOutlines.eachLayer(restyle);
      center.bringToFront();
    },
    showImported(visible) {
      showImportedPoints = visible;
      syncCore();
    },
    setFacilities(points, settings) {
      facilities.clearLayers();
      for (const point of points) {
        const layer = settings.layers[point.category];
        if (!layer.visible) continue;
        const popup = document.createElement('div');
        for (const line of [
          point.name, point.category, formatDistance(point.distance),
          dataLabel(point.simulated, point.source), point.source
        ].filter(Boolean)) {
          const paragraph = document.createElement('div');
          paragraph.textContent = line;
          popup.append(paragraph);
        }
        const wrappedLongitude = point.longitude + 360 * Math.round((center.getLatLng().lng - point.longitude) / 360);
        const marker = L.circleMarker([point.latitude, wrappedLongitude], {
          outputLabel:point.category, radius: settings.size, color: '#fffdf8', weight: 1.5, fillColor: layer.color,
          opacity: layer.opacity, fillOpacity: layer.opacity, bubblingMouseEvents: true, className: 'facility-point'
        }).addTo(facilities);
        if (settings.names) {
          const label = document.createElement('span');
          label.textContent = point.name;
          marker.bindTooltip(label, { permanent: true, direction: 'right', offset: [settings.size, 0] });
        }
        marker.on('click', () => {
          if (!picking && !siteTool) L.popup().setLatLng(marker.getLatLng()).setContent(popup).openOn(map);
        });
      }
      map.closePopup();
      center.bringToFront();
    },
    update(nextSite, nextRadius, recenter = false) {
      map.closePopup();
      const point = [nextSite.lat, nextSite.lng];
      center.setLatLng(point);
      range.setLatLng(point).setRadius(nextRadius);
      if (recenter) map.panTo(point);
    },
    setPicking(active) {
      picking = active;
      map.getContainer().classList.toggle('pick-mode', active);
    },
    showRange(visible) {
      showAnalysisRange = visible;
      syncCore();
    },
    recenter() { map.panTo(center.getLatLng()); }
  };
}

function osmPopup(properties) {
  const content = document.createElement('div');
  const lines = [properties.name ?? '名稱未知', properties.kind === 'building' ? 'OSM 建築輪廓' : properties.category];
  if (properties.kind === 'building') {
    lines.push(`高度：${properties.height ?? '未知'} · 樓層：${properties.levels ?? '未知'}`);
  }
  lines.push(properties.source);
  for (const text of lines) {
    const line = document.createElement('div');
    line.textContent = text;
    content.append(line);
  }
  return content;
}

