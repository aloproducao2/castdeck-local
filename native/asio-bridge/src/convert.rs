// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
//
// Conversão entre os tipos de amostra nativos do ASIO e o barramento f32 do bridge.
// Muitos drivers (ex.: Dante Virtual Soundcard) expõem ASIOSTInt32LSB (24 bits úteis
// em 32) ou ASIOSTInt24LSB; esses e os demais formatos PCM comuns são tratados aqui.
#![allow(dead_code)]

use crate::asio_ffi::*;

#[inline]
fn clampf(x: f32) -> f32 {
    if x > 1.0 {
        1.0
    } else if x < -1.0 {
        -1.0
    } else if x.is_nan() {
        0.0
    } else {
        x
    }
}

#[inline]
fn read_i24_le(p: *const u8) -> f32 {
    unsafe {
        let b0 = *p as u32;
        let b1 = *p.add(1) as u32;
        let b2 = *p.add(2) as i8 as i32 as u32;
        let v = (b0 | (b1 << 8) | (b2 << 16)) as i32;
        v as f32 / 8388608.0
    }
}

#[inline]
fn read_i24_be(p: *const u8) -> f32 {
    unsafe {
        let b0 = *p as i8 as i32 as u32;
        let b1 = *p.add(1) as u32;
        let b2 = *p.add(2) as u32;
        let v = (b0 << 16) | (b1 << 8) | b2;
        v as i32 as f32 / 8388608.0
    }
}

/// Lê `frames` amostras do buffer do driver e grava em f32 normalizado [-1, 1].
/// Buffer nulo ou tipo DSD/desconhecido vira silêncio.
pub unsafe fn read_channel(ptr: *const u8, stype: i32, frames: usize, out: &mut Vec<f32>) {
    out.clear();
    out.reserve(frames);
    if ptr.is_null() {
        out.resize(frames, 0.0);
        return;
    }
    match stype {
        ASIOST_INT16_LSB => {
            for i in 0..frames {
                let p = ptr.add(i * 2);
                let v = i16::from_le_bytes([*p, *p.add(1)]);
                out.push(v as f32 / 32768.0);
            }
        }
        ASIOST_INT16_MSB => {
            for i in 0..frames {
                let p = ptr.add(i * 2);
                let v = i16::from_be_bytes([*p, *p.add(1)]);
                out.push(v as f32 / 32768.0);
            }
        }
        ASIOST_INT24_LSB => {
            for i in 0..frames {
                out.push(read_i24_le(ptr.add(i * 3)));
            }
        }
        ASIOST_INT24_MSB => {
            for i in 0..frames {
                out.push(read_i24_be(ptr.add(i * 3)));
            }
        }
        ASIOST_INT32_LSB | ASIOST_INT32_LSB16 | ASIOST_INT32_LSB18 | ASIOST_INT32_LSB20 | ASIOST_INT32_LSB24 => {
            for i in 0..frames {
                let p = ptr.add(i * 4);
                let v = i32::from_le_bytes([*p, *p.add(1), *p.add(2), *p.add(3)]);
                out.push(v as f32 / 2147483648.0);
            }
        }
        ASIOST_INT32_MSB | ASIOST_INT32_MSB16 | ASIOST_INT32_MSB18 | ASIOST_INT32_MSB20 | ASIOST_INT32_MSB24 => {
            for i in 0..frames {
                let p = ptr.add(i * 4);
                let v = i32::from_be_bytes([*p, *p.add(1), *p.add(2), *p.add(3)]);
                out.push(v as f32 / 2147483648.0);
            }
        }
        ASIOST_FLOAT32_LSB => {
            for i in 0..frames {
                let p = ptr.add(i * 4);
                let v = f32::from_le_bytes([*p, *p.add(1), *p.add(2), *p.add(3)]);
                out.push(if v.is_finite() { v } else { 0.0 });
            }
        }
        ASIOST_FLOAT32_MSB => {
            for i in 0..frames {
                let p = ptr.add(i * 4);
                let v = f32::from_be_bytes([*p, *p.add(1), *p.add(2), *p.add(3)]);
                out.push(if v.is_finite() { v } else { 0.0 });
            }
        }
        ASIOST_FLOAT64_LSB => {
            for i in 0..frames {
                let p = ptr.add(i * 8);
                let mut b = [0u8; 8];
                for k in 0..8 {
                    b[k] = *p.add(k);
                }
                let v = f64::from_le_bytes(b);
                out.push(if v.is_finite() { v as f32 } else { 0.0 });
            }
        }
        ASIOST_FLOAT64_MSB => {
            for i in 0..frames {
                let p = ptr.add(i * 8);
                let mut b = [0u8; 8];
                for k in 0..8 {
                    b[k] = *p.add(k);
                }
                let v = f64::from_be_bytes(b);
                out.push(if v.is_finite() { v as f32 } else { 0.0 });
            }
        }
        _ => out.resize(frames, 0.0),
    }
}

