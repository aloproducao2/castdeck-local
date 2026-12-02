// Plugin oficial: Banner do chat (tier "code" â€” processo separado com a API do CastDeck).
// LÃª o chat interno do estÃºdio (host + convidados) e publica no vÃ­deo um banner lower-third:
// nome de quem escreveu (tÃ­tulo) + mensagem (subtÃ­tulo). Funciona tambÃ©m com as redes, se ligado.
//
// O aviso usa `overlay.show` com `estilo: 'banner'` (desenhado pelo compositor), portanto entra na
// transmissÃ£o e na gravaÃ§Ã£o sem tocar no sistema de banners do estÃºdio.
export default function activate(castdeck) {
  let ultimo = 0;
  const limpar = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
  // defaults do manifesto tambÃ©m aqui: o app pode ainda nÃ£o ter settings.json (primeiro uso).
  const PADRAO = { prefixo: '!banner', duracao: 8, cor: '#7c5cff', mostrarNome: true, incluirRedes: false, ignorarComandos: true };
  const cfg = () => ({ ...PADRAO, ...(castdeck.settings.get() || {}) });

  castdeck.events.on('chat', async (msg) => {
    try {
      const s = cfg();
      const rede = String(msg?.rede || '');
      // local = chat interno do estÃºdio; 'teste' Ã© o test-drive do app
      const interno = rede === 'estudio' || rede === 'teste' || rede === '';
      if (!interno && s.incluirRedes !== true) return;

      const bruto = limpar(msg?.texto);
      if (!bruto) return;
      const prefixo = limpar(s.prefixo).toLowerCase();
      let texto = bruto;
      if (prefixo) {
        if (bruto.toLowerCase().slice(0, prefixo.length) !== prefixo) return;
        texto = limpar(bruto.slice(prefixo.length));
      }
      if (!texto) return;
      if (s.ignorarComandos !== false && /^[!/]/.test(texto)) return;

      const agora = Date.now();
      if (agora - ultimo < 700) return; // evita enxurrada de banners
      ultimo = agora;

      const nome = s.mostrarNome === false ? '' : limpar(msg?.usuario) || 'Chat';
      const cor = /^#[0-9a-f]{3,8}$/i.test(String(s.cor || '')) ? String(s.cor) : '#7c5cff';
      const segundos = Math.max(2, Math.min(60, Number(s.duracao) || 8));
      await castdeck.overlay.show(
        { titulo: nome, texto: texto.slice(0, 160), cor, estilo: 'banner' },
        segundos,
      );
      castdeck.log(`banner: ${nome || 'chat'} â€” ${texto.slice(0, 60)}`);
    } catch (e) {
      castdeck.log('erro no banner: ' + e.message);
    }
  });

  // BotÃ£o do painel (se um dia houver painel prÃ³prio) tambÃ©m publica um banner de exemplo.
  castdeck.events.on('panel', async ({ nome } = {}) => {
    if (String(nome || '') !== 'exemplo') return;
    try {
      await castdeck.overlay.show(
        { titulo: 'Equipe', texto: 'Exemplo de banner do chat', cor: '#7c5cff', estilo: 'banner' },
        6,
      );
    } catch {}
  });

  castdeck.log('banner do chat pronto â€” use ' + (limpar(cfg().prefixo) || '(qualquer mensagem)') + ' no chat');
}
