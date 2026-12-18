# Atualização local do compêndio — SRD 2.0

Data de início: 18/12/2026. Repositório `baenreiiryn/RPGptSWIG`, branch local
`swig-main`, inicialmente sincronizado com `swig/main`.

## Escopo

O suplemento local inclui 531 registros planejados: 31 características de classe,
subclasse, ancestralidade e transformação, 21 cartas de Dread para revisão,
47 ambientes, 135 adversários, 277 equipamentos e 20 referências de regras.
Há conteúdo do Void e do SRD anterior que permanece no catálogo; não se trata de
uma conversão completa do motor de jogo. As automações de transformação legadas
não foram alteradas e precisam de migração separada para corresponder ao SRD 2.0.

As entradas originais mantêm seus IDs. A tradução dos nomes novos foi preparada
em um glossário local. As descrições restantes passam por tradução assistida
localmente, com validação de dados numéricos (incluindo fórmulas). A validação
automática não substitui a revisão editorial. Imagens dos registros novos ou
renomeados são geradas originalmente no ComfyUI com Z-Image Turbo, convertidas
em WebP e associadas aos IDs. As artes já existentes são preservadas quando
continuam pertinentes.

## Fontes e distribuição

- SRD 2.0: https://www.daggerheart.com/srd/
- DPCGL 2.0: https://darringtonpress.com/license/
- Dados estruturais SRD: Foundryborne/daggerheart, commit `0ca8e2e`.
- As referências de regras suplementares vêm do PDF oficial de 25/08/2026.

Conteúdo SRD, © Critical Role, LLC. Tradução e adaptação não oficiais.
O proprietário do repositório confirmou possuir autorização da Darrington
Press para publicação no RPGptSWIG. Nenhuma ilustração oficial ou logo
foi copiado neste trabalho.

## Execução e acompanhamento

O diretório `.srd2-local/` contém o backup inicial, a fila, o cache de traduções,
o glossário, a sobreposição e os logs. Esse diretório permanece ignorado pelo Git.
O suplemento publicado fica em `lib/compendium/daggerheart-srd2.pt-BR.json`,
e as imagens em `public/compendium/daggerheart/srd2/`. O importador utiliza
o suplemento versionado por padrão, e o pipeline local passa a sobreposição
em desenvolvimento explicitamente via `DAGGERHEART_SRD2_OVERLAY`.
Após conferir uma atualização local, copie a sobreposição para o arquivo
versionado e rode `npm.cmd run import:daggerheart` antes de publicá-la.

Para retomar após interrupção, com Ollama e ComfyUI disponíveis:

```powershell
python -u scripts/run-srd2-local.py
```

Não execute duas instâncias do pipeline simultaneamente. O processo atual
alterna lotes de tradução e arte, libera a memória do modelo entre etapas e
salva o progresso em disco. As imagens não são refeitas quando já existem.
O relatório final fica em `.srd2-local/report.json` e inclui entradas faltantes.
Os logs estão em `.srd2-local/pipeline.log` e `.srd2-local/pipeline-error.log`.

Validação:

```powershell
npm.cmd run lint
node --test --test-concurrency=1 scripts/import-daggerheart-*.test.mjs scripts/compendium-grouping.test.mjs
```