/// Grava `src` (f32 [-1, 1]) no buffer do driver no formato nativo do canal.
pub unsafe fn write_channel(ptr: *mut u8, stype: i32, frames: usize, src: &[f32]) {
    if ptr.is_null() {
        return;
    }
    match stype {
        ASIOST_INT16_LSB => {
            for i in 0..frames {
                let v = (clampf(src[i]) * 32767.0).round() as i16;
                let b = v.to_le_bytes();
                let p = ptr.add(i * 2);
                *p = b[0];
                *p.add(1) = b[1];
            }
        }
        ASIOST_INT16_MSB => {
            for i in 0..frames {
                let v = (clampf(src[i]) * 32767.0).round() as i16;
                let b = v.to_be_bytes();
                let p = ptr.add(i * 2);
                *p = b[0];
                *p.add(1) = b[1];
            }
        }
        ASIOST_INT24_LSB => {
            for i in 0..frames {
                let v = (clampf(src[i]) as f64 * 8388607.0).round() as i32;
                let p = ptr.add(i * 3);
                *p = (v & 0xFF) as u8;
                *p.add(1) = ((v >> 8) & 0xFF) as u8;
                *p.add(2) = ((v >> 16) & 0xFF) as u8;
            }
        }
        ASIOST_INT24_MSB => {
            for i in 0..frames {
                let v = (clampf(src[i]) as f64 * 8388607.0).round() as i32;
                let p = ptr.add(i * 3);
                *p = ((v >> 16) & 0xFF) as u8;
                *p.add(1) = ((v >> 8) & 0xFF) as u8;
                *p.add(2) = (v & 0xFF) as u8;
            }
        }
        ASIOST_INT32_LSB | ASIOST_INT32_LSB16 | ASIOST_INT32_LSB18 | ASIOST_INT32_LSB20 | ASIOST_INT32_LSB24 => {
            for i in 0..frames {
                let v = (clampf(src[i]) as f64 * 2147483647.0).round() as i32;
                let b = v.to_le_bytes();
                let p = ptr.add(i * 4);
                for k in 0..4 {
                    *p.add(k) = b[k];
                }
            }
        }
        ASIOST_INT32_MSB | ASIOST_INT32_MSB16 | ASIOST_INT32_MSB18 | ASIOST_INT32_MSB20 | ASIOST_INT32_MSB24 => {
            for i in 0..frames {
                let v = (clampf(src[i]) as f64 * 2147483647.0).round() as i32;
                let b = v.to_be_bytes();
                let p = ptr.add(i * 4);
                for k in 0..4 {
                    *p.add(k) = b[k];
                }
            }
        }
        ASIOST_FLOAT32_LSB => {
            for i in 0..frames {
                let b = clampf(src[i]).to_le_bytes();
                let p = ptr.add(i * 4);
                for k in 0..4 {
                    *p.add(k) = b[k];
                }
            }
        }
        ASIOST_FLOAT32_MSB => {
            for i in 0..frames {
                let b = clampf(src[i]).to_be_bytes();
                let p = ptr.add(i * 4);
                for k in 0..4 {
                    *p.add(k) = b[k];
                }
            }
        }
        ASIOST_FLOAT64_LSB => {
            for i in 0..frames {
                let b = (clampf(src[i]) as f64).to_le_bytes();
                let p = ptr.add(i * 8);
                for k in 0..8 {
                    *p.add(k) = b[k];
                }
            }
        }
        ASIOST_FLOAT64_MSB => {
            for i in 0..frames {
                let b = (clampf(src[i]) as f64).to_be_bytes();
                let p = ptr.add(i * 8);
                for k in 0..8 {
                    *p.add(k) = b[k];
                }
            }
        }
        _ => {
            // Tipo não suportado: garante silêncio no buffer.
            zero_buffer(ptr, frames, stype);
        }
    }
}

