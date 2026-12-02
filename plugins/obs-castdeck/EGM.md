# EGM — CastDeck PGM Bridge para OBS Studio

> **Status:** plugin nativo entregue em `plugins/obs-castdeck-native/`; este EGM registra a fase Lua/fallback e a decisão original. vMix em fase separada.
> **Pasta:** `plugins/obs-castdeck/`
> **Objetivo:** receber o **PGM do CastDeck** no OBS, na mesma máquina, com alta qualidade,
> áudio de programa e instalação simples.

---

## 1. Problema

Hoje o operador cola um link de fonte de navegador no OBS. Funciona, mas:

- exige descobrir estúdio, link e configuração;
- cria fonte manualmente;
- não configura 1920×1080/60, áudio e enquadramento;
- é fácil usar resolução errada ou fonte duplicada.

O plugin deve transformar isso em:

```text
Instalar → Abrir OBS → Tools → Scripts → CastDeck PGM → Escolher estúdio → Conectar
```

E entregar uma fonte pronta no scene atual.

---

## 2. Decisão de arquitetura

### Opções avaliadas

| Opção | Qualidade | Complexidade | Decisão |
|---|---|---|---|
| Plugin nativo C++ + WebRTC/WHEP | excelente | alta; exige SDK/compilador e stack WebRTC | futuro |
| Fonte de navegador OBS apontando para `/out/...` | excelente (Chromium/WebRTC, sem reencode) | baixa/média | **agora** |
| Captura de janela/tela do CastDeck | boa, mas dependente de janela | baixa | não |
| NDI | excelente | exige runtime/NDI disponível | futuro |
| RTMP local + media source | boa, mas adiciona encode/decode e atraso | média | não |

**Escolhido agora:** um plugin OBS em **Lua** com instalador que cria/atualiza uma
**Browser Source** nativa do OBS apontando para a saída WebRTC local do CastDeck.

### Por que é alta qualidade

- O OBS já traz Chromium/WebRTC.
- O PGM chega como vídeo WebRTC, sem passar por RTMP/FFmpeg.
- A saída local do CastDeck usa perfil de alta qualidade (até 16–25 Mbps, 1920×1080, 60 fps).
- O plugin configura a fonte em resolução nativa e ajusta ao canvas do OBS.
- Áudio do programa é roteado pela própria browser source.

### Limites

- É um **script OBS**, não um `.dll` nativo. Isso é intencional nesta fase: instalação e
  manutenção simples, sem toolchain de C++/OBS SDK.
- A fonte é uma Browser Source criada pelo plugin; o OBS precisa estar com a mesma origem local
  do CastDeck.
- O CastDeck precisa estar aberto e o estúdio existir.

---

## 3. Fluxo do plugin

```text
CastDeck (mesmo PC)
  canvas PGM → WebRTC → /out/<studio>?src=pgm
                                   │
                                   ▼
OBS Browser Source 1920×1080/60 + áudio
                                   │
                                   ▼
                    scene atual do OBS
```

1. O instalador copia `castdeck-obs.lua` para `%APPDATA%\obs-studio\scripts\CastDeck\`.
2. O usuário abre **Ferramentas → Scripts → +**.
3. O script descobre estúdios via `http://127.0.0.1:3000/api/studios`.
4. O usuário escolhe estúdio e sinal.
5. **Criar/atualizar fonte**:
   - cria ou atualiza a Browser Source;
   - configura largura, altura, FPS, áudio e CSS transparente;
   - adiciona ao scene atual;
   - centraliza e escala.
6. **Remover** retira a fonte do scene e do OBS.

---

## 4. Configurações expostas

- Servidor CastDeck (padrão `http://127.0.0.1:3000`);
- estúdio (lista automática + campo de ID);
- sinal:
  - PGM horizontal (16:9);
  - PGM vertical (9:16);
- largura/altura (padrão 1920×1080);
- FPS (padrão 60);
- áudio do programa;
- criar/atualizar;
- abrir prévia;
- remover.

### Presets

O plugin usa 1920×1080 e 60 fps por padrão. O perfil de qualidade do CastDeck para rede local
já opera em alta taxa; não há recodificação no OBS.

---

## 5. Segurança

- comunicações só com `127.0.0.1`/localhost por padrão;
- sem upload, sem telemetria, sem chave secreta embutida;
- a URL é a mesma `/out` local que o operador já usaria;
- o instalador só escreve na pasta de scripts do OBS;
- nenhuma alteração no CastDeck.

---

## 6. EGM — seis lentes

### Operação
- 3 cliques para ter o PGM no OBS.
- Nome e resolução prontos.
- Sem decorar links.

### Criação
- Mantém o OBS no controle do scene.
- Plugin não substitui o compositor do OBS; entrega fonte.

### Automação
- Descoberta de estúdios.
- Atualização de fonte existente em vez de duplicar.
- Fase futura: auto-start quando CastDeck abrir.

### Cognição
- “Servidor → Estúdio → Sinal → Conectar”.
- Mensagens de erro claras.

### Performance
- WebRTC local.
- Sem encode extra.
- 60 fps.

### Confiança
- Testar prévia no navegador.
- Remover/limpar.
- Não toca em fonte de outros plugins.

---

## 7. Fases

### Fase 1 — agora
- Lua script;
- descoberta de estúdios;
- browser source;
- áudio;
- instalar/remover;
- README/instalador.

### Fase 2
- preferências persistentes por estúdio;
- botão “Atualizar” após abrir CastDeck;
- suporte a PGM vertical;
- diagnóstico de conexão.

### Fase 3
- plugin nativo C++ com `obs_source_info` e WebRTC direto (se o ganho justificar);
- instalador MSI/NSIS;
- vMix Web Browser input com instalador próprio.

---

## 8. Critérios de aceite

- [ ] Instalador copia para o OBS.
- [ ] OBS lista o script.
- [ ] Lista de estúdios aparece quando o CastDeck está aberto.
- [ ] Conectar cria uma fonte 1920×1080/60.
- [ ] Fonte mostra o PGM e o áudio do programa.
- [ ] Não cria fonte duplicada.
- [ ] Remover limpa scene/source.
- [ ] Funciona em Windows com OBS 30+.
- [ ] README/EGM sem passos ambíguos.
