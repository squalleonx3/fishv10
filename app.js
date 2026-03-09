let map=L.map('map').setView([-7.2575,112.7521],10);
let marker=null;
let forecastData=[];
let currentPlaceLabel="";

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18, attribution:'&copy; OpenStreetMap'}).addTo(map);

map.on('click',e=>setLocation(e.latlng.lat,e.latlng.lng,'Spot pin peta'));

document.getElementById('gpsBtn').onclick=getGPS;
document.getElementById('searchBtn').onclick=searchLocation;
document.getElementById('fishType').onchange=rerender;
document.getElementById('waterType').onchange=rerender;

function setStatus(text, mode='ok'){
  const el=document.getElementById('statusPill');
  el.textContent=text;
  if(mode==='bad'){
    el.style.background='rgba(251,113,133,.16)';
    el.style.color='#ffc3cf';
  }else if(mode==='warn'){
    el.style.background='rgba(253,230,138,.16)';
    el.style.color='#fde68a';
  }else{
    el.style.background='rgba(52,211,153,.14)';
    el.style.color='#93f5ce';
  }
}

function rerender(){
  if(forecastData.length){
    // rebuild with currently loaded raw? simplest reload current marker coords if exists
    if(marker){
      const ll=marker.getLatLng();
      loadWeather(ll.lat,ll.lng);
    }
  }
}

function setLocation(lat,lon,label='Lokasi dipilih'){
  currentPlaceLabel=label;
  if(marker)map.removeLayer(marker);
  marker=L.marker([lat,lon]).addTo(map);
  map.setView([lat,lon],12);
  document.getElementById('spotLabel').textContent=label;
  loadWeather(lat,lon);
}

function getGPS(){
  if(!navigator.geolocation){ alert('Browser tidak mendukung GPS'); return; }
  setStatus('Mencari GPS...','warn');
  navigator.geolocation.getCurrentPosition(
    pos=>setLocation(pos.coords.latitude,pos.coords.longitude,'Lokasi GPS'),
    err=>{ setStatus('GPS gagal','bad'); alert('GPS gagal: '+err.message); },
    {enableHighAccuracy:true, timeout:12000, maximumAge:0}
  );
}

