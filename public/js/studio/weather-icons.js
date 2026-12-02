// Ícones de clima (Weather Icons, SIL OFL) — traço escuro, visível em cartões claros.
// SVGs em public/icons/weather-wi; desenhados no canvas e na página.
export function weatherIconKey(code, isDay = true) {
  const day = isDay !== false;
  const c = Number(code);
  if (c === 0) return day ? 'wi-day-sunny' : 'wi-night-clear';
  if (c === 1 || c === 2) return day ? 'wi-day-cloudy' : 'wi-night-alt-cloudy';
  if (c === 3) return 'wi-cloudy';
  if (c === 45 || c === 48) return 'wi-fog';
  if (c >= 51 && c <= 57) return 'wi-sprinkle';
  if (c === 61 || c === 63 || c === 65) return 'wi-rain';
  if (c === 66 || c === 67) return 'wi-sleet';
  if (c >= 71 && c <= 77) return 'wi-snow';
  if (c === 80 || c === 81) return day ? 'wi-day-showers' : 'wi-night-alt-showers';
  if (c === 82) return day ? 'wi-day-thunderstorm' : 'wi-night-alt-thunderstorm';
  if (c === 85 || c === 86) return day ? 'wi-day-snow' : 'wi-night-alt-snow';
  if (c >= 95) return day ? 'wi-day-thunderstorm' : 'wi-night-alt-thunderstorm';
  return 'wi-cloudy';
}

export function weatherIconUrl(key) {
  return key ? '/icons/weather-wi/' + key + '.svg' : '';
}

const images = new Map();
export function weatherIconImage(key) {
  if (!key) return null;
  const url = weatherIconUrl(key);
  let im = images.get(url);
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.src = url;
    images.set(url, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

export function weatherEmoji(code) {
  const c = Number(code);
  if (c === 0) return '☀️';
  if (c <= 2) return '🌤️';
  if (c === 3) return '☁️';
  if (c === 45 || c === 48) return '🌫️';
  if (c <= 57) return '🌦️';
  if (c <= 67) return '🌧️';
  if (c <= 77) return '🌨️';
  if (c <= 82) return '⛈️';
  if (c <= 86) return '🌨️';
  if (c >= 95) return '⛈️';
  return '🌤️';
}
