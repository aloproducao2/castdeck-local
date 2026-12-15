// Unidade: câmera em retrato (CastLink/celular) não deve ser recortada como 16:9.
import { isPortraitVideo, sourceContain, isAutoPortrait } from '../public/js/studio/source-orientation.js';

let falhas = 0;
const ok = (n, c) => { if (!c) falhas++; console.log((c ? 'OK   ' : 'FALHA') + ' ' + n); };
const cam = { kind: 'camera' };

ok('1080x1920 é retrato', isPortraitVideo(1080, 1920));
ok('1920x1080 não é retrato', !isPortraitVideo(1920, 1080));
ok('dimensão inválida não é retrato', !isPortraitVideo(0, 0) && !isPortraitVideo(1080, 0));

ok('câmera retrato no palco horizontal usa contain automático',
  sourceContain({ source: cam, vw: 1080, vh: 1920 }) === true &&
  isAutoPortrait({ source: cam, vw: 1080, vh: 1920 }) === true);
ok('câmera retrato na saída vertical continua preenchendo (cover)',
  sourceContain({ source: cam, vw: 1080, vh: 1920, vertical: true }) === false &&
  isAutoPortrait({ source: cam, vw: 1080, vh: 1920, vertical: true }) === false);
ok('câmera horizontal no palco horizontal continua cover',
  sourceContain({ source: cam, vw: 1920, vh: 1080 }) === false);
ok('enquadramento manual cover manda no automático',
  sourceContain({ source: cam, vw: 1080, vh: 1920, adjust: { fit: 'cover' } }) === false &&
  isAutoPortrait({ source: cam, vw: 1080, vh: 1920, adjust: { fit: 'cover' } }) === false);
ok('enquadramento manual contain continua contain',
  sourceContain({ source: cam, vw: 1080, vh: 1920, adjust: { fit: 'contain' } }) === true);
ok('tela/browser continuam com contain base',
  sourceContain({ source: { kind: 'screen' }, vw: 1080, vh: 1920, baseContain: true }) === true &&
  isAutoPortrait({ source: { kind: 'screen' }, vw: 1080, vh: 1920 }) === false);

console.log(falhas ? `\nSOURCE_ORIENTATION_FAIL (${falhas})` : '\nSOURCE_ORIENTATION_OK');
process.exit(falhas ? 1 : 0);
