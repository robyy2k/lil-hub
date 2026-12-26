'use strict';
/* Notas da versao (PC): dados simples, um objeto por
   versao. Pra proxima versao, troca version/title/items
   aqui (e so aqui): a tela de primeira abertura apos
   atualizar e o resumo curto do aviso de atualizacao leem
   daqui. Icone e nome de icone desenhado do app.js
   (film, note, check, download, sliders...), sem emoji.
   Sem DOM, sem rede e sem segredo. */
(function (root) {
  const PATCH_NOTES = {
    version: '2.0.80',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'wave', title: 'Carregamento limpo', text: 'Agora aparece só o ícone animado no centro da tela, sem disco nem bolinha girando.' },
      { icon: 'sync', title: 'Nome dos aparelhos', text: 'Cada TV, celular e PC aparece com o nome e o modelo reais, e você pode dar um apelido pra não confundir quando tiver mais de uma TV conectada.' },
      { icon: 'mic', title: 'Karaokê no tempo', text: 'A letra acompanha a posição real da música e, se precisar, você adianta ou atrasa em Mais, Letra.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