/// Zera um buffer de canal inteiro (usado antes do start e em tipos não suportados).
pub unsafe fn zero_buffer(ptr: *mut u8, frames: usize, stype: i32) {
    if ptr.is_null() {
        return;
    }
    let bytes = sample_bytes(stype);
    if bytes == 0 {
        return;
    }
    std::ptr::write_bytes(ptr, 0, frames * bytes);
}

// ---------------------------------------------------------------------------
// Reamostragem linear com estado (taxa do dispositivo ↔ 48 kHz)
// ---------------------------------------------------------------------------

/// Reamostra um bloco de captura de um canal (taxa do dispositivo → 48 kHz).
/// `ratio = taxa_dispositivo / 48000`. `prev`/`pos` guardam o estado entre blocos:
/// `pos` é a posição da próxima amostra de saída em relação a `input[0]` (pode ser
/// levemente negativa, usando `prev` como amostra anterior).
pub fn resample_capture(prev: &mut f32, pos: &mut f64, ratio: f64, input: &[f32], out: &mut Vec<f32>) {
    out.clear();
    let n = input.len();
    if n == 0 || !ratio.is_finite() || ratio <= 0.0 {
        return;
    }
    let mut p = if pos.is_finite() { pos.max(-1.0) } else { 0.0 };
    let last = n as isize - 1;
    let max_iter = (n as f64 * ratio.max(1.0) * 2.0) as usize + 16;
    let mut guard = 0usize;
    while guard < max_iter {
        let i0 = p.floor() as isize;
        if i0 + 1 > last {
            break;
        }
        let frac = p - i0 as f64;
        let a = if i0 < 0 { *prev } else { input[i0 as usize] };
        let b = input[(i0 + 1) as usize];
        out.push((a as f64 + (b as f64 - a as f64) * frac) as f32);
        p += ratio;
        guard += 1;
    }
    *prev = input[n - 1];
    *pos = p - n as f64;
}

/// Quantos quadros lineares (fonte 48 kHz) são necessários para gerar `n_dev` quadros
/// na taxa do dispositivo, começando em `p0` com passo `step = 48000 / taxa_dispositivo`.
pub fn playback_resample_need(p0: f64, step: f64, n_dev: usize) -> usize {
    if n_dev == 0 {
        return 0;
    }
    let p_last = p0 + (n_dev as f64 - 1.0) * step;
    if p_last < 0.0 {
        0
    } else {
        p_last.floor() as usize + 2
    }
}

