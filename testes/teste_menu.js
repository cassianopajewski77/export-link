// Teste do menu principal em cascata (Arquivo, Documentos, Cadastros, Ferramentas, menu do usuário)
// com o Supabase falso (testes/fake-supabase.js), sem internet.
// Uso: node testes/teste_menu.js   (SHOT=pasta salva prints dos menus abertos)
// Confere: abas, abrir/fechar menus (clique, mouse, Esc, clique fora), Arquivo e Salvar agindo na aba aberta,
// atalhos Ctrl+S / Ctrl+P, itens de Cadastros/Documentos/Ferramentas, itens por papel do usuário e Sair.
const {chromium} = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const WEB = path.join(__dirname, "..", "web");
const falhas = []; const confere = (cond, msg) => { console.log((cond ? "OK   " : "FALHA") + " " + msg); if(!cond) falhas.push(msg); };

const K = "4b415a49-0000-4000-8000-000000000001";
const semente = {
  tabelas: {
    empresas: [{id: K, nome: "Kapazi", razao_social: "Kapazi Ind.", slug: "kapazi", prefixo: "KZ", contas: [], padroes: {}, storage_legado: false}],
    membros: [
      {email: "ana.souza@kapazi.com.br", empresa_id: K, papel: "consulta", ativo: true},
      {email: "cassiano.pajewski@kapazi.com.br", empresa_id: K, papel: "admin", ativo: true}],
    plataforma_admins: [{email: "cassiano.pajewski@kapazi.com.br"}], clientes: [], produtos: [], embalagens: [], documentos: [], arquivos: [],
    tabelas_preco: [{id: 1, empresa_id: K, nome: "TABELA 2026", vigente: true, importado_em: "2026-10-21T17:17:09Z"}],
    precos: [{empresa_id: K, tabela_id: 1, linha: 1, cod: "160301", descricao: "ACQUA KAP 30CM X 30CM CINZA KIT C/6PCS", um: "KT", preco_fcl: 9.8765, ncm: "39181000", origem: "NACIONAL"}]
  },
  storage: {arquivos: {}}
};

const srv = http.createServer((req, res) => {
  const p = path.join(WEB, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if(!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()){ res.writeHead(404); return res.end("404"); }
  res.writeHead(200, {"Content-Type": p.endsWith(".html") ? "text/html; charset=utf-8" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
}).listen(0);

async function entrar(nav, base, email){
  const ctx = await nav.newContext({viewport: {width: 1366, height: 800}});
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(__dirname, "fake-supabase.js"))}));
  await ctx.addInitScript(s => { window.FAKE_DB = {tabelas: s.tabelas, storage: s.storage, chamadas: []}; }, semente);
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", e => erros.push(e.message)); pg.on("dialog", d => d.dismiss());
  await pg.goto(base + "/index.html");
  await pg.evaluate(e => { localStorage.setItem("fake_sess", JSON.stringify({user: {email: e}})); localStorage.setItem("el_ultima_atividade", String(Date.now())); }, email);
  await pg.goto(base + "/gerador.html");
  await pg.waitForFunction(() => document.querySelector(".ponte-user") && typeof salvar === "function" && typeof fpSalvar === "function", null, {timeout: 20000});
  // espiões: troca as ações por funções que só anotam a chamada
  await pg.evaluate(() => {
    window.CHAMADAS = [];
    ["novaProforma", "abrirSalvas", "salvar", "limparTudo", "imprimir", "exportarExcel", "salvarInvoice", "salvarPacking", "imprimirInvoice", "imprimirPacking",
     "exportarInvoiceExcel", "exportarPackingExcel", "fpNova", "fpAbrirSalvas", "fpSalvar", "fpGerarExcel"]
      .forEach(n => { window[n] = (...a) => CHAMADAS.push(n + (a.length ? "(" + a.join(",") + ")" : "")); });
  });
  return {ctx, pg, erros};
}
const abertos = pg => pg.$$eval("header.top .menu.aberto > .menu-bt", bs => bs.map(b => b.textContent.replace("▾", "").trim()));
const menuBt = (pg, nome) => pg.locator("header.top .menu-bt", {hasText: nome});
const item = (pg, txt) => pg.locator("header.top .menu.aberto .menu-lista > button", {hasText: txt});
const chamadas = pg => pg.evaluate(() => CHAMADAS.splice(0));
const dlgAberto = pg => pg.$$eval("dialog[open]", ds => ds.map(d => d.id));
const fecharDlg = pg => pg.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));

