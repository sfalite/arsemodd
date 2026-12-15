# Arsemodd

Jogo de tiro em primeira pessoa para o [modd.io](https://www.modd.io), inspirado no Arsenal do Roblox.

**Modo atual: FFA (todos contra todos).** Você mata os outros jogadores; a rodada termina quando alguém chega
a 30 abates ou quando passam 5 minutos, e **quem tiver mais abates ganha**. Em seguida há uma pausa de 10 s com
o vencedor e a tabela final, e uma nova rodada começa com todos zerados.

Como no Arsenal, **cada abate troca a sua arma** pela próxima da lista:
Pistola → Submetralhadora → Escopeta → Rifle → Sniper → Faca (e volta para a Pistola).

## Controles

| | Computador | Celular / tablet |
|---|---|---|
| Mover | `W A S D` | analógico na metade esquerda da tela |
| Olhar | mouse (clique na tela uma vez para capturar o mouse) ou `Q` / `E` | arrastar o dedo na metade direita |
| Atirar | clique esquerdo ou `F` | botão **FOGO** |
| Placar completo | segurar `Tab` | — |

## Como o jogo funciona

- O mundo é um mapa de tiles em 2D (`map.ts`); o cliente o desenha em primeira pessoa com raycasting em Canvas 2D.
  Não há mira vertical nem pulo: é 2D por baixo.
- Os tiros são instantâneos (hitscan): o raio sai de quem atira, para na primeira parede e acerta o primeiro jogador no caminho.
- Renascer leva 3 s, no ponto de spawn mais longe dos outros jogadores vivos, com 2 s de proteção
  (a proteção acaba se você atirar).
- Dano de vários tiros no mesmo tick é aplicado de uma vez, para o jogador de menor id não ganhar todo empate.
- Desempate no fim da rodada: mais abates, depois menos mortes. Se continuar igual, todos os empatados vencem.
  Rodada sem nenhum abate não tem vencedor.

## Arquivos

| Arquivo | O que tem |
|---|---|
| `config.ts` | **Os números do jogo**: limite de abates, tempo de rodada, vida, velocidade, respawn, proteção, escada de armas ligada/desligada |
| `weapons.ts` | As armas (dano, projéteis, dispersão, cadência, alcance) e a ordem da escada |
| `map.ts` | O mapa (28×28, espelhado nos quatro cantos) e os pontos de spawn |
| `raycast.ts` | Raio contra o mapa, usado pelo sim (tiros) e pelo cliente (desenhar as paredes) |
| `sim.ts` | As regras: movimento, tiro, dano, mortes, respawn, rodadas e vencedor (determinístico) |
| `server.ts` | Ganchos do servidor (ainda vazio) |
| `client/main.ts` | O cliente: visão em primeira pessoa, HUD, placar, kill feed, minimapa, controles e sons |
| `client/index.html` | A página que carrega o cliente |
| `moddio.json` | Configuração do jogo no modd.io (não mudar `name` nem `game`) |
| `CLAUDE.md`, `llms.txt` | Instruções e documentação do SDK usadas pelo editor com IA do modd.io |

## Ajustar o jogo

Quase tudo se muda em `config.ts` e `weapons.ts`. Exemplos:

- Rodadas mais curtas: `ROUND_SECONDS = 120`, `KILL_LIMIT = 15`.
- Todo mundo com o mesmo rifle: `WEAPON_LADDER = false`.
- Mais vida: `MAX_HP = 150`.

Depois de mudar regras (qualquer coisa que o `sim.ts`, `config.ts`, `weapons.ts` ou `map.ts` afete), aumente `version` no `sim.ts`.

## Testar e publicar

```
npx moddio test      # bots, desync e os três motores JS (rode `npx moddio engines` uma vez antes)
npx moddio dev       # sala local: abra ?player=a e ?player=b em duas janelas
npx moddio play      # o jogo em Chromium headless, com screenshots
npx moddio publish   # build, teste e envio
```

## Próximos passos possíveis

- Mapas extras e votação de mapa.
- Modos por equipe (TDM) além do FFA.
- Mira vertical / pulo (exige sim em 3D).
- Loja de skins pelo shop do modd.io.
