# Banner do chat (`castdeck.chat-banner`)

Transforma uma mensagem do **chat interno do estúdio** em um **banner no vídeo**, com o nome de quem escreveu
(título) e a mensagem (subtítulo). O banner é desenhado pelo compositor, então entra na transmissão e na gravação.

## Como usar

1. Instale **Banner do chat** (catálogo ou pasta local) e **ative**.
2. No chat do estúdio (aba **Pessoas → Chat**), escreva:

   ```
   !banner Olá, pessoal! Estamos ao vivo.
   ```

3. O banner aparece no canto inferior esquerdo por **8 segundos** (configurável).
4. Quem escreveu vira o título — por exemplo, “Ana” — e o resto vira o subtítulo.

## Como testar

- Card do plugin → **Testar** (envia `!banner Teste do banner do chat` como se fosse a Equipe).
- Card → **Como usar** mostra os exemplos e o botão de teste.
- Se nada acontecer, veja **Diagnóstico** e o **Log** do plugin: eles dizem se o evento chegou e se o banner foi pedido.

## Configuração

| Campo | O que faz |
|---|---|
| Prefixo | Texto obrigatório antes da mensagem (`!banner`). **Vazio** = qualquer mensagem do chat vira banner |
| Duração | Quantos segundos o banner fica na tela (2–60) |
| Cor | Cor de destaque da barra e do nome (`#7c5cff` por padrão) |
| Mostrar o nome | Desligue para publicar só a mensagem |
| Incluir redes | Também transforma comentários do YouTube/Twitch (desligado por padrão) |
| Ignorar comandos | Não publica mensagens que começam com `!` ou `/` (evita publicar o próprio comando) |

## Limites

- 160 caracteres por banner e no máximo um banner a cada 0,7 s.
- Só o **chat interno** por padrão; redes sociais exigem a opção “Incluir redes”.
- O banner não altera a cena, a marca nem os banners do estúdio.