(async () => {
  const base = `http://localhost:${srv.address().port}`;
  const nav = await chromium.launch();
  const shot = process.env.SHOT; if(shot) fs.mkdirSync(shot, {recursive: true});
  try{
    // ---------- usuário de consulta ----------
    const {ctx, pg, erros} = await entrar(nav, base, "ana.souza@kapazi.com.br");
    const abas = await pg.$$eval("nav.modos .modo", bs => bs.filter(b => !b.hidden).map(b => b.textContent.trim()));
    confere(JSON.stringify(abas) === JSON.stringify(["Proforma", "Invoice", "Packing List", "Formação de Preço"]), `abas: ${abas.join(", ")}`);
    const tops = await pg.$$eval("header.top .menu-bt", bs => bs.map(b => b.textContent.replace("▾", "").trim()));
    confere(tops.slice(0, 4).join("|") === "Arquivo|Documentos|Cadastros|Ferramentas", `menus no topo: ${tops.join(" | ")}`);
    confere(/Ana\s*·\s*Kapazi/.test(tops[4]), `botão do usuário mostra nome e empresa (${tops[4]})`);
    confere(await pg.isVisible("header.top .salvar-top") && await pg.isVisible("#autoSalvo"), "botão Salvar laranja e aviso do salvamento automático no topo");
    confere(!(await pg.isVisible("header.top .menu-lista")), "menus começam fechados");

    // abrir/fechar
    await menuBt(pg, "Arquivo").click();
    confere((await abertos(pg)).join() === "Arquivo", "clique abre Arquivo");
    const itensArq = await pg.$$eval("header.top .menu.aberto .menu-lista > button span", ss => ss.map(s => s.textContent));
    confere(itensArq.join("|") === "Novo documento|Abrir…|Salvar|Limpar|PDF / Imprimir|Gerar PDF + Excel", `itens de Arquivo: ${itensArq.join(", ")}`);
    if(shot) await pg.screenshot({path: path.join(shot, "menu-arquivo.png"), clip: {x: 0, y: 0, width: 1366, height: 420}});
    await menuBt(pg, "Cadastros").hover();
    confere((await abertos(pg)).join() === "Cadastros", "com um menu aberto, passar o mouse troca de menu");
    await pg.keyboard.press("Escape");
    confere((await abertos(pg)).length === 0, "Esc fecha o menu");
    await menuBt(pg, "Documentos").click(); await pg.mouse.click(700, 600);
    confere((await abertos(pg)).length === 0, "clique fora fecha o menu");
    await menuBt(pg, "Documentos").click(); await menuBt(pg, "Documentos").click();
    confere((await abertos(pg)).length === 0, "segundo clique no mesmo menu fecha");

    // Arquivo na Proforma
    const acoes = [["Novo documento", "novaProforma"], ["Abrir", "abrirSalvas"], ["Salvar", "salvar"], ["Limpar", "limparTudo"], ["PDF / Imprimir", "imprimir"], ["Gerar PDF + Excel", "exportarExcel"]];
    const feitas = [];
    for(const [t] of acoes){ await menuBt(pg, "Arquivo").click(); await item(pg, t).first().click(); feitas.push(...await chamadas(pg)); }
    confere(feitas.join() === acoes.map(a => a[1]).join(), `Arquivo na Proforma chama ${feitas.join(", ")}`);
    confere((await abertos(pg)).length === 0, "escolher um item fecha o menu");
    await pg.click("header.top .salvar-top");
    await pg.keyboard.press("Control+s"); await pg.keyboard.press("Control+p");
    confere((await chamadas(pg)).join() === "salvar,salvar,imprimir", "botão Salvar, Ctrl+S e Ctrl+P na Proforma");

    // Arquivo nas outras abas
    await pg.click('nav.modos [data-modo="inv"]'); await pg.evaluate(() => CHAMADAS.splice(0));
    await menuBt(pg, "Arquivo").click();
    confere(await item(pg, "Limpar").isDisabled() && !(await item(pg, "Salvar").isDisabled()), "na Invoice, Limpar fica cinza");
    await item(pg, "Salvar").click(); await pg.click("header.top .salvar-top"); await pg.keyboard.press("Control+p");
    await menuBt(pg, "Arquivo").click(); await item(pg, "Gerar PDF + Excel").click();
    confere((await chamadas(pg)).join() === "salvarInvoice(true),salvarInvoice(true),imprimirInvoice,exportarInvoiceExcel", "Arquivo/Salvar/Ctrl+P na Invoice salvam e imprimem a invoice");
    await pg.click('nav.modos [data-modo="pack"]'); await pg.evaluate(() => CHAMADAS.splice(0));
    await pg.keyboard.press("Control+s"); await menuBt(pg, "Arquivo").click(); await item(pg, "PDF / Imprimir").click();
    confere((await chamadas(pg)).join() === "salvarPacking(true),imprimirPacking", "no Packing List salva e imprime o packing");
    await pg.click('nav.modos [data-modo="preco"]'); await pg.evaluate(() => CHAMADAS.splice(0));
    await menuBt(pg, "Arquivo").click();
    confere(await item(pg, "Limpar").isDisabled() && await item(pg, "PDF / Imprimir").isDisabled(), "na Formação de Preço, Limpar e Imprimir ficam cinza");
    confere(await item(pg, "Gerar Excel").count() === 1, "na Formação de Preço o item vira Gerar Excel");
    await item(pg, "Novo documento").click(); await pg.click("header.top .salvar-top");
    await menuBt(pg, "Arquivo").click(); await item(pg, "Gerar Excel").click();
    confere((await chamadas(pg)).join() === "fpNova,fpSalvar,fpGerarExcel", "na Formação de Preço: nova, salvar e Excel da simulação");

    // Cadastros
    await pg.click('nav.modos [data-modo="pf"]');
    for(const t of ["Clientes", "Produtos", "Exportador"]){
      await menuBt(pg, "Cadastros").click(); await item(pg, t).click(); await pg.waitForTimeout(200);
      const d = await dlgAberto(pg); confere(d.length === 1, `Cadastros › ${t} abre a janela (${d})`); await fecharDlg(pg);
    }
    await menuBt(pg, "Cadastros").click(); await item(pg, "Lista de preço").click(); await pg.waitForTimeout(200);
    confere(await pg.isVisible("#listaMain") && await pg.isVisible('nav.modos [data-modo="lista"].on'), "Cadastros › Lista de preço abre a lista (com aba própria)");
    confere(await pg.isDisabled("header.top .salvar-top"), "na Lista de preço o botão Salvar fica cinza");
    await pg.click('nav.modos [data-modo="pf"]');
    confere(!(await pg.isVisible('nav.modos [data-modo="lista"]')), "saindo da lista, a aba dela some");

    // Documentos
    await menuBt(pg, "Documentos").click(); await item(pg, "Gerar Invoice").click(); await pg.waitForTimeout(200);
    confere((await dlgAberto(pg)).join() === "dlgGerInv" && /invoice/i.test(await pg.textContent("#gerTitulo")), "Documentos › Gerar Invoice abre a escolha da proforma"); await fecharDlg(pg);
    await menuBt(pg, "Documentos").click(); await item(pg, "Gerar Packing List").click(); await pg.waitForTimeout(200);
    confere(/packing/i.test(await pg.textContent("#gerTitulo")), "Documentos › Gerar Packing List"); await fecharDlg(pg);
    await menuBt(pg, "Documentos").click(); await item(pg, "Arquivos salvos").click(); await pg.waitForTimeout(400);
    confere((await dlgAberto(pg)).join() === "ponteArquivos", "Documentos › Arquivos salvos abre a janela Arquivos"); await fecharDlg(pg);

    // menu do usuário (consulta): sem Usuários/Empresas/Migrar
    await menuBt(pg, "Ana").click();
    const itensUsu = await pg.$$eval("header.top .menu.aberto .menu-lista > button span", ss => ss.map(s => s.textContent));
    confere(itensUsu.join() === "Sair", `usuário de consulta só vê Sair no menu dele (${itensUsu})`);
    confere(/ana\.souza@kapazi\.com\.br/.test(await pg.textContent("#usuEmail")) && /Consulta/.test(await pg.textContent("#usuPapel")), "menu do usuário mostra e-mail e papel");
    confere(await pg.$$eval("header.top .menu.aberto .menu-lista hr", h => h.length) === 1, "sem separador sobrando");
    if(shot) await pg.screenshot({path: path.join(shot, "menu-usuario-consulta.png"), clip: {x: 700, y: 0, width: 666, height: 300}});
    await pg.keyboard.press("Escape");
    const ferr = await (async () => { await menuBt(pg, "Ferramentas").click(); const r = await pg.$$eval("header.top .menu.aberto .menu-lista > button span", ss => ss.map(s => s.textContent)); await pg.keyboard.press("Escape"); return r; })();
    confere(ferr.join() === "Importar do PC,Baixar backup,Atualizar preços", `Ferramentas: ${ferr} (Migrar arquivos só aparece quando há arquivos antigos)`);
    if(shot){   // celular: o topo quebra em linhas e os menus continuam abrindo
      await pg.setViewportSize({width: 390, height: 760}); await menuBt(pg, "Cadastros").click();
      await pg.screenshot({path: path.join(shot, "menu-celular.png")});
      confere(await pg.evaluate(() => document.querySelector("header.top .menu.aberto .menu-lista").getBoundingClientRect().right <= innerWidth), "no celular a lista do menu não sai da tela"); await pg.keyboard.press("Escape");
    }
    confere(erros.length === 0, `sem erros na página ${erros.join(" | ")}`);
    await ctx.close();

    // ---------- administrador da empresa e da plataforma ----------
    const a = await entrar(nav, base, "cassiano.pajewski@kapazi.com.br");
    await menuBt(a.pg, "Cassiano").click();
    const itensAdm = await a.pg.$$eval("header.top .menu.aberto .menu-lista > button span", ss => ss.map(s => s.textContent));
    confere(itensAdm.join() === "Usuários,Empresas,Sair", `administrador vê ${itensAdm}`);
    if(shot) await a.pg.screenshot({path: path.join(shot, "menu-usuario-admin.png"), clip: {x: 700, y: 0, width: 666, height: 320}});
    await item(a.pg, "Usuários").click(); await a.pg.waitForTimeout(400);
    confere((await dlgAberto(a.pg)).join() === "empUsuarios", "Usuários abre a tela de usuários da empresa"); await fecharDlg(a.pg);
    await menuBt(a.pg, "Ferramentas").click(); await item(a.pg, "Atualizar preços").click(); await a.pg.waitForTimeout(300);
    confere((await dlgAberto(a.pg)).length === 1 && await a.pg.isVisible("#listaMain"), "Ferramentas › Atualizar preços abre a lista e a janela de atualizar"); await fecharDlg(a.pg);
    await menuBt(a.pg, "Arquivo").click();
    confere(await a.pg.$$eval("header.top .menu.aberto .menu-lista > button", bs => bs.every(b => b.disabled)), "na Lista de preço os itens de Arquivo ficam cinza");
    await a.pg.keyboard.press("Escape");
    // teclado: seta para baixo abre e navega
    await a.pg.click('nav.modos [data-modo="pf"]');
    await menuBt(a.pg, "Arquivo").focus(); await a.pg.keyboard.press("ArrowDown");
    confere(await a.pg.evaluate(() => document.activeElement.textContent.includes("Novo documento")), "seta para baixo abre o menu no primeiro item");
    await a.pg.keyboard.press("ArrowDown");
    confere(await a.pg.evaluate(() => document.activeElement.textContent.includes("Abrir")), "seta para baixo passa para o próximo item");
    await a.pg.keyboard.press("Escape");
    await menuBt(a.pg, "Cassiano").click();
    await Promise.all([a.pg.waitForURL(/index\.html/, {timeout: 10000}), item(a.pg, "Sair").click()]);
    confere(true, "Sair volta para a tela de entrar");
    confere(a.erros.length === 0, `sem erros na página ${a.erros.join(" | ")}`);
    await a.ctx.close();
  } finally { await nav.close(); srv.close(); }
  console.log(falhas.length ? `\n${falhas.length} falha(s)` : "\nTudo certo");
  process.exit(falhas.length ? 1 : 0);
})();
