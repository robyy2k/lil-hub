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
    version: '2.0.100',
    title: 'O que mudou no Droppi',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'film', title: 'Fontes de todos os addons', text: 'A busca não fecha mais só com o primeiro addon que responde: ela espera os outros trazerem as fontes deles, então filme e série mostram opções de vários addons, não só de um.' },
      { icon: 'check', title: 'Carregamento sem travar', text: 'O carregamento só trava os cliques dentro do player em tela cheia. Fora dele, você continua navegando enquanto carrega.' },
      { icon: 'check', title: 'Agora é Droppi', text: 'Novo nome e novo mascote: o polvo de óculos 3D. Sua conta, perfis, downloads e ajustes continuam os mesmos.' },
      { icon: 'film', title: 'Fonte mais estável', text: 'Fonte que já está tocando não é trocada por uma pausa passageira: o app espera ela se recuperar antes de desistir.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
