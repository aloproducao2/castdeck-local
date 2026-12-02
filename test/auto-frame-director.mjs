// Testes puros do diretor automático (DTV) das Câmeras Automáticas.
import { autoDirectorTarget, normalizePacing, PACING } from '../public/js/studio/auto-frame.js';

let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info))); };
const esc = 'auto:g:1';
const c1 = 'auto:g:2';
const c2 = 'auto:g:3';
const calm = PACING.calm;
const base = { escapeId: esc, current: esc, currentScore: 0, now: 20000, lastCut: 0, hold: calm.hold, minScore: calm.minScore, margin: calm.margin };

ok('sem áudio volta para a fuga', autoDirectorTarget({ ...base, audioActive: false, candidates: [{ id: c1, score: 1 }] }) === esc);
ok('sem candidatos fica na fuga', autoDirectorTarget({ ...base, candidates: [] }) === esc);
ok('um rosto confiável corta para ele', autoDirectorTarget({ ...base, candidates: [{ id: c1, score: 0.25 }] }) === c1);
ok('dois rostos parecidos = dúvida = fuga', autoDirectorTarget({ ...base, candidates: [{ id: c1, score: 0.25 }, { id: c2, score: 0.2 }] }) === esc);
ok('um rosto muito mais ativo ganha', autoDirectorTarget({ ...base, candidates: [{ id: c1, score: 0.3 }, { id: c2, score: 0.05 }] }) === c1);
ok('empate prefere o candidato mais estável', autoDirectorTarget({ ...base, margin: 1, candidates: [{ id: c1, score: 0.3, pref: 1 }, { id: c2, score: 0.3, pref: 9 }] }) === c2);
ok('tempo mínimo no ar vale saindo da fuga', autoDirectorTarget({ ...base, current: esc, lastCut: 19500, candidates: [{ id: c1, score: 0.9 }] }) === esc);
ok('respeita tempo mínimo num close', autoDirectorTarget({ ...base, current: c1, currentScore: 0.2, lastCut: 19500, candidates: [{ id: c2, score: 0.9 }] }) === c1);
ok('troca depois do tempo mínimo se o novo for claramente melhor', autoDirectorTarget({ ...base, current: c1, currentScore: 0.1, lastCut: 0, candidates: [{ id: c2, score: 0.5 }] }) === c2);
ok('close não é trocado por candidato só um pouco melhor', autoDirectorTarget({ ...base, current: c1, currentScore: 0.4, lastCut: 0, candidates: [{ id: c2, score: 0.43 }] }) === c1);
ok('atividade fraca não corta', autoDirectorTarget({ ...base, candidates: [{ id: c1, score: 0.02 }] }) === esc);
ok('PACING calmo é o mais lento', calm.hold > PACING.balanced.hold && PACING.balanced.hold > PACING.lively.hold);
ok('calmo limita menos cortes por minuto', calm.maxCuts <= PACING.lively.maxCuts);
const custom = normalizePacing({ cutRate: 'custom', custom: { hold: 99, confirm: 0.1, margin: 9, maxCuts: 99, variance: 999 } });
ok('custom tem limites seguros', custom.hold === 20 && custom.confirm === 0.3 && custom.margin === 2.5 && custom.maxCuts === 20 && custom.variance === 0.8, JSON.stringify(custom));
const custom2 = normalizePacing({ cutRate: 'custom', custom: { hold: 7, confirm: 1.4, margin: 1.1, maxCuts: 6, variance: 55 } });
ok('custom respeita valores escolhidos', custom2.hold === 7 && custom2.confirm === 1.4 && custom2.margin === 1.1 && custom2.maxCuts === 6 && custom2.variance === 0.55, JSON.stringify(custom2));

console.log(falhou ? '\nAUTOFRAME_DIRECTOR_FAIL' : '\nAUTOFRAME_DIRECTOR_OK');
process.exit(falhou ? 1 : 0);
