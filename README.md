# Desgovernados

Corrida de tabuleiro em 3D para navegador, no computador e no celular. De 2 a 6 personagens disputam quem chega primeiro, e cada um tem um poder com um ponto forte e um ponto fraco.

## Como rodar no computador

Você precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```sh
npm install
npm run dev
```

Abra o endereço que aparece no terminal, normalmente <http://localhost:5173>.

Para jogar sem esperar, sobretudo no celular, use a versão de produção. Ela carrega bem mais rápido que a de desenvolvimento:

```sh
npm run jogar
```

Ela fica em <http://localhost:4173>, e na rede, no mesmo IP com a porta 4173.

## Como jogar pelo celular

O celular precisa estar na mesma rede Wi-Fi que o computador que roda o jogo.

1. No computador, rode `npm run dev` ou `npm run jogar`. Os dois já ficam abertos para a rede.
2. O terminal mostra uma linha `Network`, por exemplo `http://192.168.0.4:5173/`. Abra esse endereço no navegador do celular.
3. Se o macOS perguntar se o Node pode aceitar conexões de entrada, permita. Sem isso o celular não acha o jogo.

Se nada abrir no celular, confira se os dois aparelhos estão na mesma rede. Redes de visitantes e algumas redes corporativas bloqueiam a conexão entre aparelhos.

## Modos de jogo

A tela inicial pergunta uma coisa de cada vez: primeiro o modo, depois o tabuleiro, por fim os personagens. O botão **Voltar** (ou Esc) volta um passo.

- **Sozinho:** você escolhe o seu personagem, depois os adversários, e o computador joga com eles.
- **Local:** todos jogam no mesmo aparelho, um de cada vez.
- **Online:** cada pessoa joga no próprio celular ou computador.
  1. Em um aparelho, toque em **Online** e em **Criar sala**. Aparece um código de 4 letras e um link.
  2. Nos outros aparelhos, abra o link ou toque em **Online** e digite o código.
  3. Cada aparelho escolhe os seus personagens. Quem criou a sala escolhe o tabuleiro, pode pôr personagens do computador e começa a corrida.
  4. Na corrida, cada aparelho só joga na vez dos seus personagens. O dado é rolado pelo servidor, e todo mundo vê a mesma corrida.

  Todos os aparelhos precisam abrir o mesmo endereço, com o mesmo IP e a mesma porta. Cada servidor tem as suas próprias salas.

## Tabuleiros

| Tabuleiro | Como é |
|---|---|
| Volta Completa | Uma volta, casas normais. |
| Volta Maluca | Uma volta com casas especiais. |
| Duas Voltas | Duas voltas, casas normais. |
| Duas Voltas Malucas | Duas voltas com casas especiais. |

As casas especiais são **Embalo** (anda 2 casas), **Casca de banana** (volta 2 casas) e **Jogue de novo** (quem para nela com o próprio dado joga outra vez).

## Controles

| Ação | Computador | Celular |
|---|---|---|
| Rolar o dado | Espaço, Enter ou o botão **Rolar dado** | Botão **Rolar dado** |
| Ver o poder de um personagem | Passar o mouse sobre o retrato no topo | Tocar no retrato no topo |
| Escolher uma opção de poder | Teclas 1, 2, 3… ou os botões | Botões |
| Não usar um poder | Esc | Botão |
| Girar a câmera | Arrastar com o botão esquerdo | Girar dois dedos |
| Mover a câmera | Arrastar com o botão direito | Arrastar com um dedo |
| Zoom | Roda do mouse | Pinça, aproximando onde estão os dedos |
| Centralizar a câmera | C ou o botão **Centralizar** | Botão **Centralizar** |
| Qualidade gráfica (média, alta, cinema) | Q | |
| Ligar ou desligar o som | M | |

Para forçar uma qualidade ao abrir, use `?q=media`, `?q=alta` ou `?q=cinema` no endereço. O jogo também baixa a qualidade sozinho se ficar lento, a menos que o endereço tenha `?auto=0`.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o jogo para desenvolver, já aberto para outros aparelhos da rede. |
| `npm run jogar` | Gera o build de produção e serve na porta 4173. É a forma mais rápida de jogar, com as salas online. |
| `npm test` | Verifica as regras da partida. |
| `npm run build` | Gera o build de produção em `dist/`. |
| `npm run balance -- <corridas> <semente> <tabuleiro>` | Simula corridas entre personagens sorteados e mostra quanto cada um vence comparado com a parte justa. |

Exemplo de simulação: `npm run balance -- 4000 1 duas-voltas-malucas`. Os tabuleiros são `volta-completa`, `volta-maluca`, `duas-voltas` e `duas-voltas-malucas`.

## Equilíbrio dos personagens

Os números dos poderes ficam em `BALANCE`, em `src/game/abilities.ts`, e foram ajustados com milhares de corridas simuladas em cada tabuleiro. Na última rodada, com 8.000 corridas por tabuleiro, todo personagem venceu entre 0,83 e 1,18 vez a sua parte justa (1,00 é exatamente justo). Ao mudar um poder, rode `npm run balance` nos quatro tabuleiros.

## Como o projeto é organizado

| Pasta | O que tem |
|---|---|
| `src/game/` | Regras da partida em TypeScript puro: tabuleiros, personagens, poderes e o jogador do computador. |
| `src/scene/` | Cena 3D com Three.js: mesa, cômodo, tabuleiro, miniaturas e animações. |
| `src/ui/` | Tela inicial e informações da corrida, em HTML e CSS. |
| `src/audio/` | Efeitos sonoros. |
| `src/net/` e `server/` | Salas online: o servidor roda dentro do servidor do Vite e aplica as regras. |
| `scripts/balance.ts` | Simulação de equilíbrio. |
| `public/sfx/` | Sons gravados, com a licença em `LICENSE.txt`. |

## Créditos

Os sons gravados vêm dos pacotes de áudio da [Kenney](https://kenney.nl), sob licença CC0. A lista completa está em `public/sfx/LICENSE.txt`.
# underdog-dash
