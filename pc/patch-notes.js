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
    version: '2.0.61',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'download', title: 'Download inteligente', text: 'Suas músicas mais ouvidas baixam sozinhas em silêncio e tocam direto do PC, sem esperar o servidor. Dá pra desligar em Ajustes, Música.' },
      { icon: 'note', title: 'Playlists para você', text: 'A home de Música ganhou playlists do YouTube Music escolhidas pelo seu gosto, e a busca agora mostra playlists junto de músicas e álbuns.' },
      { icon: 'check', title: 'Salvar playlist', text: 'Abra uma playlist e toque em Salvar: ela fica na aba Playlists, pronta pra tocar de novo.' },
      { icon: 'film', title: 'Continuar de onde parou', text: 'Sair do filme ou episódio e voltar retoma no minuto certo, sem apagar seu progresso se a fonte falhar.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
