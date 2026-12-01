# Homologação de PDFs grandes · RevisaStruct 0.3.0

Esta é a homologação da [issue #30](https://github.com/ricardocorsini/revisa-struct/issues/30) no Chromium headless em Linux. Serve de referência para comparar versões no mesmo ambiente. Não estabelece o tempo de execução de Windows, Linux desktop com WebKit ou máquinas de outros portes.

## Cargas reproduzíveis

| Caso | Dimensões em mm (paisagem/retrato) | Páginas | Conteúdo inicial | Apontamentos e marcas iniciais |
| --- | --- | ---: | --- | ---: |
| `a1` | 841 × 594 | 2 | 13.572 segmentos vetoriais por página | 0 / 0 |
| `a0` | 1189 × 841 | 2 | 28.896 segmentos vetoriais por página | 0 / 0 |
| `memoria` | 210 × 297 | 180 | 46 linhas de dados por página | 0 / 0 |
| `densa` | 210 × 297 | 180 | Os mesmos bytes de `memoria`, embalados em `.revisa` | 200 / 640 |

O gerador usa coordenadas, texto e datas fixas. O JSON registra dimensões exatas em pontos, vetores de carga, tamanhos e SHA-256 da entrada, origem e R01. Em `densa`, as marcas se concentram nas primeiras 20 folhas. O modo `solo` abre só a R00. O modo `par` abre também a R01, pareia as páginas pelo número físico, ajusta os dois painéis a 75% e mede a troca até as duas folhas ficarem prontas. A sincronização de pan e zoom fica desligada para que o trabalho de cada renderização seja explícito.

## Método e reprodução

```sh
npm ci
npx playwright install chromium --only-shell
npm run build
npm run bench:pdf -- --samples 3 --out benchmark-results/referencia.json
```

O Poppler deve fornecer `pdftotext` no PATH. O script usa `ps` do Linux. Quando o Chromium já está instalado, `PLAYWRIGHT_CHROMIUM_EXECUTABLE` pode apontar para o binário. `--scenarios a0,densa` e `--modes solo,par` permitem isolar casos.

Cada amostra inicia um novo processo Chromium, sem reaproveitar a sessão do editor. O cache de arquivos do sistema operacional não é limpo. Os tempos em milissegundos vão da ação de interface até o resultado disponível, incluindo automação, cópia do download e processamento local. `abertura` vai de **Abrir documento** até a primeira página renderizada. `abrirComparacao` mede da seleção da R01 até a primeira folha comparada pronta, com o pareamento ativado. `anotar` inclui a nova nota e o texto confirmado. A busca procura um termo único na última folha. A exportação medida é o PDF comentado integral. Geração da fixture, abertura dos PDFs para inspeção e validação da integridade ficam fora dos tempos de operação.

O pico RSS soma a árvore de processos do Chromium a cada 150 ms e ao final de cada etapa. O resultado é conservador, pois pode contar páginas de memória compartilhadas mais de uma vez. Não é consumo exclusivo do PDF, heap JavaScript nem memória da GPU. São registradas todas as amostras, mediana e máximo por ação, além de picos de RSS por etapa e por sessão. Não é usado percentil 95 com três amostras.

Cada execução confere que o `.revisa` contém o PDF original byte a byte e que os grupos, coordenadas, textos e estados foram preservados. Acrescenta uma nota na página física 2 e a procura no PDF exportado com Poppler em um processo separado. Uma interrupção grava a etapa pendente, a mensagem do editor e, se o navegador ainda responder, a tela. As etapas de pelo menos 1 s sem feedback observado também são registradas.

## Orçamento verificável

Use como referência um resultado obtido nesta máquina e navegador, com os mesmos hashes de fixture, sequência, modo e quantidade de amostras. Depois de construir a versão a avaliar, rode:

```sh
npm run bench:pdf -- --samples 3 --baseline benchmark-results/referencia.json --out benchmark-results/candidata.json
```

O comando falha se uma mediana exceder o maior valor entre 135% da mediana de referência e a referência mais 200 ms. Para o pico RSS, o limite é o maior valor entre 120% da referência e a referência mais 64 MiB. Os pisos evitam que pequenas variações do processo dominem ações muito rápidas. O comando também falha se alguma etapa levar pelo menos 1 s sem indicação de trabalho. Compare primeiro os casos no seu próprio ambiente e ajuste o orçamento só depois de repetir o ensaio e identificar a causa do desvio.

## Resultados observados

Medições em 1 de dezembro de 2026, com 3 amostras para cada combinação de caso e modo, 24 antes e 24 depois.
Linux x64 (`6.18.64`), AMD EPYC 9V74 com 9 CPUs lógicas disponíveis e 9.967 MiB de RAM. Node `v24.22.3`, Chromium headless `158.0.8127.0`, viewport 1600 × 1040 e fator de pixels 1.
O antes usa o build da `master` em `cc201a5`. O depois usa as mudanças deste PR sobre a mesma base. Os hashes dos bundles e de cada fixture ficam nos [dados antes](pdf-linux-antes.json) e [depois](pdf-linux-depois.json).

### Medianas da versão homologada, em ms

| Carga | Modo | Abertura a frio | Abrir R01 | Zoom | Trocar página | Nota e texto | Busca | Salvar | Prévia |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A1 | solo | 481 | — | 208 | 304 | 28 | 134 | 52 | 34 |
| A1 | par | 446 | 344 | 179 | 473 | 31 | 141 | 48 | 51 |
| A0 | solo | 672 | — | 291 | 465 | 36 | 221 | 115 | 39 |
| A0 | par | 658 | 672 | 412 | 1.189 | 36 | 230 | 90 | 59 |
| Memória | solo | 279 | — | 63 | 173 | 28 | 1.747 | 81 | 47 |
| Memória | par | 290 | 289 | 147 | 191 | 26 | 1.751 | 87 | 60 |
| Revisão densa | solo | 330 | — | 140 | 158 | 41 | 1.753 | 92 | 68 |
| Revisão densa | par | 333 | 273 | 74 | 191 | 48 | 1.715 | 108 | 76 |

### Exportação integral e pico RSS, antes e depois

| Carga | Modo | Mediana antes → depois | Maior exportação depois | Pico RSS antes → depois |
| --- | --- | ---: | ---: | ---: |
| A1 | solo | 1,84 → 1,74 s | 1,75 s | 912 → 893 MiB |
| A1 | par | 1,76 → 1,89 s | 1,90 s | 1.159 → 1.102 MiB |
| A0 | solo | 1,98 → 1,93 s | 1,93 s | 1.174 → 1.118 MiB |
| A0 | par | 1,83 → 1,98 s | 2,08 s | 1.563 → 1.530 MiB |
| Memória | solo | 1,62 → 1,58 s | 1,66 s | 752 → 735 MiB |
| Memória | par | 1,64 → 1,58 s | 1,65 s | 803 → 794 MiB |
| Revisão densa | solo | 35,52 → 31,13 s | 31,51 s | 1.096 → 1.066 MiB |
| Revisão densa | par | 35,66 → 31,35 s | 31,53 s | 1.124 → 1.095 MiB |

### O que mudou

- **Exportação da revisão densa.** A mediana sem comparação caiu de 35,52 s para 31,13 s (12% a menos). O relatório reaproveita o raster quando há recortes consecutivos da mesma folha e o bitmap a 3× cabe em 5 MP. Mantém no máximo uma folha simultânea, libera canvases temporários e usa recortes diretos em folhas grandes ou se o raster não puder ser criado. O ganho foi medido no caso com muitos apontamentos agrupados por folha. O PDF integral com 201 apontamentos ainda é a etapa mais demorada. Um ensaio futuro pode separar custo de rasterização, codificação PNG e montagem do PDF para orientar outra otimização.
- **Retorno ao trocar de página.** O antes teve 4 esperas de 1 s ou mais sem indicação, em A1/A0 pareadas. As duas vistas agora indicam qual folha está sendo renderizada após 150 ms. Só a renderização ativa pode retirar o próprio aviso. O depois registrou 0 esperas de 1 s ou mais sem feedback. Não houve amostras interrompidas ou perda de dados. A comparação com o orçamento da versão anterior passou.

### Implicações para o roadmap

- **Rolagem contínua.** A busca no memorial demorou 1,75 s até a última folha, e a troca aquecida foi bem menor. Para a #83, virtualize a lista e limite a renderização às páginas vizinhas. Meça latência de quadros e RSS separadamente antes de aumentar a pré-renderização. [Issue #83](https://github.com/ricardocorsini/revisa-struct/issues/83)
- **Encaixe vetorial e alinhamento.** O A0 pareado já usa 1.530 MiB de pico RSS, sem extração de segmentos. Para a #82, indexe a folha ativa sob demanda, cancele ao trocar de página e meça o tempo até sugerir o alvo. Meça também a futura etapa de alinhamento como custo adicional do par, sem atribuir ao motor atual um custo que ainda não foi medido. [Issue #82](https://github.com/ricardocorsini/revisa-struct/issues/82)
