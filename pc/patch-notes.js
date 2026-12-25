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
    version: '2.0.57',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'tv', title: 'Um canal, várias fontes', text: 'Canal repetido de fontes diferentes aparece uma vez só. Ao apertar, o app testa as fontes dele sozinho até uma tocar, igual filme e série.' },
      { icon: 'star', title: 'Destaque variado', text: 'O destaque da TV mistura emissoras, notícias, esportes, filmes, infantil, música e variedades, sem repetir card.' },
      { icon: 'check', title: 'Canais fora do ar', text: 'Varredura nova tirou fonte morta confirmada e o ZinTV BR, suspenso pelo dono. Canal só some se todas as fontes caírem.' },
      { icon: 'subs', title: 'Legenda externa no PC', text: 'Filme e desenho legendados agora buscam legenda em português sozinhos, com sincronia ajustável no painel de legendas.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
