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
    version: '2.0.86',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'sync', title: 'Assistir juntos carrega nos dois', text: 'O filme só começa quando carregar em todos os aparelhos da sala, de preferência na mesma fonte. Se um travar carregando, os outros esperam e o app tenta outra fonte. Quem criou saiu do filme, fecha pra todo mundo.' },
      { icon: 'tv', title: 'Modo TV no PC', text: 'Aperta uma seta ou usa um controle e a interface vira TV: navega com as setinhas, Enter seleciona e Esc volta. F9 liga e desliga.' },
      { icon: 'check', title: 'Fechar encerra de vez', text: 'Fechou o player do filme, série ou anime, o som para na hora e o progresso fica salvo pra continuar depois.' },
      { icon: 'sync', title: 'Última fonte primeiro e Trakt na conta', text: 'Ao abrir um título, o app tenta primeiro a última fonte que funcionou pra você. E o Trakt fica vinculado à sua conta e perfil: atualizar não desconecta mais.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
