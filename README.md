# Central de Scripts · T&D MaxData

Site: **https://savyo-rangel.github.io/maxdata-scripts/**

Página única com o catálogo dos scripts do Tampermonkey (painel e tela da OS).
Quem instala por aqui recebe as atualizações sozinho.

## O que tem aqui

| Arquivo | Para que serve |
|---|---|
| `index.html` | A página da Central (primeiro acesso + catálogo). |
| `catalogo.json` | A lista de scripts que aparece na página. |
| `scripts/` | Os scripts **públicos** (instalação e atualização direto do site). |
| `ferramentas/proteger.html` | Gera o trecho de um script **com senha** para o catálogo. |
| `.nojekyll` | Faz o GitHub Pages publicar os arquivos como estão. |

## Scripts

| Script | Para quem | Onde fica |
|---|---|---|
| Pedido de desmarque | Analistas | `scripts/analistas.user.js` (público) |
| Pedidos de desmarque e relatos | Líderes | `scripts/lideres.user.js` (público) |
| Supervisão de Atendimentos | Supervisão e gerência | gist secreto, com senha na Central |

## Publicar ou atualizar um script público

1. Troque o arquivo em `scripts/` (o número da `@version` precisa ser **maior** que o anterior).
2. Atualize a `versao` dele no `catalogo.json`.
3. Salve (commit). Em 1–2 minutos o site está atualizado e o Tampermonkey de cada um
   pega a versão nova na próxima verificação (por padrão, uma vez por dia).

## Script com senha

O arquivo **não** fica neste repositório (aqui tudo é público). Ele fica num **gist secreto**,
e o catálogo guarda só o link cifrado com a senha.

1. Crie um gist secreto com o script (nome terminando em `.user.js`).
2. Pegue o link do **Raw** e tire o código da versão:
   `https://gist.githubusercontent.com/USUARIO/ID/raw/arquivo.user.js`
3. No script, `@updateURL` e `@downloadURL` apontam para esse mesmo link.
4. Abra `https://savyo-rangel.github.io/maxdata-scripts/ferramentas/proteger.html`,
   cole o link e a senha e clique em **Gerar**.
5. No `catalogo.json`, troque `"protegido": null` do script pelo trecho gerado.

Para trocar a senha: gere de novo com a senha nova e substitua o trecho.

Importante: a senha esconde o link, mas quem já tem o link do gist consegue instalar.
Não coloque senha, token ou dado de cliente dentro de nenhum script.
