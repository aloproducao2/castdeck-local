// Coordenadas locais para as cidades mais comuns: evita um round-trip de geocoding
// e faz o clima aparecer mais rápido. Cidades fora da lista usam Open-Meteo.
const C = {
  'sao paulo': [-23.5505, -46.6333], 'rio de janeiro': [-22.9068, -43.1729],
  'brasilia': [-15.7939, -47.8828], 'belo horizonte': [-19.9167, -43.9345],
  'salvador': [-12.9777, -38.5016], 'fortaleza': [-3.7319, -38.5267],
  'recife': [-8.0476, -34.877], 'porto alegre': [-30.0346, -51.2177],
  'curitiba': [-25.4284, -49.2733], 'manaus': [-3.119, -60.0217],
  'belem': [-1.4558, -48.4902], 'goiania': [-16.6869, -49.2648],
  'campinas': [-22.9099, -47.0626], 'florianopolis': [-27.5949, -48.5482],
  'vitoria': [-20.3155, -40.3128], 'natal': [-5.7945, -35.211],
  'joao pessoa': [-7.1195, -34.845], 'maceio': [-9.6658, -35.7353],
  'aracaju': [-10.9472, -37.0731], 'teresina': [-5.0892, -42.8019],
  'sao luis': [-2.5307, -44.3068], 'cuiaba': [-15.6014, -56.0979],
  'campo grande': [-20.4697, -54.6201], 'porto velho': [-8.7608, -63.8999],
  'rio branco': [-9.9754, -67.8249], 'macapa': [0.0349, -51.0694],
  'boa vista': [2.8235, -60.6758], 'palmas': [-10.184, -48.3336],
  'santos': [-23.9608, -46.3336], 'ribeirao preto': [-21.1704, -47.8103],
  'lisboa': [38.7223, -9.1393], 'porto': [41.1579, -8.6291],
  'madri': [40.4168, -3.7038], 'barcelona': [41.3874, 2.1686],
  'paris': [48.8566, 2.3522], 'londres': [51.5074, -0.1278],
  'nova york': [40.7128, -74.006], 'miami': [25.7617, -80.1918],
  'los angeles': [34.0522, -118.2437], 'buenos aires': [-34.6037, -58.3816],
  'santiago': [-33.4489, -70.6693], 'montevideu': [-34.9011, -56.1645],
  'cidade do mexico': [19.4326, -99.1332], 'toquio': [35.6762, 139.6503],
  'roma': [41.9028, 12.4964], 'berlim': [52.52, 13.405],
  'toronto': [43.6532, -79.3832], 'sydney': [-33.8688, 151.2093],
};
export const cityNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function cityCoords(name) {
  const c = C[cityNorm(name)];
  return c ? { lat: c[0], lon: c[1] } : null;
}
