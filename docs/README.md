# Site do Lil Hub

Página pública de download do Lil Hub (GitHub Pages, pasta `docs/` da branch `main`).

- `index.html` — página única, sem dependências externas; as imagens vão embutidas
  e otimizadas para o site abrir rápido em qualquer conexão.
- Os botões apontam para `releases/latest/download/...`, então o site sempre
  entrega a versão mais recente sem precisar editar a página a cada release.
- A versão e os tamanhos exibidos vêm da API pública do GitHub no navegador
  do visitante; se a API falhar, a página continua funcionando.