async function searchLocation(){
  const q=document.getElementById('locationInput').value.trim();
  if(!q){ alert('Masukkan nama lokasi'); return; }
  setStatus('Mencari lokasi...','warn');
  try{
    const url=`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
    const res=await fetch(url,{headers:{'Accept':'application/json'}});
    const data=await res.json();
    if(!data.length){ setStatus('Lokasi tidak ditemukan','bad'); alert('Lokasi tidak ditemukan'); return; }
    const place=data[0];
    setLocation(parseFloat(place.lat),parseFloat(place.lon), place.display_name || q);
  }catch(e){
    setStatus('Cari lokasi gagal','bad');
    alert('Pencarian lokasi gagal. Cek koneksi internet.');
  }
}

async function loadWeather(lat,lon){
  setStatus('Mengambil data cuaca...','warn');
  try{
    const url=`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=2&hourly=temperature_2m,pressure_msl,wind_speed_10m,cloud_cover,precipitation,relative_humidity_2m`;
    const res=await fetch(url);
    const data=await res.json();
    if(!data.hourly || !data.hourly.time){ throw new Error('Data tidak lengkap'); }
    forecastData=createForecast(data.hourly);
    renderForecast();
    setStatus('Data diperbarui');
  }catch(e){
    setStatus('Gagal ambil data','bad');
    alert('Gagal mengambil prakiraan cuaca');
  }
}

function createForecast(hourly){
  const now=new Date();
  let startIndex=0;
  for(let i=0;i<hourly.time.length;i++){
    const t=new Date(hourly.time[i]);
    if(t>=now){ startIndex=i; break; }
  }

  const list=[];
  for(let i=startIndex;i<Math.min(startIndex+24,hourly.time.length);i++){
    const dt=new Date(hourly.time[i]);
    const temp=num(hourly.temperature_2m[i]);
    const pressure=num(hourly.pressure_msl[i]);
    const wind=num(hourly.wind_speed_10m[i]);
    const cloud=num(hourly.cloud_cover[i]);
    const rain=num(hourly.precipitation[i]);
    const humidity=num(hourly.relative_humidity_2m[i]);

    const moon=getMoonPhase(dt);
    const solunar=getSolunarWindow(dt);
    const pressureTrend=getPressureTrend(hourly.pressure_msl,i);
    const tide=getTideHeuristic(dt);

    let score=42;
    score+=tempScore(temp,waterType());
    score+=pressureScore(pressure);
    score+=windScore(wind,waterType());
    score+=cloudScore(cloud);
    score+=rainScore(rain,waterType());
    score+=humidityScore(humidity);
    score+=hourBonus(dt);
    score+=moon.score;
    score+=solunar.score;
    score+=pressureTrend.score;
    score+=tide.score;
    score+=fishScore(fishType(),{temp,pressure,wind,cloud,rain,humidity},waterType());

    score=clamp(Math.round(score),5,100);

    list.push({
      time:dt,
      label:dt.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'}),
      temp,pressure,wind,cloud,rain,humidity,score,
      moon,solunar,pressureTrend,tide
    });
  }
  return list;
}

function fishType(){ return document.getElementById('fishType').value; }
function waterType(){ return document.getElementById('waterType').value; }

function tempScore(t, water){
  if(water==='saltwater'){
    if(t>=24&&t<=30) return 14;
    if(t>=22&&t<=32) return 7;
    return -5;
  }
  if(water==='brackish'){
    if(t>=26&&t<=31) return 13;
    if(t>=24&&t<=32) return 6;
    return -4;
  }
  if(t>=24&&t<=29) return 14;
  if(t>=22&&t<=31) return 7;
  return -5;
}
function pressureScore(p){
  if(p>=1012&&p<=1018) return 14;
  if(p>=1009&&p<=1021) return 7;
  return -6;
}
function windScore(w, water){
  if(water==='saltwater'){
    if(w>=6&&w<=16) return 8;
    if(w>16&&w<=22) return 1;
    return -6;
  }
  if(w>=3&&w<=12) return 12;
  if(w>12&&w<=18) return 4;
  if(w<2) return 1;
  return -6;
}
function cloudScore(c){
  if(c>=35&&c<=75) return 9;
  if(c>75) return 5;
  return 1;
}
function rainScore(r, water){
  if(r>0&&r<=1.5) return water==='saltwater' ? 1 : 6;
  if(r>1.5&&r<=4) return water==='saltwater' ? -2 : 2;
  if(r>4) return -8;
  return 1;
}
function humidityScore(h){
  if(h>=70&&h<=92) return 4;
  if(h>=55&&h<70) return 2;
  return 0;
}
function hourBonus(dt){
  const hour=dt.getHours();
  if((hour>=5&&hour<=8)||(hour>=16&&hour<=19)) return 10;
  if(hour>=20&&hour<=22) return 4;
  return 0;
}
function fishScore(fish, x, water){
  switch(fish){
    case 'nila':
      return (x.temp>=25&&x.temp<=30?7:1)+(x.cloud>=30?2:0)+(water==='freshwater'?2:-2);
    case 'lele':
      return (x.cloud>=50?5:1)+(x.wind<=12?3:0)+(x.rain<=2?2:0);
    case 'patin':
      return (x.temp>=24&&x.temp<=29?6:0)+(x.cloud>=40?2:0);
    case 'gabus':
      return (x.cloud>=45?5:0)+(x.wind<=10?3:0)+(water==='freshwater'?2:-2);
    case 'kakap':
      return ((water==='saltwater'||water==='brackish')?4:-4)+(x.wind>=5&&x.wind<=18?5:0);
    case 'tuna':
      return (water==='saltwater'?5:-6)+(x.wind>=8&&x.wind<=20?5:0);
    case 'bandeng':
      return (water==='brackish'?8:water==='saltwater'?2:-4)+(x.temp>=27&&x.temp<=32?5:0)+(x.wind>=4&&x.wind<=14?3:0)+(x.cloud>=25?2:0);
    default:
      return 0;
  }
}
function getMoonPhase(date){
  const lp=2551443;
  const newMoon=new Date(Date.UTC(1970,0,7,20,35,0));
  const phase=(((date.getTime()-newMoon.getTime())/1000)%lp)/lp;
  const p=phase<0?phase+1:phase;
  if(p<0.03||p>0.97) return {name:'New Moon', score:5};
  if(p<0.22) return {name:'Waxing Crescent', score:2};
  if(p<0.28) return {name:'First Quarter', score:5};
  if(p<0.47) return {name:'Waxing Gibbous', score:2};
  if(p<0.53) return {name:'Full Moon', score:5};
  if(p<0.72) return {name:'Waning Gibbous', score:2};
  if(p<0.78) return {name:'Last Quarter', score:5};
  return {name:'Waning Crescent', score:2};
}
function getSolunarWindow(dt){
  const h=dt.getHours();
  if((h>=5&&h<=7)||(h>=17&&h<=19)) return {label:'Prime', score:7};
  if((h>=10&&h<=11)||(h>=21&&h<=22)) return {label:'Minor', score:3};
  return {label:'Normal', score:0};
}
function getPressureTrend(arr,i){
  if(i<2) return {label:'Stabil', score:0};
  const diff=num(arr[i])-num(arr[i-2]);
  if(diff>=1.5) return {label:'Naik', score:5};
  if(diff<=-1.5) return {label:'Turun', score:-4};
  return {label:'Stabil', score:1};
}
function getTideHeuristic(dt){
  // heuristic 6-hour cycle
  const hour=dt.getHours()+dt.getMinutes()/60;
  const phase=(hour%6);
  if(phase>=1.5&&phase<=3.5) return {label:'Gerak aktif', score:4};
  if(phase<1||phase>5) return {label:'Air mati', score:-1};
  return {label:'Sedang', score:1};
}
function renderForecast(){
  if(!forecastData.length) return;
  const current=forecastData[0];

  document.getElementById('score').textContent=current.score+'/100';
  document.getElementById('statusText').textContent=status(current.score);
  document.getElementById('weatherNow').innerHTML=[
    row('Suhu',current.temp+'°C'),
    row('Tekanan',current.pressure+' hPa'),
    row('Angin',current.wind+' km/h'),
    row('Awan',current.cloud+'%'),
    row('Hujan',current.rain+' mm'),
    row('Kelembapan',current.humidity+'%'),
    row('Target ikan',selectedText('fishType')),
    row('Perairan',selectedText('waterType'))
  ].join('');

  document.getElementById('moonChip').textContent='Moon '+current.moon.name;
  document.getElementById('solunarChip').textContent='Solunar '+current.solunar.label;
  document.getElementById('trendChip').textContent='Trend '+current.pressureTrend.label;
  document.getElementById('tideChip').textContent='Tide '+current.tide.label;

  document.getElementById('tips').innerHTML=buildTips(current.score);

  const best=[...forecastData].sort((a,b)=>b.score-a.score).slice(0,4);
  document.getElementById('bestHours').innerHTML=best.map((f,i)=>
    row((i+1)+'. '+f.label, `<span class="${scoreClass(f.score)}">${f.score}/100</span>`)
  ).join('');

  document.getElementById('forecast').innerHTML=forecastData.map(f=>`
    <div class="forecast-item">
      <div class="forecast-top">
        <strong>${f.label}</strong>
        <span class="${scoreClass(f.score)}"><strong>${f.score}/100</strong></span>
      </div>
      <div class="forecast-meta">
        <div>Suhu ${f.temp}°C</div>
        <div>Angin ${f.wind} km/h</div>
        <div>Awan ${f.cloud}%</div>
        <div>Tekanan ${f.pressure}</div>
        <div>${f.moon.name}</div>
        <div>${status(f.score)}</div>
      </div>
    </div>
  `).join('');

  drawChart();
}
function buildTips(score){
  const fish=fishType();
  let teknik='Casting ringan';
  let lure='Spinner kecil / spoon';
  let umpan='Cacing / pelet';
  let spot='Area teduh dengan arus ringan';

  if(fish==='nila'){
    teknik='Pelampung halus / ngocor ringan';
    lure='Micro jig kecil / soft bait mini';
    umpan='Lumut, roti, pelet';
    spot='Pinggir vegetasi dan area tenang';
  }else if(fish==='lele'){
    teknik='Bottom fishing';
    lure='Soft lure aroma amis';
    umpan='Cacing, usus ayam, pelet';
    spot='Dasar lumpur dan area gelap';
  }else if(fish==='patin'){
    teknik='Bottom ringan / drifting';
    lure='Soft bait kecil';
    umpan='Pelet, roti, adonan';
    spot='Area agak dalam dan tepi arus';
  }else if(fish==='gabus'){
    teknik='Topwater casting';
    lure='Frog lure, popper';
    umpan='Katak hidup / ikan kecil';
    spot='Rawa, semak air, pinggir rumput';
  }else if(fish==='kakap'){
    teknik='Slow jigging / casting struktur';
    lure='Minnow, soft plastic';
    umpan='Udang hidup / ikan hidup';
    spot='Muara, karang, tiang, batu';
  }else if(fish==='tuna'){
    teknik='Casting cepat / jigging';
    lure='Metal jig, pencil, popper';
    umpan='Ikan hidup / strip bait';
    spot='Laut terbuka, arus aktif';
  }else if(fish==='bandeng'){
    teknik='Pelampung ringan / rangkaian halus';
    lure='Micro spoon kecil bila responsif';
    umpan='Lumutan, klekap, roti, pelet halus';
    spot='Tambak, perairan payau, dekat pintu air';
  }
  const kondisi=score>=80?'Ikan aktif, tempo agresif rapi.':score>=65?'Main stabil dan fokus pergantian waktu.':'Utamakan umpan alami dan tempo lambat.';
  return `
    <div class="tip-box"><div class="tip-title">Teknik</div><div class="tip-value">${teknik}</div></div>
    <div class="tip-box"><div class="tip-title">Lure</div><div class="tip-value">${lure}</div></div>
    <div class="tip-box"><div class="tip-title">Umpan</div><div class="tip-value">${umpan}</div></div>
    <div class="tip-box"><div class="tip-title">Spot</div><div class="tip-value">${spot}</div></div>
    <div class="tip-box"><div class="tip-title">Kondisi</div><div class="tip-value">${kondisi}</div></div>
  `;
}
function drawChart(){
  const canvas=document.getElementById('chart');
  const ctx=canvas.getContext('2d');
  const rect=canvas.getBoundingClientRect();
  const dpr=window.devicePixelRatio||1;
  canvas.width=rect.width*dpr;
  canvas.height=220*dpr;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.scale(dpr,dpr);

  const w=rect.width, h=220;
  ctx.clearRect(0,0,w,h);

  ctx.strokeStyle='rgba(255,255,255,0.08)';
  for(let i=0;i<5;i++){
    const y=20+i*40;
    ctx.beginPath();
    ctx.moveTo(10,y);
    ctx.lineTo(w-10,y);
    ctx.stroke();
  }

  const px=16, py=18, cw=w-px*2, ch=h-py*2;
  ctx.beginPath();
  forecastData.forEach((f,i)=>{
    const x=px+(i/(forecastData.length-1))*cw;
    const y=py+ch-(f.score/100)*ch;
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.strokeStyle='#34d399';
  ctx.lineWidth=3;
  ctx.stroke();

  forecastData.forEach((f,i)=>{
    const x=px+(i/(forecastData.length-1))*cw;
    const y=py+ch-(f.score/100)*ch;
    ctx.beginPath();
    ctx.arc(x,y,3,0,Math.PI*2);
    ctx.fillStyle='#86efac';
    ctx.fill();
  });

  ctx.fillStyle='#9dbbcc';
  ctx.font='11px Arial';
  forecastData.forEach((f,i)=>{
    const x=px+(i/(forecastData.length-1))*cw;
    ctx.fillText(f.label.slice(0,5), x-14, h-8);
  });
}
function status(score){
  if(score>84) return 'Strike sangat tinggi';
  if(score>70) return 'Bagus untuk mancing';
  if(score>56) return 'Cukup potensial';
  return 'Kurang aktif';
}
function scoreClass(score){
  if(score>=78) return 'good';
  if(score>=60) return 'mid';
  return 'bad';
}
function row(name, value){
  return `<div class="row"><span class="name">${name}</span><span>${value}</span></div>`;
}
function selectedText(id){
  const el=document.getElementById(id);
  return el.options[el.selectedIndex].text;
}
function num(v){ return Number.isFinite(v)?v:0; }
function clamp(v,min,max){ return Math.max(min,Math.min(max,v)); }
