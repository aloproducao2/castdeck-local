import { weatherIconKey, weatherIconUrl } from '/js/studio/weather-icons.js';
import { cityCoords } from '/js/weather-data.js';
// Página pública de widgets (tela cheia): relógio + clima + previsão de 3 dias.
// Sem dependências; usa Open-Meteo (sem chave) e aceita ?cidade=...&lat=...&lon=...&unidades=celsius&transparent=1
const $ = (s) => document.querySelector(s);
const LOCALE = () => window.CD_LOCALE || navigator.language || 'pt-BR';
const tr = (s) => window.CDi18n?.t?.(s) ?? s;
const q = new URLSearchParams(location.search);
const cfg = {
  city: q.get('cidade') || q.get('city') || 'São Paulo',
  lat: Number(q.get('lat')) || null,
  lon: Number(q.get('lon')) || null,
  units: q.get('unidades') || q.get('units') || 'celsius',
  transparent: q.get('transparent') === '1' || q.get('transparent') === 'true',
};
if (cfg.transparent) document.body.classList.add('transparent');

const WMO = {
  0: ['Céu limpo', '☀️'], 1: ['Predomínio de sol', '🌤️'], 2: ['Parcialmente nublado', '⛅'], 3: ['Nublado', '☁️'],
  45: ['Neblina', '🌫️'], 48: ['Neblina com geada', '🌫️'], 51: ['Garoa leve', '🌦️'], 53: ['Garoa', '🌦️'], 55: ['Garoa forte', '🌧️'],
  61: ['Chuva leve', '🌦️'], 63: ['Chuva', '🌧️'], 65: ['Chuva forte', '🌧️'], 66: ['Chuva gelada', '🌧️'], 67: ['Chuva gelada forte', '🌧️'],
  71: ['Neve leve', '🌨️'], 73: ['Neve', '🌨️'], 75: ['Neve forte', '❄️'], 77: ['Grãos de neve', '🌨️'],
  80: ['Pancadas leves', '🌦️'], 81: ['Pancadas', '🌧️'], 82: ['Pancadas fortes', '⛈️'],
  85: ['Pancadas de neve', '🌨️'], 86: ['Pancadas de neve forte', '❄️'],
  95: ['Trovoada', '⛈️'], 96: ['Trovoada com granizo', '⛈️'], 99: ['Trovoada forte com granizo', '⛈️'],
};
const wxInfo = (code) => WMO[code] || ['Tempo estável', '🌤️'];
const timerSec = Math.max(0, Number(q.get('timer')) || 0);
const unit = cfg.units === 'fahrenheit' ? '°F' : '°C';
const round = (v) => (Number.isFinite(+v) ? Math.round(+v) : '--');

