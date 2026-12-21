/* Código de barras EAN-13 / EAN-8 desenhado em SVG, para a folha de
   separação: quem separa bipa a folha no caixa em vez de procurar a
   caixa do produto. Sem biblioteca — o padrão EAN cabe em trinta
   linhas — e sem imagem de fora, que a impressora térmica imprime mal.

   Devolve "" quando o código não é EAN válido (dígito verificador
   errado, tamanho que não é 8/12/13): aí a folha mostra só o número
   escrito, e nunca um código de barras que bipe o produto errado. */
(function (raiz) {
  "use strict";

  var L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
  var G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"];
  var R = ["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"];
  var PARIDADE = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];

  function digitoOk(d) {
    var soma = 0, n = d.length;
    for (var i = 0; i < n - 1; i++) {
      var peso = (n - 1 - i) % 2 === 1 ? 3 : 1;
      soma += Number(d[i]) * peso;
    }
    return (10 - (soma % 10)) % 10 === Number(d[n - 1]);
  }

  function modulos(codigo) {
    var d = String(codigo || "").replace(/\D/g, "");
    if (d.length === 12) d = "0" + d;            // UPC-A é um EAN-13 com zero na frente
    if ((d.length !== 13 && d.length !== 8) || !digitoOk(d)) return null;
    var bits = "101";
    if (d.length === 13) {
      var par = PARIDADE[Number(d[0])];
      for (var i = 1; i <= 6; i++) bits += (par[i - 1] === "L" ? L : G)[Number(d[i])];
      bits += "01010";
      for (var j = 7; j <= 12; j++) bits += R[Number(d[j])];
    } else {
      for (var k = 0; k < 4; k++) bits += L[Number(d[k])];
      bits += "01010";
      for (var m = 4; m < 8; m++) bits += R[Number(d[m])];
    }
    return bits + "101";
  }

  function svg(codigo) {
    var bits = modulos(codigo);
    if (!bits) return "";
    var margem = 9, largura = bits.length + margem * 2, barras = "";
    for (var i = 0; i < bits.length; i++) {
      if (bits[i] !== "1") continue;
      var inicio = i;
      while (i + 1 < bits.length && bits[i + 1] === "1") i++;
      barras += '<rect x="' + (inicio + margem) + '" y="0" width="' + (i - inicio + 1) + '" height="50"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + largura + ' 50" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">' + barras + "</svg>";
  }

  raiz.CodigoBarras = { svg: svg, valido: function (c) { return !!modulos(c); } };
})(this);
