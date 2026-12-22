# Site do Lil Hub

Página pública de download do Lil Hub (GitHub Pages, pasta `docs/` da branch `main`).

- `index.html` — página única gerada, sem dependências externas; as imagens vão
  embutidas e otimizadas para o site abrir rápido em qualquer conexão.
- `../template.html` — fonte editável do layout e dos textos, com placeholders
  `%%NOME%%` para as imagens.
- `../assets-src/` — prévias atuais da interface (`#111018`, `#1B1926`,
  `#8B5CF6`), rotuladas como prévia e sem capas falsas.
- Para regenerar depois de editar o template ou trocar uma imagem, rode
  `python3 ../build.py` a partir desta pasta (ou `python3 build.py` na raiz do
  site). O build só escreve `docs/index.html`; ele não publica nada.
- Os botões apontam para `releases/latest/download/...`, então o site sempre
  entrega a versão mais recente sem precisar editar a página a cada release.
- A versão e os tamanhos exibidos vêm da API pública do GitHub no navegador
  do visitante; se a API falhar, a página continua funcionando.
