/* =====================================================================
   Horário da loja: aberta agora? Quando abre de novo?
   =====================================================================

   O site fica no ar 24 horas e aceita pedido a qualquer hora. O pedido
   feito com a loja fechada é atendido no começo do próximo horário dela
   — e todo mundo precisa saber QUANDO é isso:

     o cliente, no carrinho:   "a entrega sai amanhã às 7h"
     a equipe, no WhatsApp:    "entregar a partir de qui 31/12 às 7h"
     o balcão, na tela:        o selo "Fora do horário" no pedido

   Sem dependência nenhuma: a tela do balcão (pedidos.js) não carrega o
   loja.js nem o script.js, e usa este arquivo do mesmo jeito.

   O horário é a tabela lojas_horario do D1: [{ dia, abre, fecha }],
   domingo = 0, várias faixas no mesmo dia quando a loja fecha para o
   almoço, e "fecha" menor que "abre" quando o expediente passa da
   meia-noite. */
(function (raiz) {
    "use strict";

    var DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
    var DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

    function emMinutos(hhmm) {
        var p = String(hhmm || "").split(":");
        return Number(p[0]) * 60 + Number(p[1] || 0);
    }

    /* "7h" / "7h30" — do jeito que se fala. */
    function falarHora(hhmm) {
        var p = String(hhmm || "").split(":");
        return Number(p[1]) ? Number(p[0]) + "h" + p[1] : Number(p[0]) + "h";
    }

    /* Data, dia da semana e minutos NA LOJA (fuso dela), no instante dado. */
    function partesNaLoja(quando, fuso) {
        var d = quando instanceof Date ? quando : new Date(quando == null ? Date.now() : quando);
        try {
            var partes = new Intl.DateTimeFormat("en-US", {
                timeZone: fuso || "America/Sao_Paulo",
                year: "numeric", month: "2-digit", day: "2-digit",
                weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
            }).formatToParts(d);
            var c = {};
            partes.forEach(function (x) { c[x.type] = x.value; });
            var dias = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
            return { ano: Number(c.year), mes: Number(c.month), diaDoMes: Number(c.day),
                     dia: dias[c.weekday], minutos: Number(c.hour) * 60 + Number(c.minute) };
        } catch (e) {
            return { ano: d.getFullYear(), mes: d.getMonth() + 1, diaDoMes: d.getDate(),
                     dia: d.getDay(), minutos: d.getHours() * 60 + d.getMinutes() };
        }
    }

    function faixasDoDia(horario, dia) {
        return (horario || [])
            .filter(function (f) { return Number(f.dia) === Number(dia) && f.abre && f.fecha; })
            .sort(function (a, b) { return emMinutos(a.abre) - emMinutos(b.abre); });
    }

    /* A mesma regra de lojaAbertaAgora (loja.js), para um instante qualquer. */
    function abertaEm(horario, partes) {
        var m = partes.minutos;
        var hoje = faixasDoDia(horario, partes.dia).some(function (f) {
            var ini = emMinutos(f.abre), fim = emMinutos(f.fecha);
            return m >= ini && (fim < ini || m < fim);
        });
        if (hoje) return true;
        /* O trecho depois da meia-noite é do expediente da véspera. */
        return faixasDoDia(horario, (partes.dia + 6) % 7).some(function (f) {
            var fim = emMinutos(f.fecha);
            return fim < emMinutos(f.abre) && m < fim;
        });
    }

    function doisDigitos(n) { return (n < 10 ? "0" : "") + n; }

    /* Quando a loja abre de novo, a partir do instante dado.
       null quando ela está aberta (ou quando não há horário cadastrado:
       sem tabela, não dá para prometer hora nenhuma).

       Devolve:
         texto     "hoje às 7h" · "amanhã às 7h" · "sábado (02/01) às 8h"
                   — para o cliente
         completo  "amanhã, qui 31/12, às 7h" — para a equipe, que lê a
                   mensagem horas depois e precisa da data escrita
         curto     "qui 31/12 7h" — para o selo do balcão */
    function proximaAbertura(horario, fuso, quando) {
        if (!Array.isArray(horario) || !horario.length) return null;
        var agora = partesNaLoja(quando, fuso);
        if (abertaEm(horario, agora)) return null;

        for (var d = 0; d <= 7; d++) {
            var dia = (agora.dia + d) % 7;
            var faixa = faixasDoDia(horario, dia).filter(function (f) {
                return d > 0 || emMinutos(f.abre) > agora.minutos;
            })[0];
            if (!faixa) continue;

            var data = new Date(Date.UTC(agora.ano, agora.mes - 1, agora.diaDoMes + d));
            var ddmm = doisDigitos(data.getUTCDate()) + "/" + doisDigitos(data.getUTCMonth() + 1);
            var hora = falarHora(faixa.abre);
            var quandoTexto = d === 0 ? "hoje" : d === 1 ? "amanhã" : DIAS[dia] + " (" + ddmm + ")";

            return {
                dias: d,
                abre: faixa.abre,
                texto: quandoTexto + " às " + hora,
                completo: (d === 0 ? "hoje, " : d === 1 ? "amanhã, " : "") + DIAS_CURTOS[dia] + " " + ddmm + ", às " + hora,
                curto: DIAS_CURTOS[dia] + " " + ddmm + " " + hora
            };
        }
        return null;
    }

    raiz.Horario = { proximaAbertura: proximaAbertura, abertaEm: function (horario, fuso, quando) {
        return abertaEm(horario, partesNaLoja(quando, fuso));
    }, falarHora: falarHora };

})(typeof globalThis !== "undefined" ? globalThis : window);
