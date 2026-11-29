# RevisaStruct

Revisor local de PDFs do OpenStruct para pranchas, memórias de cálculo e outros documentos técnicos.

## Uso

Abra um PDF, selecione uma ferramenta e marque a página. Registre autor, comentário, resposta e situação no painel de apontamentos. Salve em `.revisa` para transportar o PDF original e continuar editando. Exporte o PDF comentado para compartilhar as marcações e um relatório ilustrado. O original é preservado.

## Desenvolvimento

Use Node 22.13+ e npm. Execute `npm ci`, `npm run check` e `npm run build`. Para usar no navegador, execute `npm run dev`. A versão desktop utiliza Tauri 2. Com os pré-requisitos do Tauri instalados, execute `npm run desktop:dev` ou `npm run desktop:build`.
