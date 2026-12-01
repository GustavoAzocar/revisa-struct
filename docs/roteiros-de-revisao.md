# Roteiros de revisão no RevisaStruct

Pratique a devolutiva de uma prancha e de uma memória de cálculo. Em cada roteiro, **Ana** faz a revisão inicial e **Bruno** responde como projetista. Você pode fazer os dois papéis no mesmo dispositivo usando **Revisor** na barra superior para trocar de nome. O nome novo só vale para as próximas ações.

Os fluxos são os do RevisaStruct 0.3.0. Baixe as duas versões do exemplo e guarde os PDFs em uma pasta local. Nos builds que incluem **Ajuda de arquivo**, você também pode baixar os exemplos por ali. Os arquivos são sintéticos, podem ser redistribuídos sob a [licença MIT do repositório](../LICENSE) com o respectivo aviso e não servem como especificação de projeto.

| Exemplo | R00 para marcar | R01 para conferir |
| --- | --- | --- |
| Prancha de ancoragem | [prancha-ancoragem-r00.pdf](../public/exemplos/prancha-ancoragem-r00.pdf) | [prancha-ancoragem-r01.pdf](../public/exemplos/prancha-ancoragem-r01.pdf) |
| Memória de cálculo | [memoria-coeficiente-r00.pdf](../public/exemplos/memoria-coeficiente-r00.pdf) | [memoria-coeficiente-r01.pdf](../public/exemplos/memoria-coeficiente-r01.pdf) |

Abra a **R00** como documento novo em cada roteiro, sem carregar uma revisão anterior. Em janelas estreitas, alterne entre **Documento**, **Apontamentos** e **Comparação** conforme o passo. Se estiver no GitHub, use **Download raw file** na página de cada PDF. Depois de escrever um comentário, pressione **Tab** para aplicar a edição.

## 1. Prancha de ancoragem

1. Como **Ana**, abra a R00 e use **Ajustar página** para ver a prancha inteira. Escolha **Seta** com destino **Novo apontamento**. Arraste a seta para indicar o texto “Cota de ancoragem não informada”. Em **R-01**, escreva no campo **Comentário** “Indicar a cota de ancoragem no corte B-B.”
2. Escolha **Nuvem** e confirme **Adicionar a R-01** no seletor **Destino**. Arraste ao redor da cota. Agora escolha **Nota**, mude o destino para **Marca livre** e clique no quadro **CONTEXTO**. Deve ficar um único apontamento R-01 com duas marcas, mais uma nota fora da lista de pendências.
3. Clique em **Salvar revisão** e entregue o `.revisa` ao projetista. Como **Bruno**, abra esse arquivo, selecione **R-01** em **Apontamentos** e preencha **Nova resposta** com “Incluí a cota de 250 mm na prancha E-01 da R01.” Clique em **Adicionar resposta**. A situação muda para **Respondido**. Salve a revisão em outra cópia e devolva o `.revisa` respondido junto com a R01.
4. Como **Ana**, abra o `.revisa` devolvido e use **Comparar com outro PDF** para abrir a R01. A capa nova deslocou a E-01 para a página física 2. Em **Pares de páginas**, com a página 1 da origem à vista, preencha **Página comparada para parear** com `2` e clique em **Salvar par**. Escolha **Páginas pareadas** para comparar as duas E-01.
5. Em **R-01**, procure **Conferência na revisão comparada**. Use **Selecionar região** e arraste ao redor de “Cota de ancoragem: 250 mm” na folha comparada. Preencha **Justificativa** com “A cota foi incluída na E-01, página física 2 da R01.” Clique em **Verificar com evidência**, salve o `.revisa` e use **Exportar PDF comentado**.

**Resultado esperado.** A R00 continua intacta. O PDF comentado mostra a folha marcada e, no relatório, R-01 aparece como **Verificado**, com o comentário, a resposta de Bruno e a evidência na página 2 da R01.

## 2. Memória de cálculo

1. Como **Ana**, abra a R00, use a ferramenta **Ler** e selecione a linha “Coeficiente de ajuste: 1,20” na página 1. Clique em **Comentar seleção de texto**. O app cria R-01 com destaque e guarda o texto em **Trechos citados**. Escreva no comentário “A hipótese usa 1,20 e a tabela usa 1,25. Uniformizar o valor.”
2. No mesmo R-01, clique em **Adicionar referência**, informe a página física `2` e a descrição “Tabela 1 - Quadro de valores”. Clique em **Salvar referência**, abra a referência para ver `1,25` na tabela e use **Ir ao local principal** para voltar à página 1. Salve e envie o `.revisa`.
3. Como **Bruno**, abra o `.revisa`, selecione **R-01** e confirme “Uniformizei o coeficiente para 1,25 na R01.” com **Adicionar resposta**. Salve outra cópia do `.revisa` e devolva-a junto com a R01.
4. Como **Ana**, abra a cópia respondida e compare com a R01 no modo **Independente**, página 1 de cada lado. Confirme que o trecho agora diz “Coeficiente de ajuste: 1,25”. Selecione R-01 e, em **Conferência na revisão comparada**, mantenha a página inteira como evidência. Escreva em **Justificativa** “A hipótese e a Tabela 1 agora usam 1,25.” e clique em **Verificar com evidência**. Salve e use **Exportar relatório avulso**.

**Resultado esperado.** O relatório avulso inclui R-01 como **Verificado**, a citação original com `1,20`, a referência à página 2 e a resposta sobre `1,25`. Ele contém o recorte da marcação, não as duas folhas completas.

## O que enviar

| Comando | Escolha quando precisar de |
| --- | --- |
| **Salvar revisão** | Um `.revisa` com o PDF de origem, as marcas e a conversa editável. Troque este arquivo para responder ou continuar a revisão. Guarde a R01 separadamente para abrir de novo na comparação. |
| **Exportar PDF comentado** | Uma cópia para leitura, com folhas marcadas e relatório no final. Salve com outro nome e preserve a R00. |
| **Exportar relatório avulso** | Só a lista de apontamentos e seus recortes, sem anexar as folhas completas da origem. |

Se a versão em uso apresentar uma prévia de exportação, escolha **Revisão integral** para estes exercícios. **Se você recebeu só o PDF comentado**, abra-o no seu leitor e use **Ctrl+F** (ou **⌘+F**) para buscar `R-01` no relatório. Peça ao revisor o `.revisa` correspondente para responder em **R-01 → Nova resposta → Adicionar resposta**. Reabrir o PDF exportado não recupera a revisão editável.