/// Interpola um canal de saída (taxa do dispositivo) a partir de quadros lineares 48 kHz
/// entrelaçados (`linear`: `need × n_ch` amostras). `p0` é a posição do primeiro quadro.
pub fn resample_playback_channel(linear: &[f32], n_ch: usize, ch: usize, p0: f64, step: f64, out: &mut [f32]) {
    for (j, slot) in out.iter_mut().enumerate() {
        let p = (p0 + j as f64 * step).max(0.0);
        let i0 = p.floor() as usize;
        let frac = p - i0 as f64;
        let ia = i0 * n_ch + ch;
        let ib = ia + n_ch;
        let a = if ia < linear.len() { linear[ia] } else { 0.0 };
        let b = if ib < linear.len() { linear[ib] } else { 0.0 };
        *slot = (a as f64 + (b as f64 - a as f64) * frac) as f32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine_block(start_frame: usize, n: usize, freq: f64, rate: f64) -> Vec<f32> {
        (0..n)
            .map(|i| (2.0 * std::f64::consts::PI * freq * (start_frame + i) as f64 / rate).sin() as f32)
            .collect()
    }

    #[test]
    fn read_write_roundtrip_all_pcm_types() {
        let types = [
            ASIOST_INT16_LSB,
            ASIOST_INT16_MSB,
            ASIOST_INT24_LSB,
            ASIOST_INT24_MSB,
            ASIOST_INT32_LSB,
            ASIOST_INT32_MSB,
            ASIOST_INT32_LSB24,
            ASIOST_FLOAT32_LSB,
            ASIOST_FLOAT32_MSB,
            ASIOST_FLOAT64_LSB,
            ASIOST_FLOAT64_MSB,
        ];
        let src: Vec<f32> = vec![0.0, 0.5, -0.5, 0.999, -0.999, 0.001, -0.25];
        for t in types {
            let bytes = sample_bytes(t);
            let mut buf = vec![0u8; src.len() * bytes];
            unsafe { write_channel(buf.as_mut_ptr(), t, src.len(), &src) };
            let mut back = Vec::new();
            unsafe { read_channel(buf.as_ptr(), t, src.len(), &mut back) };
            for (a, b) in src.iter().zip(back.iter()) {
                assert!((a - b).abs() < 1e-3, "tipo {}: {} != {}", t, a, b);
            }
        }
        // Int32 LSB (formato comum em interfaces profissionais): sinal e escala exatos
        let mut buf = vec![0u8; 4 * 3];
        unsafe { write_channel(buf.as_mut_ptr(), ASIOST_INT32_LSB, 3, &[1.0, -1.0, 0.5]) };
        let mut back = Vec::new();
        unsafe { read_channel(buf.as_ptr(), ASIOST_INT32_LSB, 3, &mut back) };
        assert!(back[0] > 0.999 && back[1] <= -0.999 && (back[2] - 0.5).abs() < 1e-6);
    }

    #[test]
    fn capture_resample_96k_to_48k_halves_frames() {
        let input = sine_block(0, 256, 1000.0, 96000.0);
        let mut prev = 0.0f32;
        let mut pos = 0.0f64;
        let mut out = Vec::new();
        resample_capture(&mut prev, &mut pos, 2.0, &input, &mut out);
        assert_eq!(out.len(), 128);
        // decimação 2:1 exata: saída = amostras pares da entrada
        for i in 0..128 {
            assert!((out[i] - input[i * 2]).abs() < 1e-6, "i={} out={} in={}", i, out[i], input[i * 2]);
        }
        // segundo bloco continua exatamente nas amostras pares
        let input2 = sine_block(256, 256, 1000.0, 96000.0);
        resample_capture(&mut prev, &mut pos, 2.0, &input2, &mut out);
        assert_eq!(out.len(), 128);
        for i in 0..128 {
            assert!((out[i] - input2[i * 2]).abs() < 1e-6);
        }
    }

    #[test]
    fn capture_resample_44100_and_192000_keep_average_rate() {
        for &(rate, blocks) in &[(44100.0f64, 100usize), (96000.0, 100), (192000.0, 100), (32000.0, 100)] {
            let ratio = rate / 48000.0;
            let mut prev = 0.0f32;
            let mut pos = 0.0f64;
            let mut out = Vec::new();
            let mut total = 0usize;
            let mut total_in = 0usize;
            for b in 0..blocks {
                let input = sine_block(b * 256, 256, 440.0, rate);
                resample_capture(&mut prev, &mut pos, ratio, &input, &mut out);
                total += out.len();
                total_in += input.len();
            }
            let expected = (total_in as f64) / ratio;
            let diff = (total as f64 - expected).abs();
            assert!(diff <= 4.0, "rate {}: total {} esperado {} (diff {})", rate, total, expected, diff);
            // continua gerando (sem travar em posições negativas grandes)
            assert!(pos.is_finite() && pos > -2.0 && pos < ratio + 2.0);
        }
    }

    /// Simula o anel linear de reprodução consumindo blocos de `n_dev` com o mesmo
    /// algoritmo do callback (need → interpola → descarta → cursor para o próximo quadro).
    fn playback_render_all(source48: &[f32], dev_rate: f64, block: usize, total_dev: usize) -> Vec<f32> {
        let step = 48000.0 / dev_rate;
        let mut pos = 0.0f64;
        let mut consumed = 0usize;
        let mut dev_out: Vec<f32> = Vec::with_capacity(total_dev);
        let mut buf = vec![0.0f32; block];
        while dev_out.len() < total_dev {
            let n = block.min(total_dev - dev_out.len());
            let need = playback_resample_need(pos, step, n);
            let linear: Vec<f32> = source48[consumed..consumed + need].to_vec();
            resample_playback_channel(&linear, 1, 0, pos, step, &mut buf[..n]);
            dev_out.extend_from_slice(&buf[..n]);
            let p_last = pos + (n as f64 - 1.0) * step;
            let p_next = pos + n as f64 * step;
            let drop_n = (p_last.floor() as usize).min(need - 1);
            pos = p_next - drop_n as f64;
            consumed += drop_n;
        }
        // o cursor nunca pode "pular" nem voltar: a amostra seguinte deve ser exatamente a
        // continuação do seno (auditada pelos cruzamentos de zero e pelo pico nos testes).
        assert!(pos >= 0.0 && pos.is_finite());
        let _ = consumed;
        dev_out
    }

    #[test]
    fn playback_resample_96k_upsamples_cleanly_without_duplicate_samples() {
        // 96k: cada amostra 48k vira duas. A saída deve ser [x0, x0.5, x1, x1.5, ...]:
        // o primeiro quadro do 2º bloco NÃO pode repetir o último do 1º bloco.
        let step = 0.5;
        let src: Vec<f32> = (0..300).map(|i| i as f32).collect();
        let mut pos = 0.0f64;
        let mut consumed = 0usize;
        let mut out: Vec<f32> = Vec::new();
        let block = 8usize;
        let mut buf = [0.0f32; 8];
        for _ in 0..3 {
            let need = playback_resample_need(pos, step, block);
            let linear = &src[consumed..consumed + need];
            resample_playback_channel(linear, 1, 0, pos, step, &mut buf);
            out.extend_from_slice(&buf);
            let p_last = pos + (block as f64 - 1.0) * step;
            let p_next = pos + block as f64 * step;
            let drop_n = p_last.floor() as usize;
            pos = p_next - drop_n as f64;
            consumed += drop_n;
        }
        // saída esperada: 0, 0.5, 1, 1.5, 2, ... (24 amostras = 3 blocos de 8)
        for (i, v) in out.iter().enumerate() {
            let expected = i as f32 * 0.5;
            assert!((v - expected).abs() < 1e-4, "i={} out={} esperado={}", i, v, expected);
        }
    }

    #[test]
    fn playback_resample_48k_to_96k_preserves_tone_frequency() {
        let sine48 = sine_block(0, 48000 + 4096, 1000.0, 48000.0);
        let dev_out = playback_render_all(&sine48, 96000.0, 256, 96000);
        let zero_crossings = dev_out.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count();
        assert!((zero_crossings as i64 - 1000).abs() <= 2, "cruzamentos={} esperado≈1000", zero_crossings);
        let peak = dev_out.iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak > 0.99, "pico={}", peak);
    }

    #[test]
    fn playback_resample_48k_to_44100_keeps_rate_and_continuity() {
        let sine48 = sine_block(0, 48000 + 4096, 440.0, 48000.0);
        let dev_out = playback_render_all(&sine48, 44100.0, 441, 44100);
        assert_eq!(dev_out.len(), 44100);
        let zero_crossings = dev_out.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count();
        assert!((zero_crossings as i64 - 440).abs() <= 2, "cruzamentos={} esperado≈440", zero_crossings);
        let peak = dev_out.iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak > 0.95, "pico={}", peak);
    }
}
