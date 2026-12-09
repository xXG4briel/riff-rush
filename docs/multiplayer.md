# Estudo: duelo 1x1 por link

Status: primeira versão implementada em 08/12/2026 (`src/net`), só com a música demo. Falta testar entre duas redes diferentes e permitir músicas próprias.

## Conclusão

É viável sem backend próprio e sem custo, usando conexão direta entre os navegadores (WebRTC). A ressalva é que parte das redes não vai conseguir conectar.

## Como funcionaria

1. O jogador cria a sala. O jogo gera um link, por exemplo `…/riff-rush/#sala=k3f9x2`.
2. Quem abre o link entra na sala. Com senha, precisa digitá-la; sem senha ("sala livre"), entra direto.
3. Os dois escolhem dificuldade, marcam "pronto" e começa a contagem.
4. Cada um toca no próprio computador, com o próprio relógio de áudio. Pela conexão passam só placar, combo, medidor e resultado.

## Conexão

O WebRTC precisa de um intermediário para os dois navegadores se encontrarem (sinalização).

| Opção | Custo | Senha | Observação |
| --- | --- | --- | --- |
| **Trystero** (recomendada) | zero, usa relays públicos Nostr (padrão), BitTorrent ou MQTT | opção `password` | sem conta; depende de relays de terceiros |
| PeerJS Cloud | zero | teria de ser feita no jogo | sem SLA nem limites publicados |
| Firebase / Supabase | plano gratuito | regras no serviço | cria conta e um backend, contra a restrição do projeto |

**Redes restritas:** sem um servidor TURN (retransmissor), algumas combinações de rede (4G, empresa, faculdade) não conectam. Há planos gratuitos de TURN, mas exigem conta e credenciais, e um site estático não consegue escondê-las. Para a primeira versão: sem TURN, com mensagem clara de falha.

## Salas

- **Com senha:** os dois lados precisam da mesma senha para se conectar. Sem servidor não há limite de tentativas, então senha curta protege pouco.
- **Sala livre:** quem tiver o link entra.
- **1x1:** o limite de duas pessoas é aplicado por quem criou a sala, que recusa a terceira.
- **Lista pública de salas:** possível com uma sala de "lobby", mas aumenta a exposição e a complexidade. Deixar para depois.

## Limites

- **Privacidade:** em conexão direta, cada jogador pode ver o IP do outro. A tela da sala deve avisar.
- **Trapaça:** cada navegador informa o próprio placar. Serve para jogar entre amigos, não para ranking.
- **Músicas:** a demo é gerada por código nos dois lados. Para músicas próprias, cada jogador carrega o seu arquivo e o jogo compara um hash do chart e das notas. Não transferir o áudio entre jogadores, por direitos autorais.
- **Largada:** medir o atraso da conexão (ping) e marcar o início alguns segundos à frente. Pequenas diferenças não afetam o julgamento, que é local.

## Etapas sugeridas

1. Protótipo: criar sala, abrir link e ver o outro conectado. **Testar em duas redes diferentes antes de seguir.**
2. Duelo na demo: pronto, contagem sincronizada, placar do adversário e resultado.
3. Senha e limite de duas pessoas.
4. Músicas próprias com conferência de hash.

## Decidido

- Se um jogador falha, o outro continua até o fim.
- Vence quem acertar mais notas (pontos desempatam).
- Os dois jogam na mesma dificuldade; o no-strum de quem criou a sala vale para ambos.
- Tela dividida: cada um vê a pista do outro.

## Fontes

- [Trystero (README)](https://github.com/dmotz/trystero/blob/main/README.md)
- [Trystero: WebRTC sem servidor de sinalização](https://trystero.dev/guides/webrtc-without-signaling-server/)
- [Relato de jogo multiplayer sem servidor](https://dev.to/flirtworks/we-made-a-multiplayer-browser-game-with-no-game-server-p5a)
- [PeerJS FAQ](https://peerjs.com/client/faq)
- [Cloudflare Realtime: preços](https://developers.cloudflare.com/realtime/sfu/platform/pricing/)

Os dados vieram de resultados de busca; confirmar versão e API do Trystero ao começar o protótipo.