function tickClock() {
  const now = new Date();
  $('#hhmm').textContent = now.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit', hour12: false });
  $('#ss').textContent = now.toLocaleTimeString(LOCALE(), { second: '2-digit' }).replace(/\D/g, '').padStart(2, '0');
  const ds = now.toLocaleDateString(LOCALE(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  $('#date').textContent = ds.charAt(0).toUpperCase() + ds.slice(1);
  $('#loc').textContent = cfg.city;
}
setInterval(tickClock, 1000);
if (timerSec > 0) {
  const el = $('#timer');
  let left = timerSec;
  const paintTimer = () => { if (el) { el.hidden = false; el.textContent = '⏱ ' + left + 's'; } };
  paintTimer();
  const iv = setInterval(() => {
    left--;
    if (left <= 0) {
      clearInterval(iv);
      document.body.classList.add('finished');
      setTimeout(() => { try { window.close(); } catch {} }, 900);
      return;
    }
    paintTimer();
  }, 1000);
}
tickClock();

async function geocode(city) {
  const local = cityCoords(city);
  if (local) return { lat: local.lat, lon: local.lon, label: cfg.city };
  const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=' + encodeURIComponent(city));
  if (!r.ok) throw new Error('Geocoding HTTP ' + r.status);
  const j = await r.json();
  const h = j.results?.[0];
  if (!h) throw new Error('Cidade não encontrada');
  const parts = [h.name, h.admin1].filter(Boolean)
    .filter((v, i, a) => i === 0 || String(v).toLowerCase() !== String(a[0]).toLowerCase());
  const label = parts.length > 1 && parts[0].toLowerCase() === parts[1].toLowerCase() ? parts[0] : parts.join(', ');
  return { lat: h.latitude, lon: h.longitude, label };
}

function applyWeatherData(d) {
  if (!d) return;
  cfg.city = d.city || cfg.city;
  $('#city').textContent = cfg.city;
  $('#loc').textContent = cfg.city;
  $('#temp').textContent = d.tempValue;
  $('#unit').textContent = d.unit || unit;
  $('#desc').textContent = d.desc || '';
  $('#icon').innerHTML = d.icon ? `<img src="${weatherIconUrl(d.icon)}" alt="">` : '';
  $('#hum').textContent = d.hum + '%';
  $('#wind').textContent = d.wind;
  $('#max').textContent = d.max;
  $('#min').textContent = d.min;
  $('#rain').textContent = d.rain;
  $('#range').textContent = d.range || '';
  $('#forecast').innerHTML = (d.days || []).map((day) => `<div class="day" title="${escAttr(day.desc || '')}">
    <div class="wd">${escAttr(day.label || '')}</div>
    <div class="di"><img src="${weatherIconUrl(day.icon)}" alt=""></div>
    <div class="dc" title="${escAttr(day.desc || '')}">${escAttr(day.desc || '')}</div>
    <div class="hi">${escAttr(day.max || '--')}</div>
    <div class="lo">${escAttr(day.min || '--')}</div>
    <div class="rain">☔ ${escAttr(day.rain || '0.0 mm')}</div>
  </div>`).join('');
  $('#msg').textContent = '';
}
const escAttr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function transformWeather(j, geoLabel) {
  const cur = j.current || {};
  const daily = j.daily || {};
  const [desc] = wxInfo(cur.weather_code);
  const icon = weatherIconKey(cur.weather_code, cur.is_day !== 0);
  const times = (daily.time || []).slice(0, 3);
  const f = (d) => new Date(d + 'T12:00:00').toLocaleDateString(LOCALE(), { day: '2-digit', month: '2-digit' });
  const days = times.map((dt, i) => {
    const [d2] = wxInfo(daily.weather_code?.[i]);
    return {
      label: new Date(dt + 'T12:00:00').toLocaleDateString(LOCALE(), { weekday: 'short' }).replace(/\./g, ''),
      icon: weatherIconKey(daily.weather_code?.[i], true),
      desc: tr(d2),
      max: round(daily.temperature_2m_max?.[i]) + '°',
      min: round(daily.temperature_2m_min?.[i]) + '°',
      rain: Math.max(0, Number(daily.precipitation_sum?.[i]) || 0).toFixed(1) + ' mm',
    };
  });
  return {
    city: geoLabel || cfg.city,
    tempValue: round(cur.temperature_2m),
    unit,
    desc: tr(desc),
    icon,
    hum: round(cur.relative_humidity_2m),
    wind: round(cur.wind_speed_10m) + (cfg.units === 'fahrenheit' ? ' mph' : ' km/h'),
    max: round(daily.temperature_2m_max?.[0]) + unit,
    min: round(daily.temperature_2m_min?.[0]) + unit,
    rain: Math.max(0, Number(daily.precipitation_sum?.[0]) || 0).toFixed(1) + ' mm',
    range: times.length >= 2 ? f(times[0]) + ' — ' + f(times[times.length - 1]) : '',
    days,
  };
}

async function loadWeather() {
  // pinta o cache imediatamente (sem "salto" quando a rede demora)
  try {
    const cached = JSON.parse(localStorage.getItem('castdeck.wx.page.' + cfg.city.toLowerCase()) || 'null');
    if (cached?.data) applyWeatherData(cached.data);
  } catch {}
  try {
    const geo = cfg.lat && cfg.lon ? { lat: cfg.lat, lon: cfg.lon, label: cfg.city } : await geocode(cfg.city);
    cfg.lat = geo.lat; cfg.lon = geo.lon;
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + geo.lat + '&longitude=' + geo.lon +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&forecast_days=3' +
      (cfg.units === 'fahrenheit' ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
    const r = await fetch(url);
    if (!r.ok) throw new Error('Clima HTTP ' + r.status);
    const j = await r.json();
    const data = transformWeather(j, geo.label);
    applyWeatherData(data);
    cfg.city = data.city;
    try { localStorage.setItem('castdeck.wx.page.' + cfg.city.toLowerCase(), JSON.stringify({ at: Date.now(), data })); } catch {}
  } catch (e) {
    $('#msg').textContent = tr('Clima indisponível: ') + (e?.message || e);
  }
}

loadWeather();
setInterval(loadWeather, 10 * 60 * 1000);

// controles discretos
$('#refresh').onclick = loadWeather;
$('#fs').onclick = async () => {
  try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); } catch {}
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') $('#fs').click();
  if (e.key === 'r' || e.key === 'R') loadWeather();
});
let idleT;
const wake = () => {
  document.body.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => document.body.classList.add('idle'), 3500);
};
['mousemove', 'pointerdown', 'keydown', 'touchstart'].forEach((ev) => addEventListener(ev, wake, { passive: true }));
wake();
