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
    version: '2.0.56',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'devices', title: 'TV ao vivo dos addons', text: 'Addon com canais entra na grade sozinho, inclusive filme e série com TV ao vivo. Busca, guia e fontes reservas funcionam no PC e no Android.' },
      { icon: 'check', title: 'ZinTV BR e NexoTV', text: 'ZinTV BR já vem no app. NexoTV fica em Addons de link pessoal pra sua lista M3U ou Xtream.' },
      { icon: 'film', title: 'Descanso de tela', text: 'Pausou por mais de um minuto? Aparece o nome do filme ou episódio e as informações.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
