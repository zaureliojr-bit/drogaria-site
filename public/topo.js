/* =====================================================
   O CABEÇALHO QUE FICA BRANCO AO ROLAR
   =====================================================

   No alto da home o cabeçalho tem a cor do banner largo logo abaixo
   dele, e os dois leem como uma capa só. Rolou a página, a capa saiu
   de cena: o cabeçalho fica branco, com uma sombra leve, e continua
   grudado no topo com a busca e o carrinho à mão.

   Quem decide a cor é o CSS (vitrine-capa.css), pela classe que este
   arquivo põe no <body>. Aqui só se diz se a página saiu do topo.
   ===================================================== */
(function () {
    "use strict";

    var corpo = document.body;
    var rolou = null;

    function conferir() {
        var agora = window.scrollY > 8;
        if (agora === rolou) return;
        rolou = agora;
        corpo.classList.toggle("topo-rolou", agora);
    }

    conferir();
    window.addEventListener("scroll", conferir, { passive: true });

    /* A SAUDAÇÃO DO BANNER é da Rede Mais Barato, escrita pelo dono, e
       é o que o HTML já traz. Este mesmo index.html serve as outras
       farmácias da plataforma: para elas a saudação volta a ser a
       neutra, sem o nome de outra loja. É da rede quem está no endereço
       da rede (meta "rede") ou numa das unidades dela. */
    function ehDaRede() {
        if (document.querySelector('meta[name="rede"]')) return true;
        var quem = "";
        try { quem = (typeof LojaAtual !== "undefined" && LojaAtual.slug()) || ""; } catch (e) {}
        if (!quem) {
            var meta = document.querySelector('meta[name="loja"]');
            quem = meta ? meta.content : "";
        }
        return /^(mais-barato|mb-|prudente-01$)/.test(String(quem));
    }

    if (!ehDaRede()) {
        var trocar = function (chave, texto) {
            var el = document.querySelector('[data-saudacao="' + chave + '"]');
            if (!el) return;
            el.textContent = texto;
            el.hidden = !texto;
        };
        trocar("sobretitulo", "");
        trocar("titulo", "Sua saúde em boas mãos");
        trocar("texto", "Preço baixo todo dia, com atendimento de farmacêutico. Retire na loja ou receba em casa.");
    }

    /* "Quem somos", no menu com ícones, leva ao fim da página. O pulo
       sozinho não basta: as seções de categoria da home vão sendo
       montadas conforme a página rola, e cada uma que entra empurra o
       destino para baixo — o cliente parava no meio dos produtos. Por
       um instante, a página volta a alinhar o destino sempre que ele
       sai do lugar. */
    document.addEventListener("click", function (ev) {
        var link = ev.target.closest && ev.target.closest('a[href="#quem-somos"]');
        var alvo = document.getElementById("quem-somos");
        if (!link || !alvo) return;
        ev.preventDefault();

        /* Se a pessoa mexer na página nesse meio-tempo, ela manda. */
        var fim = Date.now() + 2500;
        function parar() { fim = 0; }
        ["wheel", "touchstart", "keydown"].forEach(function (t) {
            window.addEventListener(t, parar, { passive: true, once: true });
        });
        function alinhar() {
            if (!fim) return;
            alvo.scrollIntoView({ block: "start", behavior: "auto" });
            if (Date.now() < fim) setTimeout(alinhar, 150);
            else alvo.focus({ preventScroll: true });
        }
        alinhar();
    });
})();
