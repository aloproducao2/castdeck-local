// Testes puros do filtro de movimento (One Euro) das Câmeras Automáticas.
import { newEuro, euroStep, MOTION } from '../public/js/studio/auto-frame.js';

let falhou = false;
const ok = (nome, cond, info = '') => { if (!cond) falhou = true; console.log((cond ? 'OK   ' : 'FALHA') + ' ' + nome + (cond ? '' : ' :: ' + String(info))); };
const run = (profile, values, dt = 1 / 30) => {
  const f = newEuro();
  const out = [];
  const [minCut, beta] = profile;
  for (const v of values) out.push(euroStep(f, v, dt, minCut, beta));
  return out;
};

// 1) parado: não respira nem treme
const still = run(MOTION.fluid.pos, Array(120).fill(0.5));
ok('alvo parado fica imóvel', Math.max(...still) - Math.min(...still) < 1e-9, Math.max(...still) - Math.min(...still));

// 2) tremor de medição: saída bem menor que o ruído de entrada
const jitter = Array.from({ length: 180 }, (_, i) => 0.5 + (i % 2 ? 0.02 : -0.02));
const jit = run(MOTION.fluid.measure, jitter);
const tail = jit.slice(60);
const range = Math.max(...tail) - Math.min(...tail);
ok('tremor do rosto é amortecido', range < 0.012, range);

// 3) dinamismo: perfil Dinâmico responde mais rápido que Cinema a um movimento real
const step = [...Array(20).fill(0.5), ...Array(10).fill(0.85)];
const dyn = run(MOTION.dynamic.pos, step);
const cin = run(MOTION.cinema.pos, step);
const at = (arr) => arr[20 + 4];
ok('Dinâmico acompanha mais rápido que Cinema', at(dyn) > at(cin) + 0.02, `${at(dyn).toFixed(3)} vs ${at(cin).toFixed(3)}`);

// 4) sem sobressalto: passo não ultrapassa o alvo (overshoot mínimo)
const maxDyn = Math.max(...dyn);
ok('sem overshoot no passo', maxDyn <= 0.85 + 0.005, maxDyn);

// 5) movimento contínuo: sem saltos bruscos entre quadros
const ramp = Array.from({ length: 90 }, (_, i) => 0.2 + i * 0.005);
const sm = run(MOTION.fluid.pos, ramp);
const deltas = sm.slice(1).map((v, i) => Math.abs(v - sm[i]));
ok('rampa sem saltos bruscos', Math.max(...deltas) < 0.02, Math.max(...deltas));

ok('perfil Movimento 3/4 existe', !!MOTION.roaming?.roam && MOTION.roaming.roam.z[1] > MOTION.roaming.roam.z[0] && MOTION.roaming.roam.every[1] > MOTION.roaming.roam.every[0]);

console.log(falhou ? '\nAUTOFRAME_SMOOTH_FAIL' : '\nAUTOFRAME_SMOOTH_OK');
process.exit(falhou ? 1 : 0);
