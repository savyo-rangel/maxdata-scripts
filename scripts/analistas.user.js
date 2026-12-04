// ==UserScript==
// @name         MaxData | Pedido de desmarque (analistas)
// @namespace    maxdata-analistas-local
// @version      1.3.2
// @updateURL    https://savyo-rangel.github.io/maxdata-scripts/scripts/analistas.user.js
// @downloadURL  https://savyo-rangel.github.io/maxdata-scripts/scripts/analistas.user.js
// @author       Savyo Rangel - T&D
// @description  Pedido de desmarque na tela da OS: depois de gravar AGUARDANDO RETORNO, avisa que o pedido foi enviado, libera a prioridade e permite cancelar o pedido. Exige um relato antes do pedido. Não grava nada na OS sozinho.
// @match        http://externo.maxdatasistema.com.br/Atendimentos/Atendimento/*
// @match        https://externo.maxdatasistema.com.br/Atendimentos/Atendimento/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  "use strict";

  // ===== Registro de uso na planilha (quem instalou / versão / uso diário) =====
  (function registrarUso() {
    const URL_PLANILHA = "https://script.google.com/macros/s/AKfycbwouOx8-yMbYMQN6sPmOhs2SzyXapr_HUXDgklmkde98YvqbdQu5n3RteWFVViJoKe7/exec";
    try {
      const info = typeof GM_info !== "undefined" ? GM_info.script : null;
      const nomeScript = info ? info.name : "MaxData | Pedido de desmarque (analistas)";
      const versao = info ? info.version : "1.3.2";
      const hoje = new Date().toISOString().slice(0, 10);
      const ler = k => { try { return localStorage.getItem("mx-registro-" + k) || ""; } catch (e) { return ""; } };
      const gravar = (k, v) => { try { localStorage.setItem("mx-registro-" + k, v); } catch (e) {} };
      const evento = !ler("versao") ? "instalacao" : ler("versao") !== versao ? "atualizacao" : ler("dia") !== hoje ? "uso" : "";
      if (!evento) return;
      // Nome de quem está logado: menu lateral do Max-Atendimento
      const nomeLogado = () => {
        const a = document.querySelector("#nav-mobile .user-details a.profile-btn") || document.querySelector("a.profile-btn");
        if (!a) return "";
        const c = a.cloneNode(true);
        c.querySelectorAll("i, .material-icons, svg").forEach(x => x.remove());
        return c.textContent.replace(/\s+/g, " ").trim();
      };
      let tentativas = 0;
      const timer = setInterval(() => {
        const usuario = nomeLogado();
        if (!usuario && ++tentativas < 15) return;
        clearInterval(timer);
        if (!usuario) return; // não achou o nome: tenta na próxima vez
        fetch(URL_PLANILHA, {
          method: "POST",
          mode: "no-cors",
          body: JSON.stringify({ usuario, script: nomeScript, versao, evento, pagina: location.href, navegador: navigator.userAgent })
        }).then(() => { gravar("versao", versao); gravar("dia", hoje); }).catch(() => {});
      }, 1000);
    } catch (e) {}
  })();
  if (window.__maxdataPedidoDesmarque) return;
  window.__maxdataPedidoDesmarque = true;
  const VALOR_AR = "4";
  const MIN_CARACTERES = 30;
  const MIN_PALAVRAS = 3;
  const prioridade = () => document.querySelector('select[name="vedAtendPrioridade"]');
  const emAtendimento = () => document.querySelector('input[type="checkbox"][name="EmAtendimento"]');
  const ehAR = s => !!s && (s.value === VALOR_AR || /^AGUARDANDO\s+RETORNO$/i.test((s.options[s.selectedIndex]?.text || "").trim()));
  const opcaoSalva = s => s && ([ ...s.options ].find(o => o.defaultSelected) || null);
  const hora = d => new Date(d).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  });
  const quando = d => {
    const dt = new Date(d), hoje = new Date();
    return dt.toDateString() === hoje.toDateString() ? `às ${hora(d)}` : `em ${dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hora(d)}`;
  };
  let prioridadeAntes = null;
  let salvoAR = ehARValor(opcaoSalva(prioridade())?.value, opcaoSalva(prioridade())?.text);
  let pedidoEm = salvoAR ? horaDoPedidoNoHistorico() : null;
  let marcadoSalvo = emAtendimento() ? emAtendimento().defaultChecked : true;
  let situacaoPedido = salvoAR ? marcadoSalvo ? "aguardando" : "atendido" : null;
  let novaPrioridade = null;
  function ehARValor(v, t) {
    return v === VALOR_AR || /^AGUARDANDO\s+RETORNO$/i.test(String(t || "").trim());
  }
  function horaDoPedidoNoHistorico() {
    let em = null;
    for (const autor of document.querySelectorAll("#divAcompanhamento .postauthor")) {
      const tr = autor.closest("tr");
      const corpo = (tr?.querySelector(".postbody")?.innerText || "").trim();
      const t = /Mudou a prioridade de:\s*(.*?)\s*para:\s*(.+?)\s*$/im.exec(corpo);
      if (!t) continue;
      const data = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(tr.querySelector(".postdetails")?.textContent || "");
      const quando = data ? new Date(+data[3], +data[2] - 1, +data[1], +data[4], +data[5], +(data[6] || 0)).getTime() : null;
      em = ehARValor("", t[2]) ? quando : null;
      if (em) prioridadeAntes = t[1].trim() || null;
    }
    return em;
  }
  const normalizar = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^\s*\d+\s*-\s*/, "").replace(/\s+/g, " ").trim().toUpperCase();
  const AUTOMATICAS = [ /^Mudou /i, /capturou este atendimento/i, /^Tempo de atendimento:/i, /^Agendou para:/i, /transferiu (este|o) atendimento/i, /^Atendimento (transferido|finalizado|encerrado|reaberto)/i ];
  const perfilAnalista = () => parseInt(document.getElementById("role")?.value ?? "", 10) === 0;
  const tecnicoAtual = () => {
    const t = document.querySelector('select[name="vedTecnico"]');
    return t ? normalizar(t.options[t.selectedIndex]?.textContent) : null;
  };
  function lerData(txt) {
    const d = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt || "");
    return d ? new Date(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +(d[6] || 0)).getTime() : null;
  }
  function mensagensDaOS() {
    return [ ...document.querySelectorAll("#divAcompanhamento .postauthor") ].map(a => {
      const tr = a.closest("tr");
      return {
        autor: normalizar(a.textContent),
        em: lerData(tr?.querySelector(".postdetails")?.textContent),
        texto: (tr?.querySelector(".postbody")?.innerText || "").trim()
      };
    }).filter(m => m.em != null).sort((x, y) => x.em - y.em);
  }
  function relatoNoTrecho() {
    const tec = tecnicoAtual();
    if (!tec) return {
      ok: true
    };
    const msgs = mensagensDaOS();
    let desde = 0;
    for (const m of msgs) {
      for (const l of m.texto.split("\n")) {
        const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l);
        const c = /^(.*?)\s+capturou este atendimento/i.exec(l);
        if (t && normalizar(t[2]) === tec || c && (normalizar(c[1]) === tec || m.autor === tec)) desde = m.em;
      }
    }
    let melhor = 0;
    for (const m of msgs) {
      if (m.em < desde || m.autor !== tec) continue;
      const texto = m.texto.split("\n").filter(l => !AUTOMATICAS.some(rx => rx.test(l.trim()))).join(" ").replace(/\s+/g, " ").trim();
      const palavras = new Set(texto.split(" ").map(w => normalizar(w).replace(/[^A-Z0-9]/g, "")).filter(w => w.length >= 2 && !/^(.)\1+$/.test(w))).size;
      if (texto.length >= MIN_CARACTERES && palavras >= MIN_PALAVRAS) return {
        ok: true
      };
      melhor = Math.max(melhor, texto.length);
    }
    return {
      ok: false,
      melhor: melhor
    };
  }
  const TEXTO_TRAVA = "Antes de pedir o desmarque, publique na OS um relato com a situação atual do atendimento.";
  let bloqueado = false;
  const precisaTravar = s => perfilAnalista() && ehAR(s) && !salvoAR && !relatoNoTrecho().ok;
  let valorAnterior = prioridade()?.value ?? "";
  document.addEventListener("focusin", e => {
    if (e.target?.matches?.('select[name="vedAtendPrioridade"]')) valorAnterior = e.target.value;
  }, true);
  document.addEventListener("change", e => {
    const s = e.target;
    if (!s?.matches?.('select[name="vedAtendPrioridade"]')) return;
    if (precisaTravar(s)) {
      s.value = ehARValor(valorAnterior, "") ? opcaoSalva(s)?.value ?? "" : valorAnterior;
      bloqueado = true;
    } else {
      bloqueado = false;
      valorAnterior = s.value;
    }
  }, true);
  window.addEventListener("click", e => {
    const b = e.target?.closest?.("#btnGravarOs");
    const s = prioridade();
    if (!b || !precisaTravar(s)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    s.value = opcaoSalva(s)?.value ?? "";
    bloqueado = true;
    atualizarAviso();
  }, true);
  function aviso(texto, destaque = false, link = null) {
    const s = prioridade();
    if (!s) return;
    let el = document.getElementById("mx-pedido-desmarque");
    if (!texto) {
      el?.remove();
      return;
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "mx-pedido-desmarque";
      el.setAttribute("role", "status");
      el.style.cssText = "margin:4px 0 6px;font-size:12px;line-height:1.35;color:#3d5a73;";
      (s.closest(".input-group") || s.parentElement).insertAdjacentElement("afterend", el);
    }
    el.style.fontWeight = destaque ? "600" : "400";
    el.textContent = texto;
    if (link) {
      const a = document.createElement("a");
      a.href = "#";
      a.id = "mx-cancelar-pedido";
      a.textContent = link.texto;
      a.style.cssText = "margin-left:8px;font-weight:600;color:#2f6fb0;text-decoration:underline;cursor:pointer;";
      a.addEventListener("click", e => {
        e.preventDefault();
        link.acao();
      });
      el.appendChild(a);
    }
  }
  function cancelarPedido() {
    const s = prioridade();
    if (!s) return;
    const alvo = (prioridadeAntes || "NORMAL").toUpperCase();
    const op = [ ...s.options ].find(o => o.textContent.trim().toUpperCase() === alvo && !ehARValor(o.value, o.textContent)) || [ ...s.options ].find(o => o.textContent.trim().toUpperCase() === "NORMAL");
    if (!op) return;
    s.disabled = false;
    s.removeAttribute("disabled");
    s.value = op.value;
    s.dispatchEvent(new Event("change", {
      bubbles: true
    }));
    s.focus();
  }
  function atualizarAviso() {
    const s = prioridade();
    if (!s) return;
    const escolhidoAR = ehAR(s);
    if (bloqueado && !escolhidoAR) return aviso(TEXTO_TRAVA, true);
    if (situacaoPedido === "atendido") return aviso("Pedido atendido: você foi desmarcado deste atendimento.");
    if (situacaoPedido === "encerrado") return aviso(`Pedido encerrado: a prioridade voltou para ${novaPrioridade || "outra"} e o atendimento continua com você. Recarregue a página (F5) antes de gravar.`, true);
    if (salvoAR && escolhidoAR) aviso(`Pedido de desmarque enviado${pedidoEm ? ` ${quando(pedidoEm)}` : ""}. Aguarde o líder desmarcar.`, false, {
      texto: "Cancelar pedido",
      acao: cancelarPedido
    }); else if (!salvoAR && escolhidoAR) aviso("Clique em GRAVAR para enviar o pedido de desmarque. Relate o atendimento antes.", true); else if (salvoAR && !escolhidoAR) aviso("Clique em GRAVAR para confirmar o cancelamento do pedido de desmarque.", true); else aviso("");
  }
  let estadoEmAtendimento = null;
  function lembrarEmAtendimento() {
    const c = emAtendimento();
    if (c) estadoEmAtendimento = {
      disabled: c.disabled,
      checked: c.checked
    };
  }
  function destravar() {
    const s = prioridade();
    if (s && s.disabled && ehAR(s)) {
      s.disabled = false;
      s.removeAttribute("disabled");
      const c = emAtendimento();
      if (c && estadoEmAtendimento) {
        c.checked = estadoEmAtendimento.checked;
        if (estadoEmAtendimento.disabled) c.setAttribute("disabled", "disabled"); else c.removeAttribute("disabled");
      }
      document.documentElement.dataset.mxDestravado = String(Number(document.documentElement.dataset.mxDestravado || 0) + 1);
    }
  }
  new MutationObserver(muts => {
    if (muts.some(m => m.type === "attributes" && m.target.matches?.('select[name="vedAtendPrioridade"]'))) destravar();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: [ "disabled" ],
    subtree: true
  });
  const $ = window.jQuery;
  const ehGravacao = o => /\/Atendimentos\/Atendimento/i.test(o?.url || "") && /post/i.test(o?.type || o?.method || "");
  if ($) {
    $(document).ajaxSend((e, xhr, o) => {
      if (ehGravacao(o)) lembrarEmAtendimento();
    });
    $(document).ajaxSuccess((e, xhr, o) => {
      if (!ehGravacao(o)) return;
      let resp = null;
      try {
        resp = xhr.responseJSON || JSON.parse(xhr.responseText);
      } catch (err) {}
      if (!resp || resp.erro) return;
      const s = prioridade();
      const agoraAR = ehAR(s);
      if (agoraAR && !salvoAR) pedidoEm = horaDoPedidoNoHistorico() || Date.now();
      salvoAR = agoraAR;
      situacaoPedido = agoraAR ? "aguardando" : null;
      if (!agoraAR) pedidoEm = null;
      vigiar();
      setTimeout(() => {
        destravar();
        atualizarAviso();
      }, 0);
    });
  }
  let vigia = null;
  function vigiar() {
    clearInterval(vigia);
    vigia = null;
    if (situacaoPedido !== "aguardando") return;
    vigia = setInterval(conferirNoSistema, 60000);
  }
  async function conferirNoSistema() {
    if (situacaoPedido !== "aguardando") return vigiar();
    try {
      const resp = await fetch(location.href, {
        credentials: "include",
        cache: "no-store"
      });
      if (!resp.ok) return;
      const d = (new DOMParser).parseFromString(await resp.text(), "text/html");
      const sel = d.querySelector('select[name="vedAtendPrioridade"]');
      const cb = d.querySelector('input[type="checkbox"][name="EmAtendimento"]');
      if (!sel || !cb) return;
      const op = [ ...sel.options ].find(o => o.hasAttribute("selected")) || sel.options[0];
      const aindaAR = ehARValor(op?.value, op?.textContent);
      const marcado = cb.hasAttribute("checked");
      if (!marcado) situacaoPedido = "atendido"; else if (!aindaAR) {
        situacaoPedido = "encerrado";
        novaPrioridade = (op?.textContent || "").trim();
      }
      if (situacaoPedido !== "aguardando") {
        vigiar();
        atualizarAviso();
      }
    } catch (e) {}
  }
  vigiar();
  lembrarEmAtendimento();
  document.addEventListener("change", e => {
    if (e.target?.matches?.('select[name="vedAtendPrioridade"]')) atualizarAviso();
  });
  atualizarAviso();
})();
